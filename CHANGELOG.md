# Work log

Use Tehran time (`Asia/Tehran`). Group related work in one row per meaningful run. Mark elapsed estimates with `About` and unknown durations with `Unrecorded`.

| When | Elapsed | Starting point | Outcome and verification | Next step |
| --- | --- | --- | --- | --- |
| 2026-12-27 08:58 +03:30 | About 5 min | `main` at `4c7fd4c` | `v0-1.1.2-remove-unused-code` removed unused TypeScript bindings, CSS and two dependencies. Enabled unused local and parameter checks. Typecheck, 16 tests, production build and fixture-backed Chrome checks passed before and after. | Verify database-backed publishing in isolation. |
| 2026-12-26 16:28 +03:30 | Unrecorded | `main` at `66aa1c4` | Adopted the newsroom resume and release workflow in `v0-1.1.1-adopt-newsroom-workflow`. Checked the handoff against local Git and current routes, skins, publishing code, and test sources. Checked Markdown links and the documentation diff. | Review the public site and publishing flows in an isolated environment. |
