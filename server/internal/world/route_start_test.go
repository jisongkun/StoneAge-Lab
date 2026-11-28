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
