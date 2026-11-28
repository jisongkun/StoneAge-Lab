# Offline preset browser regression

`quest-e2e.cjs` runs a bounded set of **real preset scenarios**, not all files in the legacy archive. `quest-batch.ts` separately scans archive syntax; a static `candidate` is not an end-to-end pass.

Use a trusted local source snapshot, game data and assets. A built browser client can be supplied via `--client` and a built native server via `--server`. Otherwise the tool copies and builds the client in a temporary directory and builds the server with Go's network access disabled (`GOPROXY=off`, `GOSUMDB=off`, `GOTOOLCHAIN=local`, `-mod=readonly`). No dependencies are installed. Node needs built-in TypeScript stripping and WebSocket support. The Playwright module and Chromium must already exist locally.

```sh
node client/tools/quest-e2e.cjs \
  --source /path/to/versioned-snapshot \
  --client /path/to/versioned-snapshot/client \
  --server /path/to/versioned-snapshot/saserver \
  --playwright /path/to/node_modules/playwright-core \
  --chrome /path/to/Chrome \
  --parallel 2 --out /path/to/report
```

If building, omit `--client` and/or `--server` and set `--go /path/to/go`. `--sqlite` selects the local `sqlite3` executable. The environment equivalents are `STONEAGE_E2E_PLAYWRIGHT`, `STONEAGE_E2E_CHROME`, `STONEAGE_E2E_GO`, and `STONEAGE_E2E_SQLITE`. `--parallel` is limited to 1–4. `--cases herb,axe,letter,battle,pet` selects scenarios; the default runs the first four. The optional `pet` fixture exercises automatic pet rotation.

The JSON report is written to `quest-e2e-report.json` under `--out`; its status and the process exit code fail if any scenario fails. It records the supplied source/client/server paths, source revision when available, release manifest when available, SHA-256 hashes of the served main bundle and server binary, fixture setup and per-case results. Resumed scenarios report movement counts separately for the initial and resumed browser sessions. Temporary run directories and server logs are retained at the report's `runDir` for diagnosis. A source revision does not prove that an independently supplied client or server came from that revision: check the supplied artifacts and release manifest.

Every case starts its own loopback-only server, fresh SQLite database, generated test account and Chromium context. It creates an ordinary character through the game protocol, then prepositions only that temporary save near the task entrance. Encounter chance is zero except for `battle`, which constructs a temporary overlay with a controlled first-step encounter and does not modify source game data. Browser HTTP and WebSocket traffic is restricted to that case's loopback server. There are no GM accounts. Fixtures never open the repository's default database.

- `herb`: complete the real task and check event 1, herb consumption and amulet 2427.
- `axe`, `letter`: stop after a real intermediate item, relog and resume; check events 3 and 5 and reward 2448 without restarting the first exchange.
- `battle`: trigger a real encounter during entrance travel, verify no route movement or automatic player command, escape manually, and check replanning and movement resume. It does not complete the quest.
- `pet`: seed a temporary pair of ordinary pets, enable the in-game switch and verify a server-confirmed automatic rotation before encounter movement.

Case definitions live in `CASES`; adding a preset requires real fixture preconditions and outcome checks through the common executor. A task with different interactions requires a new scenario implementation rather than assuming its completion from a script ending. Server rule values and fixture prepositioning are test conditions, not claims about a live server.
