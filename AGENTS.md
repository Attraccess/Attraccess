# AGENTS.md

RULES:

- do not commit auto-generated code (e.g. react-query api client)
- do not manually modify the CHANGELOG.md, it is auto generated
- do not commit specs/plan files, repo is code/docs only.
- never approve a waiting deployment (a GitHub environment review) unless the owner explicitly asks for that run.
- every page linked from a docs sidebar needs `<!-- llms-description: <one sentence> -->` below its H1 (Prettier keeps one blank line between them), written in the page's language. After any sidebar or description change run `node scripts/docs/generate-llms-txt.mjs` and commit `docs/llms.txt` (it is a published file, not generated code); CI fails otherwise.

## Worktree Bootstrap

Create worktrees with `scripts/dev/create-worktree.sh <worktree-path> <branch>
[start-point]`. It runs `scripts/setup-dev-dependencies.sh` after `git worktree
add` succeeds, installing dependencies, creating `.env`, creating this
worktree's own PostgreSQL database (`attraccess_<worktree-slug>`, written to
`DATABASE_URL` in `.env`) and running its migrations. PostgreSQL is the only
database: it needs the shared dev PostgreSQL from `services.docker-compose.yml`
(the bootstrap starts it with Docker when nothing answers; set `POSTGRES_PORT`
when 5432 is taken, or `DEV_POSTGRES_URL` for an existing server). Tests that
need a database read `TEST_DATABASE_URL`, an admin connection from which
per-test databases are created; API test runs remove `att_*` leftovers there (24 hours, unused templates 7 days),
so never give a database you want to keep such a name. For Attractap firmware work, run `INSTALL_ESP_IDF=true
./scripts/setup-dev-dependencies.sh` in the new worktree to install the
project-local ESP-IDF v6.0.2 toolchain at `.tools/esp-idf`. The completion
marker is created only after setup succeeds. If bootstrap fails, rerun that
script from the new worktree before reporting a missing dependency.

`apps/cesentry` and `apps/license-server` are private, optional submodules (`update = none`), so new
worktrees and public clones leave them empty. With access to the private
repositories, fill them with `git submodule update --init --checkout apps/cesentry` and
`git submodule update --init --checkout apps/license-server`, then follow each README's Checkout section
(commit hook, if any). Rerun the command after the pointer moves. Public code never references them (see `CONTRIBUTING.md`,
"Private submodule").

## Committing

The Husky pre-commit hook runs `pnpm precommit`. It first formats the staged
files with Prettier and re-stages them (`scripts/checks/format-staged.mjs`); a
partially staged file is formatted in the commit only, so unstaged edits stay. A
staged file Prettier cannot parse stops the commit and names the file. Then it
runs the file-size, case-collision and import-cycle checks on the staged files, the generated-files check
(`scripts/check-generated.mjs`: outputs listed in a `generated-outputs.json`
must be regenerated, and their `generated-stamps.json` staged, when their
sources change), and a lite typecheck
(`scripts/checks/typecheck-staged.mjs`). It runs CI's `tsc` commands, with incremental
build info, for the projects that own staged TypeScript files. It skips code
generation and dependent projects. Lint, tests, the CRAP score and the full
typecheck run only in CI. PR and
merge-queue CI also typecheck and build every project, so a change can fail
there in a project it does not touch; `scripts/ci/ci-nx-exclude.mjs` shows the
commands.

Before pushing, check what you changed, not everything it affects:

- Lint the projects you changed: `pnpm nx run-many -t lint -p <project>,<project>`.
- Run their tests. In `api`, `frontend` and `plugin-wago` run only the spec files of the code you changed, for
  example `pnpm nx test api --testPathPatterns=src/billing` or
  `pnpm exec vitest run --config apps/frontend/vitest.config.ts src/app/billing`.
- When you change a library or a shared contract, also run the specs of the code that uses it.
- Leave the CRAP score, dependent projects and full suites to CI. Run them locally only to reproduce a CI failure,
  or when CI cannot run the change. `pnpm nx affected -t typecheck,lint,test,crap-score --base=origin/main` runs
  them for affected projects, `pnpm precommit:all` runs everything.

Several agents often share one machine. Run one heavy command (full suite, build, `affected`, `run-many`) at a time,
and look at `uptime` first: when the load average is above twice the number of cores, timeouts and failed timing
assertions say little about your change. Wait, or let CI run it.

- `pnpm format` formats every file; `pnpm format:check` only reports. The skip
  list, with a reason per group, is `.prettierignore`. CI's `lint-and-typecheck`
  job runs `pnpm format:check` repo-wide and fails on any unformatted file.
- `git commit <paths>` only checks formatting and fails on unformatted files:
  run `pnpm format`, or stage the files and commit without paths.
- Git runs the hooks only after `pnpm install` has created `.husky/_`. In a
  checkout without `node_modules`, commits skip every check.
- `--no-verify` is for emergencies only (see `CONTRIBUTING.md`). Fix the
  failure instead.

## Dev servers — always use `pnpm serve`

`pnpm serve` is safe to run in parallel from multiple worktrees. It auto-resolves free ports for API and frontend, printing them in a banner at startup:

```
┌─────────────────────────────────────────────┐
│ Attraccess dev servers                      │
│   API      → http://localhost:3001          │
│   Frontend → http://localhost:4201          │
└─────────────────────────────────────────────┘
```

**Never assume ports 3000/4200 are yours.** Read `.dev-serve-ports.json` (below), or find the banner in stdout; database setup and plugin builds print before it.

While the launcher runs it also writes the resolved ports to `.dev-serve-ports.json` at the repo root (gitignored, removed on exit) — read it instead of scraping stdout:

```json
{
  "pid": 12345,
  "api": { "port": 3001, "url": "http://localhost:3001" },
  "frontend": { "port": 4201, "url": "http://localhost:4201" },
  "preview": { "port": 4301, "url": "http://localhost:4301" }
}
```

```bash
cat .dev-serve-ports.json | jq -r '.api.url'
```

Flags:

- `pnpm serve --only=api` — API only
- `pnpm serve --only=frontend` — frontend only
- `pnpm serve` — both (default)
- `pnpm serve --with-matter` — also run the Matter sidecar (port in the banner and in `.dev-serve-ports.json` as
  `matterSidecar`) and install the Matter plugin
- `pnpm serve --with-slicer` — also run the slicer sidecar (`slicerSidecar` in `.dev-serve-ports.json`) and install the
  3D Printers plugin. It runs in Docker; the first start builds the image (about 2 GB). To run it from source instead,
  set `SLICER_ORCA_PATH` (the `AppRun` of an extracted OrcaSlicer AppImage) and `SLICER_PROFILES_DIR`
  (`resources/profiles` of OrcaSlicer's source, same version) in the environment
- `pnpm serve --with-wago-runtime` — also rebuild the WAGO CC100 runtime (Docker Buildx with ARMv7), install it into the
  API's storage and install the WAGO plugin; needed again only after runtime changes
- `pnpm serve --with-plugin=<name>[,<name>]` — build and install plugins from `apps/plugins` before the API starts
- `pnpm serve --tui` asks interactively what to include; agents should pass flags (the picker needs a terminal)

Pin a port (strict — fails on collision):

- `PORT=3010 pnpm serve`
- `VITE_PORT=4250 pnpm serve`

Solo `pnpm nx serve api` is **not** wrapped. Prefer `pnpm serve --only=api`.

## Licensed features — use TEST licenses, never work around the check

To QA anything behind a license (modules, plugin modules such as `wago` or `reservations`, usage limits, expiry, no
license), start the dev servers with a TEST license. Never patch, mock or skip license checks to get there.

- `pnpm serve --license=all` — every core module and every module a plugin declares
- `pnpm serve --license=billing,wago` — exactly these modules (an unknown name fails and lists the known ones)
- `pnpm serve --license=expired` — all modules, expired an hour ago: unless another stored key (e.g. the community
  key) is valid, the API refuses to start, as a production instance with only an expired key does
- `pnpm serve --license=none` — removes the TEST key (the API starts unlicensed unless other keys are stored)
- `--license-users=N`, `--license-resources=N` set usage limits; `--license-expires-in=<N>[s|m|h|d]` sets the lifetime
  (default 30d), for example `2m` to watch a key expire at runtime. Gated calls then refuse at once; gated plugins
  unload (API restart) only while another stored key is still valid, for example the community key, since a restart
  with no valid key would hit the startup refusal
- Without `--license` the stored TEST key stays as it is. `pnpm dev:license --license=...` does the same without
  starting servers (the way out after `--license=expired`).

The key is signed with the committed, public TEST key pair for the stored application URL and replaces only the
previous TEST key; manual and managed keys are never touched. Only development builds (`api:build:development`, which
`pnpm serve` runs) accept TEST keys; released images and packages reject them, whatever environment is set. While a
valid TEST key is in use, every page shows every visitor a red "Development license" banner that cannot be dismissed. QA of
released images uses short-lived real licenses issued by hand. After changing the application URL in Settings, rerun
with `--license` (the key is bound to the URL).

# For Frontend Work

We use HeroUI, use it. Use as little tailwind/custom css as possible.

Use `StatusDialog` for notices and confirmations (info, success, warning, error); only `error` gets a danger
action button. A control that asks before a destructive or irreversible action is a `ConfirmableButton` (built on
`StatusDialog`), not hand-wired dialog state. Table row actions go in a `TableRowActions` ⋮ menu in the last column,
headed by `TableActionsColumnHeader`. Use `StandardModal` only for richer dialog content. Shared UI comes from
`@attraccess/plugins-frontend-ui`; do not add copies of these components in core or in plugins.

Every table is a `DataTable` (with `useTableUrlState` for server-paged lists): sortable data columns (one at a time,
empty values last), a search field on entity lists that can grow past about ten rows, sort, search and page in URL
params (`urlPrefix` when a page has several tables), and no sorting where row order carries meaning or rows are being
edited. Server-paged lists sort through whitelisted `sortBy`/`sortDirection` params (`SortOptionsDto`,
`applyListSort`). A row that can be opened opens from a click anywhere in it: `getRowHref` for a page,
`rowProps.onAction` for a drawer or modal.

Filters belong to the `DataTable` too: declare them in its `filters` prop (and in `useTableUrlState({ filters })` for a
server-paged table), never as controls of your own around the table or in its `toolbar`. A filter is a labelled
dropdown whose value lives in the URL with sort, search and page; a yes/no filter is a two-value dropdown, not a
switch. A filter editor too rich for a dropdown is a `kind: 'custom'` filter. The `toolbar` slot is only for other
controls, such as a create button.

Choosing one or more items (pick a device, a reader, an option to act on) is a `SelectableCardList` from
`@attraccess/plugins-frontend-ui` (`selectionMode` `single` or `multiple`): a responsive grid of cards, not a `DataTable`
with row actions or a radio/checkbox column, and not a single-column list. A card is selected by a click anywhere on it,
and the selection shows as the card's border, with no radio or checkbox. Tables stay for lists of items you open or
manage.

Structure: a component reads its own data or takes a small explicit props interface; never type props or helpers
with `ReturnType<typeof useX>` (lint rejects it). Keep a `use*State` hook only for state several components share, next
to its owner with a one-line JSDoc naming them. One component or hook per file, named after its export.

Use HeroUI React documentation from @Docs https://heroui.com/react/llms.txt
For component-specific documentation @Docs https://heroui.com/react/llms-components.txt
For patterns and best practices @Docs https://heroui.com/react/llms-patterns.txt
