#!/bin/sh
# First formats the staged files with Prettier and re-stages them (format-staged.mjs), so every later check
# sees the formatted content. Then fast checks for the change set being committed. Lint, tests, CRAP score and the full
# typecheck and build run in CI (.github/workflows/pull-requests.yml); `pnpm precommit:all`
# runs everything locally.
set -e

# Formats exactly what is staged; `git commit <paths>` only checks and fails on unformatted files.
node scripts/checks/format-staged.mjs
# These read the Git index, so they check exactly what is being committed.
node scripts/checks/check-file-size.mjs --staged
node scripts/checks/check-case-collisions.mjs --staged
# Generated files (board package, renders, case, manual) must be regenerated when their sources change.
node scripts/check-generated.mjs --staged
# Parsing every source takes a while; only staged app or library TypeScript can add a cycle.
if git diff --cached --name-only --diff-filter=ACMR | grep -qE '^(apps|libs)/.*\.([cm]?ts|tsx)$'; then
    node scripts/checks/check-import-cycles.mjs --staged
fi
# Incremental tsc for the projects that own staged TypeScript files (reads the worktree).
node scripts/checks/typecheck-staged.mjs
