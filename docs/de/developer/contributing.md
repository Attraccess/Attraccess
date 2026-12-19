# Mitwirken

<!-- llms-description: Wie Sie zu Attraccess beitragen: Fork, Branch, Code-Stil, Tests, Issue-Tracking und Fehlermeldungen. -->

Attraccess ist ein Projekt mit öffentlich einsehbarem Quellcode (source-available) und begrüßt Beiträge von Anwendern, Integrationspartnern und Entwicklern. Diese Anleitung erklärt, wie Sie sich beteiligen können.

Der Quellcode, Forks und weitergegebene Änderungen unterliegen der [modifizierten Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md). Kommerzielle Nutzung erfordert nach der 30-tägigen Testphase eine Lizenz; weitere Informationen finden Sie unter [Lizenzierung](getting-started/overview.md#lizenzierung).

## Quellcode

Der Quellcode wird auf GitHub gehostet:

**[github.com/attraccess/Attraccess](https://github.com/attraccess/Attraccess)**

## So können Sie beitragen

### 1. Repository forken

Erstellen Sie einen Fork des Attraccess-Repositorys auf GitHub.

### 2. Fork klonen

```bash
git clone https://github.com/ihr-benutzername/Attraccess.git
cd Attraccess
pnpm install
```

### 3. Feature-Branch erstellen

```bash
git checkout -b feature/ihr-feature-name
```

### 4. Änderungen vornehmen

Entwickeln Sie Ihr Feature oder Ihren Fix. Beachten Sie die unten aufgeführten Code-Style-Richtlinien.

### 5. Tests ausführen

```bash
pnpm nx test api
pnpm nx test frontend
```

### 6. Pull Request erstellen

Pushen Sie Ihren Branch und erstellen Sie einen Pull Request gegen den `main`-Branch des Original-Repositorys. Beschreiben Sie Ihre Änderungen klar in der Pull-Request-Beschreibung.

## Code-Style

- **Sprache:** TypeScript für den gesamten Frontend- und Backend-Code
- **Linting:** ESLint ist für das Projekt konfiguriert. Führen Sie Linting vor dem Einreichen aus:
  ```bash
  pnpm nx lint api
  pnpm nx lint frontend
  ```
- **Formatierung:** Prettier formatiert den Code. Der Pre-Commit-Hook formatiert die Dateien, die Sie für den Commit vormerken (`git add`); mit `pnpm format` formatieren Sie alles. Die CI prüft die Formatierung mit `pnpm format:check` und schlägt bei unformatierten Dateien fehl. Dateien, die Prettier nicht anfassen darf, stehen mit Begründung in `.prettierignore`.
- Folgen Sie den bestehenden Codemustern und Konventionen in der Codebasis

## Tests

- **Framework:** Jest wird für Unit-Tests verwendet
- Platzieren Sie Testdateien neben den Quelldateien, die sie testen (z. B. `my-service.spec.ts`)
- Schreiben Sie Tests für neue Features und Bugfixes
- `pnpm nx run api:test-alerting` führt den Prometheus-/Grafana-Alarmtest mit echten Containern (testcontainers) aus und benötigt Docker. Er gehört nicht zu `pnpm nx test api`; die CI führt ihn zusammen mit den anderen `test-*`-Targets aus, und er schlägt fehl, wenn Docker nicht verfügbar ist

## Dokumentationsseiten

Jede Seite, die in `docs/en/_sidebar.md` oder `docs/de/_sidebar.md` verlinkt ist, braucht für `llms.txt` eine einsätzige Beschreibung in der Sprache der Seite, als HTML-Kommentar direkt unter der ersten Überschrift: `<!-- llms-description: ... -->`. Nach dem Hinzufügen einer Seite oder einer Änderung an Seitenleiste oder Beschreibung führen Sie `node scripts/docs/generate-llms-txt.mjs` aus und committen die aktualisierte `docs/llms.txt`; `lint` und `test` schlagen sonst fehl. Siehe [KI-Agenten](developer/ai-agents.md).

## Issue-Tracking

Issues werden auf GitHub verfolgt:

**[github.com/attraccess/Attraccess/issues](https://github.com/attraccess/Attraccess/issues)**

Prüfen Sie vor Beginn der Arbeit an einem Feature, ob bereits ein Issue existiert. Falls nicht, erstellen Sie eines, um die Änderung vor der Implementierung zu besprechen.

## Fehler melden

Wenn Sie einen Fehler melden, geben Sie bitte Folgendes an:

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

- [Entwickler-Überblick](developer/overview.md) – Erste Schritte in der Entwicklung
- [Architektur](developer/architecture.md) – Projektstruktur
- [API-Referenz](developer/api-reference.md) – REST-API-Dokumentation
