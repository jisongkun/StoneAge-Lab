package main

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"

	"sa/server/internal/data"
)

func main() {
	if len(os.Args) != 2 {
		log.Fatal("usage: quest-warp-export GAMEDATA_DIR")
	}
	root := os.Args[1]
	floors, _, err := data.LoadFloors(filepath.Join(root, "map"))
	if err != nil {
		log.Fatal(err)
	}
	maps, err := data.LoadMapWarps(filepath.Join(root, "map/mapwarp.txt"))
	if err != nil {
		log.Fatal(err)
	}
	npcs, err := data.LoadNPCs(filepath.Join(root, "npc"))
	if err != nil {
		log.Fatal(err)
	}
	warps := append(maps, data.NPCWarps(npcs)...)
	var kept []data.Warp
	for _, w := range warps {
		if floors[w.Floor] != nil && floors[w.ToFloor] != nil {
			kept = append(kept, w)
		}
	}
	if err := json.NewEncoder(os.Stdout).Encode(kept); err != nil {
		log.Fatal(err)
	}
}
