# WAGO Browser Acceptance Tests

The setup browser suite builds a static harness, serves it through a
Playwright router and drives it in desktop and touch/mobile Chromium. No application
source, dependency manifests, generated API clients, or database files are modified.
Build output and browser evidence are not source files to commit. The frontend
Vitest suites run separately through `plugin-wago:test-frontend`.

## Controller setup

Run the separate setup acceptance target from the worktree root:

```sh
PYTHON=/opt/homebrew/opt/python@3.14/bin/python3.14 \
  pnpm nx run plugin-wago:test-commissioning-acceptance
```

This target typechecks acceptance and frontend tests, runs HTTP acceptance, builds
the static setup harness, then runs `test_commissioning_browser.py`
through `acceptance/commissioning/browser.spec.ts`. It executes the journeys at
three viewport sizes: `SetupDesktop` (1366x900), `SetupTablet` (768x1024) and
`SetupMobile` (375x812).

The harness talks to a runner-owned ephemeral loopback API: the production setup
controller and service with an in-memory database, a fixture CC100 and a fixture
network search. Unknown endpoints and other origins are blocked, so no run looks at
or touches a real network, broker or device.

The journeys cover finding the controller, its own password, blinking its light,
progress that survives a reload, the finished setup, a failed preparation with its
support details and "Try again", "Stop setup", and German with the dark theme. No
screen may scroll sideways.

## Evidence

Screenshots are under `output/playwright/att-973-commissioning/<class>/<test>/`.
`WAGO_BROWSER_ARTIFACTS_ROOT` redirects the artifact root for an isolated run;
use it consistently for the harness build and browser runner. Do not overwrite
another run's existing evidence.

The composed fleet release gate is `pnpm nx run plugin-wago:fleet-acceptance`.
It runs the default plugin/runtime tests, typechecks, lint and builds, followed by
isolated simulator, production RabbitMQ graph, desktop/mobile browser, and evidence
validator suites. Run it before merging a composed fleet release. It requires the
OrbStack Docker context and a Python installation with Playwright Chromium; set
`PYTHON` to that interpreter if needed. It creates only dedicated local fixtures.
Frontend test typechecking requires a zero exit and no diagnostics; there is no
commissioning-error allowlist. A fresh checkout needs the repository's generated
client prerequisites before typechecking. Generated files remain uncommitted.
These checks do not qualify physical hardware or supply durable audit storage.

CI explicitly runs `plugin-wago:typecheck-acceptance`,
`plugin-wago:test-typecheck-frontend-gate`, `plugin-wago:typecheck-frontend-tests`
and `plugin-wago:production-fleet`. The gate self-tests rejection of diagnostics
and runs the strict wrapper; `typecheck-frontend-tests` runs raw frontend test
`tsc`. The old `typecheck-frontend-tests-baseline` target is absent.

`production-fleet` depends on `typecheck-acceptance` and
`test-production-fleet-cleanup`. Its six cleanup regressions cover failed startup,
foreign ownership, foreign name, absent container, and failed removal with either
recovered or already-known container identity. They assert removal targets only
the exact owned container, no removal is attempted for a foreign/absent target,
and the runner's temporary directory is removed even when Docker fails. A failed
startup/removal remains a failed run. These use a fake Docker executable; they
are separate from controller installation cleanup and hardware-stop verification.
