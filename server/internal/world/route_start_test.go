package world

import (
	"fmt"
	"sa/server/internal/data"
	"sa/server/internal/proto"
	"testing"
)

func TestRouteSegmentsPreserveSameFloorWarpBoundary(t *testing.T) {
	g := &data.Game{Warps: map[int]map[[2]int]data.Warp{1: {{1, 0}: {ToFloor: 1, ToX: 4, ToY: 0}}}}
	points := []data.RoutePoint{{1, 0, 0}, {1, 1, 0}, {1, 4, 0}, {1, 5, 0}}
	segments, ok := routeSegments(g, points)
	if !ok || len(segments) != 2 || segments[0].Kind != "warp" || segments[0].Enter.X != 1 || segments[0].To.X != 4 || segments[1].Kind != "walk" || segments[1].To.X != 5 {
		t.Fatalf("same-floor warp boundary lost: %+v, %v", segments, ok)
	}
}

func TestRouteSegmentsRejectBadWarpLanding(t *testing.T) {
	g := &data.Game{Warps: map[int]map[[2]int]data.Warp{1: {{1, 0}: {ToFloor: 1, ToX: 4, ToY: 0}}}}
	_, ok := routeSegments(g, []data.RoutePoint{{1, 0, 0}, {1, 1, 0}, {1, 3, 0}})
	if ok {
		t.Fatal("accepted mismatched landing")
	}
}

func TestQuestRouteUsesLivePositionAndClient(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routeuser", 1006, 15, 22)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 42, "friendship")
	got, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !got.OK || got.Request != 42 || got.Origin != (proto.RoutePoint{Floor: 1006, X: 15, Y: 22}) || len(got.Segments) != 0 {
		t.Fatalf("zero-step route: %+v", got)
	}
	stranger := &fakeClient{}
	w.QuestRoute(int(c.ID), stranger, 43, "friendship")
	rejected, ok := find[*proto.QuestRouteResult](stranger.take())
	if !ok || rejected.OK {
		t.Fatalf("unauthorized client got route: %+v", rejected)
	}
}

func TestQuestRouteTrialUsesCompiledStartAndChecksClient(t *testing.T) {
	const key = "trial-test-compiled-start"
	generatedTrialGoals[key] = data.RoutePoint{Floor: 2009, X: 25, Y: 37}
	t.Cleanup(func() { delete(generatedTrialGoals, key) })
	w, db, _ := setup(t)
	c := newChar(t, db, "routetrial", 2009, 25, 36)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 70, key)
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || result.Request != 70 || result.Origin != (proto.RoutePoint{Floor: 2009, X: 25, Y: 36}) || len(result.Segments) != 1 || result.Segments[0].To != (proto.RoutePoint{Floor: 2009, X: 25, Y: 37}) {
		t.Fatalf("expected route to compiled trial start: %+v", result)
	}
	stranger := &fakeClient{}
	w.QuestRoute(int(c.ID), stranger, 71, key)
	rejected, ok := find[*proto.QuestRouteResult](stranger.take())
	if !ok || rejected.OK {
		t.Fatalf("unauthorized client got trial route: %+v", rejected)
	}
}

func TestQuestRouteRejectsUnknownTrialKey(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routeunknowntrial", 2009, 25, 36)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 72, "trial-unknown-2009-25-37")
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || result.OK || result.Request != 72 || result.Message != "未知任务" {
		t.Fatalf("expected unknown trial rejection: %+v", result)
	}
}

func TestQuestRouteRecognizesGeneratedTrial(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routegeneratedtrial", 2000, 61, 58)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 73, "trial-aa34d5e09cab427d3ff6f862")
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || result.Request != 73 || result.Origin != (proto.RoutePoint{Floor: 2000, X: 61, Y: 58}) || len(result.Segments) != 0 {
		t.Fatalf("expected arrival at generated trial start: %+v", result)
	}
}

func TestQuestRouteReportsUnreachableStart(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routeblocked", 3006, 21, 16)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 44, "adult")
	got, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || got.OK || got.Request != 44 || got.Message == "" {
		t.Fatalf("expected no route: %+v", got)
	}
}

func TestQuestRouteYamyamUsesDeclaredEntrance(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routeyam", 1400, 70, 92)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 45, "yam")
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || result.Origin != (proto.RoutePoint{Floor: 1400, X: 70, Y: 92}) || len(result.Segments) == 0 {
		t.Fatalf("expected a route to Yamyam: %+v", result)
	}
	if got := result.Segments[len(result.Segments)-1].To; got != (proto.RoutePoint{Floor: 1400, X: 70, Y: 90}) {
		t.Fatalf("wrong Yamyam entrance: %+v", got)
	}
}

func TestQuestRouteHerbUsesDeclaredEntrance(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routeherb", 3110, 15, 15)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 46, "herb")
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || result.Origin != (proto.RoutePoint{Floor: 3110, X: 15, Y: 15}) || len(result.Segments) != 0 {
		t.Fatalf("expected arrival at the herb quest entrance: %+v", result)
	}
}

func TestQuestRouteScenicUsesVerifiedStart(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routescenic", 1000, 90, 99)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 47, "scenic")
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || result.Request != 47 || result.Origin != (proto.RoutePoint{Floor: 1000, X: 90, Y: 99}) || len(result.Segments) != 0 {
		t.Fatalf("expected arrival at the verified scenic route start: %+v", result)
	}
}

func TestQuestRouteCucumberJuiceUsesTheAdjacentShopEntrance(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routejuice", 2009, 25, 36)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 47, "cucumber-juice")
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || len(result.Segments) != 1 || result.Segments[0].To != (proto.RoutePoint{Floor: 2009, X: 25, Y: 37}) {
		t.Fatalf("expected one step to the shop entrance: %+v", result)
	}
}

func TestQuestRouteMarinusCookingUsesTheFishShopEntrance(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routeseafood", 2009, 25, 18)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	for _, recipe := range []string{"marinus-sashimi", "marinus-roe"} {
		w.QuestRoute(int(c.ID), cl, 49, recipe)
		result, ok := find[*proto.QuestRouteResult](cl.take())
		if !ok || !result.OK || len(result.Segments) != 1 ||
			result.Segments[0].To != (proto.RoutePoint{Floor: 2009, X: 25, Y: 17}) {
			t.Fatalf("%s: expected one step to the fish shop entrance: %+v", recipe, result)
		}
	}
}

func TestQuestRouteMarinusKitchenUsesFixedMarketCounters(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "kitchenroute", 2009, 25, 27)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	for key, y := range map[string]int{"marinus-kitchen-15": 15, "marinus-kitchen-17": 17,
		"marinus-kitchen-23": 23, "marinus-kitchen-26": 26, "marinus-kitchen-29": 29,
		"marinus-kitchen-34": 34, "marinus-kitchen-37": 37} {
		w.QuestRoute(int(c.ID), cl, 51, key)
		result, ok := find[*proto.QuestRouteResult](cl.take())
		if !ok || !result.OK || len(result.Segments) == 0 ||
			result.Segments[len(result.Segments)-1].To != (proto.RoutePoint{Floor: 2009, X: 25, Y: y}) {
			t.Fatalf("%s: expected a route to the fixed counter: %+v", key, result)
		}
	}
	w.QuestRoute(int(c.ID), cl, 52, "marinus-kitchen-28")
	if result, ok := find[*proto.QuestRouteResult](cl.take()); !ok || result.OK || result.Message != "未知任务" {
		t.Fatalf("an unlisted counter must not be routable: %+v", result)
	}
}

func TestQuestRouteGeyaShellUsesBothNativeNpcEntrances(t *testing.T) {
	w, db, _ := setup(t)
	for _, leg := range []struct {
		key  string
		from proto.RoutePoint
		to   proto.RoutePoint
	}{
		{"geya-merchant", proto.RoutePoint{Floor: 20401, X: 11, Y: 13}, proto.RoutePoint{Floor: 4000, X: 70, Y: 97}},
		{"geya-shell", proto.RoutePoint{Floor: 4000, X: 70, Y: 97}, proto.RoutePoint{Floor: 20401, X: 11, Y: 13}},
	} {
		c := newChar(t, db, leg.key, leg.from.Floor, leg.from.X, leg.from.Y)
		cl := &fakeClient{}
		w.Enter(c, cl)
		cl.take()
		w.QuestRoute(int(c.ID), cl, 48, leg.key)
		result, ok := find[*proto.QuestRouteResult](cl.take())
		if !ok || !result.OK || result.Origin != leg.from || len(result.Segments) < 300 || result.Segments[len(result.Segments)-1].To != leg.to {
			t.Fatalf("%s did not reach its NPC: %+v", leg.key, result)
		}
	}
}

func TestQuestRouteLumberUsesNativeEntrances(t *testing.T) {
	w, db, _ := setup(t)
	bal := proto.RoutePoint{Floor: 3300, X: 59, Y: 75}
	haen := proto.RoutePoint{Floor: 20508, X: 11, Y: 11}
	water := proto.RoutePoint{Floor: 20507, X: 31, Y: 29}
	saisan := proto.RoutePoint{Floor: 3000, X: 113, Y: 69}
	field := proto.RoutePoint{Floor: 200, X: 543, Y: 398}
	for i, leg := range []struct {
		key      string
		from, to proto.RoutePoint
	}{
		{"lumber-haen", bal, haen},
		{"lumber-water", haen, water},
		{"lumber-haen", water, haen},
		{"lumber-bal", haen, bal},
		{"lumber-saisan", bal, saisan},
		{"lumber-field", saisan, field},
		{"lumber-saisan", field, saisan},
	} {
		c := newChar(t, db, fmt.Sprintf("lumber-%d", i), leg.from.Floor, leg.from.X, leg.from.Y)
		cl := &fakeClient{}
		w.Enter(c, cl)
		cl.take()
		w.QuestRoute(int(c.ID), cl, i+1, leg.key)
		got, ok := find[*proto.QuestRouteResult](cl.take())
		if !ok || !got.OK || got.Origin != leg.from || len(got.Segments) == 0 || got.Segments[len(got.Segments)-1].To != leg.to {
			t.Fatalf("leg %d (%s) did not reach its native entrance: origin=%v, response=%+v", i, leg.key, leg.from, got)
		}
	}
}

func TestQuestRouteHotelKatanUsesVerifiedEntrance(t *testing.T) {
	for _, tc := range []struct{ x, y int }{{27, 23}, {27, 24}} {
		t.Run(fmt.Sprintf("%d_%d", tc.x, tc.y), func(t *testing.T) {
			w, db, _ := setup(t)
			c := newChar(t, db, "routehotel", 1300, tc.x, tc.y)
			cl := &fakeClient{}
			w.Enter(c, cl)
			cl.take()
			w.QuestRoute(int(c.ID), cl, 48, "hotel-katan")
			result, ok := find[*proto.QuestRouteResult](cl.take())
			if !ok || !result.OK || result.Origin != (proto.RoutePoint{Floor: 1300, X: tc.x, Y: tc.y}) {
				t.Fatalf("expected valid route to hotel entrance: %+v", result)
			}
			if tc.y == 23 && len(result.Segments) != 0 {
				t.Fatalf("expected zero-step route: %+v", result)
			}
			if tc.y == 24 && (len(result.Segments) == 0 || result.Segments[len(result.Segments)-1].To != (proto.RoutePoint{Floor: 1300, X: 27, Y: 23})) {
				t.Fatalf("wrong entrance: %+v", result)
			}
		})
	}
}

func TestQuestRouteHotelKatanCanConfirmDestination(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routehotelend", 1400, 74, 102)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 49, "hotel-katan")
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || result.Origin != (proto.RoutePoint{Floor: 1400, X: 74, Y: 102}) {
		t.Fatalf("expected server-confirmed destination: %+v", result)
	}
}

func TestManorRoutesFindEntranceAndConfirmDestination(t *testing.T) {
	for _, tc := range []struct {
		id                   string
		start, adjacent, end proto.RoutePoint
	}{
		{"samgir-manor", proto.RoutePoint{Floor: 1000, X: 93, Y: 101}, proto.RoutePoint{Floor: 1000, X: 92, Y: 100}, proto.RoutePoint{Floor: 1040, X: 28, Y: 41}},
		{"kakara-manor", proto.RoutePoint{Floor: 4000, X: 67, Y: 57}, proto.RoutePoint{Floor: 4000, X: 67, Y: 58}, proto.RoutePoint{Floor: 4030, X: 49, Y: 34}},
	} {
		for _, from := range []proto.RoutePoint{tc.start, tc.adjacent, tc.end} {
			t.Run(fmt.Sprintf("%s_%d_%d_%d", tc.id, from.Floor, from.X, from.Y), func(t *testing.T) {
				w, db, _ := setup(t)
				c := newChar(t, db, "routemanor", from.Floor, from.X, from.Y)
				cl := &fakeClient{}
				w.Enter(c, cl)
				cl.take()
				w.QuestRoute(int(c.ID), cl, 50, tc.id)
				result, ok := find[*proto.QuestRouteResult](cl.take())
				if !ok || !result.OK || result.Origin != from {
					t.Fatalf("expected route and server-confirmed origin: %+v", result)
				}
				if from == tc.start && len(result.Segments) != 0 {
					t.Fatalf("expected zero-step entrance: %+v", result)
				}
				if from == tc.adjacent && (len(result.Segments) == 0 || result.Segments[len(result.Segments)-1].To != tc.start) {
					t.Fatalf("wrong entrance: %+v", result)
				}
			})
		}
	}
}

func TestTrafficRouteEntrancesFollowServerWarpLandings(t *testing.T) {
	for _, tc := range []struct {
		id      string
		starts  []data.RoutePoint
		entries []data.RoutePoint
	}{
		{"hotel-katan", []data.RoutePoint{{1300, 27, 23}, {100, 621, 192}, {1400, 71, 115}}, []data.RoutePoint{{1300, 23, 61}, {100, 259, 170}}},
		{"samgir-manor", []data.RoutePoint{{1000, 93, 101}, {100, 637, 492}, {1040, 24, 41}}, []data.RoutePoint{{1000, 49, 117}, {100, 607, 561}}},
		{"marinas-manor", []data.RoutePoint{{2000, 61, 58}, {100, 79, 614}, {2030, 63, 64}}, []data.RoutePoint{{2000, 74, 33}, {100, 71, 587}}},
		{"kakara-manor", []data.RoutePoint{{4000, 67, 57}, {200, 304, 600}, {4030, 61, 34}}, []data.RoutePoint{{4000, 104, 56}, {200, 274, 532}}},
		{"samgir-marinas", []data.RoutePoint{{1000, 92, 99}, {100, 637, 493}, {2000, 107, 80}}, []data.RoutePoint{{1000, 49, 118}, {100, 113, 661}}},
	} {
		t.Run(tc.id, func(t *testing.T) {
			w, db, g := setup(t)
			for i, entry := range tc.entries {
				warp, ok := g.WarpAt(entry.Floor, entry.X, entry.Y)
				if !ok || (data.RoutePoint{warp.ToFloor, warp.ToX, warp.ToY}) != tc.starts[i+1] {
					t.Fatalf("landing %d: %+v %v", i, warp, ok)
				}
			}
			for i, start := range tc.starts {
				if _, ok := g.WarpAt(start.Floor, start.X, start.Y); ok {
					t.Fatalf("candidate %d is a warp entry", i)
				}
				c := newChar(t, db, fmt.Sprintf("traffic%d", i), start.Floor, start.X, start.Y)
				cl := &fakeClient{}
				w.Enter(c, cl)
				cl.take()
				w.QuestRoute(int(c.ID), cl, 100+i, tc.id)
				got, ok := find[*proto.QuestRouteResult](cl.take())
				if !ok || !got.OK || got.Candidate != i || len(got.Segments) != 0 {
					t.Fatalf("candidate %d: %+v", i, got)
				}
			}
		})
	}
}

func TestTrafficRouteFromAdjacentPointUsesSameFloorCandidate(t *testing.T) {
	for _, tc := range []struct {
		id         string
		from, goal data.RoutePoint
		candidate  int
	}{
		{"hotel-katan", data.RoutePoint{100, 620, 192}, data.RoutePoint{100, 621, 192}, 1},
		{"marinas-manor", data.RoutePoint{2000, 61, 57}, data.RoutePoint{2000, 61, 58}, 0},
		{"marinas-manor", data.RoutePoint{100, 80, 613}, data.RoutePoint{100, 79, 614}, 1},
		{"marinas-manor", data.RoutePoint{2030, 62, 64}, data.RoutePoint{2030, 63, 64}, 2},
		{"samgir-manor", data.RoutePoint{100, 637, 491}, data.RoutePoint{100, 637, 492}, 1},
		{"kakara-manor", data.RoutePoint{4030, 60, 34}, data.RoutePoint{4030, 61, 34}, 2},
	} {
		t.Run(tc.id, func(t *testing.T) {
			w, db, _ := setup(t)
			c := newChar(t, db, "trafficnear", tc.from.Floor, tc.from.X, tc.from.Y)
			cl := &fakeClient{}
			w.Enter(c, cl)
			cl.take()
			w.QuestRoute(int(c.ID), cl, 111, tc.id)
			got, ok := find[*proto.QuestRouteResult](cl.take())
			if !ok || !got.OK || got.Candidate != tc.candidate || len(got.Segments) != 1 || got.Segments[0].Kind != "walk" || got.Segments[0].To != routePoint(tc.goal) {
				t.Fatalf("wrong nearby candidate: %+v", got)
			}
		})
	}
}

func TestTrafficRouteFallsBackWhenSameFloorCandidateIsIsolated(t *testing.T) {
	floor := func(id int, tiles ...uint16) *data.Floor {
		return &data.Floor{ID: id, W: len(tiles), H: 1, Tiles: tiles, Objs: make([]uint16, len(tiles))}
	}
	// The same-floor candidate x=4 is separated by an unwalkable tile.
	// The only way forward is a declared warp at x=1 to the next floor.
	g := &data.Game{
		Floors: map[int]*data.Floor{1: floor(1, 1, 1, 0, 1, 1), 2: floor(2, 1, 1)},
		Tiles:  data.TileSet{0: {Walkable: 1}, 1: {Walkable: 1}},
		Warps:  map[int]map[[2]int]data.Warp{1: {{1, 0}: {ToFloor: 2, ToX: 0, ToY: 0}}},
	}
	origin := data.RoutePoint{1, 0, 0}
	goals := []data.RoutePoint{{1, 4, 0}, {2, 1, 0}}
	plan, ok := nearestQuestRouteStart(g, origin, goals, true)
	if !ok || plan.Candidate != 1 || plan.Transitions != 1 {
		t.Fatalf("expected reachable later candidate through warp: %+v (%v)", plan, ok)
	}
	segments, ok := routeSegments(g, plan.Points)
	if !ok || len(segments) != 2 || segments[0].Kind != "warp" || segments[0].Enter != routePoint(data.RoutePoint{1, 1, 0}) || segments[0].To != routePoint(data.RoutePoint{2, 0, 0}) || segments[1].To != routePoint(goals[1]) {
		t.Fatalf("fallback must follow the declared warp: %+v (%v)", segments, ok)
	}
}

func TestQuestRouteFishingNativeEntrances(t *testing.T) {
	w, db, _ := setup(t)
	for i, tc := range []struct {
		name, key string
		from, to  proto.RoutePoint
		candidate int
		zero      bool
	}{
		{"lumber_to_rod", "fishing-rod", proto.RoutePoint{Floor: 3000, X: 113, Y: 69}, proto.RoutePoint{Floor: 200, X: 390, Y: 273}, 0, false},
		{"rod_entry", "fishing-rod", proto.RoutePoint{Floor: 200, X: 390, Y: 273}, proto.RoutePoint{Floor: 200, X: 390, Y: 273}, 0, true},
		{"rod_alternate", "fishing-rod", proto.RoutePoint{Floor: 200, X: 391, Y: 273}, proto.RoutePoint{Floor: 200, X: 390, Y: 273}, 0, false},
		{"rod_to_line", "fishing-line", proto.RoutePoint{Floor: 200, X: 390, Y: 273}, proto.RoutePoint{Floor: 31501, X: 11, Y: 99}, 0, false},
		{"alternate_rod_to_line", "fishing-line", proto.RoutePoint{Floor: 200, X: 391, Y: 273}, proto.RoutePoint{Floor: 31501, X: 11, Y: 99}, 0, false},
		{"line_entry", "fishing-line", proto.RoutePoint{Floor: 31501, X: 11, Y: 99}, proto.RoutePoint{Floor: 31501, X: 11, Y: 99}, 0, true},
		{"line_alternate", "fishing-line", proto.RoutePoint{Floor: 31501, X: 10, Y: 100}, proto.RoutePoint{Floor: 31501, X: 11, Y: 99}, 0, false},
		{"line_to_nearest_craft", "fishing-craft", proto.RoutePoint{Floor: 31501, X: 11, Y: 99}, proto.RoutePoint{Floor: 4000, X: 77, Y: 94}, 1, false},
		{"alternate_line_to_nearest_craft", "fishing-craft", proto.RoutePoint{Floor: 31501, X: 10, Y: 100}, proto.RoutePoint{Floor: 4000, X: 77, Y: 94}, 1, false},
		{"marinas_craft_entry", "fishing-craft", proto.RoutePoint{Floor: 2000, X: 77, Y: 110}, proto.RoutePoint{Floor: 2000, X: 77, Y: 110}, 0, true},
		{"karu_craft_entry", "fishing-craft", proto.RoutePoint{Floor: 4000, X: 77, Y: 94}, proto.RoutePoint{Floor: 4000, X: 77, Y: 94}, 1, true},
		{"marinas_elder", "fishing-elder-marinas", proto.RoutePoint{Floor: 2000, X: 77, Y: 110}, proto.RoutePoint{Floor: 2000, X: 41, Y: 63}, 0, false},
		{"marinas_elder_entry", "fishing-elder-marinas", proto.RoutePoint{Floor: 2000, X: 41, Y: 63}, proto.RoutePoint{Floor: 2000, X: 41, Y: 63}, 0, true},
		{"karu_elder", "fishing-elder-karu", proto.RoutePoint{Floor: 4000, X: 77, Y: 94}, proto.RoutePoint{Floor: 4000, X: 35, Y: 62}, 0, false},
		{"karu_elder_entry", "fishing-elder-karu", proto.RoutePoint{Floor: 4000, X: 35, Y: 62}, proto.RoutePoint{Floor: 4000, X: 35, Y: 62}, 0, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := newChar(t, db, fmt.Sprintf("fish%d", i), tc.from.Floor, tc.from.X, tc.from.Y)
			cl := &fakeClient{}
			w.Enter(c, cl)
			cl.take()
			w.QuestRoute(int(c.ID), cl, i+1, tc.key)
			got, ok := find[*proto.QuestRouteResult](cl.take())
			if !ok || !got.OK || got.Origin != tc.from || got.Candidate != tc.candidate {
				t.Fatalf("route %s: %+v", tc.key, got)
			}
			if tc.zero {
				if len(got.Segments) != 0 {
					t.Fatalf("expected arrival without movement: %+v", got)
				}
				return
			}
			if len(got.Segments) == 0 || got.Segments[len(got.Segments)-1].To != tc.to {
				t.Fatalf("route %s did not reach %v: %+v", tc.key, tc.to, got)
			}
			var warps int
			for _, segment := range got.Segments {
				if segment.Kind == "warp" {
					warps++
				}
			}
			t.Logf("%s: %d moves, %d warps", tc.name, len(got.Segments), warps)
		})
	}
}

func TestQuestRouteBanditReachesNativeNpcNeighbors(t *testing.T) {
	w, db, _ := setup(t)
	for i, leg := range []struct {
		key       string
		from, npc proto.RoutePoint
	}{
		{"bandit-sadon", proto.RoutePoint{Floor: 1100, X: 82, Y: 111}, proto.RoutePoint{Floor: 1112, X: 16, Y: 15}},
		{"bandit-first", proto.RoutePoint{Floor: 1112, X: 15, Y: 15}, proto.RoutePoint{Floor: 10701, X: 23, Y: 51}},
		{"bandit-third", proto.RoutePoint{Floor: 10701, X: 23, Y: 50}, proto.RoutePoint{Floor: 10703, X: 6, Y: 63}},
		{"bandit-fifth", proto.RoutePoint{Floor: 10703, X: 6, Y: 62}, proto.RoutePoint{Floor: 10705, X: 44, Y: 41}},
		{"bandit-sadon", proto.RoutePoint{Floor: 10705, X: 44, Y: 40}, proto.RoutePoint{Floor: 1112, X: 16, Y: 15}},
	} {
		c := newChar(t, db, fmt.Sprintf("bandit-route-%d", i), leg.from.Floor, leg.from.X, leg.from.Y)
		cl := &fakeClient{}
		w.Enter(c, cl)
		cl.take()
		w.QuestRoute(int(c.ID), cl, i+1, leg.key)
		got, ok := find[*proto.QuestRouteResult](cl.take())
		if !ok || !got.OK {
			t.Fatalf("%s route failed: %+v", leg.key, got)
		}
		end := got.Origin
		if len(got.Segments) > 0 {
			end = got.Segments[len(got.Segments)-1].To
		}
		if end.Floor != leg.npc.Floor || max(abs(end.X-leg.npc.X), abs(end.Y-leg.npc.Y)) != 1 {
			t.Fatalf("%s ended away from NPC: %+v", leg.key, end)
		}
		candidates := banditNeighbors(leg.npc.Floor, leg.npc.X, leg.npc.Y)
		if got.Candidate < 0 || got.Candidate >= len(candidates) || routePoint(candidates[got.Candidate]) != end {
			t.Fatalf("%s candidate %d mismatches endpoint %+v", leg.key, got.Candidate, end)
		}
	}
}

func TestSTWRouteStartsUseNativeCheckpoints(t *testing.T) {
	for _, tc := range []struct {
		id          string
		start, want proto.RoutePoint
		candidate   int
	}{
		{"jaja-tamtam", proto.RoutePoint{Floor: 3000, X: 89, Y: 94}, proto.RoutePoint{Floor: 3000, X: 89, Y: 94}, 0},
		{"jaja-tamtam", proto.RoutePoint{Floor: 200, X: 587, Y: 316}, proto.RoutePoint{Floor: 200, X: 587, Y: 316}, 1},
		{"jaja-tamtam", proto.RoutePoint{Floor: 3100, X: 84, Y: 79}, proto.RoutePoint{Floor: 3100, X: 84, Y: 79}, 2},
		{"samgir-love-tree", proto.RoutePoint{Floor: 1000, X: 86, Y: 100}, proto.RoutePoint{Floor: 1000, X: 86, Y: 100}, 0},
		{"samgir-love-tree", proto.RoutePoint{Floor: 100, X: 637, Y: 491}, proto.RoutePoint{Floor: 100, X: 637, Y: 491}, 1},
		{"samgir-white-wolf", proto.RoutePoint{Floor: 1000, X: 87, Y: 99}, proto.RoutePoint{Floor: 1000, X: 87, Y: 99}, 0},
		{"samgir-white-wolf", proto.RoutePoint{Floor: 8216, X: 2, Y: 22}, proto.RoutePoint{Floor: 8216, X: 2, Y: 22}, 2},
		{"jaja-tamtam", proto.RoutePoint{Floor: 3100, X: 77, Y: 77}, proto.RoutePoint{Floor: 3100, X: 77, Y: 77}, 3},
		{"samgir-love-tree", proto.RoutePoint{Floor: 100, X: 411, Y: 537}, proto.RoutePoint{Floor: 100, X: 411, Y: 537}, 2},
		{"samgir-white-wolf", proto.RoutePoint{Floor: 8216, X: 27, Y: 23}, proto.RoutePoint{Floor: 8216, X: 27, Y: 23}, 3},
		{"sig-eden", proto.RoutePoint{Floor: 60044, X: 3, Y: 6}, proto.RoutePoint{Floor: 60044, X: 3, Y: 6}, 0},
		{"sig-eden", proto.RoutePoint{Floor: 60043, X: 35, Y: 34}, proto.RoutePoint{Floor: 60043, X: 35, Y: 34}, 1},
		{"sig-eden", proto.RoutePoint{Floor: 60042, X: 32, Y: 49}, proto.RoutePoint{Floor: 60042, X: 32, Y: 49}, 2},
		{"sig-eden", proto.RoutePoint{Floor: 60041, X: 48, Y: 34}, proto.RoutePoint{Floor: 60041, X: 48, Y: 34}, 3},
		{"sig-eden", proto.RoutePoint{Floor: 60040, X: 19, Y: 10}, proto.RoutePoint{Floor: 60040, X: 19, Y: 10}, 4},
		{"sig-eden", proto.RoutePoint{Floor: 7000, X: 21, Y: 63}, proto.RoutePoint{Floor: 7000, X: 21, Y: 63}, 5},
		{"sig-eden", proto.RoutePoint{Floor: 7000, X: 21, Y: 65}, proto.RoutePoint{Floor: 7000, X: 21, Y: 65}, 6},
		{"wind-manor", proto.RoutePoint{Floor: 7407, X: 27, Y: 6}, proto.RoutePoint{Floor: 7407, X: 27, Y: 6}, 0},
		{"wind-manor", proto.RoutePoint{Floor: 704, X: 103, Y: 104}, proto.RoutePoint{Floor: 704, X: 103, Y: 104}, 2},
		{"wind-manor", proto.RoutePoint{Floor: 9030, X: 84, Y: 18}, proto.RoutePoint{Floor: 9030, X: 84, Y: 18}, 3},
	} {
		t.Run(fmt.Sprintf("%s_%d_%d_%d", tc.id, tc.start.Floor, tc.start.X, tc.start.Y), func(t *testing.T) {
			w, db, _ := setup(t)
			c := newChar(t, db, "stwroute", tc.start.Floor, tc.start.X, tc.start.Y)
			cl := &fakeClient{}
			w.Enter(c, cl)
			cl.take()
			w.QuestRoute(int(c.ID), cl, 61, tc.id)
			result, ok := find[*proto.QuestRouteResult](cl.take())
			if !ok || !result.OK || result.Origin != tc.start || result.Candidate != tc.candidate || len(result.Segments) != 0 {
				t.Fatalf("expected zero-step native checkpoint %v candidate %d: %+v", tc.want, tc.candidate, result)
			}
		})
	}
}

func TestSTWJajaRouteChoosesCloserCrossFloorCheckpoint(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "stwcross", 3000, 73, 56)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 62, "jaja-tamtam")
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || result.Candidate != 1 || len(result.Segments) == 0 || result.Segments[len(result.Segments)-1].To != (proto.RoutePoint{Floor: 200, X: 587, Y: 316}) {
		t.Fatalf("expected closest native checkpoint across the warp: %+v", result)
	}
}

func TestSTWNativeRouteWarps(t *testing.T) {
	_, _, g := setup(t)
	for _, tc := range []struct {
		entry, landing data.RoutePoint
	}{
		{data.RoutePoint{60044, 0, 6}, data.RoutePoint{60043, 35, 34}},
		{data.RoutePoint{60043, 16, 3}, data.RoutePoint{60042, 32, 49}},
		{data.RoutePoint{60042, 0, 17}, data.RoutePoint{60041, 48, 34}},
		{data.RoutePoint{60041, 0, 29}, data.RoutePoint{60040, 19, 10}},
		{data.RoutePoint{60040, 16, 19}, data.RoutePoint{7000, 21, 63}},
		{data.RoutePoint{3000, 73, 57}, data.RoutePoint{200, 587, 316}},
		{data.RoutePoint{200, 480, 94}, data.RoutePoint{3100, 84, 79}},
		{data.RoutePoint{1000, 49, 116}, data.RoutePoint{100, 637, 491}},
		{data.RoutePoint{1000, 49, 117}, data.RoutePoint{100, 637, 492}},
		{data.RoutePoint{100, 653, 608}, data.RoutePoint{8216, 2, 22}},
		{data.RoutePoint{7407, 3, 13}, data.RoutePoint{7400, 102, 77}},
		{data.RoutePoint{7400, 97, 46}, data.RoutePoint{704, 103, 104}},
		{data.RoutePoint{704, 307, 273}, data.RoutePoint{9030, 84, 18}},
	} {
		warp, ok := g.WarpAt(tc.entry.Floor, tc.entry.X, tc.entry.Y)
		if !ok || warp.Free != "" || (data.RoutePoint{Floor: warp.ToFloor, X: warp.ToX, Y: warp.ToY}) != tc.landing {
			t.Errorf("entry %v: got %+v, want fixed landing %v", tc.entry, warp, tc.landing)
		}
	}
}

func TestGeneratedTravelCheckpoints(t *testing.T) {
	for id, points := range generatedTravelGoals {
		for index, point := range points {
			t.Run(fmt.Sprintf("%s_%d", id, index), func(t *testing.T) {
				w, db, _ := setup(t)
				c := newChar(t, db, "generatedroute", point.Floor, point.X, point.Y)
				cl := &fakeClient{}
				w.Enter(c, cl)
				cl.take()
				w.QuestRoute(int(c.ID), cl, 61, id)
				result, ok := find[*proto.QuestRouteResult](cl.take())
				if !ok || !result.OK || result.Candidate != index || len(result.Segments) != 0 {
					t.Fatalf("expected checkpoint %v candidate %d: %+v", point, index, result)
				}
			})
		}
	}
}

func TestQuestRouteNearposOnlySelectsCurrentFloor(t *testing.T) {
	const key = "trial-test-nearpos-checkpoints"
	generatedTrialCheckpoints[key] = []data.RoutePoint{{Floor: 1400, X: 70, Y: 92}, {Floor: 2009, X: 25, Y: 37}}
	t.Cleanup(func() { delete(generatedTrialCheckpoints, key) })
	w, db, _ := setup(t)
	c := newChar(t, db, "routenearpos", 2009, 25, 36)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 75, key)
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !result.OK || result.Candidate != 1 || len(result.Segments) != 1 || result.Segments[0].To != (proto.RoutePoint{Floor: 2009, X: 25, Y: 37}) {
		t.Fatalf("expected same-floor checkpoint at original index 1: %+v", result)
	}
}

func TestQuestRouteNearposRejectsOtherFloors(t *testing.T) {
	const key = "trial-test-nearpos-wrong-floor"
	generatedTrialCheckpoints[key] = []data.RoutePoint{{Floor: 1400, X: 70, Y: 92}}
	t.Cleanup(func() { delete(generatedTrialCheckpoints, key) })
	w, db, _ := setup(t)
	c := newChar(t, db, "routewrongfloor", 2009, 25, 36)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	w.QuestRoute(int(c.ID), cl, 76, key)
	result, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || result.OK || result.Message != "未找到可用路线" {
		t.Fatalf("expected no same-floor checkpoint: %+v", result)
	}
}

func TestCoordinateRouteUsesLiveOriginAndExactGoal(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routecoordinates", 2006, 20, 20)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	router, ok := any(w).(interface {
		QuestRouteRequest(int, Client, int, string, *proto.RoutePoint)
	})
	if !ok {
		t.Fatal("coordinate route requests are not supported")
	}
	goal := &proto.RoutePoint{Floor: 2000, X: 56, Y: 48}
	router.QuestRouteRequest(int(c.ID), cl, 81, "", goal)
	got, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !got.OK || got.Request != 81 || got.Origin != (proto.RoutePoint{Floor: 2006, X: 20, Y: 20}) || len(got.Segments) == 0 || got.Segments[len(got.Segments)-1].To != *goal {
		t.Fatalf("expected exact cross-map route from authenticated position: %+v", got)
	}
	current := &proto.RoutePoint{Floor: 2006, X: 20, Y: 20}
	router.QuestRouteRequest(int(c.ID), cl, 86, "", current)
	zero, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || !zero.OK || zero.Origin != *current || len(zero.Segments) != 0 {
		t.Fatalf("expected zero-step route: %+v", zero)
	}
	stranger := &fakeClient{}
	router.QuestRouteRequest(int(c.ID), stranger, 82, "", goal)
	denied, ok := find[*proto.QuestRouteResult](stranger.take())
	if !ok || denied.OK {
		t.Fatalf("unauthorized route: %+v", denied)
	}
	w.Do(func() {
		e := w.players[int(c.ID)]
		if e.floor != 2006 || e.x != 20 || e.y != 20 {
			t.Errorf("planning moved player: %d %d %d", e.floor, e.x, e.y)
		}
	})
}

func TestCoordinateRouteRejectsInvalidAndAmbiguousGoals(t *testing.T) {
	w, db, _ := setup(t)
	c := newChar(t, db, "routeinvalidcoordinates", 2006, 20, 20)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	router, ok := any(w).(interface {
		QuestRouteRequest(int, Client, int, string, *proto.RoutePoint)
	})
	if !ok {
		t.Fatal("coordinate route requests are not supported")
	}
	for _, tc := range []struct {
		name, quest string
		goal        *proto.RoutePoint
	}{
		{"missing", "", nil},
		{"ambiguous", "friendship", &proto.RoutePoint{Floor: 2006, X: 20, Y: 20}},
		{"unknown floor", "", &proto.RoutePoint{Floor: -1, X: 0, Y: 0}},
		{"outside floor", "", &proto.RoutePoint{Floor: 2006, X: -1, Y: 0}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			router.QuestRouteRequest(int(c.ID), cl, 83, tc.quest, tc.goal)
			got, ok := find[*proto.QuestRouteResult](cl.take())
			if !ok || got.OK || got.Message == "" {
				t.Fatalf("accepted invalid request: %+v", got)
			}
		})
	}
}

func TestCoordinateRouteChecksSafetyAtCurrentPosition(t *testing.T) {
	w, db, g := setup(t)
	c := newChar(t, db, "routeunsafeorigin", 2006, 20, 20)
	cl := &fakeClient{}
	w.Enter(c, cl)
	cl.take()
	cloned := *g
	cloned.NPCs = map[int][]data.NPC{2006: {{Floor: 2006, X: 20, Y: 20, X1: 20, X2: 20, Y1: 20, Y2: 20}}}
	cloned.Warps = map[int]map[[2]int]data.Warp{}
	w.Do(func() { w.game = &cloned })
	point := &proto.RoutePoint{Floor: 2006, X: 20, Y: 20}
	w.QuestRouteRequest(int(c.ID), cl, 84, "", point)
	got, ok := find[*proto.QuestRouteResult](cl.take())
	if !ok || got.OK {
		t.Fatalf("accepted a fixed NPC tile at the current position: %+v", got)
	}
	conditional := *g
	conditional.NPCs = map[int][]data.NPC{}
	conditional.Warps = map[int]map[[2]int]data.Warp{2006: {{20, 20}: {ToFloor: 2000, ToX: 56, ToY: 48, Free: "conditional"}}}
	w.Do(func() { w.game = &conditional })
	w.QuestRouteRequest(int(c.ID), cl, 85, "", point)
	got, ok = find[*proto.QuestRouteResult](cl.take())
	if !ok || got.OK {
		t.Fatalf("accepted a conditional warp at the current position: %+v", got)
	}
}
