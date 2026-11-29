package main

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"sort"

	"sa/server/internal/data"
)

func main() {
	args := os.Args[1:]
	effective := len(args) == 2 && args[0] == "--effective"
	if effective {
		args = args[1:]
	}
	if len(args) != 1 {
		log.Fatal("usage: quest-warp-export [--effective] GAMEDATA_DIR")
	}
	var warps []data.Warp
	var err error
	if effective {
		warps, err = effectiveWarps(args[0])
	} else {
		warps, err = sourceWarps(args[0])
	}
	if err != nil {
		log.Fatal(err)
	}
	if err := json.NewEncoder(os.Stdout).Encode(warps); err != nil {
		log.Fatal(err)
	}
}

func sourceWarps(root string) ([]data.Warp, error) {
	floors, _, err := data.LoadFloors(filepath.Join(root, "map"))
	if err != nil {
		return nil, err
	}
	maps, err := data.LoadMapWarps(filepath.Join(root, "map/mapwarp.txt"))
	if err != nil {
		return nil, err
	}
	npcs, err := data.LoadNPCs(filepath.Join(root, "npc"))
	if err != nil {
		return nil, err
	}
	warps := append(maps, data.NPCWarps(npcs)...)
	var kept []data.Warp
	for _, w := range warps {
		if floors[w.Floor] != nil && floors[w.ToFloor] != nil {
			kept = append(kept, w)
		}
	}
	return kept, nil
}

// effectiveWarps uses exactly the loaded world's precedence for overlapping
// records. Conditional entries retain their Free expressions for consumers.
func effectiveWarps(root string) ([]data.Warp, error) {
	game, err := data.Load(root)
	if err != nil {
		return nil, err
	}
	var warps []data.Warp
	for _, floor := range game.Warps {
		for _, warp := range floor {
			warps = append(warps, warp)
		}
	}
	sort.Slice(warps, func(i, j int) bool {
		a, b := warps[i], warps[j]
		if a.Floor != b.Floor {
			return a.Floor < b.Floor
		}
		if a.X != b.X {
			return a.X < b.X
		}
		return a.Y < b.Y
	})
	return warps, nil
}
