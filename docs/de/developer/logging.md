# Ziele für API-Logs

<!-- llms-description: Wie die API Logs mit RoutedLogger an Ziele leitet, inklusive Treiber-Registrierung und Start-Lebenszyklus. -->

Die API schreibt ihr Log an ein oder mehrere **Ziele**: die Konsole, eine Datei oder ein Ziel, das Sie ergänzen. Services und Plugins merken davon nichts. Sie verwenden den gewöhnlichen `Logger` aus `@nestjs/common`.

```mermaid
flowchart LR
  accTitle: Der Weg eines Log-Eintrags vom Service zu seinen Zielen
  S[Service oder Plugin<br>Logger] --> R[RoutedLogger<br>filtert nach Ebene] --> W[Winston<br>verteilt Kopien]
  W --> C[console]
  W --> F[file]
  W --> X[Ihr Treiber]
```

Welche Ziele benutzt werden, legen Umgebungsvariablen fest, siehe [API-Anwendungslogs](installation/environment-variables.md#api-anwendungslogs).

`RoutedLogger` erweitert Nests `ConsoleLogger`; Argumente und Ebenen verhalten sich deshalb genau wie in Nest. Er gibt Nachrichten unverändert weiter, zusammen mit Kontext, Ebene, ISO-Zeitstempel und Stack. Winston verteilt und puffert sie:

- **console** nutzt Winston Console mit der Formatierung von Nest. `error` und `fatal` gehen an stderr.
- **file** hängt UTF-8-Text ohne Farben an eine Datei an. Der Treiber meldet Schreibfehler und wartet beim Herunterfahren auf offene Schreibvorgänge.

## Einen Treiber registrieren

Implementieren Sie `LogDestinationDriver` aus `apps/api/src/logging/log-destinations.ts` in dieser oder einer eigenen Treiberdatei und ergänzen Sie einen Namen in `defaultLogDrivers`. `configure(env, cwd)` validiert die Optionen des ausgewählten Treibers und gibt eine Factory für einen normalen `winston-transport` zurück. Nicht ausgewählte Treiber werden nicht konfiguriert. Konfigurationsfehler müssen vor dem Öffnen von Ressourcen mit einer verständlichen Meldung ausgelöst werden; die Factory übernimmt IO und Formatierung.

```ts
import Transport from 'winston-transport';
import { LogDestinationDriver, RoutedLogEntry } from './log-destinations';

const exampleDriver: LogDestinationDriver = {
  configure(env) {
    const endpoint = env.LOG_EXAMPLE_ENDPOINT?.trim();
    if (!endpoint) throw new Error('LOG_EXAMPLE_ENDPOINT is required for example.');
    return () =>
      new Transport({
        log(info: RoutedLogEntry, callback) {
          // info an endpoint liefern; nach Zustellung/Pufferung bestätigen.
          // Bei Fehlern ein "error"-Ereignis am Transport auslösen.
          callback();
        },
        close() {
          /* Ressourcen des Ziels freigeben */
        },
      });
  },
};

// Im Register: example: exampleDriver
// Umgebung: LOG_DESTINATIONS=console,example
```

Einträge enthalten `message`, die Nest-Ebene `level` (`log`, `warn`, `error`, `debug`, `verbose`, `fatal`), `context`, `timestamp` (ISO), `displayTimestamp` (Nest-Konsolenzeitstempel), optional `stack` und `printStack`. Variadische Nachrichten erzeugen einzelne Einträge wie einzelne Nest-Ausgabezeilen. `printStack` markiert den letzten Eintrag, damit ein lesbarer Treiber den übergebenen Stack einmal ausgibt. Ein Error als Nachricht bleibt einschließlich seiner Details erhalten. Felder `message` oder `level` innerhalb eines Nachrichtenobjekts dürfen nicht als Routing-Metadaten interpretiert werden. Jeder Treiber besitzt seine Formatierung. Der Router filtert mit Nest vor Winston und lässt alle verbleibenden Nest-Ebenen durch; keine zusätzliche Winston-Schwelle einführen.

Der Writable-Hook `_final(callback)` schließt ausstehende Schreibvorgänge ab; `close()` gibt Ressourcen frei. Betriebsfehler werden als `error`-Ereignis gemeldet. Der Router deaktiviert fehlerhafte Transports, meldet jedes ausgefallene Ziel einmal direkt auf stderr und fängt synchrone Transport-, Formatierungs- und Lifecycle-Ausnahmen ab. Treiber ersetzen nicht den globalen Nest-Logger. Service- und Plugin-Hooks dürfen gemeinsame Transports nicht schließen.

## Start und Lebenszyklus

Vor der ersten Bootstrap-Meldung wird Nests Logpuffer aktiviert. Nachdem der minimale Konfigurationskontext `.env` geladen hat, wird das Prozessrouting einmal initialisiert und der Puffer einmal geleert. Alle weiteren Kontexte teilen diesen Logger. Plugin-Konfiguration und Migrationen erfolgen weiterhin vor dem AppModule-Import. Nur die endgültige Anwendung enthält `withLoggingLifecycle`; dessen Shutdown-Hook wartet auf die Transports. Temporäre Kontexte besitzen die gemeinsamen Ziele nicht. Bei Startfehlern leert der Main-Handler den Puffer auf die Konsole, falls Routing noch nicht verfügbar ist, oder schließt den konfigurierten Logger vor dem Beenden ab.
