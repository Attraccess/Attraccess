# Developer Overview

<!-- llms-description: Developer entry point: tech stack, prerequisites, first start, dev server options, test licenses and useful commands. -->

This guide takes you from an empty folder to Attraccess running on your computer. Attraccess is a source-available web application that controls access to machines and manages resources.

```mermaid
flowchart LR
  accTitle: What runs on your computer during development
  B[Browser] --> F[Frontend<br>port 4200] --> A[API<br>port 3000] --> P[(PostgreSQL<br>in Docker)]
```

Development, redistribution and commercial use are subject to the [modified Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md). See [Licensing](getting-started/overview.md#licensing) for an English summary of the German license terms.

> [!TIP]
> Want to extend Attraccess without changing it? Start with [Your First Plugin](plugins/first-plugin.md).

## Getting Started

You need a computer with macOS or Linux and these tools:

| Tool        | Version                           | Purpose                            |
| ----------- | --------------------------------- | ---------------------------------- |
| **Git**     | Latest                            | Version control                    |
| **Docker**  | Latest, with `docker compose`     | Runs PostgreSQL and other services |
| **Node.js** | 26.13 or later 26.x, see `.nvmrc` | JavaScript runtime                 |
| **pnpm**    | 12 or later, see `package.json`   | Package manager                    |

The setup script below installs missing versions of Node.js and pnpm. Install Docker yourself.

1. Get the code:

   ```bash
   git clone https://github.com/attraccess/Attraccess.git
   cd Attraccess
   ```

2. Run the setup. It installs the dependencies, creates `.env`, starts PostgreSQL, creates a database for this folder and prepares its tables:

   ```bash
   ./scripts/setup-dev-dependencies.sh
   ```

3. Create an administrator and some example machines:

   ```bash
   pnpm seed:dev -- --demo --username admin --password change-me
   ```

4. Start Attraccess:

   ```bash
   pnpm serve
   ```

5. Open the **Frontend** address from the banner in the terminal and sign in.

To repeat the setup without touching tools outside the project, add `--workspace-only`.

### Several copies at once

Each copy of the repository gets its own database, named `attraccess_<folder>`, and `pnpm serve` picks free ports. Several copies can therefore run side by side. This command adds a Git worktree and sets it up completely:

```bash
scripts/dev/create-worktree.sh ../my-feature feature/my-feature origin/main
```

| Variable            | Use it when                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| `POSTGRES_PORT`     | port 5432 is taken on your computer                                                                 |
| `DEV_POSTGRES_URL`  | you want to use a PostgreSQL server you already have                                                |
| `TEST_DATABASE_URL` | you run tests that need a database: an administrator connection, each test creates its own database |

## The Dev Servers

`pnpm serve` starts API and frontend and reloads them when you change code. It looks for free ports from 3000 (API), 4200 (frontend) and 4300 (preview) and prints the result.

While it runs, the addresses are also in `.dev-serve-ports.json`, handy for scripts:

```bash
jq -r '.frontend.url' .dev-serve-ports.json
```

| Option                          | What it does                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------- |
| `--only=api`, `--only=frontend` | Starts one half only                                                              |
| `--with-plugin=<name>[,<name>]` | Builds and installs plugins from `apps/plugins` first                             |
| `--with-matter`                 | Also runs the Matter sidecar and installs the Matter plugin                       |
| `--with-slicer`                 | Also runs the slicer sidecar and installs the 3D Printers plugin                  |
| `--with-wago-runtime`           | Rebuilds the WAGO CC100 runtime first (needs Docker) and installs the WAGO plugin |
| `--with-kiosk`                  | Builds the Companion installers first                                             |
| `--with-attractap`              | Builds the reader firmware first (needs ESP-IDF, see below)                       |
| `--license=…`                   | Uses a [test license](#test-licenses)                                             |
| `--tui`                         | Asks what to include, then shows the Nx terminal interface                        |
| `PORT=3010 pnpm serve`          | Fixes the API port; stops if it is taken                                          |
| `VITE_PORT=4250 pnpm serve`     | Fixes the frontend port; stops if it is taken                                     |

`--with-slicer` runs the sidecar in Docker. The first start builds its image, about 2 GB. To run it from source instead, set both variables in your shell:

| Variable              | Value                                                                  |
| --------------------- | ---------------------------------------------------------------------- |
| `SLICER_ORCA_PATH`    | The file `AppRun` of an extracted OrcaSlicer AppImage                  |
| `SLICER_PROFILES_DIR` | The folder `resources/profiles` from OrcaSlicer's source, same version |

For firmware work, install the ESP-IDF toolchain into the project with `INSTALL_ESP_IDF=true ./scripts/setup-dev-dependencies.sh --workspace-only`.

## Test Licenses

Some features need a license. During development you create a test license yourself:

```bash
pnpm serve --license=all
```

| Option                                           | Result                                                                                             |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `--license=all`                                  | Every module, including those of plugins                                                           |
| `--license=billing,wago`                         | Exactly these modules; an unknown name stops with a list of the known ones                         |
| `--license=expired`                              | All modules, expired an hour ago. Without another valid key the API refuses to start               |
| `--license=none`                                 | Removes the test license                                                                           |
| `--license-users=<n>`, `--license-resources=<n>` | Usage limits                                                                                       |
| `--license-expires-in=<time>`                    | Lifetime, for example `45s`, `2m`, `12h` or `30d` (default). `2m` lets you watch a license run out |

`pnpm dev:license --license=…` does the same without starting the servers. Your other license keys stay untouched. Test licenses work only in development builds, and every page shows a red **Development license** banner. The license belongs to the address of your instance: run the command again after you change the application URL.

## Useful Commands

| Command                                                      | Description                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `pnpm services`                                              | Choose and start services: PostgreSQL, Mailpit, RabbitMQ, Keycloak and more |
| `pnpm nx run api:migrations-run`                             | Bring the database tables up to date                                        |
| `pnpm nx test api`, `pnpm nx test frontend`                  | Run the tests of one project                                                |
| `pnpm nx affected -t typecheck,lint,test --base=origin/main` | Check everything your changes touch                                         |
| `pnpm format`                                                | Format every file                                                           |
| `pnpm lint:files`                                            | Check file sizes, file names and import cycles                              |
| `pnpm precommit:all`                                         | Run every check on the whole repository (slow)                              |
| `pnpm nx build api`, `pnpm nx build frontend`                | Build for production                                                        |

## Tech Stack

| Layer                | Technology                                              |
| -------------------- | ------------------------------------------------------- |
| **Frontend**         | React, TypeScript, HeroUI, TanStack Query, React Router |
| **Backend**          | NestJS (Node.js), TypeScript                            |
| **Database**         | PostgreSQL with TypeORM                                 |
| **Monorepo**         | Nx workspace                                            |
| **Package manager**  | pnpm                                                    |
| **Containerization** | Docker                                                  |

## See Also

- [Architecture](developer/architecture.md): which part of the code does what
- [API Reference](developer/api-reference.md): the REST API
- [Contributing](developer/contributing.md): how to hand in a change
- [Developing Plugins](plugins/developing-plugins.md): extend Attraccess without changing it
