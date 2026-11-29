package data

import (
	"slices"
	"testing"
)

// Dots are walkable tiles; # is unpainted map space.
func routeTestFloor(id int, rows ...string) *Floor {
	f := &Floor{ID: id, W: len(rows[0]), H: len(rows)}
	for _, row := range rows {
		for _, tile := range row {
			if tile == '.' {
				f.Tiles = append(f.Tiles, 1)
			} else {
				f.Tiles = append(f.Tiles, 0)
			}
		}
	}
	f.Objs = make([]uint16, len(f.Tiles))
	return f
}

func routeTestGame(floors ...*Floor) *Game {
	g := &Game{Floors: map[int]*Floor{}, Tiles: TileSet{0: {Walkable: 1}, 1: {Walkable: 1}}, Warps: map[int]map[[2]int]Warp{}, NPCs: map[int][]NPC{}}
	for _, f := range floors {
		g.Floors[f.ID] = f
	}
	return g
}

func TestNearestRouteStartSkipsEnclosedCandidate(t *testing.T) {
	g := routeTestGame(routeTestFloor(1, ".....", ".####", ".####"))
	g.NPCs[1] = []NPC{{Floor: 1, X: 0, Y: 1, Y1: 1, Y2: 1}}
	plan, ok := g.NearestRouteStart(RoutePoint{1, 0, 0}, []RoutePoint{{1, 0, 2}, {1, 4, 0}})
	want := []RoutePoint{{1, 0, 0}, {1, 1, 0}, {1, 2, 0}, {1, 3, 0}, {1, 4, 0}}
	if !ok || plan.Candidate != 1 || plan.Steps != 4 || plan.Transitions != 0 || !slices.Equal(plan.Points, want) {
		t.Fatalf("expected the reachable corridor, got %+v (%v)", plan, ok)
	}
}

func TestNearestRouteStartNPCPlacementInCorridor(t *testing.T) {
	// From x=3, the entrance at x=5 takes two steps through x=4;
	// the other entrance at x=0 takes three.
	for _, tt := range []struct {
		name     string
		x1, x2   int
		y1, y2   int
		function string
		arg      string
		want     int
	}{
		{"fixed villager", 4, 4, 0, 0, "TownPeople", "", 1},
		{"random horizontal villager", 3, 5, 0, 0, "TownPeople", "", 0},
		{"random vertical villager", 4, 4, -1, 1, "TownPeople", "", 0},
		{"bus", 4, 4, 0, 0, "Bus", "", 0},
		{"airplane", 4, 4, 0, 0, "Airplane", "", 0},
		{"scheduled villager", 4, 4, 0, 0, "TimeMan", "time:夜|change_no:CLS", 0},
		{"quest NPC that moves", 4, 4, 0, 0, "ExChangeMan", "EventNo:2|NpcWarp:1.3.0,1.4.0|EventEnd", 0},
		{"stationary quest NPC", 4, 4, 0, 0, "ExChangeMan", "EventNo:2|EventEnd", 1},
		{"enemy disappears", 4, 4, 0, 0, "NPCEnemy", "dieact:0", 0},
		{"enemy stays after victory", 4, 4, 0, 0, "NPCEnemy", "dieact:1", 1},
	} {
		t.Run(tt.name, func(t *testing.T) {
			g := routeTestGame(routeTestFloor(1, "......"))
			g.NPCs[1] = []NPC{{Floor: 1, X: 4, X1: tt.x1, X2: tt.x2, Y1: tt.y1, Y2: tt.y2, Function: tt.function, Arg: tt.arg}}
			plan, ok := g.NearestRouteStart(RoutePoint{1, 3, 0}, []RoutePoint{{1, 5, 0}, {1, 0, 0}})
			wantPoints := [][]RoutePoint{{{1, 3, 0}, {1, 4, 0}, {1, 5, 0}}, {{1, 3, 0}, {1, 2, 0}, {1, 1, 0}, {1, 0, 0}}}[tt.want]
			if !ok || plan.Candidate != tt.want || !slices.Equal(plan.Points, wantPoints) {
				t.Fatalf("got plan %+v (%v), want candidate %d and path %v", plan, ok, tt.want, wantPoints)
			}
		})
	}
}

func TestNearestRouteStartWalksDiagonally(t *testing.T) {
	g := routeTestGame(routeTestFloor(1, ".#", "#."))
	plan, ok := g.NearestRouteStart(RoutePoint{1, 0, 0}, []RoutePoint{{1, 1, 1}})
	if !ok || plan.Steps != 1 {
		t.Fatalf("native diagonal should take one step, got %+v (%v)", plan, ok)
	}
}

func TestNearestRouteStartDirectedWarp(t *testing.T) {
	g := routeTestGame(routeTestFloor(1, "..."), routeTestFloor(2, ".."))
	g.Warps[1] = map[[2]int]Warp{{1, 0}: {ToFloor: 2, ToX: 1, ToY: 0}}
	start, goal := RoutePoint{1, 0, 0}, RoutePoint{2, 0, 0}
	plan, ok := g.NearestRouteStart(start, []RoutePoint{goal})
	want := []RoutePoint{start, {1, 1, 0}, {2, 1, 0}, goal}
	if !ok || plan.Steps != 2 || plan.Transitions != 1 || !slices.Equal(plan.Points, want) {
		t.Fatalf("expected one directed crossing and a walk, got %+v (%v)", plan, ok)
	}
	if plan, ok := g.NearestRouteStart(goal, []RoutePoint{start}); ok {
		t.Fatalf("found undeclared return warp: %+v", plan)
	}
	if plan, ok := g.NearestRouteStart(start, []RoutePoint{{1, 1, 0}, {1, 2, 0}}); ok {
		t.Fatalf("treated a warp as an ordinary standable or passable tile: %+v", plan)
	}
}

func TestNearestRouteStartSameFloorWarp(t *testing.T) {
	g := routeTestGame(routeTestFloor(1, "..#.."))
	g.Warps[1] = map[[2]int]Warp{{1, 0}: {ToFloor: 1, ToX: 3}}
	start, goal := RoutePoint{1, 0, 0}, RoutePoint{1, 4, 0}
	plan, ok := g.NearestRouteStart(start, []RoutePoint{goal})
	want := []RoutePoint{start, {1, 1, 0}, {1, 3, 0}, goal}
	if !ok || plan.Steps != 2 || plan.Transitions != 1 || !slices.Equal(plan.Points, want) {
		t.Fatalf("same-floor warp must preserve its entry and landing: %+v (%v)", plan, ok)
	}
}

func TestNearestRouteStartTies(t *testing.T) {
	g := routeTestGame(routeTestFloor(1, "....."), routeTestFloor(2, ".."))
	g.Warps[1] = map[[2]int]Warp{{0, 0}: {ToFloor: 2}}
	start := RoutePoint{1, 1, 0}
	for _, tt := range []struct {
		name                      string
		candidates                []RoutePoint
		index, steps, transitions int
	}{
		{"steps before transfers", []RoutePoint{{1, 4, 0}, {2, 1, 0}}, 1, 2, 1},
		{"transfers before index", []RoutePoint{{2, 1, 0}, {1, 3, 0}}, 1, 2, 0},
		{"origin", []RoutePoint{{1, 2, 0}, start, start}, 1, 0, 0},
	} {
		t.Run(tt.name, func(t *testing.T) {
			plan, ok := g.NearestRouteStart(start, tt.candidates)
			if !ok || plan.Candidate != tt.index || plan.Steps != tt.steps || plan.Transitions != tt.transitions ||
				len(plan.Points) == 0 || plan.Points[0] != start || plan.Points[len(plan.Points)-1] != tt.candidates[tt.index] {
				t.Fatalf("wrong selection or cost: %+v (%v)", plan, ok)
			}
		})
	}

	g.Warps = nil
	plan, ok := g.NearestRouteStart(start, []RoutePoint{{1, 2, 0}, {1, 0, 0}})
	if !ok || plan.Candidate != 0 {
		t.Fatalf("equal-cost candidates must follow declaration order: %+v (%v)", plan, ok)
	}
}

func TestNearestRouteStartPrefersFewerTransfersOnMergedPaths(t *testing.T) {
	g := routeTestGame(routeTestFloor(1, "....."))
	// West is visited before east in native direction order. Both arrive at x=3 in one step.
	g.Warps[1] = map[[2]int]Warp{{1, 0}: {ToFloor: 1, ToX: 3}}
	start, goal := RoutePoint{1, 2, 0}, RoutePoint{1, 4, 0}
	plan, ok := g.NearestRouteStart(start, []RoutePoint{goal})
	if !ok || plan.Transitions != 0 || !slices.Equal(plan.Points, []RoutePoint{start, {1, 3, 0}, goal}) {
		t.Fatalf("extra transfer on shared path: %+v (%v)", plan, ok)
	}
}

func TestNearestRouteStartUnverifiedRoutes(t *testing.T) {
	g := routeTestGame(routeTestFloor(1, "..."), routeTestFloor(2, ".#"))
	g.NPCs[2] = []NPC{{Floor: 2, X: 0, Y: 0}}
	for _, warp := range []Warp{
		{ToFloor: 2, ToX: 1},
		{ToFloor: 2, ToX: 0},
		{ToFloor: 3},
		{ToFloor: 1, ToX: 2, Free: "conditional"},
	} {
		g.Warps[1] = map[[2]int]Warp{{1, 0}: warp}
		if plan, ok := g.NearestRouteStart(RoutePoint{1, 0, 0}, []RoutePoint{{warp.ToFloor, warp.ToX, warp.ToY}, {1, 2, 0}}); ok {
			t.Fatalf("followed unverified warp %+v: %+v", warp, plan)
		}
	}
	for _, bad := range []RoutePoint{{3, 0, 0}, {1, -1, 0}, {2, 1, 0}} {
		if plan, ok := g.NearestRouteStart(bad, []RoutePoint{bad}); ok {
			t.Fatalf("accepted invalid origin %+v: %+v", bad, plan)
		}
	}
}

func TestNearestRouteStartRealMarinasDoor(t *testing.T) {
	g := loadReal(t)
	start, landing := RoutePoint{2006, 20, 20}, RoutePoint{2000, 56, 48}
	plan, ok := g.NearestRouteStart(start, []RoutePoint{landing})
	// mapwarp.txt also declares the reverse entry on the landing. It fires only on a later step.
	want := []RoutePoint{start, {2006, 20, 21}, landing}
	if !ok || plan.Steps != 1 || plan.Transitions != 1 || !slices.Equal(plan.Points, want) {
		t.Fatalf("Marinas doorway: expected %v, got %+v (%v)", want, plan, ok)
	}
}

func TestNearestRouteStartRealMarinasToAdultGate(t *testing.T) {
	g := loadReal(t)
	start, gate := RoutePoint{2006, 20, 16}, RoutePoint{10202, 30, 13}
	plan, ok := g.NearestRouteStart(start, []RoutePoint{gate})
	if !ok || plan.Steps != 521 || plan.Transitions != 5 {
		t.Fatalf("Marinas birthplace to adult gate: got %d steps, %d transfers (%v)", plan.Steps, plan.Transitions, ok)
	}
	// Consume the plan as a native walker would, checking each entered tile and its actual landing.
	position := start
	steps, transfers := 0, 0
	if len(plan.Points) == 0 || plan.Points[0] != start {
		t.Fatal("missing starting position")
	}
	for i := 1; i < len(plan.Points); i++ {
		entered := plan.Points[i]
		dx, dy := entered.X-position.X, entered.Y-position.Y
		if entered.Floor != position.Floor || dx < -1 || dx > 1 || dy < -1 || dy > 1 || (dx == 0 && dy == 0) ||
			!g.Tiles.Walkable(g.Floors[entered.Floor], entered.X, entered.Y) {
			t.Fatalf("invalid native step from %v to %v", position, entered)
		}
		steps++
		position = entered
		if warp, ok := g.WarpAt(entered.Floor, entered.X, entered.Y); ok {
			i++
			position = RoutePoint{warp.ToFloor, warp.ToX, warp.ToY}
			if warp.Free != "" || i >= len(plan.Points) || plan.Points[i] != position {
				t.Fatalf("missing fixed warp landing after %v, want %v", entered, position)
			}
			transfers++
		}
	}
	if position != gate || steps != plan.Steps || transfers != plan.Transitions {
		t.Fatalf("replay ended at %v with %d steps and %d transfers", position, steps, transfers)
	}
}

func TestRouteGoalSafetyRejectsBlockedAndConditionalTiles(t *testing.T) {
	g := routeTestGame(routeTestFloor(1, "...."))
	g.NPCs[1] = []NPC{{Floor: 1, X: 1, Y: 0, X1: 1, X2: 1, Y1: 0, Y2: 0}}
	g.Warps[1] = map[[2]int]Warp{{2, 0}: {ToFloor: 1, ToX: 3, Free: "conditional"}, {3, 0}: {ToFloor: 1, ToX: 0}}
	checker, ok := any(g).(interface{ RouteGoalSafe(RoutePoint) bool })
	if !ok {
		t.Fatal("coordinate goal safety check unavailable")
	}
	for _, tc := range []struct {
		p    RoutePoint
		safe bool
	}{
		{RoutePoint{1, 0, 0}, true}, {RoutePoint{1, 1, 0}, false}, {RoutePoint{1, 2, 0}, false},
		{RoutePoint{1, 3, 0}, true}, {RoutePoint{1, 4, 0}, false}, {RoutePoint{2, 0, 0}, false},
	} {
		if got := checker.RouteGoalSafe(tc.p); got != tc.safe {
			t.Errorf("goal %v: got %v, want %v", tc.p, got, tc.safe)
		}
	}
}
