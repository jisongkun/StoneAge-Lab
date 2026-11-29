# Offline STW fixed-warp audit

This optional, read-only audit accepts a `quest-batch.ts` JSON report and exports of the current game data. It creates a new JSON report; it does not change imported scripts, runtime code, or game data.

From the repository root, run (choose a new output directory):

```sh
task_dir=$(mktemp -d)
(cd server && go run ./cmd/quest-warp-export ../gamedata) > "$task_dir/warps.json"
node client/tools/stw-warp-audit.cjs --nearby /path/to/quest-batch/report.json "$task_dir/warps.json" "$task_dir/audit.json"
node --test client/tools/stw-warp-audit.test.cjs
```

The exporter uses the same map/NPC parsers, floor-existence filter, and append order as `data.Load`. It preserves all entries, even those shadowed by a later entry. Different destinations at a source are ambiguous; any `FREEMORE` makes it conditional. Neither is treated as a safe fixed warp, even where runtime loading chooses a final entry. The output hashes both input files for reproducibility.

Script releases use `quest-warp-export --effective GAMEDATA_DIR`. This emits the running game's loaded table, including the selected destination for overlapping records and any condition on that selected record. Keep the default export for auditing the original overlapping records.

The audit checks literal `切换地图 x y` followed by a literal `地图 floor` after optional blank lines. It infers the source from a preceding `地图` only across literal coordinates, delays, and speech, and invalidates it at other instructions. Branches, labels, unknown actions, missing destination, absent coordinates, conflicting destinations, multiple destination coordinates, and conditional warps remain unresolved. The scan considers the declared source floor; it does not prove that a path actually remains on that floor, nor does it examine ordinary coordinate commands that implicitly cross a warp.

`--nearby` adds fixed same-destination-floor source tiles within Chebyshev distance 2 for missing source coordinates. These are review leads, never automatic repairs: nearby tiles alone do not prove reachability, collision-free paths, or intended behavior. A matching audit does not establish that a script is runnable. Candidate and file totals include duplicates; consult payload hashes to identify them.

Ordinary `坐标` instructions that target a loaded warp are counted separately in `coordinateWarpHits`. A hit stops source-floor inference until the next `地图` declaration. The optional flag on a hit identifies an immediately following `切换地图` at the same source coordinates; that does not itself make a change safe. Paths between coordinates are not examined.
