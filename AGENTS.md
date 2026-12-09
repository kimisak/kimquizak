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

## Local checks

- Use the Node version in `.nvmrc`. Install with `npm ci` and run `npm run dev`, or `npm run dev:webpack` for the Webpack fallback.
- Run `npm test` for automated regressions and `npm run lint` for lint. See [browser checks](docs/regression-review.md) for Playwright setup. The standalone `tests/game-actions-browser.cjs`, `tests/board-reveal-browser.cjs`, and `tests/connections-browser.cjs` cover their respective flows against a running server via `QUIZ_TEST_URL`.
- Use the fictional `default_questions.json` for test data. Keep credentials and real quiz exports outside commits and deployment uploads. Run `npm run audit:privacy` when reviewing changes for release.

For unfinished work, leave the branch or commit, the decisions behind the change, checks run, and the next step in the handoff.
