# Attraccess

Attraccess is self-hosted machine access control software. A member of staff, a student or a makerspace member taps an RFID card at the machine. Attraccess checks whether they have been trained on it, switches the machine on through a PLC, a relay or an automation flow, and records who used it and for how long.

It is in use in a university workshop, a makerspace and a woodworking coworking space, and built for manufacturing, labs and R&D as well. See [attraccess.com](https://attraccess.com) for an introduction and [docs.attraccess.com](https://docs.attraccess.com) for the documentation.

Attraccess runs on your own infrastructure and is **source-available** under the [modified Prosperity Public License 3.0](LICENSE.md). It is free only for private individuals, for their own private hobby use, and for small non-profit organizations (at most 5 employees and €500,000 yearly income) that can legally prove their status and use it for their own non-commercial purposes. Everyone else, also larger non-profits, needs a paid license after a one-time 30-day evaluation. The WAGO and Reservations plugins are paid add-ons for everyone.

## Features

- Resource Management
  - Track resource status, usage, and maintenance
  - Image support for resources with automatic resizing and caching
  - Operator permissions and documented safety briefings
  - Preventive maintenance scheduling
  - Usage tracking, project attribution and CSV reporting
- Machine Integration
  - Badge access through Attractap readers
  - WAGO PLC integration and automation via MQTT and HTTP
  - Workstation access through Attraccess Companion
- IT & Operations
  - Single sign-on via OIDC and SAML
  - Role-based access control and audit logging
  - On-premises deployment with Prometheus and Grafana monitoring

## Everything below is meant for developers

If you are looking for user documentation, take a look at https://docs.attraccess.com

## Developer Setup

Routine API/frontend work needs:

| Dependency  | Purpose                                                |
| ----------- | ------------------------------------------------------ |
| **Docker**  | `pnpm services` – PostgreSQL, mailpit, authentik, etc. |
| **Node.js** | Exact version pinned in `.nvmrc`                       |
| **pnpm**    | Exact version pinned in `package.json`                 |

**Quick setup:**

```bash
./scripts/setup-dev-dependencies.sh
```

This checks the pinned Node and pnpm versions, installs missing host tools, and
sets up the workspace (dependencies, `.env`, submodules, the PostgreSQL database and its migrations).
PostgreSQL is the only supported database. Every checkout gets its own database
`attraccess_<folder>` inside the shared development PostgreSQL
(`pnpm services up postgres`, host port `POSTGRES_PORT`, default 5432); the
bootstrap starts that service when nothing answers, creates the database and writes
`DATABASE_URL` into `.env` (`scripts/dev/setup-dev-database.mjs`).
Host installation is in `scripts/dev/setup-host-dependencies.sh`; workspace setup is
in `scripts/dev/setup-workspace.sh`. To repeat workspace setup without installing
global tools, run `./scripts/setup-dev-dependencies.sh --workspace-only`.
Docker (or any PostgreSQL reachable through `DATABASE_URL` / `DEV_POSTGRES_URL`) is needed for the
development database; services and container tests need a running Docker daemon and the
`docker compose` plugin. Install **Docker** manually if missing:

- **Docker:** `curl -fsSL https://get.docker.com | sh` then `sudo usermod -aG docker $USER` (log out/in)

For Attractap firmware work, also install the project-local ESP-IDF toolchain:

```bash
INSTALL_ESP_IDF=true ./scripts/setup-dev-dependencies.sh --workspace-only
```

## Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   pnpm install
   ```
3. Set up environment variables and the development database (creates `attraccess_<folder>`, writes `DATABASE_URL`):
   ```bash
   cp .env.example .env
   pnpm services up postgres
   node scripts/dev/setup-dev-database.mjs
   ```
   `pnpm serve` runs the database step itself whenever it starts the API, so this is only needed for other tools.
4. Run database migrations:
   ```bash
   pnpm nx run api:migrations-run
   ```

## Development

Tooling tests run as an ordinary Nx target, independently of coverage reporting:

```bash
pnpm test:tooling
pnpm nx run api:test-scripts
```

Core CI discovers these targets automatically. `api:test` also runs the seeding
regressions. `pnpm seed:dev -- --demo` creates a local administrator and demo
resources after migrations. Seeding and migrations read `.env`; process variables
take precedence. Both use `DATABASE_URL`; seeding a database on a host other than
localhost requires `--allow-external-db`. API and script tests that need PostgreSQL read
`TEST_DATABASE_URL` (an admin connection such as
`postgres://attraccess:attraccess@127.0.0.1:5432/postgres`) and create one database per test.

Repository checks and generators are available through Nx:

```bash
pnpm lint:files                           # always checks current files
pnpm lint:files --staged                  # always checks the Git index
pnpm nx run @attraccess/source:check-balena-compose
pnpm nx run @attraccess/source:check-brand-assets
pnpm nx run @attraccess/source:generate-brand-assets
```

Validation targets can cache their results. Bootstrap, seeding, migrations,
service management and asset generation always execute.

Start the API and frontend in development mode (HMR), with automatic port resolution:

```bash
pnpm serve
```

By default, startup does not build or copy kiosk (Companion) installers or
Attractap firmware. Build and bundle either set of assets before launching:

```bash
pnpm serve --with-kiosk                  # Companion installers for this host
pnpm serve --with-attractap              # Active Attractap firmware variants
pnpm serve --with-kiosk --with-attractap # Both
```

`--with-companion` is an alias for `--with-kiosk`. These flags also work with
`--only=api`; frontend-only startup cannot prepare API assets or plugins, or run a sidecar.

Build and install plugins before the API starts, and run a sidecar next to it:

```bash
pnpm serve --with-plugin=wago,shelly     # plugins from apps/plugins (repeatable)
pnpm serve --with-matter                 # Matter sidecar, also installs the Matter plugin
pnpm serve --with-slicer                 # slicer sidecar, also installs the 3D Printers plugin
pnpm serve --with-wago-runtime           # rebuilds the WAGO CC100 runtime, also installs the WAGO plugin
```

`--with-matter` runs the sidecar natively (Docker on macOS does not pass Matter's
mDNS and multicast traffic through) on a free port from 8581 (pin it with
`MATTER_SIDECAR_PORT`). On first use it appends a service token as
`MATTER_SIDECAR_AUTH_TOKEN` to `.env` and reuses it afterwards. Enter the URL
from the banner and that token under **Devices → Matter → Infrastructure**.

`--with-slicer` runs the slicer sidecar in Docker on a free port from 8582 (pin
it with `SLICER_SIDECAR_PORT`); the first start builds its image, about 2 GB. It
keeps its token in `.env` as `SLICER_SIDECAR_AUTH_TOKEN`, and the plugin connects
by itself. To run the sidecar from source instead, set `SLICER_ORCA_PATH` to the
`AppRun` of an extracted OrcaSlicer AppImage and `SLICER_PROFILES_DIR` to the
folder `resources/profiles` of OrcaSlicer's source in the same version.

`--with-wago-runtime` builds the runtime with Docker Buildx (ARMv7 support is
required) and installs it into the API's storage. It stays there for later
launches, so pass the flag again only after changing the runtime.

Requested builds must succeed before the servers launch. Firmware builds require ESP-IDF:
`INSTALL_ESP_IDF=true ./scripts/setup-dev-dependencies.sh`.

CI always tests the deliverables and builds all Companion platforms and active
firmware variants. Docker and Balena consume the same uploaded artifacts;
missing installers or firmware fail the image build.

The launcher probes for free ports and prints them at startup. Defaults:

- API: 3000 (searches 3000–3099)
- Frontend: 4200 (searches 4200–4299)
- Vite preview: 4300 (searches 4300–4399)

Run only one service:

```bash
pnpm serve --only=api
pnpm serve --only=frontend
```

Use the nx interactive terminal UI instead of streamed output (default is streamed, which is agent/CI friendly):

```bash
pnpm serve --tui
```

On a terminal, `--tui` first asks what to include: Companion installers,
Attractap firmware, the Matter and slicer sidecars, a rebuild of the WAGO CC100
runtime and each plugin. It ticks the `--with-*` flags you passed, or else your
last choice (kept in the gitignored `.dev-serve-choices.json`), except the
runtime rebuild, which you tick each time. `--no-picker` skips the question.

Pin a specific port (fails loudly if busy):

```bash
PORT=3010 pnpm serve              # API on 3010
VITE_PORT=4250 pnpm serve         # Frontend on 4250
```

The frontend dev proxy automatically targets whichever port the API resolved to (via `VITE_API_PROXY_TARGET`).

The resolved ports are also written to `.dev-serve-ports.json` at the repo root (gitignored, deleted on exit), so you can look them up without reading the banner:

```bash
cat .dev-serve-ports.json
# { "pid": 12345, "api": {...}, "frontend": {...}, "preview": {...} }
```

## API Documentation

Swagger documentation is available at `/api` when the server is running.

## Licensing & Activation

Attraccess includes license verification. Enter your key in the setup wizard or add keys under **Settings → General → License keys** (several keys are combined); Attraccess does not read it from environment variables.

- Private hobby use, and small non-profit organizations with legal proof of their status that use it for their own non-commercial purposes: You can use Attraccess for free by entering the special key below.
- Everyone else: Use the license key you received after purchasing a license or requesting one for the one-time 30-day evaluation.

The special key:

```
I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md
```

Licensed features require a valid configured key.

Plugins fall under the core license unless they ship their own `LICENSE.md`. The WAGO and Reservations plugins have their own commercial license and need a paid license module (`wago`, `reservations`). The non-profit key alone does not unlock them; a key with the module can be added next to it.

## Contributing

Please see [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct and the process for submitting pull requests.

## Lizenz

Dieses Projekt ist **source-available** und steht unter einer modifizierten Version der [Prosperity Public License v3.0](./LICENSE.md).

### ✅ Erlaubt:

- Kostenlose Nutzung, Veränderung und Weitergabe nur für **Privatpersonen** zu eigenen, rein privaten Hobbyzwecken und für **gemeinnützige Organisationen** mit rechtlichem Nachweis ihrer Gemeinnützigkeit und höchstens 5 Beschäftigten und 500.000 € Einnahmen im Jahr, jeweils nur für eigene, nicht-kommerzielle Zwecke
- Einmalige 30-tägige Testnutzung für **alle anderen**, auch für größere gemeinnützige Organisationen, danach nur mit kommerzieller Lizenz

### ❌ Nicht erlaubt:

- Kommerzielle Nutzung über 30 Tage hinaus **ohne kommerzielle Lizenz**
- Verwendung oder Verbreitung von Forks für kommerzielle Zwecke ohne Genehmigung
- Umlizensierung oder Änderung der Lizenzbedingungen

### 🛡️ Schutz vor Fork-Missbrauch

Alle Forks und abgeleiteten Projekte unterliegen denselben Lizenzbedingungen. Kommerzielle Nutzung ist auch in Forks **nicht erlaubt**, es sei denn, es liegt eine gültige Lizenz des ursprünglichen Autors vor.

### 🔌 Plugins

Plugins stehen unter der Lizenz des Kerns, sofern sie keine eigene `LICENSE.md` mitbringen. Die Plugins WAGO und Reservierungen haben eine eigene kommerzielle Lizenz und brauchen ein bezahltes Lizenzmodul (`wago`, `reservations`); der Schlüssel für gemeinnützige Nutzung schaltet sie nicht frei.

### 🔍 MIT-lizenzierte Bestandteile

Dieses Projekt basiert teilweise auf einem MIT-lizenzierten Projekt. Diese Komponenten bleiben unter der MIT-Lizenz verfügbar. Details siehe [LICENSE-fabinfra.md](./LICENSE-fabinfra.md).

---

**Für kommerzielle Nutzung oder Lizenzanfragen:**  
Bitte kontaktiere [contact@attraccess.com](mailto:contact@attraccess.com).
