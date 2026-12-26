# Newsroom handoff

Last reviewed 2026-12-26. See [AGENTS.md](AGENTS.md) for the repository workflow, [CHANGELOG.md](CHANGELOG.md) for dated work, and [README.md](README.md) for setup and tests.

## Checkout and publication

- `main` tracks `origin/main`. At the start of this review, the working tree was clean at `66aa1c4`, one commit ahead of the local upstream ref at `bb43bc1`. Use Git to refresh both refs before relying on this snapshot.
- Workflow checkpoint `v0-1.1.1-adopt-newsroom-workflow`. Publication requires explicit authorization. Remote publication and deployed versions were outside this review.

## Current capabilities and evidence

- The public homepage is `/`, and article links use `/اخبار-اقتصادی/<slug>`. The internal workspace starts at `/adminpanel` and redirects to `/adminpanel/news`. News and Settings are the working modules in the Persian RTL shell. The admin uses a shared reviewer on a trusted network.
- Editors can monitor sources, write or generate drafts, add lead images, and publish saved drafts. The public site renders `skin00`, `skin01`, and `skin02`, selectable in Settings. `skin01` is the fallback. The site API serves categories, settings, and published articles under `/api/v1/site`.
- The scheduled publisher uses the configured AI provider to rewrite or translate collected reports. Current daily caps are 20 stories for Iran and 10 for World.
- Routes, skin registration, and publisher configuration were checked in source on 2026-12-26. Browser behavior, live provider execution, database migration state, and deployment remain unverified for this checkout.

## Open gaps and next review

| ID | Gap and impact | Status | Evidence or next action |
| --- | --- | --- | --- |
| NEWS-01 | Browser coverage uses earlier routes and Google Trends controls. | Open | Review [the Playwright suite](tests/newsroom.spec.ts) against current navigation and fixtures before relying on it for release evidence. |
| NEWS-02 | Publishing and skin switching lack current runtime evidence. | Open | Use an isolated PostgreSQL database and fixture provider. Verify a saved draft publishes to `/`, its article link opens, each skin renders, and the scheduled publisher produces a story from eligible fixture reports. |

## Operational notes

- Review migration status and back up existing data before applying pending migrations. `20261225000000_auto_publish` truncates reports, events, trends, drafts, and articles with `CASCADE`. `20261224000000_publishing` adds publishing and `20261226000000_skins` renames the stored skin setting.
- Verify running services before starting another instance. Development defaults are Vite on port 80 and Nest on 3417. Compose maps PostgreSQL to 5433 by default. Swagger is at `/api/docs` on the API server.
- On Windows, run commands from the workspace root. Use `npm.cmd` if PowerShell blocks npm scripts. Read Persian files with UTF-8. If Prisma reports EPERM on its Windows DLL, stop only this project's API worker before generating the client, then restart it.
- Keep private environment files per machine. Follow the README for Docker Compose and LAN settings.

## Implementation notes

- `apps/web/src` contains TanStack Router, Query and Zustand state. Start with shell.tsx, workspace.tsx and views.tsx. The Tiptap editor stores plain text. Keep its delayed initialization and destroyed-editor checks.
- `apps/api/src/news` contains Nest controllers and services. Shared types live in `packages/shared/src`. Prisma and PostgreSQL are under `apps/api/prisma`. Apply migrations rather than resetting the database. The API prefix is `/api/v1/news`.
- The live catalog and collection code define the active sources and refresh behavior. Similarity and first observation help editors identify related coverage.

## News workspace decisions

- The News team works independently of a separate editorial management app. Keep this module self-contained with a rolling اخبار روز wire, a single ایجاد خبر action and اخبار تولیدشده. Do not add approvals, assignments or a separate production navigation hierarchy.
- source-navigation.tsx and workspace.tsx handle the source sidebar, time and group views, health and source filters. telegram.tsx renders individual channels. Retrieval is periodic, public and sometimes incomplete. Disabled, stale and partial coverage states are separate from publishing activity.
- news-maker.tsx handles the modal, source selection, manual articles, explicit AI generation and archive. One in-memory session survives minimization. The underlying newswire stays mounted. Save before reload. Suggestions use event membership and text similarity over a 48-hour window, with at most five results and no model call. Never auto-attach suggestions.
- API additions include source activity on GET /sources, filtered event coverage, GET /suggestions, GET /archive with search and cursor pagination, POST /drafts for manual writing and DELETE /drafts/:id. Draft updates can change sources. Deletion cascades to image and versions.

## AI and lead images

- Backend-only settings are `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` and optional `AI_API_STYLE`. See [the provider guide](ai-llm-howto.md). ai-provider.ts handles transport. ai-response.ts handles JSON and streamed responses, including SSE returned despite `stream: false`.
- ai.ts saves cited Persian text and versions first. Modes are standard, quick, detailed and attributed. Attributed mode adds a single «به نقل از» credit at the start of the lead. It needs usable material for every credited report. Other modes require at least one summary or body. Headline-only items can use pasted input or a public excerpt. Keep the writing mode and numbered links with text versions. Attributed previews and exports omit citation markers and links. `generateImage` defaults to false. A selected image job runs independently so editing can start right away.
- draft-images.ts creates an English brief from the saved article unless an editor supplies one. Send a separate Responses request with `gpt-6.3-astra` and the `image_generation` tool. Default to photographic briefs with `gpt-image-2.5-sunburst` at high quality, fall back to `gpt-image-2.5-flare` for transient failures. Settings can reverse this order. Preserve the PNG from `response.output_item.done` when the completed output is empty.
- photo-controls.tsx handles model and photo choices for generation and regeneration. GET /photo-references?ids=… tries selected photos and article metadata, related reports and live news search. Only collected public topic keywords may leave for search. GDELT availability varies. RSS search works independently. POST /photo-references accepts one multipart file up to 8 MiB. public-media.ts validates public targets and every redirect. photo-references.ts resizes and caches photos in memory for up to 30 minutes. Drafts keep provenance. Only the generated PNG is stored permanently. No reference or an unsupported input format can produce a disclosed text-only fallback.
- One DraftImage per draft stores PNG bytes, revision, model, prompt and editable descriptions. GET/POST/DELETE on `/drafts/:id/image` handle status, generation and removal. The revision URL serves PNG bytes separately. PATCH on the draft saves text and caption/alt together. Revision and job checks protect against stale writes.
- draft-image.tsx polls pending jobs and previews current edits and citations. The crop is presentation-only. A failed replacement keeps the previous image. Successful replacement clears its descriptions. No automatic credit label. Version history covers article text only. Jobs run in the API process and interrupted jobs can be retried after nine minutes.

## Historical verification (December 2026)

The following results were recorded before the later publishing and skin changes.

- Prisma migration `20261220000200_draft_image` applied to the local DB and tested on empty PostgreSQL. Original PNG bytes and caption survived an isolated database container restart.
- For v0-1.3.0, applied both new migrations locally and regenerated Prisma. The old seeded illustration style switches to photography and legacy reviewer profiles start on Sunburst at high quality. Type checks, builds, 16 backend tests and 12 Chrome tests passed. The Vite main JS chunk warning remains at roughly 511 kB. Verified the maker at 1366, 1024 and 420 pixels. Browser tests use the fixture provider.
- Compared live Flare and Sunburst with the bundled Tehran photo. Both returned PNGs with high quality requested. See ai-llm-howto.md. Verified live reference discovery from ISNA and a Tehran Times image found via live search for a photo-less Reuters headline. No public search result is guaranteed. Check photo rights and factual suitability before use.
- A separate Compose stack with cached runtime images and mounted production builds served a fixture PNG through Nginx before and after an API restart. A fresh Docker build failed downloading the Debian package index (apt exit 100). Retry the standard Compose build with working registry and Debian access before LAN rollout. The LAN host was not updated.
