# Contributing to Attraccess

## File size limits

Keep code files **at or below 600 lines** and test suites and test helpers
**at or below 1,000 lines**. The check counts every physical line, including blank
lines and comments; a final newline does not add an extra line. CRLF and LF count the same.

Run `pnpm lint:files` to check tracked files and unignored new files in your working
tree. `pnpm lint:files --staged` checks the Git index, including partially staged
files. The pre-commit hook (`pnpm precommit`) runs the staged check, and
`pnpm precommit:all` runs both. The PR and merge-queue workflow runs the check in the required
`lint-and-typecheck` job, independently of Nx's affected-project selection.

The limits apply to every covered file, including unchanged files and renames.
Split oversized code by feature or responsibility while preserving behavior.
Keep related logic together; the limit is a ceiling, not a target for making
every function or method its own file. Place multi-file implementations in a
named feature folder, with concise filenames that describe their role (for
example, `commissioning/transport.ts` and `commissioning/credentials.ts`). Keep
shared helpers close to their consumers; avoid flat piles of repeated prefixes
and generic `helpers` or `part-N` files. Keep a normal test suite together,
including its setup, related cases, and assertions;
when a test file exceeds 1,000 lines, split it by behavior or feature. Avoid
single-case files and registration wrappers created only to meet a line count.
Use shared fixtures when they reduce repeated setup without hiding the tests.

There are no historical allowances, and checking sizes does not require a target
branch or merge base. `NX_AFFECTED_BASE` does not affect these checks.

The check covers JS/TS (including module variants and declaration files), C/C++
and Objective-C, Python, shell scripts, SQL, OpenSCAD, stylesheets, and HTML/MJML
templates. Executable configuration in these languages is also code. Test files
are identified by `.spec`, `.test`, `.e2e`, `.cy`, `test_` and equivalent filename
segments, or directories named `test`, `tests`, `__tests__`, `__mocks__`,
`test-utils`, `fixtures`, `acceptance`, or `e2e`.

Documentation, JSON/YAML, lockfiles, declarative configuration (including CMake
and Dockerfiles), and binary assets have no line limit. Their natural structure
often needs larger files, so splitting them just to satisfy a line count adds
little value. Generated/build output, generated API/WebSocket clients, dependency
directories, and the vendored OpenSCAD WebAssembly runtime are excluded. Maintained
public scripts and firmware headers remain covered. The directory exclusions are
shared with the import-cycle check in `scripts/lib/repo-files.mjs`.

## File names that differ only by case

`pnpm lint:files` (and `--staged`) rejects paths that differ only by letter
case, for files, folders and extensionless imports. macOS and Windows treat
`RangeSuggestions.tsx` and `rangeSuggestions.ts` as the same import
`./RangeSuggestions`, so the dev server can load the wrong one. Give the files
different names.

## Import cycles

`pnpm lint:files` (and `--staged`) also rejects runtime import cycles between
TypeScript files in `apps/` and `libs/`, tests included, and prints each cycle
as a file chain. It always checks the whole repository and resolves relative
imports and the `@attraccess/*` aliases from `tsconfig.base.json`.

Every runtime import counts, including `require()` and dynamic `import()`, even
inside a function. `import type`, `export type`, imports whose specifiers are all
inline `type`, and a module loading itself are ignored. Cycles made only of
entity files (files in `libs/database-entities/src/lib/entities` that declare an
`@Entity`, `@ChildEntity` or `@ViewEntity` class) are allowed, because TypeORM
relations resolve through lazy `() => Entity` thunks. A cycle that also
passes through any other file, including a helper in the entities directory, is
reported. Declaration files, build output (`dist`, `build`), `generated`
directories and the generated API clients are not checked.

To break a cycle, move the shared type, constant, context or helper into a leaf
file that both sides import, pass the dependency in as a prop or callback, or use
`import type` when only types are needed. Do not add NestJS `forwardRef`: extract
the shared provider into its own module instead. Deferring one side to a
`require()` or `import()` inside a function does not break a cycle either. Move
the code that needs both sides into a third file that imports them, as
`plugin-uninstall.service.ts` does for `plugin.service.ts` and
`plugin-migration.service.ts`.

## Private submodule

`apps/cesentry` and `apps/license-server` are git submodules pointing at private
repositories. They are optional: `.gitmodules` sets `update = none`, so `git clone
--recurse-submodules` and `git submodule update` skip them, the directories stay
empty, and every command, hook and CI job works without them. Public CI never
checks them out. `git clone --recurse-submodules` prints `Skipping submodule
'apps/cesentry'` (and the same for `apps/license-server`), and `git submodule
status` lists them with a leading `-`. Both are expected.

If you have no access and set `submodule.recurse=true`, pulls and checkouts that
move a pointer try to fetch it and fail. Mark each inactive once per clone:

```sh
git config submodule.apps/cesentry.active false
git config submodule.apps/license-server.active false
```

Maintainers with access fill them in each checkout or worktree with:

```sh
git submodule update --init --checkout apps/cesentry
git submodule update --init --checkout apps/license-server
```

Rerun the command after pulling a commit that moves a pointer: plain `git
submodule update` skips them. Before committing, check `git diff --submodule`, so
that a stale checkout does not move the pointer back. Nx picks up their projects
like any other. Their own READMEs cover the rest, including commit hooks. They
take their npm dependencies from the root `package.json`, so a root dependency
that no public project uses may still be needed: check before removing one.

Rules for this repository:

- Nothing public refers to the private projects: no imports, no
  `tsconfig.base.json` paths, no `implicitDependencies`, and no project names in
  workflows or scripts. Generic tag-based exclusions are fine.
- `apps/cesentry` and `apps/license-server` hold only the submodule pointer.
  `node scripts/check-private-submodule.mjs` (run in PR CI) allows exactly these
  two submodules, each with its exact url and `update = none`, and fails if files
  are committed under them or any other submodule appears.
- Commit a new pointer only for a commit that exists in the private repository.

## Commit Messages

This repository enforces [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) on every commit (locally via the `commit-msg` Husky hook) and on every pull request title (in CI).

### Format

```
<type>[optional scope]: <description>

[optional body]

[optional footer]
```

### Accepted types

- `feat` — a new feature
- `fix` — a bug fix
- `docs` — documentation only
- `style` — formatting, whitespace, no logic change
- `refactor` — code change that neither fixes a bug nor adds a feature
- `perf` — performance improvement
- `test` — adding or correcting tests
- `build` — build system, dependencies, tooling
- `ci` — CI configuration
- `chore` — anything else that doesn't fit above
- `revert` — reverts a previous commit

### Scope

Optional, free-form. Use whatever identifies the area of change clearly. Recent examples from this repo: `metrics`, `deps`, `api`, `security`, `ATT-261` (Linear issue ID).

### Length

The header (`<type>(scope): <description>` line) must be 120 characters or fewer. The body and footer have no length limit.

### Examples

```
feat: add Coolify-ready docker-compose
fix(metrics): apply WsMetricsInterceptor on Attractap gateway
chore(deps): bump @tanstack/react-query
fix(ATT-261): consistent thumbnail size in resource group cards
```

### Pull request titles

Because this repo allows squash merges, the PR title becomes the commit on `main` for squash-merged PRs. PR titles must also follow Conventional Commits. CI validates the PR title automatically.

### Validating locally before committing

```bash
echo "feat: my change" | pnpm exec commitlint
```

### Bypass (emergency only)

```bash
git commit --no-verify -m "anything"
```

This skips the local hook but **CI still validates** all commits in the PR range when you open or update the pull request.

## Merging and releases

`main` is protected by a merge queue.

- Merging a PR (squash) only enqueues it. The queue re-runs the full CI on a
  `gh-readonly-queue/main/pr-<N>-*` branch, and the required `precommit-check`
  job gates on every upstream job. Read the state with the GraphQL fields
  `isInMergeQueue` and `mergeQueueEntry`; `gh pr view --json` does not offer them.
- A queue run can fail on a flaky test that passed on the PR head, for example a
  millisecond-tie ordering assertion in a plugin spec. Check the failed job's
  log; if the failure is unrelated to the change, enqueue the PR again.
  Never weaken a test to get through.
- The squash commit body is the concatenation of the branch commit messages. A
  `BREAKING CHANGE:` footer that lives only in the PR description is lost, and
  the release notes (manual `create-release.yml`, `nx release`) then only see the
  `!` in the title. Put the footer in a commit message on the branch, or add the
  warning to the release notes by hand.
- When two open PRs add migrations with the same timestamp prefix, whoever
  merges second renumbers its migrations after the one on `main`.

## GitHub Secrets

### Companion App Code Signing

The `.github/workflows/companion.yml` workflow signs binaries on releases. The following secrets must be configured in the repository settings:

| Secret                       | Description                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| `WINDOWS_CERT_BASE64`        | Base64-encoded PFX file for Authenticode EV signing (`base64 certificate.pfx`)                       |
| `WINDOWS_CERT_PASSWORD`      | Password for the PFX file                                                                            |
| `APPLE_CERTIFICATE`          | Base64-encoded `.p12` Apple Developer ID certificate (`base64 certificate.p12`)                      |
| `APPLE_CERTIFICATE_PASSWORD` | Password for the `.p12` file                                                                         |
| `APPLE_ID`                   | Apple ID used for notarization (e.g. `developer@example.com`)                                        |
| `APPLE_ID_PASSWORD`          | App-specific password for the Apple ID ([create one here](https://appleid.apple.com/account/manage)) |
| `APPLE_TEAM_ID`              | Apple Developer Team ID (10-character string, found in the Developer portal)                         |

PR builds skip code signing entirely — only release builds require these secrets. Without them, release builds will fail at the signing step.
