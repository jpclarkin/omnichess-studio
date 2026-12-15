# AGENTS.md

OmniChess Studio: a browser-first chess-improvement app (React 19, TypeScript, Vite, Stockfish WASM) with optional Supabase cloud sync in `supabase/`. `README.md` covers features and setup; this file covers what you can't get from reading one file.

## Before you say "done"

`npm run check` = `npm run lint && npm run build && npm test && npm run smoke:engine`, exactly what CI runs (`.github/workflows/ci.yml`; `npm test` is plain `vitest run`). `npm run build` runs `tsc -b`, so it is the type check. Existing lint warnings (PuzzlesView, SyncPanel, calibration scripts) are known; don't add new ones. After touching puzzles also run `npm run validate:puzzles`. While iterating: `npx vitest run --maxWorkers=2 --dir src`.

Run the app with `npm run dev -- --port 5173`. Tests don't cover UI: if you couldn't look at a change in a browser (agents usually can't), say so in the PR with an unchecked box.

## Map

- `src/engine/`: Stockfish worker + queue (`stockfishService`), per-game analysis (`gameAnalysis`), grading (`grading`, display-only layer `gradeDisplay`), `performanceModel.{ts,json}`, engine-help lock, eval bar, review/takeback helpers.
- `src/services/`, by area:
  - Archive and sync: `gameStore` (IndexedDB), `syncService` (Chess.com/Lichess fetch + analysis queue), `accountGames`, `gameTypes`, `platforms`.
  - Insights: `insights` (`computeInsights`, mistake classification, time trouble), `patterns`/`patternFocus`, `tacticMotifs`/tagging, `timeControl*`, `openingTree`/`openingExpected`, `ratingOffset`, `performanceTrend`.
  - Plan and drills: `coachPlan` (weekly plan), `drillFilter` (drill lists and counts), `planCalendar`, `resourceHistory`, `improveState`, `planViewState`, `lastTab`.
  - Coach: `aiCoachService`, `coachContext` (+ lock), `coachPrompts`, `coachSkill`, `coachGameSummary`, `playerProfile` (profile text injected into prompts), `coachingPrefs`(+`Sync`), `claudeMessages`.
  - Practice log and checks: `practiceLog` (IndexedDB event log), `practiceSync`, `confirmSearch`/`confirmWorker` (confirm "better move" with a search), `engineMatch*` (match-the-engine training), `puzzle*`, `repertoire`(+`Sync`), `tablebaseService`.
  - Cloud: `cloudSync`, `cloudRecord`, `cloudOpeningService`.
- `src/components/`: views (Chessboard, AnalysisPanel review, PuzzlesView, EngineMatchView, OpeningExplorer, AiCoachDrawer...). `src/components/improve/`: the My Improvement tab (ImproveView, Plan/Insights/Games/Drill tabs, PatternsCard, TacticsCard, SyncPanel, CloudSettings, CoachingPrefsDialog, `hooks.ts`).
- `src/data/`: static bots, lessons, openings (+ generated ECO index), puzzle bank, curated `resources.ts`. `src/__tests__/` and colocated `*.test.ts`: vitest. `supabase/`: migrations + `sync-games` Edge Function. `scripts/`: engine sync, smoke test, calibration, link checks.

## Data flow

Chess.com/Lichess games (`syncService`, or the Edge Function when cloud sync is on) -> `gameStore` (IndexedDB) -> background analysis via `analyzeGame` (depth 12, MultiPV 2; result stored on the game record) -> `computeInsights(games)` -> everything downstream is a pure function of that: `coachPlan` (Plan), `patterns`, drills (`drillFilter` over `Insights.mistakes`), `playerProfile` and `coachGameSummary` (coach prompts), `performanceModel` estimates. Practice results flow the other way into `practiceLog`.

## Storage (per browser origin; `localhost:5173` vs another port are different archives)

| Key / database | Purpose |
|---|---|
| IndexedDB `omnichess` / `games` | The game archive and stored analysis (via `gameStore`) |
| IndexedDB `omnichess_practice` / `events` | Append-only practice log |
| IndexedDB `omnichess_confirm` / `results` | Cache of confirm-search results |
| IndexedDB `omnichess_notes` / `notes` | Notes on a move (`moveNotes`; deletes kept as tombstones for sync) |
| `omnichess_sync_settings_v1`, `_last_sync_v1` | Usernames, last sync time |
| `omnichess_weekly_plan_v1`, `_drill_progress_v1` | Saved plan, spaced-repetition progress |
| `omnichess_improve_state_v1`, `_plan_view_v2` (sessionStorage), `omnichess_last_tab_v1`, `_review_tab` | UI state |
| `omnichess_cloud_v1`, `_cloud_pending_v1`, `_cloud_pulled_v2_*`, `_practice_pulled_v1_*`, `_notes_pulled_v1_*` | Cloud-sync config, queue, pull cursors |
| `omnichess_coaching_prefs_v1` (+`_backup_v1`), `omnichess_repertoire_v1` (+`_backup_v1`), `omnichess_repertoire_suggestions_v1` (dismissed suggestions) | Coaching prefs, repertoires |
| `omnichess_ai_coach_settings_v1` | Coach provider and API keys (never leave the browser except to their service) |
| `omnichess_engine_match_v1`, `_recent_v1`, `omnichess_puzzle_*_v1`, `_daily_puzzle_cache_v1`, `_resource_history_v1`, `omnichess.showEvalBar` | Training stats and caches |

Changing a stored shape means bumping the versioned key or migrating; real users have 1,000+ games. A saved plan's stored shape must stay backward compatible (see `resolveLegacyPlan`): add optional fields, don't rename.

## Supabase (optional; the app must work with no project)

Migrations in `supabase/migrations/` (timestamped): `games`, `sync_accounts` (cloud_sync, sync_schedule, sync_safety), `repertoires`, `practice_events` + `coaching_prefs` (practice_log), `practice_events` kind check extended for `engine_match`, `move_notes`. Owner-only RLS via `private.is_project_owner()`. **A human reviews SQL before it is applied; never apply a migration (or run any Supabase write/DDL) unprompted.** Use the `add-migration` skill. Cloud code must tolerate a table not being migrated yet. `src/services/cloudRecord.ts` and `platforms.ts` are also imported by the `sync-games` Edge Function (Deno): no browser-only APIs, no runtime imports from other app modules (type imports are fine).

## Invariants (each has cost us bugs)

- **`erasableSyntaxOnly` is on.** No constructor parameter properties, enums or namespaces.
- **The engine is generated, not tracked.** `public/stockfish/` is git-ignored, filled by `npm install` (`scripts/sync-engine.mjs`); it must be a real copy, not a symlink. Missing after `git reset --hard` or in a fresh worktree: `node scripts/sync-engine.mjs`.
- **One Stockfish worker, one search at a time**, through the `stockfishService` singleton's priority queue. Interactive work (live eval, bot moves, on-screen review, drill checks) uses high priority. Never create a second worker for UI work. Background sync analysis uses its own `StockfishService` instances, passed to `analyzeGame` via `engine`.
- **Never swap in a fallback engine.** If Stockfish can't start the app says so; results carry a `source` field.
- **Don't change grading thresholds, depth, MultiPV or engine version casually**: the performance model is fit to that exact pipeline (see "Generated data"). For a different display, change the display layer (`gradeDisplay.ts`, e.g. `isEngineTopFlagged`), not the stored grades.
- **Filters and counts come from one place** (`drillFilter.ts`). Badge, caption, Grade/Show counts and the list must agree; never recount in a component.
- **No layout shift from status text**: reserve fixed-height space for messages that appear and disappear.
- **Coach lock.** While a live game is in progress `engineHelpLocked` / `coachContextLocked` hide engine-derived help; coach prompts must never include engine data (eval, best move, lines) of a live game.
- **Coach profile has a 350-token cap** (`playerProfile.test.ts`); keep new profile lines compact. Stats and thresholds live in one exported constant (e.g. `TIME_TROUBLE`, `MIN_*` in `playerProfile`), not as literals in components.
- **`gameStore` emits `GamesChange` (`{ids}` or `{all:true}`).** UI patches incrementally (`applyGameChanges`); don't re-read the whole archive on every change.
- **Privacy:** usernames go only to Chess.com and Lichess, plus the user's own Supabase project when cloud sync is on; API keys stay in the browser and go only to their own service. No analytics or other third-party calls with user data.

## Generated data: don't hand-edit

| File | How to change it |
|---|---|
| `src/engine/performanceModel.json` | Refit with `scripts/calibration/` (see its README; skill `refit-performance-model`). |
| `src/data/puzzleBank.json`, `src/data/puzzles.ts` | Real Lichess puzzles only (CC0). Run `npm run validate:puzzles -- 14` (`--bank N` spot-checks the bank). |

Refit whenever the Stockfish version, depth (12), MultiPV (2) or the thresholds in `src/engine/grading.ts` change; stale weights give wrong ratings silently. Estimates are on the Lichess scale; bullet shows none. Dependabot bumps `stockfish`; treat a major bump as a calibration trigger (skill `upgrade-engine`).

## Testing

Vitest, tests in `src/__tests__/` or beside the source. Make logic pure and inject dependencies (e.g. pass a fake `analyze` adapter) rather than mocking modules. Never mock the engine for analysis tests: node tests that need it use the Worker shim spawning a child process (`scripts/smoke-engine.mjs`, `scripts/calibration/analyze.calib.ts`). Add a test with every bug fix.

## Working in this repo

- Never commit to `main`. Branch, open a PR, and wait: the owner approves each merge explicitly. Squash merge, delete the branch. One concern per PR.
- Parallel work: one git worktree per branch under `.claude/worktrees/<name>`, made with `npm run wt -- <name> [base]` (fetches, creates the branch from `origin/main`, symlinks `node_modules`, copies the engine). After merge: `npm run wt:rm -- <name>`. Never touch another worktree or the main checkout's working tree.
- After a merge, sync main: `git fetch --prune && git reset --hard origin/main`, then confirm `public/stockfish/` exists.
- Skills in `.claude/skills/`: `ship-pr`, `upgrade-engine`, `refit-performance-model`, `add-migration`, `browser-review`.
