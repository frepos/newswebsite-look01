# Newsroom handoff

Last reviewed 2026-12-29. See [AGENTS.md](AGENTS.md) for the repository workflow, [CHANGELOG.md](CHANGELOG.md) for dated work, and [README.md](README.md) for setup and tests.

## Website settings

The [settings panel](http://localhost/adminpanel/settings) shows floating save and discard actions while website settings have pending edits. Saving opens the existing confirmation dialog. Chrome checks at 1440px and 390px verified visibility. Browser-intercepted writes verified retry, success and cancellation without changing live settings.

## Default skin

`skin01` keeps the first three cards and displays later stories in compact bars with 4px gaps. Chrome verified the live homepage and Iran category at 1440px and 390px, including pagination, article links, long headlines, and the missing-image fallback. Typecheck, all 35 tests, and the build passed. The build reported the existing bundle-size warning.

## Local image-render recovery

The localhost News editor retries HTTP 403 and 502 from the direct Images API through the configured provider's Responses image tool with Astra and Sunburst. A synthetic live render reproduced HTTP 403 on Images and returned a valid PNG through Responses. The local API health check passed. The draft from the screenshot still awaits an editor retry.

## Checkout and publication

- On 2026-12-29, GitHub `main` and the peeled `v0-3.1.2-floating-save-bar` tag were verified at `6683751` after the authorized push of all four commits since the baseline.

- The verified newsroom baseline is `v0-3.0.0-correct-newsroom-baseline`. The user authorized publication of `main` and the matching tag to its upstream, `origin`.
- GitHub `main` and the peeled baseline tag were both verified at `5b94b9f` on 2026-12-29.

## Round 1.5 verification

- The [editorial dashboard](http://localhost/adminpanel/news?view=desk) shows the estimated next evaluation, rolling quota availability, five-minute scheduler activity, publisher health, and recent failure reasons. Chrome verified the Persian layout, both capture windows, and reload.
- Requeued 18 recent incomplete captures in bounded batches through the existing worker. The latest 20-per-publisher sample reached IRNA 20/20, ISNA 19/20, and Tasnim 20/20. Older failures remain visible in the rolling 24-hour view. First attempts receive priority over retry work.
- The initial 24-hour failure breakdown was 284 generic processing errors, four coverage or citation rejections, and two provider errors. The last failure in that snapshot preceded the Round 1 publication cohort. The older generic records lack a specific cause. A coverage rejection after attempted correction now holds the job until its evidence changes or an editor retries it.
- One newly discovered Tasnim report completed through the worker and had a single saved capture version. Historical success records do not distinguish first-attempt success from eventual recovery. The remaining ISNA sample item was an excerpt with a retry scheduled.
- Chrome verified eight distinct new public articles and their source links. Seven displayed photographs. The wheat and drug subsidies article used the ISNA site logo as its image URL, so the public API now suppresses that placeholder while still serving real photos. The new articles cite IRNA and ISNA. Tasnim has eligible queued jobs and verified earlier publications.
- After the final API restart, the scheduled 16:01:42 Tehran evaluation completed and moved the next estimate to 16:06:42. A live coverage rejection entered the held state at 15:59:52 Tehran and had no automatic retry scheduled by the failure handler.
- Typecheck, all 35 tests, and the production build passed. The build emitted the existing bundle-size warning.
- The review uses captured article bodies where available. Word counts exclude generated headlines and source leads. The audit checks source attribution, the published lead, selected facts and figures, and coverage depth. Earlier automatic Tasnim output is included for variety.

| Published article | Source | Source → published words | Editorial note |
|---|---|---:|---|
| [Wheat and drug subsidies](http://localhost/اخبار-اقتصادی/f6e9847d) | [ISNA](https://www.isna.ir/news/1405100804711) | 434 → 326 | Retains the wheat allocation, policy uncertainty, and development funding context. |
| [Budget deliberations](http://localhost/اخبار-اقتصادی/029082e2) | [IRNA](https://www.irna.ir/news/86362678) | 93 → 114 | The source headline supplies the two budget figures. The captured body offers little supporting context for either. |
| [Energy efficiency policy](http://localhost/اخبار-اقتصادی/3d798ab3) | [ISNA](https://www.isna.ir/news/1405100804597), [IRNA](https://www.irna.ir/news/86362408) | 245 + excerpt → 210 | Retains the policy shift and its three priorities. The IRNA text was limited to a summary in the audit. |
| [Poultry weight targets](http://localhost/اخبار-اقتصادی/3895db68) | [IRNA](https://www.irna.ir/news/86362523), [ISNA](https://www.isna.ir/news/1405100804527) | 766 + excerpt → 526 at publication | Explains production capacity and export figures. The complete ISNA text became available later. |
| [Cooperative court branches](http://localhost/اخبار-اقتصادی/6fcded5c) | [Tasnim](https://www.tasnimnews.ir/fa/news/1405/10/08/3784038) | 434 → 202 | Retains the 93 branches and summarizes related labor and housing priorities. |
| [Digital rial architecture](http://localhost/اخبار-اقتصادی/0e835874) | [Tasnim](https://www.tasnimnews.ir/fa/news/1405/10/08/3784036) | 889 → 525 | Substantial account of the move to distributed operation and its dependencies. |
| [Dollar remittance rates](http://localhost/اخبار-اقتصادی/627cfe38) | [Tasnim](https://www.tasnimnews.ir/fa/news/1405/10/08/3784011) | 326 → 199 | Clear lead, retains the main rate, its change, and selected exchange-rate comparisons. |
| [Special deposit certificates](http://localhost/اخبار-اقتصادی/1ed3048d) | [Tasnim](https://www.tasnimnews.ir/fa/news/1405/10/08/3784062) | 1,640 → 298 | Retains the cap, early redemption rate, and distinction from ordinary deposits. Policy discussion is compressed. |
| [Cold-weather relief funding](http://localhost/اخبار-اقتصادی/2d74f483) | [Tasnim](https://www.tasnimnews.ir/fa/news/1405/10/08/3784031) | 214 → 163 | Names the recipient, amount, three provinces, and oversight. |
| [Poultry exports](http://localhost/اخبار-اقتصادی/2a12f077) | [Tasnim](https://www.tasnimnews.ir/fa/news/1405/10/08/3784020) | 1,328 → 666 | Substantial coverage retains both export figures and explains processing and storage. |

## Round 1 newsroom recovery

- The checkpoint includes the source capture, reader, presentation, and prompt changes verified together in the running localhost workspace. The API on port 3417 uses the local PostgreSQL database. All 18 migrations are applied and the admin prompt endpoint responds.
- The capture worker uses Chromium for IRNA and ISNA and can fall back to Chromium when Tasnim's direct fetch yields incomplete reporting. It uses the existing capture queue, source versions, photo handling, and publication checks.
- Live capture sample passed with 5/5 complete reports each from IRNA, ISNA, and Tasnim. The beginning, middle, and end of `cmy8mbdbl007uuatwjj5exj56`, `cmy8j7n2l0025uaus7xn1daid`, and `cmy8mofm70089uatwj0c4hhee` matched the rendered originals. All three are readable in the admin after reload. The captured texts remained available after a feed refresh and the API's development restart.
- The live Iran desk has an eight-article rolling hourly limit. Track new publications using their public publication timestamps and source attribution. The existing writing prompts, model, and editorial checks are active.
- At 15:21 Tehran, the automatic desk published the first post-change article, [Poultry weight targets](http://localhost/اخبار-اقتصادی/3895db68). It used the complete 766-word IRNA report and a complementary ISNA excerpt to produce a 526-word article. Chrome verified the public page, both source links, and the lead photograph.
- The scheduled 15:25 Tehran cycle published [Energy efficiency policy](http://localhost/اخبار-اقتصادی/3d798ab3) and [Cabinet budget deliberations](http://localhost/اخبار-اقتصادی/029082e2). Chrome verified their public pages, source links, and lead photos. The hourly cap was reached again at three new post-change articles.
- Round 1 delivery evidence includes three post-change publications and one subsequent scheduled cycle. Two additional post-change publications remain to be verified. The unchanged rolling cap makes the 15:35 and 15:50 Tehran cycles the earliest with two additional slots on this run. Automatic production remains enabled.
- `npm run typecheck`, `npm test` (31 passed), and `npm run build` passed. Vite emitted a bundle-size warning. The Docker browser installation is configured and has not been built in this session.

## Current capabilities and evidence

- The publisher capture worker queues direct Iranian and international reports as they arrive and stores verified article text, metadata and versions. It ranks events for the archive, with defaults of 40 Iran and 25 world events per Tehran day, up to three complementary reports per event, and additional retention for editor selections and published sources. The archive stores the lead photo for production and the reader. The automatic desk requires verified full reporting for articles, can issue a verified breaking brief, and revisits that brief after full capture. Long or high-risk articles receive independent review, as does a 10% sample of the remaining full articles.
- Applied `20261228010000_source_capture` to the local newsroom database after rehearsal in an isolated PostgreSQL schema. The recovery audit inspected 42 short stories. Two passed review and were revised in place. Two were held for unsupported numeric values. The Ghalibaf article ending in `e79360ce` still has only excerpts because the cited IRNA and ISNA pages did not serve their full text. The capture and writing changes are in the working tree. Overlapping in-progress changes preclude a clean standalone checkpoint.

- The three News sidebar source groups start collapsed on page load and can be expanded independently. Verified in live Chrome.

- The editorial desk is labeled «پنل سردبیری» in the heading, breadcrumb, and sidebar. Story actions align to the left edge of their rows. Verified in live Chrome at desktop and narrow widths.

- The wire and desk use direct publisher reports. Google News runs in the background for recovery leads and queue tie-breaks. The localhost API runs the publisher update from `.review/news-settings-publisher-live` using the active News Settings schema. The Financial Times brief ending in `13be54ad` was revised in place using its verified Middle East feed. FT returned a security-verification page for the article, so the verified lead and original link are live.
- The live Settings page now has a full-width presentation panel with separate layout, typography, and production controls. The independent production settings cover automation, opening attribution, format, image choices, and separate writing and translation models. Editors review the changed values before confirming. The live database has migration `20261227030000_independent_news_settings`, and the API on port 3417 runs `.review/news-settings-live-409de8b` with the previously deployed provider. The live layout and ISNA selection carried over. Add approved model IDs through `NEWS_TEXT_MODELS`. Switch on `NEWS_PRESENTATION_GENERATED_IMAGES` after verifying provider access. The source changes remain unstaged because the checkout contains concurrent News work.

- The public homepage is `/`, and article links use `/اخبار-اقتصادی/<slug>`. The internal workspace starts at `/adminpanel` and redirects to `/adminpanel/news`. News and Settings are the working modules in the Persian RTL shell. The admin uses a shared reviewer on a trusted network.
- All three public skins show the original publication time and display «آخرین به‌روزرسانی» for revised articles. The public story-format badges and featured fallback «گزارش ویژه» have been removed. The desk still uses its original formats for publishing and follow-ups. Chrome verified all skins on the live site and the editor-to-public flow in an isolated schema.
- Editors can monitor sources, write or generate drafts, add lead images, and publish saved drafts. The public site renders `skin00`, `skin01`, and `skin02`, selectable in Settings. `skin01` is the fallback. The site API serves categories, settings, and published articles under `/api/v1/site`.
- The desk evaluates every five minutes. Iran allows 80 stories/day, 8/hour and 160 calls/day. World allows 50/day, 5/hour and 100 calls/day. See [README.md](README.md) for controls and manual takeover.
- Typecheck, production build, 19 unit tests, 13 Chrome tests and PostgreSQL integration passed. Rehearsed the migration with 4,045 reports and 15 published stories before upgrading development. At 12:43 Tehran, 21 stories were visible. Review .review/desk-24h.json after 2026-12-28 11:49:30 Tehran for publication volume and quality signals.

- News AI usage at `/adminpanel/news?view=ai-usage` tracks provider attempts and completed work. The additive migration passed on a seeded demo schema. Set provider-specific `NEWS_AI_RATES_USD` on the server for estimates. See [the provider guide](ai-llm-howto.md#news-ai-usage-estimates). The live schema has not been migrated for this feature. The full working tree passed typecheck and build. The feature-only checkout passed the browser suite and still has the baseline `ipaddr.js` type error in `public-media.ts`.

- `v0-2.2.0-mini-lead-images` uses the direct Images API with GPT Image 1 Mini at medium quality. Fixture tests cover generation, reference photos, usage, and manual publication. The configured provider returned HTTP 403 on the live smoke test. The running app stayed on its previous release. Verify Images API access before rolling out this change.

- The first presentation release ran from `.review/news-presentation-live-409de8b` and applied migration `20261227020000_presentation_bundle`. The licensed IRANSansX and FaNum webfonts are pending, so the ISNA and Tasnim typography uses a Vazirmatn fallback until those files are installed. Use the live site for future previews and browser verification.

## Open gaps and next review

| ID | Gap and impact | Status | Evidence or next action |
| --- | --- | --- | --- |
| NEWS-01 | Browser routes and fixtures | Verified | Updated navigation and demo tests passed in Chrome. |
| NEWS-02 | Publishing and skin switching | Verified | Tested manual publishing, withdrawal and all three skins. Verified live automated publication in both sections. |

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
