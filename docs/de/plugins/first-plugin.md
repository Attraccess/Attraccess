# Ihr erstes Plugin

<!-- llms-description: Anleitung: das Beispiel-Plugin hello-world bauen, installieren, Seite und API ansehen und dann ändern. -->

Ein Plugin ergänzt Attraccess, ohne Attraccess selbst zu ändern: eine neue Seite, eine neue API-Adresse oder eine Reaktion auf ein Ereignis. Diese Anleitung nimmt das kleine Beispiel-Plugin `plugin-hello-world`, installiert es und ändert es. Sie brauchen Grundkenntnisse in TypeScript.

```mermaid
flowchart LR
  accTitle: Die Teile des Beispiel-Plugins
  subgraph P [plugin-hello-world]
    F[Frontend<br>eine Seite]
    B[Backend<br>eine API-Adresse]
    M[Manifest<br>Name und Rechte]
  end
  M -->|wird zuerst gelesen| A[Attraccess]
  F -->|erscheint in der Web-App| A
  B -->|läuft im Server| A
```

## Was Sie brauchen

- Eine Kopie des Attraccess-Quellcodes, die auf Ihrem Rechner läuft, siehe [Entwicklerhandbuch](developer/overview.md)
- Einen Benutzer mit der Berechtigung, Plugins zu verwalten (`system.plugins.manage`)

Das Beispiel nutzt Bauhilfen aus dem Repository. Bauen Sie es daher innerhalb der Kopie.

## Das Beispiel bauen und installieren

1. Installieren Sie einmalig die Abhängigkeiten des Repositorys, in dessen Hauptordner:

   ```bash
   pnpm install
   ```

2. Bauen Sie das Beispiel:

   ```bash
   cd examples/plugin-hello-world
   node build.mjs
   ```

3. Legen Sie das Manifest dazu und packen Sie alles in eine ZIP-Datei:

   ```bash
   cp plugin.json package/
   cd package && zip -r ../plugin-hello-world.zip . && cd ..
   ```

4. Öffnen Sie in Attraccess **Einstellungen → Plugins → Plugin installieren** und wählen Sie **ZIP-Datei hochladen**.
5. Wählen Sie `plugin-hello-world.zip` aus und klicken Sie auf **Hochladen oder aktualisieren**.
6. Klicken Sie im Banner **Neustart erforderlich** auf **Jetzt neu starten**.

Nach dem Neustart enthält die Seitenleiste die Gruppe **Hello World**. Ihre Seite begrüßt die Benutzer mit den IDs 1 bis 5.

## Was im Ordner liegt

| Datei                     | Wofür sie da ist                                                              |
| ------------------------- | ----------------------------------------------------------------------------- |
| `plugin.json`             | Das Manifest für ein ZIP-Plugin: Name, Version, Rechte und Dateien            |
| `package.json`            | Dieselben Angaben für ein Plugin aus npm, dazu die Werkzeuge                  |
| `backend/plugin.ts`       | Der Code, der im Server läuft                                                 |
| `frontend/src/plugin.tsx` | Die Seite, der Seitenleisten-Eintrag und zwei Ergänzungen auf den MQTT-Seiten |
| `frontend/src/styles.css` | Das Aussehen der Seite                                                        |
| `frontend/vite.config.ts` | Wie das Frontend gebaut wird                                                  |
| `build.mjs`               | Baut beide Hälften in den Ordner `package/`                                   |
| `plugin.spec.mts`         | Automatische Tests                                                            |

## Wie die Begrüßung auf die Seite kommt

```mermaid
sequenceDiagram
  accTitle: Von der Seite zu den Namen und zurück
  participant P as Seite
  participant B as Plugin-Backend
  participant A as Attraccess
  P->>B: GET /api/hello-world/greetings
  B->>A: Namen der Benutzer 1 bis 5?
  Note over A: prüft READ_USERS
  A-->>B: Namen
  B-->>P: „Hello, Anna Berger!“
```

**Das Manifest** verlangt die Berechtigungen, die das Plugin braucht. Ohne `READ_USERS` scheitert der zweite Schritt mit einem Fehler, der die fehlende Berechtigung nennt.

```json
"permissions": ["READ_USERS", "LISTEN_EVENTS", "ACCESS_MQTT_SERVERS", "TRIGGER_FLOWS"]
```

**Das Backend** ergänzt die Adresse. Attraccess stellt `/api` voran, aus `hello-world` und `greetings` wird also `/api/hello-world/greetings`:

```ts
@Controller('hello-world')
class HelloWorldController {
  constructor(@Inject(HelloWorldService) private readonly service: HelloWorldService) {}

  @Get('greetings')
  async greetings(): Promise<{ greetings: string[] }> {
    return { greetings: await this.service.greetUsers() };
  }
}
```

Der Service fragt Attraccess nach den Namen. Ein Plugin liest die Datenbank nie selbst:

```ts
const names = await this.context.hostData.users.getDisplayNames([1, 2, 3, 4, 5]);
```

**Das Frontend** sagt, welche Seite es gibt, und ruft die Adresse auf:

```tsx
getRoutes(): RouteConfig[] {
  return [{ path: '/hello-world', authRequired: true, element: <HelloWorldPage /> }];
}
```

> [!WARNING]
> `authRequired` schützt nur die Seite. Die Adresse im Beispiel hat keine eigene Prüfung: Wer den Server erreicht, kann die Begrüßungen lesen. Setzen Sie bei einem echten Plugin `@Auth()` aus `@attraccess/plugins-backend-sdk` an jeden Controller.

## Ihre erste Änderung

1. Öffnen Sie `backend/plugin.ts` und suchen Sie `greetUsers()`.
2. Ersetzen Sie `Hello, ${name}!` durch einen eigenen Text.
3. Erhöhen Sie `version` in `plugin.json`, zum Beispiel auf `1.0.1`.
4. Bauen und packen Sie das Plugin erneut (Schritte 2 und 3 oben).
5. Laden Sie die neue ZIP-Datei hoch und starten Sie neu.

Die Seite zeigt Ihren Text.

## Was das Beispiel noch kann

- **Es reagiert auf ein Ereignis.** Beginnt jemand, eine Maschine zu nutzen, schreibt das Plugin eine Zeile in das Server-Log.
- **Es ergänzt einen Schritt für Flows.** Der Auslöser **Hello World usage started** startet einen Flow, wenn der gewählte Benutzer eine Maschine startet.
- **Es sendet eine MQTT-Nachricht** über den MQTT-Server mit der ID 1. Gibt es keinen, schreibt das Plugin eine Warnung in das Log und läuft weiter.
- **Es ergänzt eine Karte und ein Kennzeichen** auf den Seiten Ihrer MQTT-Server.

## Ein eigenes Plugin beginnen

1. Kopieren Sie den Ordner `examples/plugin-hello-world` neben das Original.
2. Geben Sie ihm in `package.json` und `plugin.json` einen eigenen Namen und ändern Sie die Adresse `hello-world` in beiden Hälften. Ändern Sie auch `name` in `frontend/vite.config.ts`.
3. Löschen Sie, was Sie nicht brauchen, und entfernen Sie die zugehörige Berechtigung aus beiden Manifesten. Administratoren sehen vor der Installation jede Berechtigung.

## Wie es weitergeht

- [Plugins entwickeln](plugins/developing-plugins.md) erklärt jeden Baustein
- [Plugin-Speicher](plugins/plugin-storage.md) bewahrt eigene Daten auf
- [Geräte aus Plugins](plugins/plugin-devices.md) bindet Geräte an
- [Plugins installieren](plugins/installing-plugins.md) behandelt Updates, Entfernen und Probleme
