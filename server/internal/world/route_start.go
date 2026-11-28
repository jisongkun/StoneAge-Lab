package world

import (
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

// QuestRoute snapshots the authenticated entity and refuses stale results.
func (w *World) QuestRoute(id int, client Client, request int, quest string) {
	result := &proto.QuestRouteResult{Request: request}
	var goals []data.RoutePoint
	switch quest {
	case "friendship":
		goals = []data.RoutePoint{{Floor: 1006, X: 15, Y: 22}}
	case "adult":
		goals = []data.RoutePoint{{Floor: 10202, X: 30, Y: 13}, {Floor: 10204, X: 14, Y: 7}}
	case "yam":
		goals = []data.RoutePoint{{Floor: 1400, X: 70, Y: 90}}
	case "herb":
		goals = []data.RoutePoint{{Floor: 3110, X: 15, Y: 15}}
	case "samgir-manor":
		goals = []data.RoutePoint{{Floor: 1000, X: 93, Y: 101}}
	case "kakara-manor":
		goals = []data.RoutePoint{{Floor: 4000, X: 67, Y: 57}}
	case "hotel-katan":
		goals = []data.RoutePoint{{Floor: 1300, X: 27, Y: 23}}
	case "scenic":
		goals = []data.RoutePoint{{Floor: 1000, X: 90, Y: 99}}
	default:
		result.Message = "未知任务"
		client.Send(result)
		return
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
	plan, ok := w.game.NearestRouteStart(origin, goals)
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
