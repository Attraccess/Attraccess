# Contributing

<!-- llms-description: How to contribute to Attraccess: forking, branching, commit messages, code style, testing and reporting bugs. -->

Attraccess is a source-available project and welcomes contributions from users, integration partners and developers. This guide explains how to get involved.

The source code, forks and redistributed modifications are subject to the [modified Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md). Only private hobby use, and use by small non-profit organizations with legal proof of their status for their own non-commercial purposes, are free; everyone else needs a license after the one-time 30-day evaluation. See [Licensing](getting-started/overview.md#licensing) for an English summary of the German license terms.

## Source Code

The source code is hosted on GitHub:

**[github.com/attraccess/Attraccess](https://github.com/attraccess/Attraccess)**

## How to Contribute

```mermaid
flowchart LR
  accTitle: The way of a change into Attraccess
  I[Issue<br>agree on the idea] --> B[Branch<br>in your fork] --> C[Commit<br>hook checks it] --> P[Pull request<br>CI checks it] --> M[Merged]
```

1. Look for an [issue](https://github.com/attraccess/Attraccess/issues) that describes the change. If there is none, create one and discuss the idea first.
2. Fork the repository on GitHub and set it up as described in the [Developer Overview](developer/overview.md#getting-started).
3. Create a branch:

   ```bash
   git checkout -b feature/your-feature-name
   ```

4. Make your change, with tests.
5. Check everything your change touches:

   ```bash
   pnpm nx affected -t typecheck,lint,test --base=origin/main
   ```

6. Commit. Write the message as described [below](#commit-messages).
7. Push your branch, open a pull request against `main` and describe what changes and why.

## Commit Messages

Commits and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `<type>(<optional area>): <what changes>`, at most 120 characters. For example:

```text
feat: add Coolify-ready docker-compose
fix(metrics): count reader connections once
```

Allowed types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` and `revert`. A hook checks your commits, and CI checks the commits and the title of the pull request.

## Code Style

- **Language:** TypeScript for frontend and backend.
- **Formatting:** Prettier. The commit hook formats the files you stage; `pnpm format` formats everything. CI fails on unformatted files. Exceptions are listed in `.prettierignore`.
- **Linting:** ESLint, for example `pnpm nx lint api`.
- **File size:** at most 600 lines per code file and 1,000 lines per test file.
- **File names:** two files must not differ only in upper and lower case.
- **Imports:** no circular imports between files.
- **Generated code:** never commit the [generated API clients](developer/architecture.md#libraries), and never edit `CHANGELOG.md` by hand.

`pnpm lint:files` checks file sizes, names and circular imports. The reasons and all details are in [CONTRIBUTING.md](https://github.com/Attraccess/Attraccess/blob/main/CONTRIBUTING.md).

## Testing

- The API, most libraries and plugin backends use **Jest**. The frontend, plugin frontends and the `ui` library use **Vitest**. `pnpm nx test <project>` starts the right one.
- Place a test next to the file it tests, for example `my-service.spec.ts`.
- Write tests for new features and bug fixes.
- Tests that need a database read `TEST_DATABASE_URL`, an administrator connection to PostgreSQL. Each test creates its own database. At its end, an API test run removes databases that its tests left behind and names the spec in a warning. What killed runs leave behind is removed by later API test runs: test databases after 24 hours, and the migrated template databases they are copied from after 7 days without use.
- `pnpm nx run api:test-alerting` checks the Prometheus and Grafana alerts with real containers. It needs Docker, fails without it, and is not part of `pnpm nx test api`.

## Documentation pages

Every page linked from `docs/en/_sidebar.md` or `docs/de/_sidebar.md` needs a one-sentence description for `llms.txt`, written in the language of the page, as an HTML comment directly below the first heading: `<!-- llms-description: ... -->`. After adding a page or changing a sidebar or description, run `node scripts/docs/generate-llms-txt.mjs` and commit the updated `docs/llms.txt`; `lint` and `test` fail otherwise. See [AI Agents](developer/ai-agents.md).

## Reporting Bugs

Create a [GitHub issue](https://github.com/attraccess/Attraccess/issues) and include:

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

- [Developer Overview](developer/overview.md): Getting started with development
- [Architecture](developer/architecture.md): Project structure
- [API Reference](developer/api-reference.md): REST API documentation
