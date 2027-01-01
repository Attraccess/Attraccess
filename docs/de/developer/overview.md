# Entwickler-Überblick

<!-- llms-description: Einstieg für Entwickler: Technik, Voraussetzungen, erster Start, Optionen der Entwicklungsserver, Testlizenzen und nützliche Befehle. -->

Diese Anleitung führt Sie vom leeren Ordner bis zu einem Attraccess, das auf Ihrem Computer läuft. Attraccess ist eine Webanwendung mit öffentlich einsehbarem Quellcode (source-available), die den Zugang zu Maschinen steuert und Ressourcen verwaltet.

```mermaid
flowchart LR
  accTitle: Was beim Entwickeln auf Ihrem Computer läuft
  B[Browser] --> F[Frontend<br>Port 4200] --> A[API<br>Port 3000] --> P[(PostgreSQL<br>in Docker)]
```

Entwicklung, Weitergabe und kommerzielle Nutzung unterliegen der [modifizierten Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md). Einen Überblick finden Sie unter [Lizenzierung](getting-started/overview.md#lizenzierung).

> [!TIP]
> Möchten Sie Attraccess erweitern, ohne es zu ändern? Beginnen Sie mit [Ihr erstes Plugin](plugins/first-plugin.md).

## Erste Schritte

Sie brauchen einen Computer mit macOS oder Linux und diese Programme:

| Programm    | Version                                 | Zweck                                   |
| ----------- | --------------------------------------- | --------------------------------------- |
| **Git**     | aktuell                                 | Versionsverwaltung                      |
| **Docker**  | aktuell, mit `docker compose`           | Führt PostgreSQL und andere Dienste aus |
| **Node.js** | 26.13 oder neuer (26.x), siehe `.nvmrc` | JavaScript-Laufzeitumgebung             |
| **pnpm**    | 12 oder neuer, siehe `package.json`     | Paketmanager                            |

Das Einrichtungsskript unten installiert fehlende Versionen von Node.js und pnpm. Docker installieren Sie selbst.

1. Holen Sie den Code:

   ```bash
   git clone https://github.com/attraccess/Attraccess.git
   cd Attraccess
   ```

2. Starten Sie die Einrichtung. Sie installiert die Abhängigkeiten, legt die `.env` an, startet PostgreSQL, erstellt eine Datenbank für diesen Ordner und bereitet ihre Tabellen vor:

   ```bash
   ./scripts/setup-dev-dependencies.sh
   ```

3. Legen Sie einen Administrator und einige Beispielmaschinen an:

   ```bash
   pnpm seed:dev -- --demo --username admin --password change-me
   ```

4. Starten Sie Attraccess:

   ```bash
   pnpm serve
   ```

5. Öffnen Sie die **Frontend**-Adresse aus dem Kasten im Terminal und melden Sie sich an.

Mit `--workspace-only` wiederholen Sie die Einrichtung, ohne Programme außerhalb des Projekts anzufassen.

### Mehrere Kopien gleichzeitig

Jede Kopie des Repositorys bekommt eine eigene Datenbank mit dem Namen `attraccess_<Ordner>`, und `pnpm serve` sucht freie Ports. Deshalb können mehrere Kopien nebeneinander laufen. Dieser Befehl legt einen Git-Worktree an und richtet ihn vollständig ein:

```bash
scripts/dev/create-worktree.sh ../my-feature feature/my-feature origin/main
```

| Variable            | Verwenden Sie sie, wenn                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PORT`     | Port 5432 auf Ihrem Computer belegt ist                                                                    |
| `DEV_POSTGRES_URL`  | Sie einen vorhandenen PostgreSQL-Server nutzen möchten                                                     |
| `TEST_DATABASE_URL` | Sie Tests mit Datenbank ausführen: eine Administrator-Verbindung, jeder Test legt eine eigene Datenbank an |

## Die Entwicklungsserver

`pnpm serve` startet API und Frontend und lädt sie bei Änderungen am Code neu. Der Befehl sucht freie Ports ab 3000 (API), 4200 (Frontend) und 4300 (Vorschau) und zeigt das Ergebnis an.

Solange er läuft, stehen die Adressen auch in `.dev-serve-ports.json`, praktisch für Skripte:

```bash
jq -r '.frontend.url' .dev-serve-ports.json
```

| Option                          | Wirkung                                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| `--only=api`, `--only=frontend` | Startet nur eine Hälfte                                                                  |
| `--with-plugin=<Name>[,<Name>]` | Baut und installiert vorher Plugins aus `apps/plugins`                                   |
| `--with-matter`                 | Startet auch den Matter-Sidecar und installiert das Matter-Plugin                        |
| `--with-slicer`                 | Startet auch den Slicer-Sidecar und installiert das 3D-Drucker-Plugin                    |
| `--with-wago-runtime`           | Baut vorher die WAGO-CC100-Laufzeit neu (braucht Docker) und installiert das WAGO-Plugin |
| `--with-kiosk`                  | Baut vorher die Installationsprogramme des Companion                                     |
| `--with-attractap`              | Baut vorher die Reader-Firmware (braucht ESP-IDF, siehe unten)                           |
| `--license=…`                   | Verwendet eine [Testlizenz](#testlizenzen)                                               |
| `--tui`                         | Fragt, was mitstarten soll, und zeigt dann die Terminal-Oberfläche von Nx                |
| `PORT=3010 pnpm serve`          | Legt den API-Port fest; bricht ab, wenn er belegt ist                                    |
| `VITE_PORT=4250 pnpm serve`     | Legt den Frontend-Port fest; bricht ab, wenn er belegt ist                               |

`--with-slicer` startet den Sidecar in Docker. Beim ersten Start wird sein Image gebaut, etwa 2 GB. Damit er stattdessen aus dem Quelltext läuft, setzen Sie beide Variablen in Ihrer Shell:

| Variable              | Wert                                                                              |
| --------------------- | --------------------------------------------------------------------------------- |
| `SLICER_ORCA_PATH`    | Die Datei `AppRun` eines entpackten OrcaSlicer-AppImages                          |
| `SLICER_PROFILES_DIR` | Der Ordner `resources/profiles` aus dem Quelltext von OrcaSlicer, gleiche Version |

Für die Arbeit an der Firmware installieren Sie die Werkzeuge von ESP-IDF mit `INSTALL_ESP_IDF=true ./scripts/setup-dev-dependencies.sh --workspace-only` in das Projekt.

## Testlizenzen

Einige Funktionen brauchen eine Lizenz. Beim Entwickeln erzeugen Sie sich selbst eine Testlizenz:

```bash
pnpm serve --license=all
```

| Option                                           | Ergebnis                                                                                                          |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `--license=all`                                  | Alle Module, auch die der Plugins                                                                                 |
| `--license=billing,wago`                         | Genau diese Module; ein unbekannter Name bricht mit einer Liste der bekannten ab                                  |
| `--license=expired`                              | Alle Module, seit einer Stunde abgelaufen. Ohne einen anderen gültigen Schlüssel startet die API nicht            |
| `--license=none`                                 | Entfernt die Testlizenz                                                                                           |
| `--license-users=<n>`, `--license-resources=<n>` | Nutzungsgrenzen                                                                                                   |
| `--license-expires-in=<Zeit>`                    | Laufzeit, zum Beispiel `45s`, `2m`, `12h` oder `30d` (Standard). Mit `2m` sehen Sie einer Lizenz beim Ablaufen zu |

`pnpm dev:license --license=…` tut dasselbe, ohne die Server zu starten. Ihre anderen Lizenzschlüssel bleiben unverändert. Testlizenzen gelten nur in Entwicklungs-Builds, und jede Seite zeigt ein rotes Banner mit dem Hinweis auf die Entwicklungslizenz. Die Lizenz gehört zur Adresse Ihrer Instanz: Führen Sie den Befehl erneut aus, wenn Sie die Anwendungs-URL ändern.

## Nützliche Befehle

| Befehl                                                       | Beschreibung                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `pnpm services`                                              | Dienste auswählen und starten: PostgreSQL, Mailpit, RabbitMQ, Keycloak und mehr |
| `pnpm nx run api:migrations-run`                             | Die Tabellen der Datenbank aktualisieren                                        |
| `pnpm nx test api`, `pnpm nx test frontend`                  | Die Tests eines Projekts ausführen                                              |
| `pnpm nx affected -t typecheck,lint,test --base=origin/main` | Alles prüfen, was Ihre Änderungen berühren                                      |
| `pnpm format`                                                | Alle Dateien formatieren                                                        |
| `pnpm lint:files`                                            | Dateigrößen, Dateinamen und Import-Zyklen prüfen                                |
| `pnpm precommit:all`                                         | Alle Prüfungen für das ganze Repository ausführen (langsam)                     |
| `pnpm nx build api`, `pnpm nx build frontend`                | Für den Produktivbetrieb bauen                                                  |

## Technologie-Stack

| Ebene                 | Technologie                                             |
| --------------------- | ------------------------------------------------------- |
| **Frontend**          | React, TypeScript, HeroUI, TanStack Query, React Router |
| **Backend**           | NestJS (Node.js), TypeScript                            |
| **Datenbank**         | PostgreSQL mit TypeORM                                  |
| **Monorepo**          | Nx-Workspace                                            |
| **Paketmanager**      | pnpm                                                    |
| **Containerisierung** | Docker                                                  |

## Siehe auch

- [Architektur](developer/architecture.md): welcher Teil des Codes was tut
- [API-Referenz](developer/api-reference.md): die REST-API
- [Mitwirken](developer/contributing.md): wie Sie eine Änderung einreichen
- [Plugins entwickeln](plugins/developing-plugins.md): Attraccess erweitern, ohne es zu ändern
