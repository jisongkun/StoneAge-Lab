package data

import "slices"

// RoutePoint 是服务器地图上的一格。
type RoutePoint struct{ Floor, X, Y int }

// RouteStartPlan.Points 从当前位置开始，每步追加踩入的格子；踩中普通传送格时，
// 再追加其落点（包括同层传送）。从下标 1 逐步查 WarpAt，遇上传送格时消费其后一项即可分段。
type RouteStartPlan struct {
	Candidate          int // 输入 candidates 中的下标
	Points             []RoutePoint
	Steps, Transitions int // 原生 Move 次数与其中触发 EnterFloor 的次数
}

// 玛丽娜丝出生地到成人仪式门卫需要检查约 56 万格。
const maxRouteStates = 600_000

// 与 world.Move 的客户端方向顺序一致，斜走只检查踩入的格子。
var routeDirections = [8][2]int{{-1, 1}, {-1, 0}, {-1, -1}, {0, -1}, {1, -1}, {1, 0}, {1, 1}, {0, 1}}

// 按走到的 16×16 地图块分配记录，不为每个已访问坐标保存完整节点和哈希键。
type routeMark struct {
	layer       int32 // 0 表示未访问；起点在第 1 层
	transitions int32
	direction   uint8 // 从父格走来的方向
}

const routeBlockSize = 16

type routeMarks map[RoutePoint]*[routeBlockSize * routeBlockSize]routeMark

func (marks routeMarks) at(p RoutePoint) *routeMark {
	key := RoutePoint{p.Floor, p.X / routeBlockSize, p.Y / routeBlockSize}
	block := marks[key]
	if block == nil {
		block = new([routeBlockSize * routeBlockSize]routeMark)
		marks[key] = block
	}
	return &block[(p.Y%routeBlockSize)*routeBlockSize+p.X%routeBlockSize]
}

func (p RoutePoint) step(direction int) RoutePoint {
	d := routeDirections[direction]
	return RoutePoint{p.Floor, p.X + d[0], p.Y + d[1]}
}

// bornPoint 会在出生矩形里随机摆放 NPC。会移动、换位或消失的 NPC 也由现场状态决定。
func fixedRouteBlocker(n *NPC) bool {
	if n.X1 != n.X2 || n.Y1 != n.Y2 {
		return false
	}
	switch n.Function {
	case "Bus", "Airplane", "TimeMan":
		return false
	case "ExChangeMan":
		_, moves := ArgField(n.Arg, "NpcWarp")
		return !moves
	case "NPCEnemy":
		dieact, _ := ArgField(n.Arg, "dieact")
		return Atoi(dieact) == 1
	default:
		return true
	}
}

// RouteGoalSafe validates an exact user-selected destination, including the
// origin case which the named-route planner intentionally accepts immediately.
func (g *Game) RouteGoalSafe(p RoutePoint) bool {
	f := g.Floors[p.Floor]
	if f == nil || !g.Tiles.Walkable(f, p.X, p.Y) {
		return false
	}
	if warp, ok := g.WarpAt(p.Floor, p.X, p.Y); ok && warp.Free != "" {
		return false
	}
	for i := range g.NPCs[p.Floor] {
		npc := &g.NPCs[p.Floor][i]
		if npc.X == p.X && npc.Y == p.Y && fixedRouteBlocker(npc) {
			return false
		}
	}
	return true
}

// NearestRouteStart 按步数、传送次数和候选声明顺序择优。搜索超出预算时返回 false。
func (g *Game) NearestRouteStart(origin RoutePoint, candidates []RoutePoint) (RouteStartPlan, bool) {
	return g.NearestRouteStartOnFloors(origin, candidates, nil)
}

// NearestRouteStartOnFloors limits the search to the floors of a known route.
// A nil filter permits every floor.
func (g *Game) NearestRouteStartOnFloors(origin RoutePoint, candidates []RoutePoint, allowsFloor func(int) bool) (RouteStartPlan, bool) {
	if len(candidates) == 0 || g.Floors[origin.Floor] == nil || !g.Tiles.Walkable(g.Floors[origin.Floor], origin.X, origin.Y) {
		return RouteStartPlan{}, false
	}
	blocked := make(map[RoutePoint]bool)
	for floor, npcs := range g.NPCs {
		for i := range npcs {
			npc := &npcs[i]
			if fixedRouteBlocker(npc) {
				blocked[RoutePoint{floor, npc.X, npc.Y}] = true
			}
		}
	}
	canStand := func(p RoutePoint) bool {
		if allowsFloor != nil && !allowsFloor(p.Floor) {
			return false
		}
		f := g.Floors[p.Floor]
		return f != nil && g.Tiles.Walkable(f, p.X, p.Y) && !blocked[p]
	}
	goals := make(map[RoutePoint]int)
	for i, p := range candidates {
		if p == origin {
			return RouteStartPlan{Candidate: i, Points: []RoutePoint{origin}}, true
		}
		if _, exists := goals[p]; !exists && canStand(p) {
			goals[p] = i
		}
	}
	if len(goals) == 0 {
		return RouteStartPlan{}, false
	}

	marks := make(routeMarks)
	marks.at(origin).layer = 1
	warpEntries := make(map[RoutePoint]RoutePoint)
	current, nextLayer := []RoutePoint{origin}, []RoutePoint{}
	states := 1
	for layer := int32(1); len(current) > 0; layer++ {
		candidate := -1
		var transfers int32
		for _, p := range current {
			if index, ok := goals[p]; ok {
				n := marks.at(p).transitions
				if candidate < 0 || n < transfers || (n == transfers && index < candidate) {
					candidate, transfers = index, n
				}
			}
		}
		if candidate >= 0 {
			points := routePoints(marks, warpEntries, origin, candidates[candidate])
			return RouteStartPlan{Candidate: candidate, Steps: int(layer - 1), Transitions: int(transfers), Points: points}, true
		}

		for _, p := range current {
			transfers := marks.at(p).transitions
			for d := range routeDirections {
				entered := p.step(d)
				if !canStand(entered) {
					continue
				}
				next, cost := entered, transfers
				warp, crosses := g.WarpAt(entered.Floor, entered.X, entered.Y)
				if crosses {
					next = RoutePoint{warp.ToFloor, warp.ToX, warp.ToY}
					if warp.Free != "" || !canStand(next) {
						continue
					}
					cost++
				}
				mark := marks.at(next)
				if mark.layer == 0 {
					if states >= maxRouteStates {
						return RouteStartPlan{}, false
					}
					states++
					nextLayer = append(nextLayer, next)
				} else if mark.layer != layer+1 || mark.transitions <= cost {
					continue
				}
				// 下层还未展开，同深度少一次传送的路径可替换原父格。
				*mark = routeMark{layer: layer + 1, transitions: cost, direction: uint8(d)}
				if crosses {
					warpEntries[next] = entered
				} else {
					delete(warpEntries, next)
				}
			}
		}
		current, nextLayer = nextLayer, current[:0]
	}
	return RouteStartPlan{}, false
}

func routePoints(marks routeMarks, warpEntries map[RoutePoint]RoutePoint, origin, p RoutePoint) []RoutePoint {
	points := []RoutePoint{p}
	for p != origin {
		d := routeDirections[marks.at(p).direction]
		if entered, ok := warpEntries[p]; ok {
			points = append(points, entered)
			p = entered
		}
		p = RoutePoint{p.Floor, p.X - d[0], p.Y - d[1]}
		points = append(points, p)
	}
	slices.Reverse(points)
	return points
}
