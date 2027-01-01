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
and Objective-C, Swift, Python, shell scripts, SQL, OpenSCAD, stylesheets, and HTML/MJML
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

## Formatting

Prettier lays out code the same way everywhere (`.prettierrc`: single quotes, 120
columns). `pnpm format` formats every file; `pnpm format:check` lists the ones that
are not formatted without changing them. CI runs `pnpm format:check` in the
`lint-and-typecheck` check, so a pull request with an unformatted file fails.

The pre-commit hook formats the files you staged and stages the result, so every
staged file Prettier handles is committed formatted. It formats the staged content:
when a file also has unstaged edits, only the commit is formatted and your working
copy stays as it was. A staged
file Prettier cannot parse (a real syntax error) stops the commit and names the file.
`git commit <paths>` commits a temporary index that the hook cannot rewrite, so there
it only checks: an unformatted file stops the commit. Run `pnpm format`, or stage the
files and commit without paths.

Some files are not formatted (email MJML templates, the frozen database baseline,
`CHANGELOG.md`, lock files, vendored and generated output). They are listed, each
group with its reason, in `.prettierignore`.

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
  `node scripts/checks/check-private-submodule.mjs` (run in PR CI) allows exactly these
  two submodules, each with its exact url and `update = none`, and fails if files
  are committed under them or any other submodule appears.
- Commit a new pointer only for a commit that exists in the private repository.

## TypeScript 6 and 7

Two TypeScript packages are installed side by side:

- `@typescript/native` is an alias of `typescript` 7. It provides the `tsc` command, which every typecheck runs. No
  code imports it, but it is needed.
- `typescript` is an alias of `@typescript/typescript6`, which keeps the JavaScript compiler API that version 7 no
  longer has. Nx, ts-jest, typescript-eslint and our own check scripts load it.

Do not point `typescript` at version 7 before all of these work with its new API. An Nx target that caches a `tsc`
run lists both names in `externalDependencies`. A cached `typecheck` needs `default` and
`^production` as `inputs` (not `production`, which leaves out specs), plus `generatedClients` when it reads a generated
API client.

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

### Publishing environments

Publishing credentials are secrets of GitHub environments (Settings → Environments), not of the repository. An environment limits which branches or tags may use it, and some wait for approval before the job starts.

| Environment         | Branches and tags                          | Approval | Secrets                                                                 | Used by                                                                                                   |
| ------------------- | ------------------------------------------ | -------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `release`           | `main`, `release/*`, `hotfix/*`            | yes      | `RELEASE_APP_ID`, `RELEASE_APP_PRIVATE_KEY`                             | **Create Release**                                                                                        |
| `release-publish`   | `v*` tags                                  | no       | `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `BALENA_TOKEN`, `BALENA_FLEET` | **Release**: plugins, image, Balena                                                                       |
| `nightly-publish`   | `main`                                     | yes      | `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`                                 | **Docker Nightly Latest**: plugins, image                                                                 |
| `balena-manual`     | `main`, `release/*`, `hotfix/*`, `v*` tags | yes      | `BALENA_TOKEN`, `BALENA_FLEET`                                          | **Balena Manual Release**                                                                                 |
| `nx-cache-write`    | `main`, `gh-readonly-queue/main/*`         | no       | `NX_CACHE_TOKEN_RW`                                                     | **Main Nx Cache**, merge queue runs of **Pull Requests**, companion builds of **Main Deliverables Cache** |
| `sbom`              | `main`, `v*` tags                          | no       | `DEPENDENCYTRACK_API_KEY`                                               | **DependencyTrack SBOM**                                                                                  |
| `companion-signing` | `main`, `v*` tags                          | no       | `COMPANION_SIGNING_PRIVATE_KEY`                                         | `sign-companion` in **Release**, **Docker Nightly Latest**, **Balena Manual Release** (on `main`)         |

`NX_CACHE_TOKEN_RO`, the read-only Nx cache token, stays a repository secret: pull request runs use it, and so do merge queue runs that may not write.

The repository variable `NX_CACHE_WRITERS` is a JSON list of the GitHub users whose merge queue runs may write the Nx cache, for example `["jappyjan"]`. What counts is who queued the pull request, not who wrote it, so check an outside contribution before you queue it. Without the variable no merge queue run writes. Set it only after `nx-cache-write` holds its secret and allows `gh-readonly-queue/main/*`; otherwise GitHub refuses the jobs and nothing can merge. To stop the writing, delete the variable.

The owner (`jappyjan`) approves, with **Review deployments** on the waiting run:

- **Create Release** waits before it does anything, dry runs and publish-only runs included. It then releases the branch as it is at that moment, and refuses if a release was made or the version was changed since the run was started. The **Release** run that follows needs no second approval. It publishes only for a release created by the deploy bot or the owner.
- The nightly, weekly or started by hand, waits after its tests passed. Reject the run to skip it.
- **Balena Manual Release** waits after its tests passed. It pushes the commit it was started on.

A run waits for up to 30 days. A waiting **Create Release** or nightly run holds back the next one, so reject a run you do not want.

Create every environment and its secrets before a workflow names it: GitHub creates a missing environment by itself, without limits. Keep no repository secret with one of these names, as GitHub uses it wherever an environment lacks the secret. Leave **Prevent self-review** off, or the owner cannot approve a run they started.

npm publishes through trusted publishing, without a token. On npmjs.com, each package's **Trusted Publisher** settings name this repository, the workflow file and the environment, and allow `npm publish` (a new entry allows only `npm stage publish` by default):

| Packages            | Workflow file               | Environment       |
| ------------------- | --------------------------- | ----------------- |
| published libraries | `create-release.yml`        | `release`         |
| plugins             | `docker-nightly-latest.yml` | `nightly-publish` |
| plugins             | `release.yml`               | `release-publish` |

An entry cannot be edited, and a new one expires unless it publishes successfully within 2 days. Add it right before you approve the run that publishes the package, and for `release.yml` right before you approve **Create Release**.

### Companion App Code Signing

The reusable `.github/workflows/build-companion-binaries.yml` workflow signs the Windows binary when the secrets below are set and the calling workflow passes them. The nightly, release, **Main Deliverables Cache** and **Balena Manual Release** workflows pass them. Pull request builds and the manual **Companion App** workflow, whose artifacts are not published, do not, so their Windows binary is always unsigned.

The secrets are:

| Secret                  | Description                                                                    |
| ----------------------- | ------------------------------------------------------------------------------ |
| `WINDOWS_CERT_BASE64`   | Base64-encoded PFX file for Authenticode EV signing (`base64 certificate.pfx`) |
| `WINDOWS_CERT_PASSWORD` | Password for the PFX file                                                      |

Without them the Windows binary is built unsigned.

The macOS ZIPs (`companion_mac_x64.zip`, `companion_mac_arm64.zip`) are built on a Linux runner and ad-hoc signed with [`rcodesign`](https://github.com/indygreg/apple-platform-rs) by the electron-builder `afterPack` hook `apps/companion/tools/after-pack-macos-sign.cjs`. They are not notarized, so macOS asks users to allow the first launch. Developer ID signing and notarization would later need an Apple Developer certificate and an App Store Connect API key as repository secrets, used by the same hook, without a macOS runner.

### Companion release signature

The Companion app installs only updates whose release description is signed with one of two Ed25519 keys: the
**active** key, which CI signs with, and an offline **spare**. The public halves are in
`apps/companion/src/release-keys.ts`; the check `companion-release-public-keys` stays red until both are there.

The release, nightly and manual Balena (on `main`) workflows sign in the job `sign-companion`. It needs the GitHub
environment `companion-signing` (branch `main` and tags `v*`, no reviewers, admins cannot bypass) with the secret
`COMPANION_SIGNING_PRIVATE_KEY`. Protect `v*` with a tag rule before you store the secret. A missing or wrong key fails the job and nothing is published. Pull request and merge
queue builds are unsigned.

**Creating the keys** (on your own machine with OpenSSL 3, outside every Git checkout, not in a chat or an agent
session). Each public key must come out 43 characters long:

```bash
umask 077
mkdir ~/companion-signing-keys && cd ~/companion-signing-keys &&
  openssl genpkey -algorithm ed25519 -out companion-active.pem &&
  openssl genpkey -algorithm ed25519 -out companion-spare.pem
for name in active spare; do
  echo "$name PUBLIC key: $(openssl pkey -in companion-$name.pem -pubout -outform DER | tail -c 32 | base64 | tr '+/' '-_' | tr -d '=')"
done
gh secret set COMPANION_SIGNING_PRIVATE_KEY -R Attraccess/Attraccess --env companion-signing < companion-active.pem
```

Put the two public keys into `release-keys.ts`. Keep `companion-spare.pem` offline (password manager or a USB stick in
a safe), then delete `~/companion-signing-keys`. Private keys never go into the repository, a chat, a ticket or a command line
argument. Losing both means a manual reinstall on every PC.

**Switching to the spare** (active key lost or exposed): set the secret from `companion-spare.pem`; in
`release-keys.ts` make the spare's public key `active` and add the public key of a newly created `spare`. Apps already
installed accept the old spare, so the next release reaches them; raise the Companion version in that change.

**Version rule:** every pull request that changes what the app ships (`apps/companion` without docs, tests and check
configuration, `libs/companion-ws-client`, `libs/ui`, the app icon, or the Electron or `usb` version) raises `version` in `apps/companion/package.json`.
The check `companion-version` enforces it.

### Companion App for iPad

`apps/companion-ipad` is a Swift app outside the Nx workspace: its [README](apps/companion-ipad/README.md) shows how to build and test it on a Mac. The workflow **Companion iPad App** does both on a macOS runner, only when files of the app change, and keeps an **unsigned** IPA as the artifact `companion-ipad-unsigned`. It needs no secrets, is not part of the merge queue, and no release publishes the IPA. Start it by hand for a new one after the artifact has expired. Raise `MARKETING_VERSION` in `Config/Shared.xcconfig` with every change that people should install: the app shows it in its settings and tells it to the server.

The repository is public: keep team IDs, signing identities and provisioning profiles out of it. They belong in `apps/companion-ipad/Config/Signing.xcconfig`, which Git ignores.
