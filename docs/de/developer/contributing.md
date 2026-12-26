# Mitwirken

<!-- llms-description: Wie Sie zu Attraccess beitragen: Fork, Branch, Commit-Nachrichten, Code-Stil, Tests und Fehlermeldungen. -->

Attraccess ist ein Projekt mit öffentlich einsehbarem Quellcode (source-available) und begrüßt Beiträge von Anwendern, Integrationspartnern und Entwicklern. Diese Anleitung erklärt, wie Sie sich beteiligen können.

Der Quellcode, Forks und weitergegebene Änderungen unterliegen der [modifizierten Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md). Kostenlos sind nur die private Hobbynutzung und die Nutzung durch kleine gemeinnützige Organisationen mit rechtlichem Nachweis zu eigenen, nicht-kommerziellen Zwecken; alle anderen brauchen nach der einmaligen 30-tägigen Testphase eine Lizenz. Weitere Informationen finden Sie unter [Lizenzierung](getting-started/overview.md#lizenzierung).

## Quellcode

Der Quellcode wird auf GitHub gehostet:

**[github.com/attraccess/Attraccess](https://github.com/attraccess/Attraccess)**

## So können Sie beitragen

```mermaid
flowchart LR
  accTitle: Der Weg einer Änderung in Attraccess
  I[Issue<br>Idee absprechen] --> B[Branch<br>in Ihrem Fork] --> C[Commit<br>Hook prüft] --> P[Pull Request<br>CI prüft] --> M[Übernommen]
```

1. Suchen Sie ein [Issue](https://github.com/attraccess/Attraccess/issues), das die Änderung beschreibt. Gibt es keines, legen Sie eines an und besprechen Sie die Idee zuerst.
2. Forken Sie das Repository auf GitHub und richten Sie es ein, wie im [Entwickler-Überblick](developer/overview.md#erste-schritte) beschrieben.
3. Erstellen Sie einen Branch:

   ```bash
   git checkout -b feature/ihr-feature-name
   ```

4. Nehmen Sie Ihre Änderung vor, mit Tests.
5. Prüfen Sie alles, was Ihre Änderung berührt:

   ```bash
   pnpm nx affected -t typecheck,lint,test --base=origin/main
   ```

6. Committen Sie. Wie die Nachricht aussieht, steht [unten](#commit-nachrichten).
7. Pushen Sie Ihren Branch, öffnen Sie einen Pull Request gegen `main` und beschreiben Sie, was sich ändert und warum.

## Commit-Nachrichten

Commits und Titel von Pull Requests folgen [Conventional Commits](https://www.conventionalcommits.org/de/v1.0.0/): `<Typ>(<Bereich, optional>): <was sich ändert>`, höchstens 120 Zeichen, auf Englisch. Zum Beispiel:

```text
feat: add Coolify-ready docker-compose
fix(metrics): count reader connections once
```

Erlaubte Typen sind `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` und `revert`. Ein Hook prüft Ihre Commits, die CI prüft die Commits und den Titel des Pull Requests.

## Code-Style

- **Sprache:** TypeScript für Frontend und Backend.
- **Formatierung:** Prettier. Der Commit-Hook formatiert die Dateien, die Sie vormerken (`git add`); `pnpm format` formatiert alles. Die CI schlägt bei unformatierten Dateien fehl. Ausnahmen stehen in `.prettierignore`.
- **Linting:** ESLint, zum Beispiel `pnpm nx lint api`.
- **Dateigröße:** höchstens 600 Zeilen je Codedatei und 1.000 Zeilen je Testdatei.
- **Dateinamen:** Zwei Dateien dürfen sich nicht nur in Groß- und Kleinschreibung unterscheiden.
- **Importe:** keine Import-Zyklen zwischen Dateien.
- **Generierter Code:** Committen Sie nie die [generierten API-Clients](developer/architecture.md#bibliotheken), und bearbeiten Sie `CHANGELOG.md` nie von Hand.

`pnpm lint:files` prüft Dateigrößen, Dateinamen und Import-Zyklen. Gründe und Einzelheiten stehen in der [CONTRIBUTING.md](https://github.com/Attraccess/Attraccess/blob/main/CONTRIBUTING.md) (Englisch).

## Tests

- Die API, die meisten Bibliotheken und die Backends der Plugins verwenden **Jest**. Das Frontend, die Frontends der Plugins und die Bibliothek `ui` verwenden **Vitest**. `pnpm nx test <Projekt>` startet das richtige.
- Legen Sie einen Test neben die Datei, die er prüft, zum Beispiel `my-service.spec.ts`.
- Schreiben Sie Tests für neue Funktionen und Fehlerbehebungen.
- Tests mit Datenbank lesen `TEST_DATABASE_URL`, eine Administrator-Verbindung zu PostgreSQL. Jeder Test legt eine eigene Datenbank an. Am Ende entfernt ein Lauf der API-Tests Datenbanken, die seine Tests zurückgelassen haben, und nennt die Testdatei in einer Warnung. Was abgebrochene Läufe zurücklassen, entfernen spätere Läufe der API-Tests: Testdatenbanken nach 24 Stunden, die migrierten Vorlagen, aus denen sie kopiert werden, nach 7 Tagen ohne Nutzung.
- `pnpm nx run api:test-alerting` prüft die Alarme von Prometheus und Grafana mit echten Containern. Der Test braucht Docker, schlägt ohne Docker fehl und gehört nicht zu `pnpm nx test api`.

## Dokumentationsseiten

Jede Seite, die in `docs/en/_sidebar.md` oder `docs/de/_sidebar.md` verlinkt ist, braucht für `llms.txt` eine einsätzige Beschreibung in der Sprache der Seite, als HTML-Kommentar direkt unter der ersten Überschrift: `<!-- llms-description: ... -->`. Nach dem Hinzufügen einer Seite oder einer Änderung an Seitenleiste oder Beschreibung führen Sie `node scripts/docs/generate-llms-txt.mjs` aus und committen die aktualisierte `docs/llms.txt`; `lint` und `test` schlagen sonst fehl. Siehe [KI-Agenten](developer/ai-agents.md).

## Fehler melden

Erstellen Sie ein [GitHub-Issue](https://github.com/attraccess/Attraccess/issues) und geben Sie an:

- Schritte zur Reproduktion des Problems
- Erwartetes Verhalten
- Tatsächliches Verhalten
- Attraccess-Version und Bereitstellungsmethode (Docker usw.)
- Browser und Betriebssystem (bei Frontend-Problemen)

## Feature-Anfragen

Feature-Anfragen sind willkommen. Erstellen Sie ein GitHub-Issue mit dem Label "feature request" und beschreiben Sie:

- Das Problem, das Sie lösen möchten
- Ihre vorgeschlagene Lösung
- Mögliche Alternativen, die Sie in Betracht gezogen haben

## Siehe auch

- [Entwickler-Überblick](developer/overview.md): Erste Schritte in der Entwicklung
- [Architektur](developer/architecture.md): Projektstruktur
- [API-Referenz](developer/api-reference.md): REST-API-Dokumentation
