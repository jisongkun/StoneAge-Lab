package world

import (
	"strconv"
	"strings"

	"sa/server/internal/data"
	"sa/server/internal/proto"
)

// The planner uses immutable game data, outside the world loop. Its memory and CPU
// are bounded globally; the world loop only snapshots and validates the player.
var routeSlots = make(chan struct{}, 2)

func routePoint(p data.RoutePoint) proto.RoutePoint {
	return proto.RoutePoint{Floor: p.Floor, X: p.X, Y: p.Y}
}

func routeSegments(g *data.Game, points []data.RoutePoint) ([]proto.RouteSegment, bool) {
	if len(points) == 0 {
		return nil, false
	}
	out := make([]proto.RouteSegment, 0, len(points)-1)
	for i := 1; i < len(points); i++ {
		from, entered := points[i-1], points[i]
		dx, dy := entered.X-from.X, entered.Y-from.Y
		if from.Floor != entered.Floor || dx < -1 || dx > 1 || dy < -1 || dy > 1 || (dx == 0 && dy == 0) {
			return nil, false
		}
		seg := proto.RouteSegment{Kind: "walk", From: routePoint(from), Enter: routePoint(entered), To: routePoint(entered)}
		if warp, ok := g.WarpAt(entered.Floor, entered.X, entered.Y); ok {
			if warp.Free != "" || i+1 >= len(points) {
				return nil, false
			}
			i++
			landing := points[i]
			if landing != (data.RoutePoint{Floor: warp.ToFloor, X: warp.ToX, Y: warp.ToY}) {
				return nil, false
			}
			seg.Kind = "warp"
			seg.To = routePoint(landing)
		}
		out = append(out, seg)
	}
	return out, true
}

// nearestQuestRouteStart keeps candidate indices in the original goal order.
func nearestQuestRouteStart(g *data.Game, origin data.RoutePoint, goals []data.RoutePoint, traffic bool) (data.RouteStartPlan, bool) {
	candidates := goals
	indices := make([]int, len(goals))
	for i := range indices {
		indices[i] = i
	}
	if traffic {
		var sameFloor []data.RoutePoint
		var sameFloorIndices []int
		for i, goal := range goals {
			if goal.Floor == origin.Floor {
				sameFloor = append(sameFloor, goal)
				sameFloorIndices = append(sameFloorIndices, i)
			}
		}
		if len(sameFloor) > 0 {
			candidates, indices = sameFloor, sameFloorIndices
		}
	}
	plan, ok := g.NearestRouteStart(origin, candidates)
	if !ok && len(candidates) < len(goals) {
		return g.NearestRouteStart(origin, goals)
	}
	if ok {
		plan.Candidate = indices[plan.Candidate]
	}
	return plan, ok
}

// nearpos uses only recorded checkpoints on the player's current floor.
// A path involving any map transition is not an ordinary local approach.
func nearestTrialCheckpoint(g *data.Game, origin data.RoutePoint, goals []data.RoutePoint) (data.RouteStartPlan, bool) {
	var candidates []data.RoutePoint
	var indices []int
	for i, goal := range goals {
		if goal.Floor == origin.Floor {
			candidates = append(candidates, goal)
			indices = append(indices, i)
		}
	}
	plan, ok := g.NearestRouteStartOnFloors(origin, candidates, func(floor int) bool { return floor == origin.Floor })
	if !ok || plan.Transitions != 0 {
		return data.RouteStartPlan{}, false
	}
	plan.Candidate = indices[plan.Candidate]
	return plan, true
}

func lumberMountainFloor(floor int) bool { return floor >= 20501 && floor <= 20508 }

func lumberRouteStart(g *data.Game, origin, goal data.RoutePoint) (data.RouteStartPlan, bool) {
	// The mountain's maze connects to a large outdoor map. Exclude the outdoor
	// branches between maze floors to keep the search inside its legal paths.
	inside := lumberMountainFloor(origin.Floor) && lumberMountainFloor(goal.Floor)
	corridor := func(floor int) bool {
		return lumberMountainFloor(floor) || (!inside && (floor == 200 || floor == 3000 || floor == 3300))
	}
	goals := []data.RoutePoint{goal}
	if corridor(origin.Floor) {
		return g.NearestRouteStartOnFloors(origin, goals, corridor)
	}
	return g.NearestRouteStart(origin, goals)
}

// banditNeighbors are the eight places from which the native NPC can be faced.
// The planner excludes walls, warps and other occupied tiles.
func banditNeighbors(floor, x, y int) []data.RoutePoint {
	var goals []data.RoutePoint
	for dx := -1; dx <= 1; dx++ {
		for dy := -1; dy <= 1; dy++ {
			if dx != 0 || dy != 0 {
				goals = append(goals, data.RoutePoint{Floor: floor, X: x + dx, Y: y + dy})
			}
		}
	}
	return goals
}

// QuestRoute snapshots the authenticated entity and refuses stale results.
func (w *World) QuestRoute(id int, client Client, request int, quest string) {
	w.QuestRouteRequest(id, client, request, quest, nil)
}

// QuestRouteRequest accepts either a named route or one exact coordinate.
func (w *World) QuestRouteRequest(id int, client Client, request int, quest string, goal *proto.RoutePoint) {
	result := &proto.QuestRouteResult{Request: request}
	if (quest == "") == (goal == nil) {
		result.Message = "请指定任务或坐标"
		client.Send(result)
		return
	}
	var goals []data.RoutePoint
	traffic := false
	lumber := false
	nearpos := false
	switch quest {
	case "":
		point := data.RoutePoint{Floor: goal.Floor, X: goal.X, Y: goal.Y}
		if !w.game.RouteGoalSafe(point) {
			result.Message = "目标坐标不可用"
			client.Send(result)
			return
		}
		goals = []data.RoutePoint{point}
	case "friendship":
		goals = []data.RoutePoint{{Floor: 1006, X: 15, Y: 22}}
	case "friendship-yayoi":
		goals = []data.RoutePoint{{Floor: 2006, X: 20, Y: 16}}
	case "adult":
		goals = []data.RoutePoint{{Floor: 10202, X: 30, Y: 13}, {Floor: 10204, X: 14, Y: 7}}
	case "yam":
		goals = []data.RoutePoint{{Floor: 1400, X: 70, Y: 90}}
	case "herb":
		goals = []data.RoutePoint{{Floor: 3110, X: 15, Y: 15}}
	case "samgir-marinas":
		traffic = true
		goals = []data.RoutePoint{{Floor: 1000, X: 92, Y: 99}, {Floor: 100, X: 637, Y: 493}, {Floor: 2000, X: 107, Y: 80}}
	case "samgir-manor":
		traffic = true
		goals = []data.RoutePoint{{Floor: 1000, X: 93, Y: 101}, {Floor: 100, X: 637, Y: 492}, {Floor: 1040, X: 24, Y: 41}}
	case "marinas-manor":
		traffic = true
		goals = []data.RoutePoint{{Floor: 2000, X: 61, Y: 58}, {Floor: 100, X: 79, Y: 614}, {Floor: 2030, X: 63, Y: 64}}
	case "kakara-manor":
		traffic = true
		goals = []data.RoutePoint{{Floor: 4000, X: 67, Y: 57}, {Floor: 200, X: 304, Y: 600}, {Floor: 4030, X: 61, Y: 34}}
	case "hotel-katan":
		traffic = true
		goals = []data.RoutePoint{{Floor: 1300, X: 27, Y: 23}, {Floor: 100, X: 621, Y: 192}, {Floor: 1400, X: 71, Y: 115}}
	case "scenic":
		goals = []data.RoutePoint{{Floor: 1000, X: 90, Y: 99}}
	case "cucumber-juice":
		goals = []data.RoutePoint{{Floor: 2009, X: 25, Y: 37}}
	case "marinus-sashimi", "marinus-roe":
		goals = []data.RoutePoint{{Floor: 2009, X: 25, Y: 17}}
	case "marinus-kitchen-15", "marinus-kitchen-17", "marinus-kitchen-23", "marinus-kitchen-26",
		"marinus-kitchen-29", "marinus-kitchen-34", "marinus-kitchen-37":
		y, _ := strconv.Atoi(strings.TrimPrefix(quest, "marinus-kitchen-"))
		goals = []data.RoutePoint{{Floor: 2009, X: 25, Y: y}}
	case "geya-shell":
		goals = []data.RoutePoint{{Floor: 20401, X: 11, Y: 13}}
	case "geya-merchant":
		goals = []data.RoutePoint{{Floor: 4000, X: 70, Y: 97}}
	case "geya-letter":
		goals = []data.RoutePoint{{Floor: 20401, X: 13, Y: 11}}
	case "geya-flower":
		goals = []data.RoutePoint{{Floor: 20404, X: 43, Y: 14}}
	case "geya-urimi":
		goals = []data.RoutePoint{{Floor: 20406, X: 35, Y: 33}}
	case "lumber-bal":
		goals, lumber = []data.RoutePoint{{Floor: 3300, X: 59, Y: 75}}, true
	case "lumber-haen":
		goals, lumber = []data.RoutePoint{{Floor: 20508, X: 11, Y: 11}}, true
	case "lumber-water":
		goals, lumber = []data.RoutePoint{{Floor: 20507, X: 31, Y: 29}}, true
	case "lumber-saisan":
		goals, lumber = []data.RoutePoint{{Floor: 3000, X: 113, Y: 69}}, true
	case "lumber-field":
		goals, lumber = []data.RoutePoint{{Floor: 200, X: 543, Y: 398}}, true
	case "fishing-rod":
		goals = []data.RoutePoint{{Floor: 200, X: 390, Y: 273}}
	case "fishing-line":
		goals = []data.RoutePoint{{Floor: 31501, X: 11, Y: 99}}
	case "fishing-craft":
		goals = []data.RoutePoint{{Floor: 2000, X: 77, Y: 110}, {Floor: 4000, X: 77, Y: 94}}
	case "fishing-elder-marinas":
		goals = []data.RoutePoint{{Floor: 2000, X: 41, Y: 63}}
	case "fishing-elder-karu":
		goals = []data.RoutePoint{{Floor: 4000, X: 35, Y: 62}}
	case "jaja-tamtam":
		goals = []data.RoutePoint{{Floor: 3000, X: 89, Y: 94}, {Floor: 200, X: 587, Y: 316}, {Floor: 3100, X: 84, Y: 79}, {Floor: 3100, X: 77, Y: 77}}
	case "samgir-love-tree":
		goals = []data.RoutePoint{{Floor: 1000, X: 86, Y: 100}, {Floor: 100, X: 637, Y: 491}, {Floor: 100, X: 411, Y: 537}}
	case "samgir-white-wolf":
		goals = []data.RoutePoint{{Floor: 1000, X: 87, Y: 99}, {Floor: 100, X: 637, Y: 492}, {Floor: 8216, X: 2, Y: 22}, {Floor: 8216, X: 27, Y: 23}}
	case "wind-manor":
		goals = []data.RoutePoint{{Floor: 7407, X: 27, Y: 6}, {Floor: 7400, X: 102, Y: 77}, {Floor: 704, X: 103, Y: 104}, {Floor: 9030, X: 84, Y: 18}}
	case "sig-eden":
		goals = []data.RoutePoint{{Floor: 60044, X: 3, Y: 6}, {Floor: 60043, X: 35, Y: 34}, {Floor: 60042, X: 32, Y: 49}, {Floor: 60041, X: 48, Y: 34}, {Floor: 60040, X: 19, Y: 10}, {Floor: 7000, X: 21, Y: 63}, {Floor: 7000, X: 21, Y: 65}}
	case "bandit-sadon":
		goals = banditNeighbors(1112, 16, 15)
	case "bandit-first":
		goals = banditNeighbors(10701, 23, 51)
	case "bandit-third":
		goals = banditNeighbors(10703, 6, 63)
	case "bandit-fifth":
		goals = banditNeighbors(10705, 44, 41)
	default:
		goals = generatedTravelGoals[quest]
		if len(goals) == 0 {
			if checkpoints, ok := generatedTrialCheckpoints[quest]; ok {
				goals, nearpos = checkpoints, true
			}
		}
		if len(goals) == 0 {
			if goal, ok := generatedTrialGoals[quest]; ok {
				goals = []data.RoutePoint{goal}
			}
		}
		if len(goals) == 0 {
			result.Message = "未知任务"
			client.Send(result)
			return
		}
	}
	select {
	case routeSlots <- struct{}{}:
		defer func() { <-routeSlots }()
	default:
		result.Message = "路线规划繁忙，请稍后重试"
		client.Send(result)
		return
	}
	var origin data.RoutePoint
	var entitySnapshot *entity
	w.Do(func() {
		e := w.players[id]
		if e != nil && e.client == client && e.fight == nil && e.watch == nil && !e.isFollower() {
			entitySnapshot = e
			origin = data.RoutePoint{Floor: e.floor, X: e.x, Y: e.y}
		}
	})
	if entitySnapshot == nil {
		result.Message = "角色状态已变化"
		client.Send(result)
		return
	}
	var plan data.RouteStartPlan
	var ok bool
	if nearpos {
		plan, ok = nearestTrialCheckpoint(w.game, origin, goals)
	} else if lumber {
		plan, ok = lumberRouteStart(w.game, origin, goals[0])
	} else {
		plan, ok = nearestQuestRouteStart(w.game, origin, goals, traffic)
	}
	if ok {
		result.Segments, ok = routeSegments(w.game, plan.Points)
	}
	w.Do(func() {
		e := w.players[id]
		if e != entitySnapshot || e.client != client || e.floor != origin.Floor || e.x != origin.X || e.y != origin.Y || e.fight != nil || e.watch != nil || e.isFollower() {
			result.Message = "角色位置或状态已变化"
			return
		}
		if !ok {
			result.Message = "未找到可用路线"
			return
		}
		result.OK = true
		result.Origin = routePoint(origin)
		result.Candidate = plan.Candidate
	})
	client.Send(result)
}
