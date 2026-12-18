#!/usr/bin/env bash
# Idempotent workspace setup: dependencies, .env, submodules, the PostgreSQL database and its migrations.
set -e
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
# Nothing below (dependencies, .env, storage directory, migrations) may run for an unsupported DATABASE_TYPE.
"$REPO_ROOT/scripts/dev/check-database-type.sh" > /dev/null
. "$REPO_ROOT/scripts/dev/setup-host-dependencies.sh"
check_node || { echo "Run scripts/dev/setup-host-dependencies.sh to install Node.js $NODE_VERSION." >&2; exit 1; }
resolve_pnpm_version
check_pnpm || { echo "Run scripts/dev/setup-host-dependencies.sh to install pnpm $PNPM_VERSION." >&2; exit 1; }

# --- Git submodules ---
init_submodules() {
    if [[ -f "$REPO_ROOT/.gitmodules" ]] && [[ -s "$REPO_ROOT/.gitmodules" ]]; then
        echo "Initializing git submodules..."
        git submodule update --init --recursive
        echo "✓ Git submodules initialized"
    fi
}

# --- Project setup ---
setup_project() {
    echo ""
    echo "Setting up project..."
    if [[ ! -f "$REPO_ROOT/.env" ]]; then
        cp "$REPO_ROOT/.env.example" "$REPO_ROOT/.env"
        echo "✓ Created .env from .env.example"
    else
        echo "✓ .env already exists"
    fi

    echo "Installing pnpm dependencies..."
    pnpm install
    echo "✓ pnpm install complete"

    # Each checkout gets its own database (attraccess_<folder>) in the shared dev PostgreSQL and its URL in .env.
    echo "Preparing the PostgreSQL development database..."
    node "$REPO_ROOT/scripts/dev/setup-dev-database.mjs"
    storage_root=$(node --env-file="$REPO_ROOT/.env" --input-type=module -e \
        'import { resolveStorageRoot } from "./apps/api/src/config/storage-path.ts"; process.stdout.write(resolveStorageRoot())')
    mkdir -p "$storage_root"

    echo "Running database migrations..."
    pnpm nx run api:migrations-run
}

init_submodules
setup_project
