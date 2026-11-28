package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"sa/server/internal/data"
)

func guideQuery(t *testing.T, h assistantGuide, kind, q string, offset int) ([]guideHit, int) {
	t.Helper()
	r := httptest.NewRequest("GET", "/guide/search?kind="+kind+"&q="+url.QueryEscape(q)+"&offset="+strconv.Itoa(offset), nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	var page struct {
		Hits  []guideHit
		Total int
	}
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if err := json.Unmarshal(w.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	return page.Hits, page.Total
}

func TestAssistantGuideSources(t *testing.T) {
	ordinary := data.EncountArea{Floor: 5, X1: 0, Y1: 0, X2: 20, Y2: 10, ProbMax: 10, ZOrder: 1, Groups: []int{1, 1, 2}, GroupProbs: []int{100, 100, 0}}
	covered := ordinary
	covered.X2 = 1
	covered.ZOrder = 2
	covered.ProbMax = 0
	f := &data.Floor{ID: 5, Name: "测试洞穴", W: 8, H: 1, Tiles: []uint16{1, 1, 1, 0, 1, 1, 1, 1}, Objs: make([]uint16, 8)}
	enemy := &data.Enemy{TempNo: 2, LvMin: 1, LvMax: 4, CreateMax: 1, PetFlag: 1, Items: [10]int{11, 12, 11}, ItemProbs: [10]int{20, 0, 10}}
	game := &data.Game{
		Floors: map[int]*data.Floor{5: f}, Tiles: data.TileSet{0: {Walkable: 1}, 1: {Walkable: 1}},
		Warps: map[int]map[[2]int]data.Warp{5: {{2, 0}: {}}},
		NPCs:  map[int][]data.NPC{5: {{X: 4, Y: 0}}},
		Battle: &data.BattleData{Areas: []data.EncountArea{ordinary, covered},
			Groups:  map[int]*data.Group{1: {AppearItem: 21, HideItem: 22, Enemies: []int{945, 27}, Probs: []int{10, 0}}, 2: {AppearItem: -1, HideItem: -1, Enemies: []int{27}, Probs: []int{1}}},
			Enemies: map[int]*data.Enemy{739: enemy, 27: {TempNo: 3, CreateMax: 1, PetFlag: 1}},
			Temps:   map[int]*data.EnemyTemp{2: {Name: "测试宠"}, 3: {Name: "零权重宠"}},
		},
		Items: map[int]*data.ItemDef{11: {Name: "闇石", CanMergeFrom: true, Ings: []data.Ingredient{{Name: "石", Value: 3}, {Name: "废", Value: 80}}}, 12: {Name: "零掉率"}, 21: {Name: "必要道具"}, 22: {Name: "驱逐道具"}},
		Atoms: map[string]bool{"石": true},
	}
	guide := newAssistantGuide(game)
	rows, total := guideQuery(t, guide, "pet", "测试宠", 0)
	if total != 1 || len(rows) != 1 {
		t.Fatalf("deduplicated encounter %+v", rows)
	}
	s := rows[0].Source
	if s == nil || s.Level != [2]int{1, 4} || s.Region != [4]int{0, 0, 7, 0} || s.Point != [2]int{5, 0} || s.Require != "必要道具" || s.Exclude != "驱逐道具" {
		t.Fatalf("wrong source %+v", s)
	}
	if _, n := guideQuery(t, guide, "pet", "零权重宠", 0); n != 0 {
		t.Fatal("zero weight enemy indexed")
	}
	rows, total = guideQuery(t, guide, "item", "暗石", 0)
	if total != 1 || rows[0].Source == nil || rows[0].Material != "石 3" {
		t.Fatalf("drop/material %+v", rows)
	}
	rows, total = guideQuery(t, guide, "item", "零掉率", 0)
	if total != 1 || rows[0].Source != nil {
		t.Fatalf("invalid zero-probability drop %+v", rows)
	}
}

func TestAssistantGuideSearchBounds(t *testing.T) {
	guide := assistantGuide{"pet": {{name: "乌力", searchName: "乌力", sources: make([]guideSource, 18)}, {name: "大乌力", searchName: "大乌力"}}}
	a, total := guideQuery(t, guide, "pet", "乌力", 0)
	b, _ := guideQuery(t, guide, "pet", "乌力", 16)
	if total != 19 || len(a) != 16 || len(b) != 3 || b[2].Name != "大乌力" {
		t.Fatal(total, len(a), b)
	}
	for _, q := range []string{"kind=item", "kind=staff&q=x", "kind=item&q=x&offset=-1", "kind=pet&q=" + strings.Repeat("a", 41)} {
		w := httptest.NewRecorder()
		guide.ServeHTTP(w, httptest.NewRequest("GET", "/guide/search?"+q, nil))
		if w.Code != 400 {
			t.Error(q, w.Code)
		}
	}
	w := httptest.NewRecorder()
	guide.ServeHTTP(w, httptest.NewRequest("POST", "/guide/search", nil))
	if w.Code != http.StatusMethodNotAllowed {
		t.Error(w.Code)
	}
}

func TestAssistantGuideGameData(t *testing.T) {
	game, err := data.Load("../../../gamedata")
	if err != nil {
		t.Fatal(err)
	}
	guide := newAssistantGuide(game)
	pets, n := guideQuery(t, guide, "pet", "乌力", 0)
	if n == 0 || pets[0].Name != "乌力" || pets[0].Source == nil {
		t.Fatalf("actual pet sources %+v", pets)
	}
	s := pets[0].Source
	if a := game.Battle.AreaAt(s.Floor, s.Point[0], s.Point[1]); a == nil || !game.Tiles.Walkable(game.Floors[s.Floor], s.Point[0], s.Point[1]) {
		t.Fatalf("reference point %+v", s)
	}
	drops := 0
	for _, it := range guide["item"] {
		if len(it.sources) > 0 {
			drops++
		}
	}
	t.Logf("%d catchable species, %d item definitions with ordinary drops; 乌力 matched %d source rows", len(guide["pet"]), drops, n)
	if drops == 0 {
		t.Fatal("no drop sources")
	}
}
