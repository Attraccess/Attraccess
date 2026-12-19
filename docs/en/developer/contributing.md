# Contributing

<!-- llms-description: How to contribute to Attraccess: forking, branching, code style, testing, issue tracking and reporting bugs. -->

Attraccess is a source-available project and welcomes contributions from users, integration partners and developers. This guide explains how to get involved.

The source code, forks and redistributed modifications are subject to the [modified Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md). Commercial use requires a license after the 30-day evaluation; see [Licensing](getting-started/overview.md#licensing) for an English summary of the German license terms.

## Source Code

The source code is hosted on GitHub:

**[github.com/attraccess/Attraccess](https://github.com/attraccess/Attraccess)**

## How to Contribute

### 1. Fork the Repository

Create a fork of the Attraccess repository on GitHub.

### 2. Clone Your Fork

```bash
git clone https://github.com/your-username/Attraccess.git
cd Attraccess
pnpm install
```

### 3. Create a Feature Branch

```bash
git checkout -b feature/your-feature-name
```

### 4. Make Your Changes

Develop your feature or fix. Follow the code style guidelines below.

### 5. Run Tests

```bash
pnpm nx test api
pnpm nx test frontend
```

### 6. Submit a Pull Request

Push your branch and create a pull request against the `main` branch on the original repository. Describe your changes clearly in the pull request description.

## Code Style

- **Language:** TypeScript for all frontend and backend code
- **Linting:** ESLint is configured for the project. Run linting before submitting:
  ```bash
  pnpm nx lint api
  pnpm nx lint frontend
  ```
- **Formatting:** Prettier formats the code. The pre-commit hook formats the files you stage; run `pnpm format` to format everything. CI checks formatting with `pnpm format:check` and fails on unformatted files. Files Prettier must not touch are listed, with reasons, in `.prettierignore`.
- Follow existing code patterns and conventions in the codebase

## Testing

- **Framework:** Jest is used for unit tests
- Place test files next to the source files they test (e.g., `my-service.spec.ts`)
- Write tests for new features and bug fixes
- `pnpm nx run api:test-alerting` runs the Prometheus/Grafana alert test with real containers (testcontainers) and needs Docker. It is not part of `pnpm nx test api`; CI runs it with the other `test-*` targets and it fails if Docker is unavailable

## Documentation pages

Every page linked from `docs/en/_sidebar.md` or `docs/de/_sidebar.md` needs a one-sentence description for `llms.txt`, written in the language of the page, as an HTML comment directly below the first heading: `<!-- llms-description: ... -->`. After adding a page or changing a sidebar or description, run `node scripts/docs/generate-llms-txt.mjs` and commit the updated `docs/llms.txt`; `lint` and `test` fail otherwise. See [AI Agents](developer/ai-agents.md).

## Issue Tracking

Issues are tracked on GitHub:

**[github.com/attraccess/Attraccess/issues](https://github.com/attraccess/Attraccess/issues)**

Before starting work on a feature, check if there is an existing issue. If not, create one to discuss the change before implementing it.

## Reporting Bugs

When reporting a bug, include:

- Steps to reproduce the issue
- Expected behavior
- Actual behavior
- Attraccess version and deployment method (Docker, etc.)
- Browser and operating system (for frontend issues)

## Feature Requests

Feature requests are welcome. Open a GitHub issue with the label "feature request" and describe:

- The problem you are trying to solve
- Your proposed solution
- Any alternatives you have considered

## See Also

- [Developer Overview](developer/overview.md) – Getting started with development
- [Architecture](developer/architecture.md) – Project structure
- [API Reference](developer/api-reference.md) – REST API documentation
