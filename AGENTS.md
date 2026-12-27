# ChessView API: for agents

`https://api.chessview.org` (Express and MongoDB). This repository is **public** (AGPL): no private data, evidence, key or name of a person
goes into it. The site is `chessview.org-next.js`; research and import jobs are in the private `chessview.org-brain`.

- **Small change and before a push:** `npm run verify` (tests with a throwaway database, syntax, audit). Node 24.
- **Release:** a push to `main` is the release (kingdom-deploy, app `chessview-api`); a failing check puts the old
  version back. Confirm with
  `py -3 C:\Kingdom\Court\Deploy\wait_release.py chessview-api`. Push this before the site that needs it.
- **Production settings** live in the Kingdom vault (`mix/chessview`); the release writes them on the server.
- **Never** publish an event past the review queue, and never run a backfill with `--apply` on production before reading its dry run.

Addresses, data rules and the backfills: `README.md`.
