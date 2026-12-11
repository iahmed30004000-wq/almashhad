# AGENTS.md — Almashhad («المشهد»)

Rules for every agent and every person who changes this repository. They are the owner's rules (Zaki); a diff never loosens them.

## What this is

«المشهد» is the brain of Ahmad's ad-video content: reference links, clips, hooks, foreign shots («لقطات دخيلة»), product videos,
endings/CTA, selling points and winning combinations, shown as a cosmic web (universe → product cluster → library → item → neuron).
It is **not** read-only: it will be active (actions are drawn but disabled in stage 1). The media buyer stays the place for ads and
numbers; tasks stay in the media buyer. Stage 1 is the look only, with invented data.

Structure is always **universe → product cluster → library → item**. A product is its own cluster; what belongs to no product lives
in the «عام» cluster. The product name and the library name stay visible (breadcrumb). The list of products and libraries is data
(`src/data/catalog.json`), never code. There is no «المشاهير» library anywhere. The only lock is the duplicate lock (a later stage).

## Owner rules (Zaki)

1. **Branch and pull request only.** Never push to `main`. One branch and one pull request per stage; the definition of done is at
   the top of the pull request description.
2. **CI green before merge** (typecheck · lint · test · secrets scan · build · browser smoke · image health check).
3. **No customer data to any external model.** No name, phone or address of a customer in a prompt, a fixture, a log or a test.
4. **No secrets in the repository.** `.env.example` has names only. `npm run scan:secrets` must stay clean.
5. **The three reviewer subagents run before opening and before merging every pull request**: `code-reviewer`,
   `performance-engineer`, `security-auditor` (`.claude/agents/`, adapted from VoltAgent, MIT). Their blockers are fixed first.
6. **Nothing the owner may want to change is fixed in code.** Colours, speeds, sounds, which libraries show, thresholds, quality
   steps, the list of products and libraries: all are settings (`src/settings/schema.ts`) or data (`src/data/catalog.json`).
7. **Arabic, right-to-left interface**, plain Jordanian wording, Western digits; strings live in `src/i18n/ar.ts`.
8. **Never touch Coolify** from a session. The address (mashhad.zakiai.io), DNS and deployment are set up separately.
9. **Stay in the stage.** Anything outside it goes in the pull request's NOTICED list, not in the diff.
10. **Every task «المشهد» opens gets a card on Zaki Workspace with an owner** (later stage). The design of that hook is in
    `docs/zaki-task-hook.md`; stage 1 draws only a disabled placeholder.

## Commands

```bash
npm ci
npm run dev            # http://localhost:5173
npm run typecheck && npm run lint && npm test
npm run scan:secrets
npm run check:numbers  # no business number in server code (a number is a setting, or marked «تقني: reason»)
npm run build          # dist/ — runs offline, even from file://
npm start              # serves dist/ on :3000 with /api/health
npm run smoke          # real Chromium on the built site: every level, every switch, zero console errors
npm run capture        # video + screenshots into capture-out/ (approved ones go to media/)
```

## Layout

- `src/data` invented data and maths (`catalog.json`, `model.ts`) · `src/settings` schema + store · `src/scene` WebGL (depth model,
  layers, post, quality) · `src/audio` synthesised sound (no files) · `src/ui` DOM · `src/app.ts` is the only place they meet.
- `server/` static server + `/api/health` + sign-in (`auth.mjs`) + Postgres (`db.mjs`, `migrations/`) + `cli.mjs`; strict CSP. See `docs/BACKEND.md`, `docs/BACKUP.md`; `deploy/` compose for the server. `scripts/` checks and capture. `Dockerfile` serves on port 3000.

## Performance contract

Target: Samsung Galaxy S26 Ultra at 60 fps. Weaker devices step down automatically (`src/scene/quality.ts`, every threshold is a
setting) and never fall below 30 fps on the lowest tier. No allocation per frame. The page makes no request outside its origin.

## Compact instructions

When the conversation is summarised, keep: the main task and its definition of done, the plan and the current step, the important
decisions, and the files being changed. Drop: exploration, long command output, and file contents that can be re-read. After every
summary, and at the start of every reply after an interruption, read `docs/STATE.md` first. It is the reference, not memory.

- Update `docs/STATE.md` (60 lines at most) at the end of every step.
- Wide searches (several files or the whole repository) go to an `Explore` subagent; the main session takes the conclusion only.
- Read only the part of a file that is needed. Cut long command output with `tail` or `grep`.
- One task per session. Do not re-read long documents each time.
