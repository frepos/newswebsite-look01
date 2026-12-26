# Working on the newsroom

## Resume work

1. Inspect the working tree, active branch, upstream, recent commits, and tags. Check the recorded baseline against Git.
2. Read [HANDOFF.md](HANDOFF.md) and the latest relevant entry in [CHANGELOG.md](CHANGELOG.md). For product work, check the affected user journey, open gaps, and what has been verified. Continue within the user's current scope.
3. Use [README.md](README.md) for setup and operating instructions. Check the current code when documentation and implementation disagree.

## User preferences

- The audience is a Persian-speaking internal editorial team. Prioritize a polished RTL desktop and laptop experience, legible Persian text, and safe editing. Preserve original foreign-language headlines and proper direction for English and URLs.
- Keep the shared application shell reusable. News is a self-contained monitoring tool for a separate News team. Prioritize the nine-source newswire and a simple creation modal. Editorial management lives in another application. Leave unrelated modules unchanged unless requested.
- Respect the requested phase. For thoughts or planning only, leave the code and Git history untouched. For implementation, finish and verify the change. Keep user updates concise.
- Do not add an automatic AI label, badge, caption or watermark beside generated images. Captions and alternative text belong to the editor.

## End of a meaningful implementation run

1. Verify the change. Run relevant tests from the root. For cross-stack changes use `npm run typecheck`, `npm test`, `npm run build`, and `npm run test:e2e`. See README for the demo database and Chrome requirements.
2. Update [HANDOFF.md](HANDOFF.md) when the current state, verification, publication instruction, blocker, or next step changes. Add a brief entry to [CHANGELOG.md](CHANGELOG.md) for a meaningful change, decision, or blocker. Record Tehran time (`Asia/Tehran`), elapsed time, starting point, outcome and verification, and the next step. Mark estimates with `About` and unknown durations with `Unrecorded`.
3. Choose the highest applicable version increment from the latest release evidenced by Git, including legacy version separators in tags or commit subjects. Use `v0-<significant>.<major>.<minor>-<short-title>` with a short English title in lowercase hyphenated words. Increment `significant` for a milestone, `major` for a substantial feature, or `minor` for a smaller change. Reset lower positions to zero.
4. Review `git status --short --branch`, the diff, and exactly what will be staged. Stage only relevant changes. Preserve unrelated user edits. Never stage private env files, credentials, generated output, database contents, review artifacts, or test traces. Check `git diff --cached --check`.
5. Commit locally with the version name as the subject and a brief summary as the body. Check any existing tag with that name before creating the matching annotated local tag. Verify HEAD and the tag resolve to the same commit. Respect any active hold on committing. Skip empty commits, unfinished changes that cannot be safely checkpointed, and purely conversational runs.
6. Report the local version, verification, and any limitations. Mention any work deliberately left uncommitted.

## Publication

Push only with explicit authorization. Follow the latest publishing instruction, push the intended branch and its matching tag, verify both remote refs, and record the outcome in [HANDOFF.md](HANDOFF.md).

## Operational care

- Keep the backend key in private `apps/api/.env`. Never print keys or put secrets in client bundles, logs, prompts, docs or examples. Use the fixture provider for repeatable tests. Live generations can incur charges.
- Keep host-specific LAN settings in the private root `.env`. Run tests against demo data. Avoid resetting or deleting existing databases or volumes.
- Read `ai-llm-howto.md` before changing the provider integration. Preserve both ordinary JSON and streamed responses. Keep the Tiptap editor lifecycle guards.
