package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"sa/server/internal/battle"
	"sa/server/internal/data"
)

const guidePageSize = 16

type guideSource struct {
	Floor   int    `json:"floor"`
	Map     string `json:"map"`
	Region  [4]int `json:"region"`
	Point   [2]int `json:"point"`
	Enemy   string `json:"enemy"`
	Level   [2]int `json:"level"`
	Require string `json:"require,omitempty"`
	Exclude string `json:"exclude,omitempty"`
}

type guideHit struct {
	Name     string       `json:"name"`
	Source   *guideSource `json:"source,omitempty"`
	Material string       `json:"material,omitempty"`
}

type guideEntry struct {
	name, searchName, material string
	sources                    []guideSource
}

type assistantGuide map[string][]*guideEntry

// The bundled item/species names are mostly simplified. These variant forms occur
// in the game files; preserve the original display name for the response.
var guideVariants = strings.NewReplacer("凱", "凯", "榖", "谷", "結", "结", "闇", "暗")

func guideKey(name string) string {
	return strings.ToLower(guideVariants.Replace(strings.TrimSpace(name)))
}

func newAssistantGuide(game *data.Game) assistantGuide {
	index := assistantGuide{"item": {}, "pet": {}}
	items := make(map[int]*guideEntry)
	for id, item := range game.Items {
		if item == nil || item.Name == "" {
			continue
		}
		entry := &guideEntry{name: item.Name, searchName: guideKey(item.Name)}
		var atoms []string
		for _, atom := range item.Ings {
			if game.Atoms[atom.Name] {
				atoms = append(atoms, fmt.Sprintf("%s %d", atom.Name, atom.Value))
			}
		}
		if len(atoms) > 0 && (item.CanMergeFrom || item.CanMergeTo) {
			entry.material = strings.Join(atoms, "、")
		}
		items[id] = entry
	}
	pets := make(map[string]*guideEntry)
	itemName := func(id int) string {
		if id == -1 {
			return ""
		}
		if it := items[id]; it != nil {
			return it.name
		}
		return fmt.Sprintf("道具 #%d", id)
	}
	if game.Battle != nil {
		points := guidePoints(game)
		for i := range game.Battle.Areas {
			a := &game.Battle.Areas[i]
			point, active := points[a]
			if !active {
				continue
			}
			f := game.Floors[a.Floor]
			region := [4]int{max(0, a.X1), max(0, a.Y1), min(f.W-1, a.X2), min(f.H-1, a.Y2)}
			for gi, gid := range a.Groups {
				group := game.Battle.Groups[gid]
				if group == nil || a.GroupProbs[gi] <= 0 {
					continue
				}
				if group.AppearItem != -1 && (items[group.AppearItem] == nil || group.AppearItem == group.HideItem) {
					continue
				}
				source := guideSource{Floor: a.Floor, Map: f.Name, Region: region, Point: point, Require: itemName(group.AppearItem), Exclude: itemName(group.HideItem)}
				indexGuideGroup(game.Battle, group, source, pets, items)
			}
		}
	}
	ids := make([]int, 0, len(items))
	for id := range items {
		ids = append(ids, id)
	}
	sort.Ints(ids)
	for _, id := range ids {
		index["item"] = append(index["item"], items[id])
	}
	for _, entry := range pets {
		index["pet"] = append(index["pet"], entry)
	}
	for _, entries := range index {
		sort.SliceStable(entries, func(i, j int) bool { return entries[i].name < entries[j].name })
		for _, entry := range entries {
			seen := make(map[guideSource]bool)
			unique := entry.sources[:0]
			for _, s := range entry.sources {
				if !seen[s] {
					unique = append(unique, s)
					seen[s] = true
				}
			}
			entry.sources = unique
		}
	}
	return index
}

// Only positive-weight group slots are advertised. These are confirmed sources
// even for groups whose eligibility depends on the player's inventory.
func indexGuideGroup(bd *data.BattleData, group *data.Group, source guideSource, pets map[string]*guideEntry, items map[int]*guideEntry) {
	for i, id := range group.Enemies {
		if group.Probs[i] <= 0 {
			continue
		}
		for _, variant := range battle.EnemyVariants(id) {
			e := bd.Enemies[variant]
			if e == nil || e.CreateMax < 1 {
				continue
			}
			t := bd.Temps[e.TempNo]
			if t == nil || t.Name == "" {
				continue
			}
			source.Enemy, source.Level = t.Name, [2]int{e.LvMin, e.LvMax}
			if e.PetFlag != 0 {
				if pets[t.Name] == nil {
					pets[t.Name] = &guideEntry{name: t.Name, searchName: guideKey(t.Name)}
				}
				pets[t.Name].sources = append(pets[t.Name].sources, source)
			}
			for j, drop := range e.Items {
				if item := items[drop]; drop > 0 && e.ItemProbs[j] > 0 && item != nil {
					item.sources = append(item.sources, source)
				}
			}
		}
	}
}

// Reserve cells in the same priority / file order as BattleData.AreaAt. Each
// returned example is walkable, outside warps, and belongs to this exact area.
func guidePoints(game *data.Game) map[*data.EncountArea][2]int {
	byFloor := make(map[int][]*data.EncountArea)
	for i := range game.Battle.Areas {
		a := &game.Battle.Areas[i]
		if a.ZOrder > 0 && game.Floors[a.Floor] != nil {
			byFloor[a.Floor] = append(byFloor[a.Floor], a)
		}
	}
	result := make(map[*data.EncountArea][2]int)
	for id, areas := range byFloor {
		f := game.Floors[id]
		used := make([]bool, f.W*f.H)
		for _, npc := range game.NPCs[id] {
			if f.In(npc.X, npc.Y) {
				used[npc.Y*f.W+npc.X] = true
			}
		}
		sort.SliceStable(areas, func(i, j int) bool { return areas[i].ZOrder > areas[j].ZOrder })
		for _, a := range areas {
			found := false
			for y := max(0, a.Y1); y <= min(f.H-1, a.Y2); y++ {
				for x := max(0, a.X1); x <= min(f.W-1, a.X2); x++ {
					cell := y*f.W + x
					if used[cell] {
						continue
					}
					used[cell] = true
					if found || a.ProbMax <= 0 || !game.Tiles.Walkable(f, x, y) {
						continue
					}
					if _, warp := game.WarpAt(id, x, y); warp {
						continue
					}
					result[a] = [2]int{x, y}
					found = true
				}
			}
		}
	}
	return result
}

func (g assistantGuide) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", "GET")
		http.Error(w, "GET required", http.StatusMethodNotAllowed)
		return
	}
	if len(r.URL.RawQuery) > 768 {
		http.Error(w, "query too long", http.StatusBadRequest)
		return
	}
	params := r.URL.Query()
	kind := params.Get("kind")
	q := guideKey(params.Get("q"))
	offset := 0
	var err error
	if raw := params.Get("offset"); raw != "" {
		offset, err = strconv.Atoi(raw)
	}
	if (kind != "pet" && kind != "item") || q == "" || utf8.RuneCountInString(q) > 40 || err != nil || offset < 0 {
		http.Error(w, "invalid guide search", http.StatusBadRequest)
		return
	}
	hits := make([]guideHit, 0, guidePageSize)
	total := 0
	// Exact names precede substring matches. Offset applies to individual sources.
	for _, exact := range []bool{true, false} {
		for _, e := range g[kind] {
			if (e.searchName == q) != exact || !strings.Contains(e.searchName, q) {
				continue
			}
			count := max(1, len(e.sources))
			for i := max(0, offset-total); i < count && len(hits) < guidePageSize; i++ {
				hit := guideHit{Name: e.name, Material: e.material}
				if len(e.sources) > 0 {
					hit.Source = &e.sources[i]
				}
				hits = append(hits, hit)
			}
			total += count
		}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=60")
	json.NewEncoder(w).Encode(struct {
		Hits  []guideHit `json:"hits"`
		Total int        `json:"total"`
	}{hits, total})
}
