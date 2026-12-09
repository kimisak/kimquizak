<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## KimQuizak

KimQuizak is a host-led quiz board built with Next.js App Router and TypeScript. Start with the [README](README.md) for host workflows, setup, and deployment. Check [BACKLOG.md](BACKLOG.md) alongside recent Git history when picking up work.

- `src/app/config/questions/page.tsx` owns question editing, board config, finale rules, and host-message scheduling. `src/components/config/` contains editor components and the quiz overview.
- `src/app/game/page.tsx` coordinates play, board turns, scoring, and undo. Game UI and question modals live in `src/components/game/`. Shared rules and persistence live in `src/lib/` and `src/hooks/`.
- Questions and uploaded images use IndexedDB. Teams, settings, scores, and turn state use localStorage. The signed-in Host page saves explicit private snapshots through `src/app/api/quizzes/` and Supabase. Public quiz routes work without Supabase.

## Names in code and in the UI

| Code | UI | Why |
| --- | --- | --- |
| `lyrics` (`LyricsModal`) | Text grid | Started as a song-lyrics round, then generalized to any words or segments. |
| `booby` (`BoobyModal`) | Challenge | Started as a booby-trap challenge, then reframed as a general challenge type. |
| `owner` (env vars, database, functions) | Host | Renamed in the UI only; identifiers kept for compatibility. |

Use the UI name in docs and user-facing text. Do not rename stored identifiers without a migration for existing quizzes and backups.

## Conventions

- **Keep the large pages from growing.** `src/app/config/questions/page.tsx` and `src/app/game/page.tsx` should coordinate, not hold feature logic. Put new rules in `src/lib/`, new UI in `src/components/`, and import them.
- **Model a shared concept once.** Before adding a setting for one question type, check whether other types already have it. Rollover is the known counterexample: six per-type fields (`mcqRotateOnMiss`, `sortRotateOnMiss`, …) with inconsistent types. Extend a shared setting instead of adding a seventh.
- **Keep question-type data apart.** Name type-specific fields with the type prefix (`connections…`, `imageReveal…`) and never reuse another type's fields.
- **One purpose per commit.** Put unrelated changes, such as ignore rules or docs for another feature, in their own commits.

## Local checks

- Use the Node version in `.nvmrc`. Install with `npm ci` and run `npm run dev`, or `npm run dev:webpack` for the Webpack fallback.
- Run `npm test` for automated regressions and `npm run lint` for lint. See [browser checks](docs/regression-review.md) for Playwright setup. The standalone `tests/game-actions-browser.cjs`, `tests/board-reveal-browser.cjs`, and `tests/connections-browser.cjs` cover their respective flows against a running server via `QUIZ_TEST_URL`.
- Use the fictional `default_questions.json` for test data. Keep credentials and real quiz exports outside commits and deployment uploads. Run `npm run audit:privacy` when reviewing changes for release.

## Definition of done

The product owner tries new features in the browser and accepts them, iterating until satisfied. Agent developers own the automated side:

1. Add tests for the new behavior, and keep regression tests passing (`npm test`, `npm run lint`). Skip tests that add run time without covering a real risk.
2. A change to how quizzes, backups, or progress are stored must include a check that existing saved data still loads.
3. Update the README or `docs/` in the same change as the behavior.
4. Hand off with what was verified automatically and what the product owner should check by hand (Edge, TV/projector, audio).

Work happens on `main`. Every push deploys to production through Vercel, except pushes that only change Markdown files, so push related commits together.

For unfinished work, leave the branch or commit, the decisions behind the change, checks run, and the next step in the handoff.
