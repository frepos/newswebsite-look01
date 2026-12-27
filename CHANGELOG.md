# Work log

Use Tehran time (`Asia/Tehran`). Group related work in one row per meaningful run. Mark elapsed estimates with `About` and unknown durations with `Unrecorded`.

| When | Elapsed | Starting point | Outcome and verification | Next step |
| --- | --- | --- | --- | --- |
| 2026-12-27 14:26 +03:30 | Unrecorded | `main` at `5827275` | Added the Persian News AI usage report with tokens, retries, model and task breakdowns, completed work, and server-priced estimates. The working tree passed typecheck, build and 24 unit tests. All 14 Chrome tests passed on the working tree and the feature-only checkpoint. The isolated checkpoint retains a baseline type error in `public-media.ts`. Tested the additive migration on seeded demo data. | Apply the additive migration before deployment and set the server rate card for USD estimates. |
| 2026-12-27 12:45 +03:30 | About 2 h 45 min | `main` at `1f78b11` | `v0-2.0.0-editorial-desk` added autonomous publishing, human overrides, revision history and paginated coverage. Rehearsed and applied the development migration. Typecheck, build, 19 unit tests, 13 browser tests and PostgreSQL integration passed. Both sections published live. | Review the first 24 hours on December 28. |
| 2026-12-27 08:58 +03:30 | About 5 min | `main` at `4c7fd4c` | `v0-1.1.2-remove-unused-code` removed unused TypeScript bindings, CSS and two dependencies. Enabled unused local and parameter checks. Typecheck, 16 tests, production build and fixture-backed Chrome checks passed before and after. | Verify database-backed publishing in isolation. |
| 2026-12-26 16:28 +03:30 | Unrecorded | `main` at `66aa1c4` | Adopted the newsroom resume and release workflow in `v0-1.1.1-adopt-newsroom-workflow`. Checked the handoff against local Git and current routes, skins, publishing code, and test sources. Checked Markdown links and the documentation diff. | Review the public site and publishing flows in an isolated environment. |
