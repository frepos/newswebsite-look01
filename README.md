# اتاق خبر · Newsroom

Persian RTL workspace for public-source monitoring, editorial investigation, and source-based drafting. News is the first operational module in the shared shell.

## Instructions and how to

### Start the app (without Docker)

1. Start PostgreSQL, because the API stops with `Can't reach database server` if it is not running. In PowerShell **run as Administrator**:

   ```powershell
   Get-Service postgresql*                  # shows the exact service name and status
   Start-Service postgresql-x64-16          # use the name shown above
   Test-NetConnection 127.0.0.1 -Port 5432  # TcpTestSucceeded should be True
   ```

   If PostgreSQL was not installed as a Windows service, start it with its data folder instead: `pg_ctl -D "<data-folder>" start`.

2. From the project folder:

   ```powershell
   npm run dev
   ```

3. Wait for `Nest application successfully started`, then open <http://localhost/> (website) or <http://localhost/adminpanel> (admin). `ECONNREFUSED` lines before that message only mean the API is still starting.

Stop the app with `Ctrl+C`.

Publisher capture uses Chromium for IRNA and ISNA and can fall back to it for Tasnim. For local installs with Google Chrome, the API can use that browser. To install Playwright's Chromium, run `npx playwright install chromium` from the project folder. The Docker API image installs Chromium and its system dependencies during the build.

### After pulling or changing code (without Docker)

```powershell
npm install           # picks up any new packages
npm run db:generate   # rebuilds the database client to match the schema
npm run db:migrate    # applies new database changes
npm run dev           # starts the API and the website
```

### Before committing

```powershell
npm run typecheck     # the Docker build fails on type errors that `npm run dev` ignores
npm run dev
```

Check that <http://localhost/> shows news, a story opens, and switching skins works under تنظیمات at <http://localhost/adminpanel>. A passing type check does not prove the pages work.

### Commit and publish

Follow the [repository workflow](AGENTS.md) for staging specific files, checking the staged diff, creating a versioned local commit and annotated tag, and publishing when authorized.

### Good to know

- Run either the Docker or the non-Docker version, not both: each uses port 80.
- Ignore the Prisma and npm update notices for now. A major Prisma upgrade can break the app and should be done on its own.
- `npm run db:migrate` can change or erase data. Read new migration files and back up anything you need first.

## Quick start (Windows, no Docker)

Needs Node.js 22.12+ and PostgreSQL 16.

1. Create the database once, in SQL Shell (psql):

   ```sql
   CREATE USER newsroom WITH PASSWORD 'newsroom_dev';
   CREATE DATABASE newsroom OWNER newsroom;
   ```

2. Copy `apps/api/.env.example` to `apps/api/.env` (the only settings file you need) and set:

   ```
   DATABASE_URL=postgresql://newsroom:newsroom_dev@127.0.0.1:5432/newsroom?schema=public
   AI_BASE_URL=https://your-provider/v1
   AI_API_KEY=your-key
   AI_MODEL=your-model
   AI_API_STYLE=chat
   ```

3. From the project folder:

   ```powershell
   npm install
   npm run db:generate
   npm run db:migrate
   npm run dev
   ```

- Website: <http://localhost/>
- Admin panel: <http://localhost/adminpanel> (no sign-in; skins are chosen under تنظیمات)

After pulling changes, run step 3 again. Port 80 must be free. Automatic publishing needs the AI settings.

## Quick start (Docker)

Needs only Docker Desktop (or Docker with Compose) and internet access. Node.js and PostgreSQL are not needed.

1. Get the project: `git clone <repository-url>`, then open the project folder.
2. Copy `apps/api/.env.example` to `apps/api/.env` and set `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` and `AI_API_STYLE`. This file is not in Git, so bring it to each machine yourself. Compose sets the database address for you.
3. Run:

   ```powershell
   docker compose up -d --build --wait
   ```

- Website: <http://localhost/>
- Admin panel: <http://localhost/adminpanel>
- Logs: `docker compose logs -f api`
- Stop: `docker compose down` (data is kept; adding `-v` erases it)
- Update: `git pull`, then run step 3 again. Database migrations apply on startup.

Port 80 must be free, so stop `npm run dev` first. The Docker database starts empty and is separate from a locally installed PostgreSQL.

### Open it from other devices on your network

Create a `.env` file in the project root containing `NEWSROOM_BIND_IP=<this PC's LAN address>`, then run step 3 again. There is no sign-in, so use only a trusted network.

If you need a proxy, use `HTTPS_PROXY=http://host.docker.internal:<port>` in `apps/api/.env`; `127.0.0.1` points to the container itself.

## Develop locally (with a Docker database)

Install Node.js 22.12 or newer and start Docker. From the workspace root in PowerShell:

```powershell
npm install
Copy-Item apps/api/.env.example apps/api/.env
docker compose up -d --wait db
npm run db:generate
npm run db:migrate
npm run dev
```

Keep an existing private `apps/api/.env` when repeating setup. Open [the website](http://localhost/), [the admin panel](http://localhost/adminpanel) and [Swagger](http://127.0.0.1:3417/api/docs). Both development services bind to localhost. To use a different API port, set `PORT` in the backend env and `NEWSROOM_API_ORIGIN` in the shell that launches Vite.

The initial collection starts with the API. The News feed exposes a manual update and displays a banner when new reports can be loaded. Open **مدیریت منابع** for individual publisher feed status and coverage gaps. The wire collects from publisher feeds, public Telegram channels, and verified publisher articles. Google News leads appear in Discovery. When a lead matches a configured publisher's article, the collector verifies the headline on the publisher's site before using its reporting. A recent Discovery match can break a tie between eligible stories with the same editorial score.

## Working in News

Open **اخبار روز** for a rolling newswire with Tehran date dividers. The source sidebar groups IRNA, ISNA, Tasnim, two Telegram channels and four international publishers. Click a group name to filter and its chevron to collapse. Each count shows unread reports. Hover over a source or open **وضعیت منبع** to distinguish the last successful check from the latest publication. A successful check covers only what the public feed exposes.

**تازه‌ترین** lists individual reports. **گروه‌بندی** shows up to 80 recent event groups under the same filters. Open a Telegram source for its message timeline. The four international publishers require a whole-word match for Iran, Tehran or Hormuz in the headline or summary. **ابزارهای بیشتر** keeps broader Google discovery, Trends, Intel, watches, saved searches, source groups and manual entry available separately.

Select up to twelve reports or open an item and choose **ایجاد خبر**. The news maker suggests related coverage without calling AI. Write directly or explicitly choose **تولید با هوش مصنوعی**. Minimize the window to gather more sources. Save before refreshing or leaving the browser because unsaved work lives in the open tab. **اخبار تولیدشده** is the searchable archive for editing, previewing, copying, downloading and deleting saved articles.

Existing local installs need `npm run db:migrate` and `npm run db:generate` before restarting development servers. The migration adds a computed PostgreSQL column that filters existing international coverage without deleting reports or breaking saved citations.

## AI and demo mode

Fill in `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` in `apps/api/.env`, then restart the API. Use the provider’s OpenAI-compatible base URL, commonly ending in `/v1`. The backend uses the Responses API and supports both JSON and server-sent events. In the default `AI_API_STYLE=auto` mode, it tries Chat Completions if the Responses endpoint is unavailable. Set `AI_API_STYLE=chat` for a Chat Completions-only provider. Generation sends the selected reports to the provider. The UI shows a configuration notice until all three settings are present.

### Writing modes

The maker starts in **استاندارد**. Choose **سریع** for a short lead and one paragraph, **تفصیلی** for supported detail and context, or **به نقل از** for a retelling in original Persian wording. The latter opens the lead with one publisher credit, for example «به نقل از ایرنا و ایسنا، …». Only the selected reports supply evidence. The editor keeps numbered links. Attributed previews, copies and downloads omit the reference numbers and source appendix. Changing the selector controls the next generation. Saving an edit keeps the article’s original mode.

For headline-only sources, the backend tries the public article description or opening paragraph. Use **افزودن متن منبع** to paste up to 6,000 characters per headline if needed. Attributed writing needs material from every credited source. Other modes require at least one report with usable text. Pasted material is sent for that generation and does not modify the collected report. Review facts, names, dates, numbers and attribution before publishing.

### Lead images and preview

An editor can choose **تولید تصویر اصلی** when generating a draft or request an image from an open draft. The automatic publisher uses available source images and never requests a generated image. The article is editable while its image is prepared. The backend sends the headline, lead and a body excerpt to the text model for an English brief. It then requests a PNG through the configured provider's Images API. The provider and API key need access to `gpt-image-1-mini`. Image generation is billed separately from the brief.

New images use **GPT Image 1 Mini** at medium quality. Settings control the photographic or illustration style, automatic references, live photo search, and wide or square display.

The automatic reference picker tries the selected reports’ photos and public article metadata, then related reports. Without a match it can search recent public news from GDELT and RSS feeds, including Tehran Times, Al Jazeera and CNBC for English topics. Only topic keywords from collected public headlines go to search. Availability varies. Search results supply visual context only. Check the thumbnail and source before generating, choose a different candidate, upload a JPEG, PNG or WebP up to 8 MiB, or choose **فقط شرح تصویر**. Images need at least 360 × 200 pixels in either orientation. Use images you have permission to share with the configured provider. The server resizes the reference and removes metadata. Uploads and fetched references expire from the API’s memory after 30 minutes or earlier on eviction or restart.

The provider receives a reference and a brief requesting a fresh composition. If the reference is unavailable or the provider rejects the image input format, the image controls indicate a text-only result. Check the result for misleading details. A generated photograph cannot document what actually happened. The displayed crop leaves the original PNG intact. The image controls let you download, remove, retry or edit the brief. An empty brief uses the latest saved article. A new image replaces the previous image and clears its caption and alternative text only after successful generation.

Use **پیش‌نمایش خبر** to read the current article including unsaved edits and citations. **ذخیره ویرایش** saves text and optional image descriptions. Each draft has one current image in PostgreSQL. Article version history tracks text. A server restart preserves completed images. An interrupted generation can be retried after its nine-minute timeout.

### Editorial desk

Open /adminpanel/news?view=desk to review decisions, sources and revisions or pause automation. The existing maker supports original reporting and manual publishing. Taking over an automated story protects human edits. Withdrawal and deletion suppress automatic republication.

Every five minutes the live desk evaluates Iran and World separately. Normal delays are 10 and 5 minutes respectively. A verified high-priority headline with a substantive lead can appear as an attributed brief. Headlines alone go to review. The desk checks available publisher pages for fuller reporting and can expand a brief at its existing article URL. Editors can add a cleared lead image. Check sources when reviewing generated copy. Automated checks cannot verify every claim.

| Section | Stories/day | Stories/hour | AI calls/day |
| --- | --- | --- | --- |
| Iran | 80 | 8 | 160 |
| World | 50 | 5 | 100 |

These are ceilings. Configure `DESK_IRAN_DAILY`, `DESK_IRAN_HOURLY`, `DESK_IRAN_CALLS`, `DESK_IRAN_DELAY` (minutes) or their WORLD equivalents. Set `DESK_TIER_A` and `DESK_TIER_B` as comma-separated source IDs. The public feed at /api/v1/site/feed uses cursor pagination.

### Demo mode

For an offline walkthrough, run `npm run db:demo`, set `NEWS_MODE=demo`, and restart the API. The sample reports and trends are labeled and isolated from live collection. Return to `NEWS_MODE=live` for current reports. Both modes use one local reviewer profile.

The demo photograph, [North of Tehran Skyline view](https://commons.wikimedia.org/wiki/File:North_of_Tehran_Skyline_view.jpg), is by Ninara and licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Its display is cropped in the reader.

## Verify

Use a disposable migrated PostgreSQL database for browser tests. Set `DATABASE_URL` in the test shell before seeding demo data. For the desk integration test, migrate a separate empty local database named `newsroom_desk_test` and set `DESK_TEST_DATABASE_URL` to its connection URL. Run in live mode with fixture requests.

```powershell
$env:NEWS_MODE = 'live'
$env:TS_NODE_PROJECT = 'apps/api/tsconfig.json'
node -r ts-node/register tests/desk.integration.ts
```

Run the standard checks in the browser test shell.

```powershell
npm run typecheck
npm test
npm run build
npm run db:demo
npm run test:e2e
```

The browser tests use installed Chrome, isolated local ports, and a test OpenAI-compatible endpoint. They exercise persisted reader actions, lineage, the world view, watch alerts, and draft generation without an external AI key.

## News presentation bundle

Open Settings to choose the public layout and typography, and to configure News production. Automatic publishing, opening attribution, article format, source images, and the default for editor-started image generation can each be set independently. Selecting **ثبت تغییرات** opens a review of the changed values before saving. The installation defaults are Skin 01, the original typography, automatic attributed production, evidence-based format selection, and source images.

Run `npm run db:migrate` before starting the updated API. The independent settings migration preserves the existing layout, font, and equivalent production behavior. Writing and headline translation both default to `gpt-6.2-sol`. To make other supported models available for either task, set `NEWS_TEXT_MODELS` to a comma-separated list of provider model IDs. Set `NEWS_PRESENTATION_GENERATED_IMAGES=true` after verifying image provider access. The generated-image setting preselects the option in new editor drafts. Automatic publishing can inherit a source photo when enabled.

The Hamshahri preset bundles the open-source Vazir v30.1.0 webfonts. For the ISNA preset, add the licensed `IRANSansX-Regular.woff2`, `IRANSansX-Medium.woff2`, and `IRANSansX-Bold.woff2` in `apps/web/public/fonts/iransansx/`. For Tasnim, add the corresponding `IRANSansXFaNum-*` WOFF2 files in `apps/web/public/fonts/iransansx-fanum/`. The measured typography still applies with Vazirmatn while a font is unavailable. Settings shows when it is using that fallback.
