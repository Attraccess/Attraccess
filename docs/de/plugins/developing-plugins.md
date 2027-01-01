# Plugins entwickeln

<!-- llms-description: Referenz für Plugin-Entwickler: Aufbau, SDKs, Bausteine für Backend und Frontend, Reader-UI, Verpacken und Veröffentlichen. -->

Ein Plugin erweitert Attraccess, ohne Attraccess selbst zu ändern: neue Seiten, neue API-Adressen, automatische Reaktionen. Es hat eine **Backend**-Hälfte, die im Server läuft, eine **Frontend**-Hälfte, die im Browser läuft, oder beides.

> [!TIP]
> Neu bei Plugins? Bauen und installieren Sie zuerst eines: [Ihr erstes Plugin](plugins/first-plugin.md) zeigt, wie die Teile zusammenspielen. Diese Seite ist die Referenz.

```mermaid
flowchart TD
  accTitle: Wie die beiden Hälften eines Plugins an Attraccess andocken
  subgraph Browser
    HW[Attraccess-Web-App] <--> F[Frontend-Hälfte<br>Seiten, Slots, Widgets]
  end
  subgraph Server
    HA[Attraccess-API] <--> C[PluginContext<br>prüft Berechtigungen] <--> B[Backend-Hälfte<br>Routen, Events, Hooks]
  end
  F -->|HTTP| B
```

Die Backend-Hälfte erreicht Attraccess nur über den **PluginContext**. Er prüft an jeder Tür, ob Sie die Berechtigung deklariert haben.

## Finden Sie, was Sie brauchen

| Ich möchte …                                                | Lesen Sie                                                                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| mein erstes Plugin bauen                                    | [Ihr erstes Plugin](plugins/first-plugin.md)                                                          |
| das Manifest schreiben                                      | [Aufbau eines Plugins](#aufbau-eines-plugins)                                                         |
| eine API-Adresse ergänzen                                   | [Backend-Plugins](#backend-plugins)                                                                   |
| wissen, welche Berechtigung ich brauche                     | [Backend-Plugin-Berechtigungen](#backend-plugin-berechtigungen)                                       |
| meine Routen mit eigenen Berechtigungen schützen            | [Plugin-eigene RBAC-Berechtigungen](#plugin-eigene-rbac-berechtigungen)                               |
| reagieren, wenn jemand eine Maschine nutzt                  | [Typisierte System-Events](#typisierte-system-events)                                                 |
| Benutzer, Maschinen oder Einstellungen lesen                | [Host-Daten](#host-daten), [Ressourcen-Zugriff](#ressourcen-zugriff-abfragen)                         |
| eigene Daten speichern                                      | [Persistenz](#persistenz), [Plugin-Speicher](plugins/plugin-storage.md)                               |
| ein Passwort oder Token speichern                           | [Geheimnisse](#geheimnisse)                                                                           |
| Benutzern eine Nachricht senden                             | [Benachrichtigungen](#benachrichtigungen), [E-Mail-Vorlagen](#e-mail-vorlagen)                        |
| MQTT nutzen                                                 | [MQTT-Abonnements](#mqtt-abonnements)                                                                 |
| Geräte anbinden                                             | [Geräte aus Plugins](plugins/plugin-devices.md), [Bluetooth-Transport](plugins/ble-transport.md)      |
| Karten an eigenen Geräten lesen                             | [Kartenauthentifizierung](plugins/card-authentication.md), [Plugin-Reader](plugins/plugin-readers.md) |
| einen Schritt für Flows ergänzen                            | [Flow-Knoten](#flow-knoten)                                                                           |
| vor einem Start nachfragen oder ihn verhindern              | [Pre-Start-Hook](#pre-start-hook)                                                                     |
| etwas auf Kartenlesern anzeigen                             | [Reader-UI und Start-Hooks](#reader-ui-und-start-hooks)                                               |
| eine Seite oder einen Seitenleisten-Eintrag ergänzen        | [Frontend-Plugins](#frontend-plugins), [Routen](#routen)                                              |
| eine bestehende Seite ergänzen                              | [Slots](#slots-eingebettete-erweiterungspunkte)                                                       |
| auf meiner eigenen Seite eine Sitzung starten lassen        | [Sitzung auf Ihrer Seite starten](#sitzung-auf-ihrer-seite-starten)                                   |
| ein Dashboard-Widget anbieten                               | [Dashboard-Widgets](#dashboard-widgets)                                                               |
| Tabellen, Dialoge und Schaltflächen wie in Attraccess bauen | [Gemeinsame UI-Komponenten](#gemeinsame-ui-komponenten)                                               |
| mein Plugin übersetzen                                      | [Übersetzungen](#Übersetzungen-und-sprachwechsel)                                                     |
| eine Lizenz verlangen                                       | [Lizenzanforderungen](#lizenzanforderungen)                                                           |
| verpacken und veröffentlichen                               | [Bauen, verpacken und installieren](#bauen-verpacken-und-installieren)                                |
| ein älteres Plugin auf SDK 2 umstellen                      | [Plugins auf SDK 2.0 umstellen](plugins/migrating-to-2.md)                                            |

## Plugin-SDKs

| Paket                              | Installationsbefehl                               | Zweck                                                                          |
| ---------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------ |
| `@attraccess/plugins-backend-sdk`  | `npm install -D @attraccess/plugins-backend-sdk`  | Backend-Module, `PluginContext`, typisierte Events, Berechtigungen, Testhilfen |
| `@attraccess/plugins-frontend-sdk` | `npm install -D @attraccess/plugins-frontend-sdk` | Vertrag für Frontend-Plugins, Routen, Slots, API-Client                        |
| `@attraccess/plugins-frontend-ui`  | `npm install -D @attraccess/plugins-frontend-ui`  | Die UI-Komponenten und Übersetzungs-Hooks, die Attraccess selbst nutzt         |

Installieren Sie die Pakete nur für die Entwicklung. Das Backend-SDK und die UI-Bibliothek liefert der laufende Attraccess-Server; bündeln Sie sie nicht mit (siehe [Backend-Plugins verpacken](#backend-plugins-verpacken) und [Das Frontend verpacken](#das-frontend-verpacken)). Das Frontend-SDK ist klein und wird mit Ihrem Code gebündelt.

## Aufbau eines Plugins

```mermaid
flowchart TD
  accTitle: Die Dateien eines Plugin-Pakets
  P[Plugin-Paket] --> M["package.json (npm)<br>plugin.json (ZIP)"]
  P --> B["dist/index.js<br>Backend, CommonJS"]
  P --> F["frontend/remoteEntry.js<br>Frontend, ES-Modul"]
  F --> S["frontend/style.css<br>Aussehen"]
```

Ein Paket braucht ein Manifest und mindestens eine der beiden Hälften. Welches Manifest gilt, hängt vom Installationsweg ab:

| Installiert aus                                   | Manifest                                        |
| ------------------------------------------------- | ----------------------------------------------- |
| einer npm-Registry (Marktplatz)                   | `package.json` mit einem Objekt `attraccess`    |
| einer ZIP-Datei oder einem Ordner in `PLUGIN_DIR` | `plugin.json` in der obersten Ebene des Archivs |

Liefern Sie beide Dateien, wenn Sie beide Wege anbieten möchten.

### Paket-Metadaten

Die `package.json` nennt Name, Version, Einstiegspunkte, passende Attraccess-Versionen, SDKs und Berechtigungen des Plugins. Sie muss das Stichwort `attraccess-plugin` und ein Objekt `attraccess` enthalten:

```json
{
  "name": "@example/plugin-hello-world",
  "version": "1.0.0",
  "keywords": ["attraccess-plugin"],
  "peerDependencies": {
    "@attraccess/plugins-backend-sdk": "^2.0.0-0",
    "@attraccess/plugins-frontend-sdk": "^2.0.0-0"
  },
  "attraccess": {
    "displayName": "Hello World",
    "host": "^2.0.0-0",
    "backend": "dist/index.js",
    "frontend": "frontend/remoteEntry.js",
    "styles": "frontend/style.css",
    "dashboardPaths": ["/hello-world"],
    "permissions": ["READ_USERS", "LISTEN_EVENTS"],
    "sdk": { "backend": "^2.0.0-0", "frontend": "^2.0.0-0" }
  }
}
```

| Feld                                                 | Pflicht          | Hinweise                                                                                                            |
| ---------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| `name`                                               | ja               | Unveränderlicher Name des npm-Pakets.                                                                               |
| `version`                                            | ja               | Die Version Ihres Plugins (Semver).                                                                                 |
| `keywords`                                           | ja               | Muss `attraccess-plugin` enthalten; daran erkennt der Marktplatz Plugins.                                           |
| `peerDependencies`                                   | ja               | Das SDK jeder ausgelieferten Hälfte, mit demselben Bereich wie in `attraccess.sdk`.                                 |
| `attraccess.displayName`                             | ja               | Der Name, den Menschen sehen.                                                                                       |
| `attraccess.description`                             | nein             | Ein Satz über das Plugin.                                                                                           |
| `attraccess.host`                                    | ja               | Bereich der passenden Attraccess-Versionen. Die niedrigste muss `2.0.0-0` oder neuer sein.                          |
| `attraccess.sdk.backend` / `attraccess.sdk.frontend` | je Hälfte        | Bereich der SDK-Versionen, für die die Hälfte gebaut ist.                                                           |
| `attraccess.backend` / `attraccess.frontend`         | mindestens eines | Einstiegspunkt, relativ zum Paket, ohne `..`.                                                                       |
| `attraccess.styles`                                  | nein             | Stylesheet. Es muss im Ordner des Frontend-Einstiegspunkts liegen.                                                  |
| `attraccess.dashboardPaths`                          | nein             | Pfade der Seitenleiste, die Benutzer an ihr Dashboard anheften dürfen. Siehe [Dashboard-Pins](#dashboard-pins).     |
| `attraccess.dashboardWidgets`                        | nein             | IDs der angebotenen Dashboard-Widgets. Siehe [Dashboard-Widgets](#dashboard-widgets).                               |
| `attraccess.permissions`                             | nein             | Benötigte Backend-Fähigkeiten (siehe [Berechtigungen](#backend-plugin-berechtigungen)). Standard: `[]`.             |
| `attraccess.license`                                 | nein             | Lizenzmodule oder eine gültige Lizenz, die das Plugin verlangt (siehe [Lizenzanforderungen](#lizenzanforderungen)). |
| `attraccess.dependencies`                            | nein             | Andere Plugins, die dieses braucht (siehe [Abhängigkeiten](#abhängigkeiten-von-anderen-attraccess-plugins)).        |

Ein Paket mit einem npm-Lifecycle-Skript (`preinstall`, `install`, `postinstall`, `prepare` oder `prepublishOnly`) wird abgelehnt.

### Das Manifest plugin.json

Ein ZIP-Plugin oder ein Plugin im Plugin-Ordner sagt dasselbe in der `plugin.json`:

```json
{
  "name": "plugin-hello-world",
  "version": "1.0.0",
  "main": {
    "backend": { "directory": "dist", "entryPoint": "index.js" },
    "frontend": {
      "directory": "frontend",
      "entryPoint": "remoteEntry.js",
      "styles": "style.css",
      "dashboardPaths": ["/hello-world"]
    }
  },
  "attraccessVersion": { "min": "2.0.0-0" },
  "permissions": ["READ_USERS", "LISTEN_EVENTS"]
}
```

- `attraccessVersion` braucht mindestens eines der Felder `min`, `max` und `exact`.
- `main.backend` und `main.frontend` sind einzeln optional, eines muss aber da sein. `styles`, `dashboardPaths` und `dashboardWidgets` gehören zu `main.frontend`.
- `permissions`, `license` und `dependencies` bedeuten dasselbe wie in der `package.json`.

## Abhängigkeiten von anderen Attraccess-Plugins

Deklarieren Sie Plugin-Abhängigkeiten in `package.json` unter `attraccess.dependencies`:

```json
{
  "attraccess": {
    "dependencies": [{ "name": "@example/3d-printer-core", "version": "^1.0.0", "required": true }]
  }
}
```

`name` ist die unveränderliche npm-Paketidentität, `version` ein Semver-Bereich (kein Dist-Tag und keine URL). `required` ist standardmäßig `true`. Doppelte Identitäten werden abgelehnt. Diese Einträge beschreiben installierte Attraccess-Plugins mit eigenen Modulen, Berechtigungen, Migrationen und Zustand. Normale JavaScript-Abhängigkeiten gehören weiterhin in das oberste npm-Feld `dependencies`.

Der Marktplatz löst alle erforderlichen direkten und indirekten Abhängigkeiten vor der Installation auf und zeigt Versionen, Quellen, Klassifizierung und Berechtigungen zur Bestätigung. Kompatible installierte Plugins werden weiterverwendet; fehlende Plugins werden gemeinsam installiert. Konflikte und Zyklen blockieren den Vorgang. Abhängigkeiten werden aus der ausgewählten Registry aufgelöst; veröffentlichen Sie sie daher dort ebenfalls. Bereits installierte kompatible Plugins können aus einer anderen Registry stammen.

Optionale Abhängigkeiten (`required: false`) werden nicht automatisch installiert und blockieren die Aktivierung nicht. Wenn sie installiert sind, muss ihre Version kompatibel sein. Erforderliche Plugins werden vor ihren abhängigen Plugins geladen und migriert. Fehlende, inkompatible, deaktivierte oder fehlgeschlagene Abhängigkeiten halten abhängige Plugins inaktiv. Die Plugin-Einstellungen zeigen die Ursache. Reparieren Sie die Abhängigkeit und starten Sie neu.

Updates und Downgrades müssen auch die Anforderungen installierter abhängiger Plugins erfüllen. Beim Entfernen einer erforderlichen Abhängigkeit müssen alle direkt und indirekt abhängigen Plugins ausdrücklich zur gemeinsamen Entfernung bestätigt werden. Automatisch installierte Abhängigkeiten bleiben normale Plugins; sie werden nicht automatisch entfernt, wenn ihr letztes abhängiges Plugin entfernt wird. Paketänderungen werden gemeinsam übernommen; Migrationen und Aktivierung erfolgen beim Neustart gemäß dem bestehenden Lebenszyklus. Beim Entfernen eines Plugins bleiben Daten und Geheimnisse erhalten, egal wie es installiert wurde, außer die Administration entscheidet sich, seine Daten zu löschen.

## Lizenzanforderungen

Ein Plugin kann eine Attraccess-Lizenz voraussetzen. Der Host erzwingt die Anforderung mit derselben Lizenzlogik wie bei
Kernfunktionen (gültige Lizenz, optional mit benannten Modulen). Ein Plugin baut also keine eigene Lizenzprüfung.

Ein Plugin ohne eigene Lizenzbedingungen steht unter der Kernlizenz (siehe `LICENSE.md` im Repository), einschließlich
der [kostenlosen Nutzung](getting-started/overview.md#lizenzierung) durch Privatpersonen und kleine, nachweislich gemeinnützige Organisationen. Ein Plugin mit eigener kommerzieller
Lizenz fällt nicht unter diese Erlaubnis: Es bringt eine eigene `LICENSE.md` mit und deklariert sein bezahltes Modul wie
unten beschrieben. Die kostenlose Lizenz deckt nur die Kernmodule ab und **nie ein
Plugin-Modul**.

Ein Modul, das ein Administrator [ausgeschaltet](settings/overview.md#module) hat, gilt als fehlend: Das Plugin wird nicht geladen, und `context.license` meldet das Modul als nicht vorhanden. Die Ablehnung eines ausgeschalteten Moduls hat den Code `LICENSE_MODULE_DISABLED`.

### Anforderung deklarieren

Ergänzen Sie einen optionalen `license`-Block. Bei einem ZIP-Plugin steht er in der `plugin.json`, bei einem npm-Plugin in
der `package.json` unter `attraccess` (daraus baut der Host das Manifest):

```json
{ "license": { "required": true, "modules": ["wago"] } }
```

| Feld       | Typ        | Bedeutung                                                                                                                |
| ---------- | ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| `modules`  | `string[]` | Lizenzmodule, ohne die das Plugin gar nicht geladen werden darf. Eine nicht leere Liste impliziert `required`.           |
| `required` | `boolean`  | Das Plugin braucht eine gültige Attraccess-Lizenz (die kostenlose zählt), aber kein bestimmtes Modul. Standard: `false`. |

Alles, was hier steht, ist eine harte Anforderung. Der Host prüft die Lizenz **einmal beim Start**, bevor er ein Plugin
lädt. Ist die Anforderung nicht erfüllt, wird das Plugin gar nicht geladen: kein Backend, keine Migrationen, keine
Flow-Knoten, Audit-Domänen, Reader-UI, Hooks oder Frontend. In **Einstellungen → Plugins** steht es als **Lizenz fehlt**,
mit den fehlenden Modulen. Lässt sich die Lizenz nicht ermitteln (keine Lizenz, eine, die sich nicht prüfen
lässt, nicht lesbare Einstellungen), gilt ein geschütztes Plugin als nicht lizenziert. Eine Neuinstallation hat noch keine
Lizenz; ihre geschützten Plugins laden erst, wenn sie eine hat und neu gestartet ist. Ein Plugin mit einer erforderlichen Abhängigkeit von einem nicht lizenzierten Plugin wird ebenfalls nicht
geladen; es zeigt den üblichen Abhängigkeitsfehler.

Das Nichtladen aus Lizenzgründen ist kein Fehler: Das Plugin wird nicht unter Quarantäne gestellt und lädt nach dem
nächsten Neustart, sobald die Lizenz es abdeckt. Ein ungültiger `license`-Block (falsche Typen, unbekannte Schlüssel) ist
ein Manifestfehler: Das Plugin wird nicht geladen (**Einstellungen → Plugins** listet es mit dem Fehler, damit es
gelöscht werden kann), ein ZIP-Upload wird mit HTTP 400 abgelehnt. Hosts, die älter als die
Plugin-Lizenzunterstützung sind, ignorieren den Block. Setzen Sie bei npm-Plugins `attraccess.host` auf die erste Version,
die ihn durchsetzt; der Host prüft diesen Bereich bei der Installation. Das `attraccessVersion` eines ZIP-Plugins wird
nicht mit der Host-Version verglichen, ein alter Host lädt ein ZIP-Plugin daher ohne die Sperre.

Ändert sich die Lizenz, prüft der Host die Plugins erneut. Er startet genau dann automatisch neu, wenn sich dadurch
ändert, ob mindestens ein geschütztes Plugin geladen wird. Es gibt keine periodische Prüfung: Eine abgelaufene Lizenz
fällt beim nächsten Start auf.

### Zur Laufzeit entscheiden

Soll ein Plugin je nach Lizenz mehr oder weniger anbieten, statt gar nicht zu laden, deklariert es das Modul **nicht**
im Manifest. Es fragt den Host und entscheidet selbst. Der Host sperrt Routen oder UI eines solchen Plugins nicht.

**Backend:** `context.license` (im Typ optional, weil ältere Hosts es nicht bereitstellen; keine Berechtigung nötig):

| Member                          | Zweck                                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `license.getLicense()`          | `{ valid, reason?, modules, usageLimits, isNonProfit }`. Wirft nie: Lässt sich die Lizenz nicht ermitteln, ist `valid` `false`.            |
| `license.hasModule(module)`     | `true` nur, wenn die Lizenz gültig ist und das Modul enthält. `false`, wenn sie sich nicht ermitteln lässt.                                |
| `license.verify(requirements?)` | Läuft durch, wenn die Lizenz gültig ist und `{ modules?, usageLimits? }` erfüllt, sonst wirft sie einen `PluginLicenseError` mit `reason`. |

Jeder Aufruf prüft die Lizenz neu (lokal, ohne Netzwerkanfrage), ein Plugin sieht eine
geänderte Lizenz also ohne Neustart. Eine ungültige Lizenz meldet keine Module und keine Nutzungsgrenzen. Prüfen Sie
in häufig durchlaufenem Code, etwa pro Nachricht oder pro Reader-Ereignis, einmal pro Vorgang statt pro Element.

```ts
import { PluginLicenseError } from '@attraccess/plugins-backend-sdk';

// Export nur mit dem Modul `reports` anbieten. `false` auf Hosts ohne `context.license`.
if (!(await context.license?.hasModule('reports'))) throw new ForbiddenException('Benötigt das Modul reports');

// Oder mit dem Grund des Hosts scheitern. Zuerst auf `context.license` prüfen: Auf älteren Hosts täte `?.verify` nichts.
if (!context.license) throw new ForbiddenException('Dieser Host kann die Lizenz nicht prüfen');
try {
  await context.license.verify({ modules: ['reports'], usageLimits: { users: userCount } });
} catch (error) {
  if (error instanceof PluginLicenseError) throw new ForbiddenException(error.reason);
  throw error;
}
```

**Frontend:** `usePluginLicense()` aus `@attraccess/plugins-frontend-sdk` liest `GET /api/license-data` (für angemeldete
Nutzer). Es liefert `{ license, isLoading, error, hasModule(module), refetch() }`; `hasModule` ist beim Laden und bei
unbekannter Lizenz `false`. Eingebundene Hooks teilen sich 30 Sekunden lang eine Anfrage; `refetch()` fragt neu.
`fetchPluginLicense()` macht dieselbe Anfrage ohne React.

```tsx
import { usePluginLicense } from '@attraccess/plugins-frontend-sdk';
import { ModuleNotLicensed } from '@attraccess/plugins-frontend-ui';

function Reports() {
  const { hasModule, isLoading, error } = usePluginLicense();
  if (isLoading) return null;
  // Eine Lizenz, die nicht gelesen werden konnte, behält die Seite; Ihre API entscheidet.
  if (error || hasModule('reports')) return <ReportsPage />;
  return (
    <ModuleNotLicensed
      title="Nicht in der Lizenz enthalten"
      description="Die Lizenz enthält Berichte nicht. Bitten Sie eine Administratorin oder einen Administrator um eine passende Lizenz."
    />
  );
}
```

`ModuleNotLicensed` aus `@attraccess/plugins-frontend-ui` ist derselbe Zustand, den die Seiten des Hosts ohne ihr
Lizenzmodul zeigen. Den Text liefert Ihr Plugin. `settingsLink` (`{ label, href: '/settings/license' }`) geben Sie nur
Benutzern mit, die die Lizenz ändern dürfen.

## Backend-Plugins

Ein Backend-Plugin läuft **innerhalb** des Attraccess-Serverprozesses. Es exportiert als Standard ein `PluginBackendModule`, dessen `register(context)` ein `DynamicModule` von NestJS zurückgibt. Der Host importiert dieses Modul in seine Dependency Injection; Ihre Controller und Provider verhalten sich dadurch wie eigene Teile der API.

```ts
import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Auth, PLUGIN_CONTEXT, SystemEvent } from '@attraccess/plugins-backend-sdk';
import { Controller, DynamicModule, Get, Inject, Injectable, OnModuleInit } from '@nestjs/common';

@Injectable()
class HelloWorldService implements OnModuleInit {
  // Unter diesem Token übergibt der Host jedem Plugin seinen PluginContext.
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  onModuleInit(): void {
    // Ein Event des Hosts abonnieren. Braucht die Berechtigung LISTEN_EVENTS.
    this.context.onEvent(SystemEvent.RESOURCE_USAGE_STARTED, ({ resource, user }) => {
      this.context.logger.log(`Resource ${resource.id} usage started by user ${user.id}`);
    });
  }

  async greetUsers(): Promise<string[]> {
    // Host-Daten kommen über context.hostData. Die Gruppe users braucht READ_USERS.
    const names = await this.context.hostData.users.getDisplayNames([1, 2, 3, 4, 5]);
    return [...names.values()].map((name) => `Hello, ${name}!`);
  }
}

@Auth() // nur angemeldete Benutzer
@Controller('hello-world')
class HelloWorldController {
  // Immer mit explizitem Token injizieren: esbuild schreibt keine Typ-Metadaten, Nest kann ihn also nicht erraten.
  constructor(@Inject(HelloWorldService) private readonly service: HelloWorldService) {}

  @Get('greetings')
  async greetings(): Promise<{ greetings: string[] }> {
    return { greetings: await this.service.greetUsers() };
  }
}

class HelloWorldPluginModule {}

const plugin: PluginBackendModule = {
  register(context: PluginContext): DynamicModule {
    return {
      module: HelloWorldPluginModule,
      controllers: [HelloWorldController],
      providers: [{ provide: PLUGIN_CONTEXT, useValue: context }, HelloWorldService],
    };
  },
};

export default plugin;
```

Attraccess stellt Ihrem Controller-Pfad `/api` voran. Dieses Beispiel antwortet also unter `GET /api/hello-world/greetings`.

> [!WARNING]
> Eine Route ohne `@Auth()`, `@AuthAny()` oder `@SessionAuth()` steht allen offen, die den Server erreichen. Setzen Sie einen davon an jeden Controller, siehe [Schlüssel verwenden](#schlüssel-verwenden).

### Anfrage-Bodys prüfen

Geben Sie einem Anfrage-Body als Typ eine **Klasse** mit Regeln von [`class-validator`](https://github.com/typestack/class-validator). Ein Interface, ein Typ-Alias oder ein Inline-Typ existiert zur Laufzeit nicht und kann deshalb nicht geprüft werden.

```ts
import { Body, Post, ValidationPipe } from '@nestjs/common';
import { ApiBody, ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';

class GreetingDto {
  @ApiProperty({ type: String })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  shout?: boolean;
}

// Im Controller:
@Post('greetings')
@ApiBody({ type: GreetingDto })
greet(@Body(new ValidationPipe({ expectedType: GreetingDto, whitelist: true, transform: true })) body: GreetingDto) {
  return { greeting: body.shout ? body.name.toUpperCase() : body.name };
}
```

Ein falscher Body wird mit `400` und einer Meldung je Feld beantwortet, unbekannte Felder werden verworfen.

- **Nennen Sie der Pipe die Klasse.** Die Prüfung des Servers kennt die Klasse nur, wenn der Build sie in das Bundle schreibt, und esbuild tut das nicht. `expectedType` braucht diese Information nicht. Der Build der Plugins in diesem Repository (`apps/plugins/scripts/esbuild-backend.mjs`) schreibt sie, deshalb genügt dort `@Body() body: GreetingDto`.
- **Nennen Sie sie auch der API-Dokumentation.** Ohne `@ApiBody({ type: GreetingDto })` zeigt die Dokumentation keinen Body, und KI-Assistenten können keinen ausfüllen. Mit dem Build in diesem Repository ist das nicht nötig.
- **Listen brauchen eine eigene Pipe.** Verwenden Sie `@Body(new ParseArrayPipe({ items: GreetingDto, whitelist: true })) body: GreetingDto[]`. Ein `GreetingDto[]` oder `Partial<GreetingDto>` allein wird nicht geprüft, und der Build in diesem Repository lehnt es ab.
- **Typen gelten streng.** Für einen Wahrheitswert wird `"false"` nicht angenommen, für einen Text nicht `123`.
- **Geben Sie jedem `@ApiProperty` einen `type`.** Die API-Dokumentation kann ihn nicht aus dem Bundle ableiten.
- **Klassen für `@Query()` werden genauso geprüft.** Query-Werte sind Text und werden nicht von selbst umgewandelt: Verwenden Sie für eine Zahl `@Type(() => Number)`. Für einen Wahrheitswert schreiben Sie ein eigenes `@Transform`, denn `@Type(() => Boolean)` macht aus `"false"` `true`.

### Der PluginContext

`register(context)` erhält einen `PluginContext`, Ihr Tor zum Host:

| Member                                                    | Zweck                                                                                                                                                                                         | Berechtigung             |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `context.manifest`                                        | Name, Version, ID und Ordner Ihres Plugins.                                                                                                                                                   | keine                    |
| `context.hostVersion`                                     | Version des laufenden Attraccess-Hosts, gegen die auch die Plugin-Kompatibilität geprüft wird. Im Typ optional, behandeln Sie also `undefined`.                                               | keine                    |
| `context.logger`                                          | Logger mit dem Namen Ihres Plugins als Präfix.                                                                                                                                                | keine                    |
| `context.storage`                                         | Zugang zu den Tabellen, die Ihr Plugin deklariert. Siehe [Plugin-Speicher](plugins/plugin-storage.md).                                                                                        | `PLUGIN_STORAGE`         |
| `context.persistence`                                     | Atomare Transaktionen über Ihren Speicher und Host-Ports, mit einem Hook nach dem Commit. Siehe [Persistenz](#persistenz).                                                                    | `PLUGIN_STORAGE`         |
| `context.secrets`                                         | Passwörter und Tokens Ihres Plugins ver- und entschlüsseln. Siehe [Geheimnisse](#geheimnisse).                                                                                                | `MANAGE_SECRETS`         |
| `context.hostData`                                        | Host-Daten (Ressourcen, Benutzer, Einstellungen, Flow-Knoten) als neutrale Modelle lesen. Siehe [Host-Daten](#host-daten).                                                                    | je Gruppe (siehe unten)  |
| `context.onEvent(event, handler)`                         | Ein typisiertes `SystemEvent` abonnieren.                                                                                                                                                     | `LISTEN_EVENTS`          |
| `context.emitEvent(event, payload)`                       | Ein typisiertes `SystemEvent` senden.                                                                                                                                                         | `EMIT_EVENTS`            |
| `context.events`                                          | Der rohe gemeinsame Event-Bus (eingeschränkte Oberfläche).                                                                                                                                    | je Methode               |
| `context.get(token)`                                      | Einen beliebigen Host-Provider per Token auflösen.                                                                                                                                            | `RESOLVE_HOST_PROVIDERS` |
| `context.getMqttServerConfig(serverId)`                   | Verbindungseinstellungen eines MQTT-Servers samt entschlüsseltem Passwort, oder `null` bei unbekanntem Server.                                                                                | `ACCESS_MQTT_SERVERS`    |
| `context.mqtt.subscribe(serverId, topicFilter, handler)`  | Über die gemeinsame MQTT-Verbindung des Hosts abonnieren; fertig, sobald der Broker bestätigt hat.                                                                                            | `ACCESS_MQTT_SERVERS`    |
| `context.mqtt.publish(serverId, topic, payload, options)` | Über die gemeinsame MQTT-Verbindung des Hosts veröffentlichen.                                                                                                                                | `ACCESS_MQTT_SERVERS`    |
| `context.mqtt.onConnection?.(serverId, listener)`         | Benachrichtigt, wenn die Verbindung zum Server abbricht oder wieder steht, nicht über ihren aktuellen Zustand. Optional: vor der Nutzung prüfen.                                              | `ACCESS_MQTT_SERVERS`    |
| `context.mqtt.refreshConnection?.(serverId)`              | Mit den aktuellen Servereinstellungen neu verbinden und alle Abonnements wiederherstellen, etwa nach einer Passwortänderung. Optional: vor der Nutzung prüfen.                                | `ACCESS_MQTT_SERVERS`    |
| `context.getMqttCredentialProvisioning()`                 | Broker-Konten für Ihre Geräte anlegen, wechseln und widerrufen. Siehe [Broker-Konten für Geräte](#broker-konten-für-geräte).                                                                  | `ACCESS_MQTT_SERVERS`    |
| `context.flows.trigger(nodeType, matches, payload)`       | Die Flows starten, die einen Trigger-Knoten Ihres Plugins enthalten. Siehe [Flow-Knoten](#flow-knoten).                                                                                       | `TRIGGER_FLOWS`          |
| `context.liveUpdates`                                     | Änderungen an offene Seiten senden. Optional: vor der Nutzung prüfen. Siehe [Live-Updates](#live-updates).                                                                                    | keine                    |
| `context.notifications.dispatch(request)`                 | Benutzer unter einer deklarierten Kategorie benachrichtigen. Siehe [Benachrichtigungen](#benachrichtigungen).                                                                                 | `SEND_NOTIFICATIONS`     |
| `context.startBlocked.invalidate({ resourceId })`         | Offenen Ressourcenseiten mitteilen, dass sich die Antwort Ihrer `startBlockedQuery` geändert hat. Siehe [Start-blockiert-Zustand](#start-blockiert-zustand).                                  | `ACCESS_HOOKS`           |
| `context.readerUi.invalidate({ resourceId?, readerId? })` | Ihre Widgets auf Kartenlesern neu zeichnen. Siehe [Reader-UI](#reader-ui-und-start-hooks).                                                                                                    | `READER_UI`              |
| `context.resourceAccess`                                  | Lesende Abfragen zu Berechtigung, Wartung und Sitzungen. Siehe [Ressourcen-Zugriff](#ressourcen-zugriff-abfragen).                                                                            | `ACCESS_RESOURCES`       |
| `context.license`                                         | Die Lizenz abfragen (`getLicense`, `hasModule`, `verify`). Optional: Ältere Hosts bieten es nicht. Siehe [Lizenzanforderungen](#lizenzanforderungen).                                         | keine                    |
| `context.ble`                                             | Bluetooth-Transport über Attractap-Reader: Profile, Endpunkte, Sitzungen. Siehe [Bluetooth-Transport für Plugins](plugins/ble-transport.md).                                                  | `BLE_TRANSPORT`          |
| `context.cards`                                           | NFC-Karten an eigenen Geräten Ihres Plugins authentifizieren. Siehe [Kartenauthentifizierung für Plugins](plugins/card-authentication.md).                                                    | `CARD_AUTHENTICATION`    |
| `context.devices`                                         | Die Geräte Ihres Plugins in Flows, auf den Geräteseiten und auf Ressourcenseiten anbieten. Braucht Attraccess 2.1.0-beta.0 oder neuer. Siehe [Geräte aus Plugins](plugins/plugin-devices.md). | keine                    |
| `context.resourceHealth`                                  | Eigene Gesundheitseinträge an Ressourcen setzen, entfernen und auflisten. Optional: Ältere Hosts bieten es nicht. Siehe [Ressourcen-Gesundheit](#ressourcen-gesundheit).                      | `REPORT_RESOURCE_HEALTH` |
| `context.readers`                                         | Eigene Kartenleser Ihres Plugins registrieren und ihre Aktion auf ihrer Ressource für eine dort authentifizierte Karte ausführen. Siehe [Plugin-Reader](plugins/plugin-readers.md).           | `READER_DEVICES`         |
| `context.scada`                                           | Eigene Daten in den SCADA-Feed geben. Optional: Ältere Hosts bieten es nicht. Siehe [SCADA-Feed-Daten](#scada-feed-daten).                                                                    | `PUBLISH_SCADA_DATA`     |
| `context.audit`                                           | Einträge in den Audit-Domänen schreiben, die Ihr Plugin deklariert, und eigene Einträge lesen. Siehe [Audit-Einträge](#audit-einträge).                                                       | keine (`auditDomains`)   |

> [!WARNING]
> Ein Plugin hat keinen Datenbankzugriff. Bewahren Sie eigene Daten in deklarierten Tabellen über `context.storage` auf (siehe [Plugin-Speicher](plugins/plugin-storage.md)) und lesen Sie Host-Daten über die Host-Ports. Öffnen Sie nie eine eigene Datenbankverbindung und erzeugen Sie keinen zweiten `EventEmitter`. Das SDK enthält kein TypeORM, keine `DataSource`, kein `Repository`, kein rohes SQL und keine Entitätsklassen des Hosts.

### Backend-Plugin-Berechtigungen

Ein Backend-Plugin führt beliebigen Code im Host-Prozess aus, daher muss jede
Host-Fähigkeit, die es nutzt, vorab im Array `permissions` des Manifests
deklariert werden. Zur Laufzeit erhält Ihr Plugin einen **abgesicherten**
`PluginContext`: Der Zugriff auf eine Fähigkeit, deren Berechtigung nicht
deklariert wurde, löst einen klaren Fehler aus, der die fehlende Berechtigung
nennt.

| Berechtigung             | Gewährt Zugriff auf                                                                                                                                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `READ_USERS`             | `context.hostData.users` -- Benutzernamen, Sprachen, Kontostatus und Inhaber von Berechtigungen lesen.                                                                                                                                                                                                 |
| `ACCESS_RESOURCES`       | `context.hostData.resources` -- Ressourcen lesen -- sowie die lesenden `context.resourceAccess`-Abfragen. Siehe [Ressourcen-Zugriff](#ressourcen-zugriff-abfragen).                                                                                                                                    |
| `READ_SETTINGS`          | `context.hostData.settings` -- Anwendungseinstellungen lesen.                                                                                                                                                                                                                                          |
| `PLUGIN_STORAGE`         | `context.storage` und `context.persistence`: die deklarierten Tabellen Ihres eigenen Plugins und Transaktionen darüber. Kein Zugriff auf Kerntabellen. Siehe [Plugin-Speicher](plugins/plugin-storage.md).                                                                                             |
| `MANAGE_SECRETS`         | `context.secrets` -- Geheimnisse Ihres Plugins ver- und entschlüsseln. Siehe [Geheimnisse](#geheimnisse).                                                                                                                                                                                              |
| `TRIGGER_FLOWS`          | `context.flows.trigger(...)` und `context.hostData.flows` (Flow-Knoten-Abfragen).                                                                                                                                                                                                                      |
| `EMIT_EVENTS`            | `context.emitEvent(...)` und `context.events.emit(...)` / `emitAsync(...)` -- auf dem geteilten Event-Bus senden.                                                                                                                                                                                      |
| `LISTEN_EVENTS`          | `context.onEvent(...)` und `context.events.on(...)` / `once(...)` / ... -- den geteilten Event-Bus abonnieren.                                                                                                                                                                                         |
| `RESOLVE_HOST_PROVIDERS` | `context.get(token)` -- beliebige Host-Dienste per Injection-Token auflösen.                                                                                                                                                                                                                           |
| `ACCESS_MQTT_SERVERS`    | `context.getMqttServerConfig(serverId)`, alles in `context.mqtt` und `context.getMqttCredentialProvisioning()` -- einen MQTT-Server über die gemeinsame Verbindung des Hosts nutzen und seine Zugangsdaten lesen.                                                                                      |
| `READER_UI`              | `context.readerUi.invalidate(...)` und der `readerUi`-Provider -- Widgets auf Attractap-Reader-Bildschirmen anzeigen. Siehe [Reader-UI](#reader-ui-und-start-hooks).                                                                                                                                   |
| `ACCESS_HOOKS`           | `preStartHook`, `sessionEndHook`, `startBlockedQuery` und `startCapacityHook` -- eine Bestätigung verlangen oder einen Sitzungsstart blockieren und einen blockierten Start in der Oberfläche anzeigen. Siehe [Reader-UI](#reader-ui-und-start-hooks).                                                 |
| `SEND_NOTIFICATIONS`     | `context.notifications.dispatch(...)` -- Benachrichtigungen in der App, per Push und per E-Mail unter vom Plugin deklarierten Kategorien senden und bearbeitbare E-Mail-Vorlagen deklarieren. Siehe [Benachrichtigungen](#benachrichtigungen).                                                         |
| `BLE_TRANSPORT`          | `context.ble` -- die Bluetooth-Funkverbindung von Attractap-Readern nutzen, die ein Administrator für Plugins freigegeben hat, begrenzt auf die BLE-Profile, die das Plugin registriert. Siehe [Bluetooth-Transport für Plugins](plugins/ble-transport.md).                                            |
| `CARD_AUTHENTICATION`    | `context.cards` -- NFC-Karten an eigenen Geräten des Plugins mit den Attraccess-Kartenschlüsseln authentifizieren; das Plugin erhält die Karte und ihren Besitzer, nie die Schlüssel. Siehe [Kartenauthentifizierung für Plugins](plugins/card-authentication.md).                                     |
| `READER_DEVICES`         | `context.readers` -- eigene Kartenleser des Plugins registrieren; eine daran authentifizierte Karte führt die Aktion des Readers auf seiner zugewiesenen Ressource für den Karteninhaber aus, mit denselben Prüfungen wie an einem Attractap-Reader. Siehe [Plugin-Reader](plugins/plugin-readers.md). |
| `REPORT_RESOURCE_HEALTH` | `context.resourceHealth` -- eigene Gesundheitseinträge des Plugins an Ressourcen setzen und entfernen. Siehe [Ressourcen-Gesundheit](#ressourcen-gesundheit).                                                                                                                                          |
| `PUBLISH_SCADA_DATA`     | `context.scada` -- eigene Daten Ihres Plugins für SCADA-Systeme veröffentlichen und das Pseudonym abfragen, das ein Feed für einen Benutzer verwendet. Siehe [SCADA-Feed-Daten](#scada-feed-daten).                                                                                                    |

Was die Berechtigungen nicht öffnen:

- `PLUGIN_STORAGE` deckt nur Ihre **eigenen** deklarierten Tabellen ab. Es schließt `READ_USERS`,
  `ACCESS_RESOURCES`, `READ_SETTINGS` und `TRIGGER_FLOWS` nicht ein: Jede `hostData`-Gruppe prüft beim Aufruf einer Methode ihre eigene
  Berechtigung. Beliebige Host-Tabellen lassen sich nicht lesen.
- Der Event-Bus wird als **eingeschränkte** Oberfläche bereitgestellt. Nur
  `emit`/`emitAsync` (unter `EMIT_EVENTS`) und die Listener-Methoden `on`, `once`,
  `addListener`, `prependListener`, `prependOnceListener`, `many`, `prependMany`,
  `onAny`, `prependAny`, `off`, `offAny`, `removeListener`, `waitFor` (unter
  `LISTEN_EVENTS`) sind verfügbar. Globale Operationen wie `removeAllListeners`
  werden nicht freigegeben.
- Eine unbekannte Berechtigung führt dazu, dass das Plugin nicht geladen wird.

> [!WARNING]
> Fordern Sie nur die minimal nötigen Berechtigungen an. Administratoren sehen
> auf der Plugins-Seite jede angeforderte Berechtigung, bevor sie einem Plugin
> vertrauen.

### Plugin-eigene RBAC-Berechtigungen

Die `permissions` im Manifest oben sind **Host-Fähigkeiten**, die Ihr Plugin-Code nutzen darf. RBAC-Berechtigungen
sind etwas anderes: Sie legen fest, welche **Benutzer und API-Tokens** Ihre Routen aufrufen, Ihre Seiten öffnen und
Ihre Live-Themen abonnieren dürfen. Ein Plugin kann eigene Schlüssel deklarieren, statt breite Kernschlüssel wie
`system.plugins.manage` wiederzuverwenden. Der Host nimmt sie in den Berechtigungskatalog auf, sodass Administratoren
sie im Rollen-Editor und in der Auswahl für API-Tokens sehen, gruppiert unter dem Namen des Plugins.

#### Schlüssel deklarieren

Deklarieren Sie die Schlüssel einmal mit `definePluginPermissions` und exportieren Sie die Deklaration als
`permissions` am Backend-Modul:

```typescript
// backend/permissions.ts
import { definePluginPermissions } from '@attraccess/plugins-backend-sdk';

export const ACME_PERMISSIONS = definePluginPermissions({
  // Optionale Gruppenbezeichnung im Rollen-Editor; Standard ist der Plugin-Name aus dem Manifest.
  category: { en: 'Acme widgets', de: 'Acme-Widgets' },
  permissions: [
    {
      key: 'acme.widgets.read',
      label: { en: 'View widgets', de: 'Widgets anzeigen' },
      description: { en: 'View widgets and their status', de: 'Widgets und ihren Status anzeigen' },
      defaultRoles: ['administrator', 'resource-manager'],
    },
    {
      key: 'acme.widgets.manage',
      label: { en: 'Manage widgets', de: 'Widgets verwalten' },
      description: { en: 'Create, change and delete widgets', de: 'Widgets anlegen, ändern und löschen' },
    },
  ],
});

export const WIDGETS_READ = ACME_PERMISSIONS.keys['acme.widgets.read'];
export const WIDGETS_MANAGE = ACME_PERMISSIONS.keys['acme.widgets.manage'];
```

```typescript
// backend/plugin.ts
const plugin: PluginBackendModule = {
  permissions: ACME_PERMISSIONS,
  register(context) {
    /* … */
  },
};
```

Jeder Schlüssel braucht eine englische und eine deutsche Bezeichnung und Beschreibung; der Rollen-Editor zeigt sie in
der Sprache des Benutzers.

#### Format und Kollisionsregeln

Der Host prüft die Deklaration beim Laden des Plugins:

- Ein Schlüssel besteht aus kleingeschriebenen, durch Punkte getrennten Segmenten, mindestens zwei
  (`PLUGIN_PERMISSION_KEY_PATTERN`, `^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$`), höchstens 100 Zeichen. Stellen Sie den
  Namen Ihres Plugins voran.
- Ein Schlüssel darf keinem Kernschlüssel entsprechen und nicht mit einem reservierten Kern-Namensraum beginnen
  (`RESERVED_PERMISSION_NAMESPACES`): `resources.`, `users.`, `system.`, `billing.`.
- Ein Plugin darf denselben Schlüssel nicht zweimal deklarieren.
- Ein Schlüssel gehört dem Plugin, das ihn zuerst registriert hat. Deklariert ihn später ein anderes Plugin, wird es
  abgelehnt, auch während der Besitzer deinstalliert ist.
- `defaultRoles` darf nur Systemrollen nennen (`PLUGIN_PERMISSION_DEFAULT_ROLES`): `user`, `resource-manager`,
  `user-manager`, `billing-manager`, `system-admin`, `administrator`.

Ein Verstoß verhindert nur das Laden Ihres Plugins: Es wird mit einem Fehler unter Quarantäne gestellt, der Schlüssel
und Regel nennt. Der Host und alle anderen Plugins laufen weiter.

#### Standardrollen

- `defaultRoles` werden **nur bei der ersten Registrierung** eines Schlüssels vergeben. Spätere Starts vergeben ihn
  nicht erneut; entfernt ein Administrator den Schlüssel aus einer Rolle, bleibt er entfernt.
- Die Rolle `administrator` hält immer jeden verfügbaren Plugin-Schlüssel, ob Sie sie aufführen oder nicht. Der Host
  stellt das bei jedem Start sicher; so funktionieren die Schutzmechanismen für den letzten Administrator weiter.
- Eigene Rollen erhalten Plugin-Schlüssel nie automatisch. Beschreiben Sie in der Dokumentation Ihres Plugins, welche
  Schlüssel Administratoren ihren eigenen Rollen hinzufügen sollen.

SSO-Benutzer erhalten Plugin-Schlüssel wie Kernschlüssel über Rollen: SSO ordnet Gruppen des Anbieters Rollen zu,
nicht Berechtigungsschlüsseln.

#### Wenn ein Plugin nicht verfügbar ist

Wird ein Plugin deinstalliert (egal wie es installiert wurde), unter Quarantäne gestellt oder schlägt sein Laden
fehl, oder deklariert eine neuere Version einen Schlüssel nicht mehr, werden seine Schlüssel **nicht verfügbar**:

- Sie verschwinden aus dem Berechtigungskatalog, dem Rollen-Editor und der Auswahl für API-Tokens.
- Sie gewähren nichts, auch nicht Rollen und API-Tokens, die sie halten.
- Die Zuweisungen an Rollen und API-Tokens bleiben in der Datenbank. Speichern einer Rolle oder eines Tokens in der
  Oberfläche behält die verborgenen Zuweisungen.
- Lädt das Plugin wieder, kommen die Schlüssel mit allen Zuweisungen zurück.

Das Deinstallieren eines Plugins behält dessen eigene Daten, egal wie es installiert wurde, außer die Administration
entscheidet sich, sie zu löschen (der Host entfernt dann seine erfassten Tabellen und löscht seine Reader und BLE-Endpunkte). In jedem Fall bleiben seine
Berechtigungszeilen und Zuweisungen. Ein Plugin kann nicht in die RBAC-Tabellen des Kerns
(`permission`, `role_permission`, `api_token_permission`) schreiben: Es hat keinen Zugriff auf Kerntabellen, der Host verwaltet sie.

#### Schlüssel verwenden

Die Schlüssel aus `definePluginPermissions` sind typisiert, die Auth-Decorators nehmen sie ohne Casts an:

```typescript
import { Auth, AuthAny, SessionAuth } from '@attraccess/plugins-backend-sdk';

@Controller('acme/widgets')
export class WidgetsController {
  @Get()
  @Auth(WIDGETS_READ)
  list() {}

  @Post()
  @Auth(WIDGETS_MANAGE)
  create() {}

  // Nur Sitzungen: API-Tokens werden abgelehnt, auch wenn sie den Schlüssel tragen.
  @Get('secret-export')
  @SessionAuth(WIDGETS_MANAGE)
  exportSecret() {}
}
```

Eine Route braucht einen dieser Decorators, sonst steht sie allen offen:

| Decorator                | Wer hereinkommt                                            |
| ------------------------ | ---------------------------------------------------------- |
| `@Auth()`                | Jeder angemeldete Benutzer und jedes API-Token             |
| `@Auth(KEY_A, KEY_B)`    | Wer **alle** Schlüssel hält                                |
| `@AuthAny(KEY_A, KEY_B)` | Wer **mindestens einen** der Schlüssel hält                |
| `@SessionAuth(KEY)`      | Nur in der Web-App angemeldete Personen, nie ein API-Token |

Routen, die API-Tokens aufrufen dürfen, werden auch KI-Assistenten als [MCP-Tools](developer/mcp.md) angeboten. Setzen Sie
`@NotAnMcpTool('Grund')` an eine Route, die Geheimnisse behandelt.

Fehlt der Schlüssel, antwortet die Route mit `403`, bevor Ihr Handler läuft. API-Tokens funktionieren wie bei
Kernschlüsseln: Der Umfang eines Tokens darf nur Schlüssel enthalten, die sein Besitzer hält, und eine Anfrage erhält
die Schlüssel, die sowohl im Umfang als auch in den aktuellen Berechtigungen des Besitzers stehen.
`context.resourceAccess.hasPermission(principal, WIDGETS_READ)` nimmt die Schlüssel ebenfalls an.

Live-Themen prüfen sie in `authorize`, das bei jedem Abonnement und jeder Verlängerung läuft. Live-Updates gibt es
nur für Sitzungen, API-Tokens können nicht abonnieren:

```typescript
context.liveUpdates.register({
  topic: 'widgets',
  identifier: 'none',
  authorize: (_subscription, user) => {
    if (!user.effectivePermissions?.has(WIDGETS_READ)) throw new ForbiddenException();
  },
  source: () => widgets$,
});
```

Im Frontend schützen Sie Routen mit den Schlüsseln als Zeichenketten. `authRequired` nimmt einen Schlüssel oder eine
Liste im Sinne von „einer davon“, und ein Seitenleisten-Eintrag folgt seiner Route. Um Bedienelemente innerhalb einer
Seite auszublenden, lesen Sie die Berechtigungen aus den Auth-Daten, die der Host an `onApiAuthStateChange` übergibt:

```tsx
import { hasPluginAuthPermission } from '@attraccess/plugins-frontend-sdk';

getRoutes(): RouteConfig[] {
  return [{ path: '/widgets', authRequired: ['acme.widgets.read', 'acme.widgets.manage'], element: <WidgetsPage /> }];
}

onApiAuthStateChange(authData: AttraccessFrontendPluginAuthData | null): void {
  this.canManage = hasPluginAuthPermission(authData, 'acme.widgets.manage');
}
```

Teilen beide Hälften Ihres Plugins die Schlüssel, legen Sie sie in ein Modul ohne SDK-Importe, damit das
Frontend-Bundle nicht das Backend-SDK einbindet.

Wer einen Plugin-Schlüssel hält, gilt für die Zwei-Faktor-Authentifizierung als **privilegiert**, wie bei jedem
Schlüssel außerhalb von `resources.*`. Verlangt Ihre Installation 2FA für privilegierte Benutzer, müssen diese sie
einrichten, sobald sie einen Plugin-Schlüssel erhalten.

### Fehler beim Start

Ein geworfener Fehler oder ein abgelehntes Promise in `onModuleInit` oder `onApplicationBootstrap`, in einer Klasse
Ihres Moduls oder eines davon importierten Moduls, **deaktiviert Ihr Plugin**: Attraccess startet ohne es neu und zeigt
die Meldung unter **Einstellungen → Plugins** (siehe [Ein Plugin, das beim Start
fehlschlägt](plugins/installing-plugins.md#ein-plugin-das-beim-start-fehlschlägt)). Ein globales Modul oder eines, das
Ihr Plugin mit dem Host oder einem anderen Plugin teilt, wird Ihrem Plugin so nicht zugeordnet. Kann Attraccess das
Plugin auch nicht am Stacktrace erkennen, kann ein Fehler dort alle aktiven Plugins deaktivieren.

Eine fehlende optionale Abhängigkeit, etwa ein nicht eingerichteter MQTT-Server oder ein nicht erreichbarer Broker,
sollte aus diesen Hooks keinen Fehler werfen. Fangen Sie den Fehler ab, protokollieren Sie ihn und lassen Sie das Plugin weiterlaufen.
Betrifft er bestimmte Ressourcen, können Sie ihn zusätzlich über die [Ressourcen-Gesundheit](#ressourcen-gesundheit)
melden. Das gilt auch für Fehler von Host-Diensten, auf die Sie mit `await` warten. Ein fehlgeschlagenes `context.mqtt.subscribe`
wiederholt der Host nicht. Brauchen Sie die Nachrichten später, müssen Sie es selbst wiederholen. Ein Aufruf an einen
nicht erreichbaren Broker schlägt erst nach einigen Sekunden fehl und verzögert den Start, wenn Sie darauf warten. Ein
Promise, auf das Sie nicht warten, ein Timer oder ein Event-Handler ist davon nicht erfasst: Fehler dort müssen Sie
selbst abfangen.

### Typisierte System-Events

Attraccess teilt Plugins mit, was geschieht, zum Beispiel wenn jemand eine Maschine startet:

- `context.onEvent(event, handler)` -- ein `SystemEvent` abonnieren. Der Handler
  erhält die typisierte Payload und gibt eine `SystemEventSubscription` zurück,
  deren `off()` ihn wieder abmeldet. Benötigt `LISTEN_EVENTS`.
- `context.emitEvent(event, payload)` -- ein `SystemEvent` senden; die Payload
  wird gegen das Event typgeprüft. Benötigt `EMIT_EVENTS`.

```ts
import { SystemEvent } from '@attraccess/plugins-backend-sdk';

const subscription = context.onEvent(SystemEvent.RESOURCE_USAGE_STARTED, ({ resource, user }) => {
  context.logger.log(`Ressource ${resource.id} Nutzung gestartet von Benutzer ${user.id}`);
});

// später, um das Abonnement zu beenden:
subscription.off();
```

Der Host sendet mindestens `SystemEvent.RESOURCE_USAGE_STARTED` und
`SystemEvent.RESOURCE_USAGE_ENDED`, wenn Nutzungssitzungen beginnen und enden.
Ein Handler, der eine Ausnahme wirft, wird vom Host **isoliert** — sein Fehler
wird protokolliert und unterbricht niemals den Kernablauf, der das Event
gesendet hat.

Weitere Events (alle benötigen `LISTEN_EVENTS`, Zeiten sind `Date`-Werte):

| Event                                           | Payload                                                                                           | Wird gesendet                                                                                                                                                                                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SystemEvent.MAINTENANCE_CHANGED`               | `{ resourceId, maintenanceId, action: 'created' \| 'updated' \| 'finished', startTime, endTime }` | Nachdem ein Wartungsfenster angelegt oder beendet wurde. Gesendet werden nur `created` und `finished`. `endTime` ist bei `created` das erwartete Ende (oder `null`) und bei `finished` die Abschlusszeit; eine Wartung endet nie durch Zeitablauf.                                     |
| `SystemEvent.RESOURCE_HEALTH_CHANGED`           | `{ resourceId, status, previousStatus, reason, identifier }`                                      | Nur bei einem echten Statuswechsel eines Gesundheitseintrags.                                                                                                                                                                                                                          |
| `SystemEvent.RESOURCE_USAGE_SESSION_STARTED`    | `{ resourceId, usageId, userId, startTime, supervisorUserId }`                                    | Eine Person startet eine Sitzung auf einer freien Ressource (keine Übernahme). `supervisorUserId` ist bei beaufsichtigten Starts gesetzt.                                                                                                                                              |
| `SystemEvent.RESOURCE_USAGE_SESSION_TAKEN_OVER` | `{ resourceId, usageId, userId, startTime, previousUsageId, previousUserId }`                     | Eine Person übernimmt eine laufende Sitzung. Gilt für die **neue** Person.                                                                                                                                                                                                             |
| `SystemEvent.RESOURCE_USAGE_SESSION_ENDED`      | `{ resourceId, usageId, userId, startTime, endTime, reason: 'ended' \| 'taken_over' }`            | Eine Sitzung endet, ausdrücklich oder durch Übernahme.                                                                                                                                                                                                                                 |
| `SystemEvent.RESOURCE_SESSION_LIMIT_CHANGED`    | `{ resourceId, previousLimit, newLimit, actorUserId }`                                            | Nach dem Commit, wenn sich das effektive Sitzungslimit einer Ressource ändert (`maxParallelSessions` oder ein Typwechsel, der das Limit ändert). Für Türen und andere Nicht-Maschinen-Typen ist das Limit 1. `actorUserId` ist `null`, wenn keine Person die Änderung vorgenommen hat. |

### Host-Daten

`context.hostData` beantwortet lesende Fragen zu Host-Daten mit neutralen Modellen und einfachen Werten, nie mit
Entitäten oder Abfrage-Handles. Jede Gruppe prüft beim Aufruf einer Methode ihre eigene Berechtigung.

| Gruppe               | Berechtigung       | Methoden                                                                                                                                                                                                                                                                                                             |
| -------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hostData.resources` | `ACCESS_RESOURCES` | `get(id, scope?)` (ein `PluginResourceModel` oder `null`; mit einem Transaktions-Scope liest es innerhalb dieser Transaktion), `getNames(ids)`, `filterVisible(userId, ids, { seeAll? })`, `filterRequiringSupervision(ids)`, `listIdsInGroups(groupIds)`, `countUnhealthyEntries(id)`, `listIntroducerUserIds(id)`. |
| `hostData.users`     | `READ_USERS`       | `getUsernames(ids)` (aus Kompatibilitätsgründen beibehalten), `getDisplayNames(ids)` (Map von Benutzer-ID auf Anzeigenamen: „Vorname Nachname“, ersatzweise der Benutzername), `getLocales(ids)`, `isActive(id)` (existiert, nicht gelöscht, nicht deaktiviert), `listIdsWithAnyPermission(keys)`.                   |
| `hostData.settings`  | `READ_SETTINGS`    | `getApp(key)`: der getrimmte Wert einer Anwendungseinstellung oder `null`.                                                                                                                                                                                                                                           |
| `hostData.flows`     | `TRIGGER_FLOWS`    | `findNodes(query)`: Flow-Knoten nach `type`, `typePrefix`, `dataEquals`, `dataIn`, `resourceId`, `excludeResourceId`, `excludeFlowId`, `orderById` und `limit`, als `{ id, type, resourceId, resourceName, flowId, flowName, data }`.                                                                                |

`hostData.resources.filterVisible` ist **veraltet**: Es wendet nur die Regel für verborgene Gruppen an, nicht die
Maschinenlisten-Einstellung. Für bestehende Plugins verhält es sich unverändert; verwenden Sie stattdessen
[Sichtbarkeit von Maschinen](#sichtbarkeit-von-maschinen).

`PluginUserModel` (`id`, `username`, `firstName`, `lastName`, `displayName`, `locale`, `isDisabled`; `displayName` ist der berechnete Name „Vorname Nachname“ bzw. der Benutzername, zeigen Sie ihn Menschen an) und `PluginResourceModel` (`id`, `name`, `type`,
`description`, `allowTakeOver`, `maxParallelSessions`, `supervisionMode`) stammen aus `@attraccess/application-models`
und werden vom SDK-Root re-exportiert. Sie sind auch die Nutzlast der Events `RESOURCE_USAGE_STARTED` und
`RESOURCE_USAGE_ENDED` sowie der Benutzer von `AuthenticatedRequest` (`AuthenticatedUser`, mit denselben Namensfeldern): Tokens, Kontaktdaten und andere Kontofelder
erreichen Plugin-Code nie.

### Ressourcen-Zugriff (Abfragen)

`context.resourceAccess` (Berechtigung `ACCESS_RESOURCES`) beantwortet lesende Berechtigungs- und Zustandsfragen mit
derselben Logik, mit der der Kern einen Sitzungsstart autorisiert, sodass Plugin-Entscheidungen nicht davon abweichen.

Methoden mit `principal` nehmen eine Benutzer-ID oder den Benutzer der Anfrage entgegen
(`PluginAccessPrincipal = number | { id, effectivePermissions? }`). **Übergeben Sie bei anfragebezogenen Prüfungen
`request.user`**, damit die Bereiche von API-Tokens gelten: Ein API-Token trägt nur die Berechtigungen, mit denen es
erstellt wurde, und berechtigungsbasierte Freigaben werden auf diese Menge beschränkt (geschnitten mit den aktuellen
Berechtigungen der Person), genau wie bei Kern-Routen. Rollen als Einweisende/Wartende und Einweisungen zählen
weiterhin. Eine reine Benutzer-ID löst die vollen RBAC-Berechtigungen auf; nutzen Sie sie für Hintergrundarbeit wie
Scheduler. Unbekannte Personen und Ressourcen ergeben negative Antworten (`false`, alles `false`, `[]`) statt Fehlern.

| Methode                                         | Liefert                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canStart(principal, resourceId)`               | `{ allowed, requiresSupervision, supervisionAllowed }`. Berücksichtigt Einweisungen, Nachschulungssperren, Einweisende/Wartende, `resources.update` und den Aufsichtsmodus. Aktuelle Wartung oder Gesundheit werden **nicht** berücksichtigt.                                                                                                                                                                                                                                                                                                                    |
| `canMaintain(principal, resourceId)`            | Ob die Person die Wartung der Ressource verwalten darf (`resources.maintenance.manage`, Einweisende/Wartende der Ressource oder einer ihrer Gruppen). Dieselbe Prüfung wie die Wartungs-API des Kerns.                                                                                                                                                                                                                                                                                                                                                           |
| `canSeeUsageAttribution(principal, resourceId)` | Ob die Person sehen darf, **wer** die Ressource nutzt: die Regel des Kerns für den Namen der aktuellen Nutzerin oder des aktuellen Nutzers in Ressourcen-UI und -API (`resources.update`/`resources.access.manage`, in die Maschine eingewiesene Personen, alle, wenn die Instanz die Aktivität für alle zeigt). `false`, wo die Person nur frei/in Benutzung sieht (Maschinen mit beaufsichtigter Nutzung im Modus „eingewiesen“), wenn die Aktivität für sie verborgen ist und für unbekannte Ressourcen. Prüft weder verborgene Gruppen noch den Kontostatus. |
| `hasPermission(principal, permission)`          | Ob die Person eine RBAC-Berechtigung wie `resources.update` besitzt, beschränkt auf den Bereich der Anfrage.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `listResourceIdsIntroduced(principal)`          | Ressourcen, in die die Person im Sinne von `canStart` eingewiesen ist (gültige Einweisung, Einweisende/Wartende, `resources.update`).                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `listResourceIdsMaintained(principal)`          | Ressourcen, deren Wartung die Person verwalten darf.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `getMaintenanceWindows(resourceId, from, to)`   | Fenster, die `[from, to)` überschneiden, als `{ maintenanceId, resourceId, startTime, endTime \| null, reason \| null }`. Eine abgeschlossene Wartung deckt `[startTime, Abschluss)` ab; eine offene `[startTime, erwartetes Ende)`, solange dieses Ende bevorsteht, sonst ist sie offen (`endTime: null`) bis zu ihrem Abschluss. `endTime` ist dieses Fensterende.                                                                                                                                                                                             |
| `getActiveSessions(resourceId)`                 | Laufende Sitzungen `{ usageId, userId, startTime }`, die früheste zuerst.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

#### Sichtbarkeit von Maschinen

Alles, was einer Person verrät, dass es eine Maschine gibt (eine Liste, eine Seite, ein Feed, ein Export), muss die
Instanz-Einstellung **Wer die Maschinenliste sehen darf** und die verborgenen Ressourcengruppen befolgen. Bauen Sie
keine der Regeln nach: Fragen Sie den Host nach den Ressourcen, die die Person sehen darf. Diese Methoden gehören zu
`context.resourceAccess` (Berechtigung `ACCESS_RESOURCES`); was ein Prinzipal ist, steht oben.

| Methode                                    | Liefert                                                                                                                                                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listVisibleResourceIds(principal)`        | Die IDs aller Ressourcen, die der Prinzipal sehen darf.                                                                                                   |
| `filterVisible(principal, resourceIds)`    | Die vorhandenen, sichtbaren IDs aus `resourceIds` in der übergebenen Reihenfolge. Rufen Sie es einmal für eine ganze Liste auf statt `canSee` je Eintrag. |
| `canSee(principal, resourceId)`            | Ob es die Ressource gibt und der Prinzipal sie sehen darf.                                                                                                |
| `getResourceListScope(principal)`          | `all` oder `permitted`: ob die Einstellung die Maschinenliste des Prinzipals einschränkt. Damit erlauben Sie eine Auswahl, die „alle Ressourcen“ meint.   |
| `filterVisibleGroups(principal, groupIds)` | Die Ressourcengruppen aus `groupIds`, die der Kern dem Prinzipal auflisten würde, in der übergebenen Reihenfolge.                                         |

Die ersten drei verbinden die Maschinenlisten-Regel des Kerns (mit `resources.update` oder `resources.access.manage`
erfüllt man sie für jede Maschine; im Modus `authenticated` auch mit `resources.read`; alle anderen erfüllen sie für
das, worin sie eingewiesen sind, was sie einweisen oder warten, was sie gerade nutzen und für Maschinen, die Aufsicht
erlauben oder verlangen) mit der Regel für verborgene Gruppen, beide müssen also zutreffen. Nach der Regel für
verborgene Gruppen braucht man für eine Maschine, die nur in verborgenen Gruppen liegt, zusätzlich `resources.update`,
oder man muss für eine dieser Gruppen Einweiser oder in sie eingewiesen sein. `getResourceListScope` betrachtet nur die
Einstellung: `all` bedeutet nicht, dass der Prinzipal jede Maschine sehen darf. Übergeben Sie bei Anfragen `request.user` und bei Hintergrundarbeit für eine Person, etwa dem Rendern
ihres Kalender-Feeds, eine Benutzer-ID. Unbekannte Personen sehen nichts.

Routen mit der Maschinen-ID im Pfad erhalten den Decorator `@ResourceVisible()`. Bei angemeldeten Anfragen beantwortet
er eine Ressource, die die aufrufende Person nicht sehen darf, mit demselben 404 wie der Kern
(`ResourceNotFoundException`), bevor Ihr Handler läuft. Er braucht keine Plugin-Berechtigung. Er liest `:resourceId`;
für einen anderen Parameter übergeben Sie dessen Namen. Er prüft nur IDs aus reinen Ziffern und lässt alles andere
durch. Die Route muss den Parameter deshalb mit `ParseIntPipe` lesen, das nicht ganzzahlige Werte mit `400` ablehnt:

```ts
@Auth()
@Controller('widgets')
class WidgetsController {
  @Get('resources/:resourceId/widgets')
  @ResourceVisible()
  list(@Param('resourceId', ParseIntPipe) resourceId: number) {}

  @Get('resources/:id/diagnostics')
  @ResourceVisible('id')
  diagnostics(@Param('id', ParseIntPipe) id: number) {}
}
```

Für eine Maschine in Body oder Query prüfen Sie selbst mit `canSee` und werfen `ResourceNotFoundException`. Ein Test,
der Ihr Nest-Modul aufbaut, muss `PLUGIN_RESOURCE_VISIBILITY_HOST` (einen `PluginResourceVisibilityHost`) wie der Host
aus einem `@Global()`-Modul bereitstellen. Diese APIs brauchen Attraccess `2.0.0-beta.2` oder neuer: Geben Sie das als
`attraccessVersion.min` und in `attraccess.host` an.

### Persistenz

Ein Plugin hat keinen Datenbankzugriff. Eigene Daten liegen in Tabellen, die das Plugin deklariert und über
`context.storage` (Berechtigung `PLUGIN_STORAGE`) liest und schreibt; Engine, DDL, Migrationen und Backups gehören dem
Host. Tabellen deklarieren, neutrale Migrationen schreiben und der vollständige Port sind im
[Plugin-Speicher](plugins/plugin-storage.md) beschrieben. Kurz:

```ts
import { definePluginStorage, f, step, table } from '@attraccess/plugins-backend-sdk';

const bookings = table({ id: f.id(), slot: f.string(), userId: f.integer() });
const storage = definePluginStorage({
  tables: { bookings },
  migrations: [{ version: 1, name: 'create-bookings', steps: [step.createTable('bookings', bookings)] }],
});

const plugin: PluginBackendModule = {
  storage,
  register(context) {
    const { bookings } = context.storage.open(storage);
    /* ... */
  },
};
```

`context.persistence` (Berechtigung `PLUGIN_STORAGE`) hat genau ein Mitglied, `transaction(work)`. Es führt `work(scope)`
in einer atomaren Transaktion aus: Commit, wenn `work` abschließt, Rollback, wenn es wirft. `scope.afterCommit(callback)`
läuft erst nach dem Commit. Es legt keine Verbindung, kein Repository, keine Abfrage-API und keine Engine-Information offen.

Ein Plugin, dessen Deklaration die Regeln verletzt (ein TypeORM-Migrationseintrag, `persistence.backends`, ein Bundle,
das TypeORM importiert, die entfernte Berechtigung `DATABASE_ACCESS`, ein verbotener Tabellenname), wird verweigert, bevor
etwas davon registriert, migriert oder gestartet wird; es ändern sich keine Daten. Siehe
[Plugins auf SDK 2.0 umstellen](plugins/migrating-to-2.md#ablehnungen).

#### Deinstallation, Plugin-ID und geschützte Daten

Das Deinstallieren Ihres Plugins behält standardmäßig seine Daten (seine Tabellen, Reader und BLE-Endpunkte), gleich für
jede Installationsart: Eine erneute Installation, über npm, Marktplatz, ZIP oder den Plugin-Ordner, setzt mit ihnen
fort. Die Administration kann die Daten beim Deinstallieren oder später löschen; der Host entfernt dann genau die
Tabellen, die Ihre committeten Migrationen angelegt haben, und löscht Ihre Reader und BLE-Endpunkte. Aufräumcode
schreiben Sie nicht.

Die ID Ihres Plugins (`manifest.id`, der Schlüssel von `context.secrets`, Ihre Reader und BLE-Endpunkte) wird aus dem
Plugin-Namen abgeleitet, nicht aus der Installationsart; ein Wechsel der Installationsart hält Geheimnisse lesbar.
Werte, die mit einer ID aus der Zeit vor dieser Regel verschlüsselt wurden, bleiben lesbar: Das Entschlüsseln probiert
auch die früheren, aus dem Ordner abgeleiteten IDs des Plugins.

Schadet der Verlust Ihrer Daten über Ihr Plugin hinaus, erklären Sie sie mit `protection: { reason: { en, de } }` in
`definePluginStorage` als geschützt. Zum Löschen muss dann in der Oberfläche der Plugin-Name eingegeben werden, und die
API verweigert das Löschen ohne diese Bestätigung; das Deinstallieren mit behaltenen Daten wird nie blockiert. Siehe
[Geschützte Daten](plugins/plugin-storage.md#geschützte-daten).

### Transaktionen

`persistence.transaction(work)` (Berechtigung `PLUGIN_STORAGE`) führt `work(scope)` in einer Transaktion aus. Die
Transaktion wird committet, wenn `work` abschließt, und zurückgerollt, wenn `work`
wirft. Damit sind Prüfen-dann-Schreiben-Abläufe wie Überschneidungsprüfungen frei von Race Conditions. Geben Sie
`{ scope }` an jeden Speicheraufruf, der teilnehmen soll:

```ts
const { bookings } = context.storage.open(storage);
await context.persistence.transaction(async (scope) => {
  const clash = await bookings.count({ slot: { gte: from, lt: to } }, { scope });
  if (clash > 0) throw new ConflictException('OVERLAP');
  await bookings.insert(newBooking, { scope });
  // Läuft erst nach dem Commit, nie bei Rollback. Fehlschlagende Callbacks werden protokolliert und machen den Commit nicht rückgängig.
  scope.afterCommit(() => context.mqtt.publish(1, 'bookings/created', '{}'));
});
```

Der Host ordnet gleichzeitige Transaktionen oder lässt eine davon mit `PluginStorageConflict` scheitern; er wiederholt
nicht. Halten Sie Effekte in `afterCommit`, damit der Aufrufer die ganze Transaktion erneut ausführen kann. Deshalb:

- `work` kurz halten und auf Speicherzugriffe und lesende Host-Port-Aufrufe beschränken; keine HTTP-, MQTT-, E-Mail-
  oder andere Nicht-Datenbank-Ein-/Ausgabe darin. Solche Effekte registrieren Sie mit `scope.afterCommit`;
- Aufrufe nicht verschachteln. Eine in `work` gestartete Transaktion würde auf `work` selbst warten; der Host weist
  sie deshalb mit einem Fehler ab, statt zu hängen. Geben Sie stattdessen den `scope` an Hilfsfunktionen weiter und
  warten Sie in `work` nicht auf Kern-Vorgänge, die schreiben (etwa Sitzungsstart oder -ende);
- in `work` jeden Schreibaufruf mit `{ scope }` ausführen. Ein Schreibaufruf ohne Scope wird mit `PluginStorageInvalid`
  abgewiesen; nur ein Lesezugriff ohne Scope läuft außerhalb der Transaktion und sieht die noch nicht committeten
  Schreibvorgänge von `work` nicht.

Der Host ordnet die Transaktionen Ihres Plugins (eine läuft nach der anderen) oder lässt eine mit
`PluginStorageConflict` scheitern; er wiederholt nie. Unter PostgreSQL nimmt jede Transaktion eines Plugins, und jeder
Schreibvorgang ohne Scope, zuerst eine Sperre dieses Plugins in der Datenbank, daher gilt die Reihenfolge auch über
mehrere API-Instanzen hinweg. Sitzungsstart und -ende des Kerns und andere Plugins warten nicht darauf. Zustand, den
ein Plugin in seinem Prozess hält (eine Sperre im Prozess, ein Cache, ein Scheduler), teilen Instanzen nicht; das
Reservierungs-Plugin läuft deshalb mit einer Instanz (siehe
[Reservierungen](plugins/reservations/administration.md#betrieb-mit-einer-instanz)).

### Geheimnisse

Speichern Sie ein Passwort oder Token nie im Klartext. Mit `MANAGE_SECRETS` verschlüsselt der Host es für Sie:

```ts
const stored = context.secrets.encrypt(token); // `stored` in einer eigenen Tabelle aufbewahren
const token = context.secrets.decrypt(stored);
```

Der Schlüssel gehört Ihrem Plugin: Kein anderes Plugin kann den Wert lesen. Er richtet sich nach dem Namen des Plugins, der Wert bleibt also nach einem Update oder einem Wechsel von ZIP zu npm lesbar. Der Host bewahrt nichts für Sie auf; speichern Sie den verschlüsselten Text in Ihrem [Speicher](#persistenz).

### Benachrichtigungen

Mit `SEND_NOTIFICATIONS` benachrichtigt ein Plugin Nutzende in der App, per Push und per E-Mail und beachtet dabei die
Benachrichtigungseinstellungen jeder Person. Deklarieren Sie die Kategorien am Backend-Modul und senden Sie unter
ihren kurzen IDs:

```ts
const plugin: PluginBackendModule = {
  notificationCategories: [{ id: 'reminders', label: { en: 'Reminders', de: 'Erinnerungen' } }],
  register(context) {
    // `context` merken und notify(context, ...) aus Ihren Handlern aufrufen
    return { module: MyPluginModule };
  },
};

async function notify(context: PluginContext, userId: number) {
  await context.notifications.dispatch({
    category: 'reminders',
    recipients: [userId],
    title: 'Ihre Buchung beginnt bald',
    body: 'Buchung #12 beginnt um 14:00.',
    url: '/reservations/12', // relativ zur Anwendungs-URL
    severity: 'info', // oder 'warning'
    dedupeKey: 'reservations:reminder:12', // fasst wiederholte Push-Nachrichten zusammen
    // eine vom Plugin deklarierte E-Mail-Vorlage, siehe E-Mail-Vorlagen unten
    email: { template: 'reminder', variables: { booking: { id: 12, start: '14:00' } } },
  });
}
```

- Eine Kategorie-ID ist kurz und im Plugin eindeutig (Kleinbuchstaben, Ziffern, `-`, `_`). Der Host stellt ihr
  `plugin.<Pluginname>.<id>` voran und listet sie mit Ihrem `label` in den Benachrichtigungseinstellungen jeder Person
  unter dem Namen des Plugins. Das Senden unter einer nicht deklarierten Kategorie wird abgelehnt. Deklariert ein
  Plugin Kategorien ohne `SEND_NOTIFICATIONS`, wird es beim Laden unter Quarantäne gestellt.
- Unbekannte Benutzer-IDs werden übersprungen, Duplikate zusammengefasst. Eine E-Mail wird nur gesendet, wenn `email`
  gesetzt ist und die Einstellungen der Person E-Mail für die Kategorie erlauben. Der Host rendert sie im globalen
  E-Mail-Layout. Bevorzugen Sie eine [E-Mail-Vorlage](#e-mail-vorlagen): Admins können sie bearbeiten. Rohinhalt
  (`email: { subject, text, html? }`) bleibt für Mails möglich, die nicht bearbeitbar sein sollen; `html` ist ein
  vertrauenswürdiges Fragment, ohne `html` wird `text` (maskiert) verwendet.
- Das Senden ist nicht transaktional: Schlägt es fehl, entscheidet das Plugin, ob es wiederholt. Das
  Reservierungs-Plugin beansprucht zuerst ein „gesendet“-Flag und wiederholt nie, seine Mitteilungen gehen also
  höchstens einmal raus.

### E-Mail-Vorlagen

Mails eines Plugins sollen wie die Mails des Systems bearbeitbar sein. Ein Plugin deklariert seine Vorlagen am
Backend-Modul, und der Host speichert, listet und rendert sie mit demselben Mechanismus wie die Kernvorlagen: globales
Layout, Übersetzungen pro Sprache, der Editor unter **Einstellungen → E-Mail → Vorlagen** und der Helfer
`{{t "key" "default"}}`. Das Deklarieren von Vorlagen erfordert `SEND_NOTIFICATIONS`; ohne diese Berechtigung wird das
Plugin beim Laden unter Quarantäne gestellt.

```ts
const plugin: PluginBackendModule = {
  notificationCategories: [{ id: 'reminders', label: { en: 'Reminders', de: 'Erinnerungen' } }],
  emailTemplates: [
    {
      id: 'reminder', // kurze ID; der gespeicherte Schlüssel ist plugin.<Pluginname>.reminder
      label: { en: 'Booking reminder', de: 'Buchungserinnerung' }, // Name in der Vorlagenliste
      variables: ['booking.id', 'booking.start'], // im Editor unter „Variablen“ angeboten
      subject: '{{t "subject" "Reminder: booking {id}" id=booking.id}}',
      body: `<mj-section><mj-column>
  <mj-text>{{t "greeting" "Hello {name}," name=user.displayName}}</mj-text>
  <mj-text>{{t "body" "Your booking starts at {start}." start=booking.start}}</mj-text>
  <mj-button href="{{host.frontend}}/reservations/{{booking.id}}">{{t "open" "Open booking"}}</mj-button>
</mj-column></mj-section>`,
      translations: {
        de: {
          subject: 'Erinnerung: Buchung {id}',
          greeting: 'Hallo {name},',
          body: 'Ihre Buchung beginnt um {start}.',
          open: 'Buchung öffnen',
        },
      },
    },
  ],
  register: (context) => ({ module: MyPluginModule }),
};

await context.notifications.dispatch({
  category: 'reminders',
  recipients: [userId],
  title: 'Ihre Buchung beginnt bald',
  body: 'Buchung #12 beginnt um 14:00.',
  email: { template: 'reminder', variables: { booking: { id: 12, start: '14:00' } } },
});
```

- **Deklaration.** `subject` ist ein Handlebars-String (meist ein `t`-Aufruf), `body` ein MJML-**Fragment** ohne
  `<mjml>`-Wurzel, das der Host in das globale Layout setzt. Die englischen Texte sind die Standardwerte der
  `t`-Aufrufe; `translations.de` ist Pflicht und muss jeden `t`-Schlüssel enthalten (sonst wird das Plugin unter
  Quarantäne gestellt). Weitere Sprachen können neben `de` stehen. IDs bestehen aus Kleinbuchstaben, Ziffern, `-` und
  `_` und sind im Plugin eindeutig. Betreff und Text müssen gültiges Handlebars sein und dürfen nur `t` und die
  eingebauten Helfer (`if`, `unless`, `each`, `with`) verwenden; Partials und Decorators werden nicht unterstützt. Jeder
  Fehler in der Deklaration, auch ein Handlebars-Syntaxfehler, stellt das Plugin beim Laden unter Quarantäne; dann wird
  keiner seiner Hooks, keine Kategorie und keine Vorlage registriert.
- **Variablen.** `user.*`, `host.*` und `url` sind immer vorhanden; Ihr `variables`-Objekt wird daneben gelegt und kann
  sie nie ersetzen. Werte werden vom `t`-Helfer und von `{{ }}` HTML-maskiert. Listen Sie unter `variables` alle
  Variablen auf, die der Editor anbieten soll. Die Sprache bestimmt das Profil der empfangenden Person, nie das Plugin.
- **Speichern und Upgrades.** Der Host speichert eine deklarierte Vorlage beim Start, wenn ihr Plugin zum ersten Mal
  mit ihr geladen wird, zusammen mit den mitgelieferten Übersetzungen. Danach gehört die gespeicherte Vorlage den
  Admins: Betreff, Text und Übersetzungen werden **nie überschrieben**, ihre Änderungen (auch gelöschte Übersetzungen)
  überstehen also Neustarts und Plugin-Upgrades, und neue Standardtexte eines Plugin-Updates ersetzen die gespeicherten
  nicht. Nur die Variablenliste folgt der Deklaration. Eine Ausnahme: Listen Sie die Texte früherer Plugin-Versionen in
  `previousBodies` auf, dann ersetzt der Host einen gespeicherten Text, der einem davon noch genau gleicht, durch den
  neuen `body`; ein von Admins geänderter Text bleibt. Betreffzeilen funktionieren ebenso mit `previousSubjects`.
  Übersetzungen funktionieren ebenso
  mit `previousTranslations`, einer Zuordnung von Sprache und Schlüssel zu den früher mitgelieferten Texten
  (`{ de: { greeting: ['Hallo du'] } }`): Eine gespeicherte Übersetzung, die einem davon noch genau gleicht, wird durch
  den deklarierten Text ersetzt, eine geänderte bleibt. **Standard wiederherstellen** im Editor stellt die aktuell
  deklarierte Fassung mit ihren mitgelieferten Übersetzungen wieder her. Vorlagen eines deaktivierten oder
  deinstallierten Plugins bleiben gespeichert, werden aber weder gelistet noch gesendet.
- **Admin-Oberfläche.** Plugin-Vorlagen stehen in derselben Vorlagenliste wie die Kernvorlagen, danach, nach Plugin
  gruppiert und mit dem Namen des Plugins gekennzeichnet; Editor, Übersetzungsdialog und Zurücksetzen funktionieren
  gleich.
- **Senden.** `email: { template, variables }` läuft über `notifications.dispatch`, die Einstellungen jeder Person für
  die Kategorie gelten also. Eine nicht deklarierte Vorlage zu senden wird abgelehnt. Ein ungültiger MJML-Text wird
  protokolliert und die Vorlage nicht registriert, die übrigen Vorlagen des Plugins funktionieren weiter. Die
  Anwendungs-URL muss konfiguriert sein (wie bei jeder Kern-Mail).

### MQTT-Abonnements

Nutzen Sie `context.mqtt`, statt einen eigenen MQTT-Client zu bauen. Der Host verwaltet die Verbindung zum Broker, das Wiederverbinden und die Abonnements. Themenfilter unterstützen die MQTT-Platzhalter `+` und `#`. Der Handler erhält den rohen Inhalt als `Buffer`; gespeicherte (retained) Nachrichten liefert der Broker, sobald er das Abonnement annimmt.

```ts
const subscription = await context.mqtt.subscribe(1, 'devices/+/state', ({ topic, payload }) => {
  context.logger.log(`${topic}: ${payload.toString()}`);
});

await context.mqtt.publish(1, 'devices/kitchen/set', '{"on":true}', { qos: 1 });
subscription.unsubscribe();
```

`message.retained` sagt, dass der Broker die Nachricht gespeichert hatte. Ein Abonnement bekommt die gespeicherten Nachrichten auch dann, wenn ein anderes denselben Filter schon hält.

`publish` schlägt nach begrenzter Zeit fehl, wenn der Server nicht erreichbar ist oder nicht bestätigt. Ohne Bestätigung kann die Nachricht trotzdem gesendet worden sein. `mayHaveBeenSent(error)` aus dem SDK unterscheidet beides. Gibt es `true` zurück, werten Sie den Fehler nicht als „nicht zugestellt“: Widerrufen Sie zum Beispiel keine Zugangsdaten, die das Gerät schon nutzen könnte.

```ts
import { mayHaveBeenSent } from '@attraccess/plugins-backend-sdk';

try {
  await context.mqtt.publish(serverId, topic, JSON.stringify(credential), { qos: 1 });
} catch (error) {
  if (!mayHaveBeenSent(error)) await revoke(credential);
  throw error;
}
```

`onConnection(serverId, listener)` ruft Ihren Listener auf, wenn die Verbindung ab jetzt zustande kommt oder abbricht, aber nicht mit ihrem aktuellen Zustand. Bis zum ersten Aufruf wissen Sie nicht, ob der Server verbunden ist; eine eintreffende Nachricht oder ein erfolgreiches `publish` zeigt es. Zurück kommt eine Funktion, die das Zuhören beendet; beim Stoppen Ihres Plugins beendet Attraccess es ebenfalls.

Ihr Handler bekommt eine Nachricht nach der anderen. Solange er arbeitet, warten je Abonnement bis zu 100 Nachrichten; weitere werden verworfen. Geben Sie langsame Arbeit an eine eigene Warteschlange ab.

Handler sind voneinander getrennt: Ein Fehler wird unter dem Namen des Plugins protokolliert und unterbricht die Zustellung an andere Plugins nicht. Wird das Modul des Plugins beendet, enden auch alle verbliebenen Abonnements.

#### Broker-Konten für Geräte

Richtet Ihr Plugin Geräte ein, die sich selbst mit dem Broker verbinden, lassen Sie das Broker-Plugin je Gerät ein Konto anlegen, statt ein Passwort zu teilen. `context.getMqttCredentialProvisioning()` bietet `availableProviders(mqttServerId)`, `provision(request)`, `rotate(request)` und `revoke(request)`. Eine Anfrage nennt den Server, eine `identity`, einen `username`, einen `vhost` und die Themen, auf denen das Gerät veröffentlichen und die es abonnieren darf. Das Passwort liefern nur `provision` und `rotate`. Gibt es kein passendes Broker-Plugin, enthält die Antwort eine Anleitung, der ein Mensch folgen kann.

Ein Broker-Plugin bietet diesen Dienst an, indem es `credentialProvisioningProvider` an seinem Backend-Modul exportiert. Das Beispiel dafür ist das RabbitMQ-Plugin.

### Flow-Knoten

> [!WARNING]
> Geräte werden **nicht** als Flow-Knoten angeboten. Registrieren Sie sie mit `context.devices` (braucht keine Berechtigung), dann arbeiten die Geräteknoten von Attraccess mit ihnen: siehe [Geräte aus Plugins](plugins/plugin-devices.md). Die hier beschriebenen Knoten sind für alles, was kein Gerät ist.

> [!NOTE]
> Der Frontend-Teil eines Plugins ergänzt für seine Geräte keinen Seitenleisten-Eintrag und keine Seite. Attraccess hat für jeden Anbieter eine Liste, eine Auswahl **Gerät hinzufügen** und eine Geräteseite; stecken Sie Ihre Teile dort mit `getDeviceUi()` ein, siehe [Geräte aus Plugins](plugins/plugin-devices.md#seiten-für-ihre-geräte). Einstellungen, die das Plugin als Ganzes betreffen, gehören in den `admin.settings`-[Slot](#slots-eingebettete-erweiterungspunkte).

Ein Backend-Plugin kann dem Flow-Editor Knoten hinzufügen, indem sein Modul `flowNodes` liefert (siehe `PluginFlowNodeDefinition` im SDK). Trigger-Knoten (`isInput: true`) starten Flows, wenn das Plugin `context.flows.trigger(...)` aufruft; dafür ist die Berechtigung `TRIGGER_FLOWS` nötig. Der Aufruf trifft die Trigger-Knoten des Plugins in Ressourcen-Flows **und** in aktivierten [globalen Flows](flows/global-flows.md), mit demselben `matches`-Callback.

#### Flow-Bereiche

Jeder Knoten legt mit `flowScopes` fest, wo er verwendet werden kann:

```ts
const myNode: PluginFlowNodeDefinition = {
  type: 'plugin.demo.send-on',
  label: 'Einschalten',
  flowScopes: ['resource', 'global'], // Standard: ['resource']
  // ...
};
```

- `flowScopes` ist `readonly ('resource' | 'global')[]` und hat den **Standardwert `['resource']`**. Ein Knoten erscheint erst in globalen Flows, wenn er sich dafür freigibt. Das Speichern eines globalen Flows mit einem Knoten ohne den Bereich `global` schlägt mit einem Validierungsfehler fehl, der den Knoten nennt.
- `supportedByAllResources` filtert nur Ressourcen-Flows.
- In einem globalen Flow gibt es keine feste Ressource. Ein Durchlauf hat nur dann eine auslösende Ressource, wenn ein Ressourcen-Ereignis ihn gestartet hat. Geben Sie einen Knoten daher nur frei, wenn er damit umgehen kann.

#### Der Kontext von `resolveConfigSchema`

`resolveConfigSchema(currentConfig, context)` erhält:

```ts
{
  flowScope: 'resource' | 'global';
  resourceId: number | null; // nur in Ressourcen-Flows gesetzt
  flowId: number | null; // der Flow, der den Knoten enthält, bei beiden Arten
  purpose?: 'editor' | 'preview';
}
```

Plugins, die sich nicht für globale Flows freigeben, sehen in `resourceId` nie `null`. Knoten, die sich freigeben, müssen beide Fälle behandeln. Eine Ressource kann mehrere Flows haben: Identifizieren Sie den Eigentümer, etwa eines Kanals, über `flowId`, und unterscheiden Sie die beiden Arten über `flowScope` (oder `resourceId`), nie danach, ob `flowId` gesetzt ist.

Dasselbe gilt für die Knoten, die `context.hostData.flows.findNodes` liefert: `flowId` und `flowName` sind bei jedem Knoten gesetzt, `resourceId` ist nur bei globalen Flows `null`, und `excludeFlowId` lässt einen Flow beliebiger Art aus.

#### Hinweise im Konfigurationsschema

`configSchema` (und `resolveConfigSchema`) ist ein JSON Schema. Der Editor zeigt jede Eigenschaft nach ihrem `type` an. Jedes Plugin kann diese optionalen Hinweise ergänzen, um ein passenderes Eingabefeld zu wählen. Ein Hinweis, der nicht zum Typ der Eigenschaft passt, wird ignoriert, und das Feld erscheint wie gewohnt.

| Hinweis                           | Typ der Eigenschaft                                           | Eingabe                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `controlKind: 'slider'`           | `number`, `integer`                                           | Schieberegler von `minimum` bis `maximum` (Standard 0–100), Schrittweite `multipleOf` (Standard 1), mit `unit`                               |
| `controlKind: 'position'`         | `number`, `integer`                                           | Schieberegler von 0 bis 100 %                                                                                                                |
| `controlKind: 'colorTemperature'` | `number`, `integer`                                           | Farbtemperatur-Regler in Kelvin (Standard 2000–6500 K)                                                                                       |
| `controlKind: 'color'`            | `string`                                                      | Farbwähler, speichert `#rrggbb`                                                                                                              |
| `controlKind: 'modeSelect'`       | `string`, `integer`, `number` mit `oneOf: [{ const, title }]` | Auswahl als Segmente, speichert den `const`-Wert                                                                                             |
| `controlKind: 'duration'`         | `number`, `integer`                                           | Zahl mit Einheit Sekunden, Minuten oder Stunden; gespeichert in Sekunden                                                                     |
| `controlKind: 'notice'`           | `string` mit `readOnly: true`                                 | Hinweisbox mit Titel und Beschreibung; speichert nichts und blockiert das Speichern nie. `noticeStatus: 'info' \| 'warning'` wählt die Farbe |

Geben Sie einem Pflicht-Schieberegler einen `default`: Ohne ihn wird nichts gespeichert, bis jemand den Regler bewegt.

Titel und Beschreibungen lassen sich übersetzen: `translations: { de: { title, description } }` an einer Eigenschaft und `translations: { de: { title } }` an einem `oneOf`-Eintrag. Der Editor nutzt die Sprache der Person und fällt auf `title` und `description` zurück.

#### Hilfetexte, erweiterte Einstellungen und Werte aus den Daten

Der Knotendialog zeigt jede Eigenschaft mit ihrem `title`, darunter ihre `description` als Hilfetext und dann das Eingabefeld. Schreiben Sie beides für Menschen, die weder JSON noch Vorlagen kennen. Die `description` des Knotens selbst sagt in ein, zwei einfachen Sätzen, was der Knoten tut; sie erscheint im Knotenkatalog und im Editor. Diese Schlüssel einer Eigenschaft ändern, wie ein Feld erscheint (im SDK als `PluginFlowNodeConfigProperty` typisiert):

| Schlüssel                     | Wirkung                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description`                 | Hilfetext unter der Beschriftung. `translations: { de: { description } }` liefert den deutschen Text                                                                                                                                                                                                                                    |
| `advanced: true`              | Verschiebt das Feld in den eingeklappten Bereich **Erweitert**. Für selten benötigte Einstellungen mit sinnvollem `default`; der Bereich öffnet sich von selbst, wenn ein solches Feld von seinem Standardwert abweicht                                                                                                                 |
| `allowsTemplate: true`        | Das Feld nimmt Vorlagen wie `{{resource.name}}` an und erhält **{ } Wert einfügen** sowie Drag & Drop aus der Eingabe des Knotens; ein Feld, das kein Text ist, erhält einen Schalter zwischen festem Wert und Vorlage. Attraccess setzt den Wert nicht für Sie ein: Rufen Sie in `execute` `context.compileTemplate(value, input)` auf |
| `overrideWithInput: '<Pfad>'` | Nennt das Feld im Kasten **Werte aus den eingehenden Daten**: Haben die Daten, die beim Knoten ankommen, unter diesem Punkt-Pfad einen Wert, wird er statt der Einstellung verwendet. Attraccess zeigt nur den Hinweis; `execute` muss den Wert selbst lesen                                                                            |

```ts
import type { PluginFlowExecutionNodeDefinition } from '@attraccess/plugins-backend-sdk';

export const showMessage: PluginFlowExecutionNodeDefinition = {
  type: 'plugin.demo.show-message',
  label: 'Show message',
  description: 'Shows a message on the display of the machine.',
  inputs: ['input'],
  outputs: ['output'],
  configSchema: {
    type: 'object',
    required: ['message'],
    properties: {
      message: {
        type: 'string',
        title: 'Message',
        description: 'Shown on the display while the machine is in use.',
        allowsTemplate: true,
        translations: { de: { title: 'Nachricht', description: 'Wird angezeigt, solange die Maschine läuft.' } },
      },
      seconds: {
        type: 'integer',
        title: 'Seconds',
        description: 'How long the message stays.',
        default: 10,
        advanced: true,
        overrideWithInput: 'display.seconds',
      },
    },
  },
  async execute(node, input, ctx) {
    const message = ctx.compileTemplate(String(node.data.message ?? ''), input);
    const fromInput = (input as { display?: { seconds?: unknown } }).display?.seconds;
    const seconds = typeof fromInput === 'number' ? fromInput : Number(node.data.seconds ?? 10);
    await display.show(message, seconds); // Ihr eigener Code
    return { payload: input };
  },
};
```

`helpText` in einem Plugin-Schema wird nicht angezeigt; verwenden Sie `description`.

`execute` eines Plugin-Knotens erhält `context.flowRunId`, das für alle Knoten eines Laufs gleich ist. Kombinieren Sie es mit der Knoten-ID zu einem Idempotenzschlüssel, damit ein Knoten, der etwas an ein Gerät sendet, es pro Lauf nie zweimal sendet.

### Ressourcen-Gesundheit

Eine Ressource ist ungesund, solange einer ihrer Gesundheitseinträge ungesund ist, und eine ungesunde Ressource sperrt die Nutzung für Personen ohne Wartungsrecht. Mit `REPORT_RESOURCE_HEALTH` kann ein Plugin über `context.resourceHealth` eigene Einträge führen:

```ts
await context.resourceHealth.report({
  resourceId,
  key: 'device-7-offline',
  status: 'unhealthy',
  reason: 'Gerät 7 ist nicht erreichbar',
});
await context.resourceHealth.clear(resourceId, 'device-7-offline');
const mine = await context.resourceHealth.list(); // nach einem Neustart abgleichen
```

- Der Host speichert den Eintrag als `plugin:<Plugin-Name>:<key>` mit der Quelle `plugin`. Ein Schlüssel hat 1 bis 64 Zeichen aus `a-z`, `0-9`, `.`, `_` und `-` und beginnt mit einem Buchstaben oder einer Ziffer. Ein ungültiger Schlüssel löst einen Fehler aus.
- Ein Statuswechsel benachrichtigt Wartende und Einweiser wie eine manuelle Änderung; ein Problem erst nach der [Karenzzeit der Zustandsbenachrichtigungen](resources/creating-resources.md#zustandsbenachrichtigungen) der Ressource. Wird der bestehende Status erneut gemeldet, wird niemand benachrichtigt. `clear` eines ungesunden Eintrags gilt als Erholung.
- Der Grund wird getrimmt, auf 500 Zeichen gekürzt und bei `healthy` verworfen.
- Ein Plugin sieht und ändert nur eigene Einträge. Manuelle Einträge, Flow-Einträge und Einträge anderer Plugins bleiben unberührt; ein manueller Eintrag „ungesund“ hält die Ressource also ungesund.
- Eine unbekannte Ressource wird übersprungen. Administratoren können einen Plugin-Eintrag von Hand entfernen; besteht der Zustand weiter, melden Sie ihn erneut.
- Beim Deinstallieren des Plugins werden seine Einträge entfernt, beim Deaktivieren bleiben sie.
- Nur Plugins schreiben Kennungen, die mit `plugin:` beginnen: eine Flow- oder Gerätemeldung für eine solche Kennung wird ignoriert und kann den Eintrag eines Plugins nicht übernehmen. Nach dem Deinstallieren werden die Meldungen des Plugins bis zum Neustart des Hosts ignoriert.
- Auf dem Kontext optional: ältere Hosts bieten `context.resourceHealth` nicht an; vor der Nutzung prüfen. Ein Host, der `REPORT_RESOURCE_HEALTH` nicht kennt, lehnt ein Manifest mit dieser Berechtigung ab; legen Sie `attraccessVersion.min` entsprechend fest.

### Audit-Einträge

Ein Plugin, das in seinem Backend-Modul `auditDomains` deklariert, schreibt Einträge über `context.audit`. Der Host
prüft jeden Eintrag gegen die Deklaration: Nur deklarierte Aktionen, Subjekttypen und begrenzte Detailfelder werden
angenommen.

```ts
await context.audit?.record({
  action: 'my-plugin.door_opened',
  operationId,
  principal, // der handelnde Benutzer oder PLUGIN_AUDIT_SYSTEM_PRINCIPAL
  outcome: 'succeeded',
  subject: { type: 'my-plugin.door', id: 42 },
  details: { origin: 'keypad' },
});
```

- **Wer eingetragen wird.** Tragen Sie einen Benutzer nur für eine Aktion ein, die dieser Benutzer ausgelöst hat. Was
  das Plugin selbst entscheidet, wird mit `PLUGIN_AUDIT_SYSTEM_PRINCIPAL` eingetragen. Ebenso eine Sicherheitstatsache,
  die das Plugin nur beobachtet hat, etwa ein Türschloss, das am Tastenfeld oder von einem anderen System bedient wurde:
  Tragen Sie sie als System ein, mit einem Detail, das die Herkunft nennt, nie als Attraccess-Benutzer, der nicht
  gehandelt hat.
- **Eigene Einträge lesen.** `context.audit.query(...)` liefert die eigenen Einträge des aufrufenden Plugins, neueste
  zuerst, höchstens 100 pro Seite (`PLUGIN_AUDIT_QUERY_MAX_LIMIT`). Filtern Sie nach `domain`, `action`,
  `actionPrefix`, `outcome`, `subject` (`{ type, id? }`), `from` und `to`; übergeben Sie den `nextCursor` einer Seite
  als `cursor` für die nächste. Ein Filter, der die Domäne, Aktion oder den Subjekttyp eines anderen Plugins oder des
  Kerns nennt, findet nichts. Einträge, die älter als die eingestellte Aufbewahrungsdauer sind, werden nie geliefert.
  Die Antwort ist `{ status: 'unavailable' }`, wenn das Audit-Log gerade nicht gelesen werden kann: Behandeln Sie das
  nie als "keine Einträge".
- **Optional im Kontext.** Ältere Hosts haben kein `query`; prüfen Sie es vor der Nutzung.

### SCADA-Feed-Daten

Attraccess veröffentlicht einen [Sparkplug-B-Feed](mqtt/sparkplug-b.md) für SCADA-Systeme. Mit `PUBLISH_SCADA_DATA` ergänzt `context.scada` eigene typisierte Daten Ihres Plugins, an Ressourcen und an eigenen Geräten.

```ts
const scada = context.scada;
if (!scada) return; // ein älterer Host
const target = { deviceKey: 'cc100-1' }; // oder { resourceId: 42 }

await scada.define({
  target,
  metrics: [
    {
      name: 'Online',
      type: 'Boolean',
      description: { en: 'The controller is reachable', de: 'Der Controller ist erreichbar' },
      personal: false,
    },
    {
      name: 'Holder',
      type: 'String',
      description: { en: 'Who booked the machine', de: 'Wer die Maschine gebucht hat' },
      personal: true,
    },
  ],
});
await scada.set(target, { Online: true });
const declared = await scada.list(); // nach einem Neustart abgleichen
await scada.remove(target);
```

- Ein **Ressourcen-Ziel** ergänzt die Metriken am Gerät `resource-<id>` als `Plugins/<pluginName>/<name>`. Ein **Geräteschlüssel** erzeugt ein eigenes Gerät `plugin-<pluginName>-<key>` mit den Metriken unter Ihren Namen. Geben Sie ihm eine Metrik `Info/Name`.
- Typen sind `Boolean`, `Int32`, `Int64`, `UInt64`, `Double`, `String` und `DateTime` (ein `Date` oder UTC-Millisekunden). `null` veröffentlicht eine Metrik ohne Wert. `Int64` und `UInt64` nehmen sichere Ganzzahlen; Zeichenketten haben höchstens 1024 Zeichen.
- Ein Name hat höchstens 128 Zeichen: Segmente aus Buchstaben, Ziffern, Leerzeichen, `_`, `.` und `-`, die jeweils mit Buchstabe oder Ziffer beginnen, getrennt durch `/`. Ein Geräteschlüssel hat 1 bis 64 Zeichen aus `A-Z`, `a-z`, `0-9`, `_`, `.` und `-` und beginnt mit Buchstabe oder Ziffer. Ein Ziel fasst bis zu 100 Metriken. Ein Plugin kann bis zu 1000 Ziele deklarieren: Für ein neues Ziel darüber hinaus wirft `define()`, bereits vorhandene Ziele lassen sich weiterhin neu deklarieren. Entfernen Sie nicht mehr benötigte Ziele mit `remove()`.
- Metriken des Kerns oder anderer Plugins können Sie nicht schreiben. An Ressourcen werden Namen abgelehnt, die wie ein Namensraum des Kerns beginnen (`State/`, `Session/`, `Release/`, `Meter/`, `Info/` und die weiteren) oder mit `Plugins/`. Am eigenen Gerät werden `Plugins/`, `Node Control/` und `bdSeq` abgelehnt.
- `define` ersetzt die Metriken des Ziels und behält die Werte von Metriken, deren Name, Typ und `personal` gleich bleiben. Wird eine veröffentlichte Metrik hinzugefügt, entfernt oder bekommt einen anderen Typ, erhält das Gerät eine neue Birth-Nachricht. `set` ändert nur die übergebenen Werte; eine Änderung wird als Gerätedaten veröffentlicht. Eine nicht deklarierte Metrik, ein falscher Werttyp, ein ungültiger Name oder Schlüssel wirft einen Fehler. Eine nicht vorhandene Ressource wird übersprungen.
- `description` braucht je einen nicht leeren englischen und deutschen Text mit höchstens 500 Zeichen.
- `personal: true` kennzeichnet einen Wert, der eine Person nennt oder beschreibt. Sie schreiben ihn je Feed, siehe [personenbezogene Werte](#personenbezogene-werte-im-scada-feed). Kennzeichnen Sie jeden Wert, der jemanden identifizieren könnte. Hat Ihr Plugin auch nur eine personenbezogene Metrik, sind seine Daten in jedem Feed aus, bis ein Betreiber sie in den Datenkategorien einschaltet.
- Der Host speichert Definitionen und Werte: Birth und Rebirth fragen Ihr Plugin nie erneut, und sie überstehen Neustarts. Jede API-Instanz nutzt dieselben Werte. Die Aufrufe gelingen unabhängig davon, ob ein Feed aktiviert oder lizenziert ist.
- Betreiber können die Daten Ihres Plugins je Feed abschalten. Ein deaktiviertes Plugin oder eine Version ohne `PUBLISH_SCADA_DATA` verschwindet aus dem Feed; beim Deinstallieren werden seine Daten gelöscht. Wird eine Ressource gelöscht, wird auch gelöscht, was Plugins an ihr deklariert haben; mit einem MQTT-Server wird gelöscht, was Plugins für seinen Feed geschrieben haben.
- Ihre Metrik-Namen und -Typen sind Ihr Vertrag mit den SCADA-Projekten, die darauf aufbauen. Benennen oder typisieren Sie sie nicht leichtfertig um.
- Optional im Kontext: ältere Hosts bieten `context.scada` nicht; prüfen Sie es vor der Nutzung. Ein Host, der `PUBLISH_SCADA_DATA` nicht kennt, lehnt ein Manifest damit ab, setzen Sie also `attraccessVersion.min` passend.

#### Personenbezogene Werte im SCADA-Feed

Je MQTT-Server gibt es einen Feed, und jeder hat seine eigene Einstellung _Personenbezogene Daten_: _Aus_, _Pseudonym_ oder _Name_. Ein personenbezogener Wert hat deshalb nicht die eine richtige Form. Sie schreiben ihn einmal je Feed, so wie dessen `feed.personalData` ihn verlangt. Mit `setPersonal(feed, …)` schreiben Sie dabei:

- `off`: nichts. Der Feed lässt Ihre personenbezogenen Metriken weg, und ein Schreiben für ihn bewirkt nichts.
- `pseudonym`: keinen Namen und nichts anderes, das eine Person identifiziert. Bezeichnen Sie Benutzer nur mit `pseudonym(feed, userId)`, etwa in einem Text.
- `name`: den Wert mit Namen.

```ts
import type { PluginScadaFeed } from '@attraccess/plugins-backend-sdk';

// Das define() oben deklariert auch Holder (String, personal: true).
// holderName und holderUserId sind eigene Daten Ihres Plugins.
const publish = async (feeds: PluginScadaFeed[]) => {
  for (const feed of feeds) {
    if (feed.personalData === 'off') continue;
    const who = feed.personalData === 'name' ? holderName : await scada.pseudonym(feed, holderUserId);
    if (who === null) continue; // der Feed hat sich inzwischen geändert; Sie werden erneut aufgerufen
    await scada.setPersonal(feed, target, { Holder: `Gebucht von ${who}` });
  }
};
const stopWatching = scada.watchFeeds(publish); // in onApplicationBootstrap
```

- `watchFeeds(listener)` ruft Ihren Listener kurz nach der Anmeldung mit den aktivierten Feeds auf und erneut, sobald einer ein- oder ausgeschaltet wird, sich seine Einstellung ändert oder seine Pseudonyme neu erzeugt werden. `feeds()` liefert dieselbe Liste einmalig. Der Listener läuft auf jeder API-Instanz. Wirft er einen Fehler, wird dieser protokolliert und der Listener bei der nächsten Prüfung, innerhalb etwa einer Minute, erneut aufgerufen.
- Ändern sich Ihre eigenen Daten (eine andere Person bucht die Maschine), rufen Sie dieselbe Funktion erneut auf: `await publish(await scada.feeds())`. Rufen Sie `stopWatching()` auf, wenn Ihr Modul beendet wird.
- `pseudonym(feed, userId)` liefert den Code, den der Feed auch in den Benutzer-Metriken von Attraccess selbst verwendet. So erkennt ein SCADA-System, dass beide dieselbe Person meinen. Jeder Feed hat eigene Codes: Verwenden Sie einen Code oder pseudonymen Text eines Feeds nie für einen anderen. Ist der Feed nicht auf `pseudonym` gestellt oder hat er sich geändert, seit Sie ihn erhalten haben, kommt `null` zurück.
- Ein Feed veröffentlicht nur, was Sie unter seiner aktuellen Einstellung für ihn geschrieben haben. Seine `version` ändert sich, wenn sich seine Einstellung ändert, auch zurück zu einer früheren, wenn er aus- und wieder eingeschaltet wird und wenn seine Pseudonyme neu erzeugt werden. Jedes Mal löscht der Host die personenbezogenen Werte, die Plugins für diesen Feed geschrieben haben, so wie beim Löschen des MQTT-Servers. Ihre personenbezogenen Metriken haben dann, wie bei einem neuen Feed, keinen Wert, bis Sie sie erneut schreiben, sobald `watchFeeds` die neue Version meldet. `setPersonal` mit einem veralteten `feed` bewirkt nichts: Ein verspätetes Schreiben kann keinen Namen in einen Feed bringen, der auf Pseudonyme umgestellt wurde.
- `set()` wirft bei einer personenbezogenen Metrik, `setPersonal()` bei jeder anderen. Um einen personenbezogenen Wert zu leeren, schreiben Sie `null` mit `setPersonal()`.
- `setPersonal()` prüft zuerst den Aufruf: Ein nicht deklariertes Ziel (eine nicht vorhandene Ressource wird übersprungen), eine nicht deklarierte oder nicht personenbezogene Metrik oder ein Wert des falschen Typs wirft einen Fehler, egal für welchen Feed. Ein gültiges Schreiben für einen Feed, der aus, nicht lizenziert oder deaktiviert ist oder sich geändert hat, seit Sie ihn erhalten haben, bewirkt nichts.
- Ohne das Lizenzmodul `scada` liefert `feeds()` eine leere Liste, `watchFeeds` meldet keine Feeds, `pseudonym()` liefert `null` und `setPersonal()` bewirkt nichts. Nach dem Deinstallieren Ihres Plugins erhält sein noch laufender Code keine Feeds und keine Pseudonyme.
- Mit `PUBLISH_SCADA_DATA` kann ein Plugin in einem Feed mit _Pseudonym_ das Pseudonym jedes Benutzers abfragen und so erkennen, wer hinter einem Code steht. Betreiber sollten diese Berechtigung nur Plugins erteilen, denen sie vertrauen; nutzen Sie sie für nichts anderes als das Schreiben Ihrer eigenen Werte.
- Attraccess **kann nicht prüfen**, was Sie schreiben. Ob ein Feed mit _Pseudonym_ frei von Namen bleibt, hängt von Ihrem Plugin ab.

### Backend-Plugins verpacken

Ein Backend-Plugin läuft **innerhalb** des Attraccess-Serverprozesses und teilt sich die NestJS-Laufzeit und den Event-Bus des Hosts. Damit das funktioniert, muss Ihr Build _dieselben_ Kopien dieser Pakete verwenden, die der Host bereits geladen hat -- er darf keine eigenen mitbündeln. Attraccess lehnt ein Backend ab, das einen Datenbanktreiber oder ein ORM wie TypeORM, mehr als 2000 Skriptdateien oder mehr als 128 MB enthält.

Teilen Sie Ihre Abhängigkeiten in zwei Gruppen auf:

| Abhängigkeit                                                                                                                                              | Deklaration                                                       | Grund                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@nestjs/common`, `@nestjs/core`, `@nestjs/event-emitter`, `eventemitter2`, `reflect-metadata`, `@nestjs/swagger`, `class-validator`, `class-transformer` | `peerDependencies`, beim Build **externalisiert** (nie gebündelt) | Sie tragen die Dependency-Injection-Identitäten und den gemeinsamen Event-Bus. Eine gebündelte Kopie gilt als _anderer_ Typ und verbindet sich stillschweigend nicht. |
| `@attraccess/plugins-backend-sdk`                                                                                                                         | beim Build **externalisiert**                                     | Der Host reicht seine eigene Instanz an den Plugin-Loader weiter. Fügen Sie weder `typeorm` noch einen Datenbanktreiber hinzu: Plugins haben keinen Datenbankzugriff. |
| Ihr eigener Code                                                                                                                                          | Normal bündeln                                                    | -                                                                                                                                                                     |

Liefern Sie einen **CommonJS**-Einstiegspunkt (`index.js`) aus, kein ES-Modul (`index.mjs`).

Ein minimaler [esbuild](https://esbuild.github.io/)-Build, der die Regel befolgt:

```bash
esbuild backend/plugin.ts \
  --bundle --platform=node --format=cjs --outfile=dist/index.js \
  --external:@nestjs/common --external:@nestjs/core \
  --external:@nestjs/event-emitter --external:eventemitter2 \
  --external:reflect-metadata \
  --external:@nestjs/swagger --external:class-validator --external:class-transformer \
  --external:@attraccess/plugins-backend-sdk
```

Nutzen Sie WebSockets, halten Sie auch die optionalen Pakete `bufferutil` und `utf-8-validate` extern.

> [!WARNING]
> Wenn Sie eines der externalisierten Pakete mitbündeln, lädt Ihr Plugin möglicherweise fehlerfrei, empfängt aber stillschweigend keine Events, oder kann keine Host-Dienste auflösen. Halten Sie die obige Abhängigkeitsliste im Zweifel extern.

## Reader-UI und Start-Hooks

Plugins können kleine Widgets auf Attractap-Readern anzeigen und vor dem Start einer Sitzung eine Bestätigung
einfügen.

```mermaid
flowchart LR
  accTitle: Vom Plugin auf den Bildschirm des Readers
  P[Plugin<br>beschreibt den Inhalt] --> H[Attraccess<br>prüft und bereinigt ihn] --> R[Reader<br>zeichnet ihn]
  R -->|Tipp| H
  H -->|onAction| P
```

Ein Plugin beschreibt nur **Daten** (einen Knotenbaum nach „Reader UI Schema v1“). Auf dem Reader läuft
kein Plugin-Code; der Host prüft, bereinigt und rendert alles. Admins stellen das unter **Attractap-Anzeige** ein,
siehe [Reader-Anzeige](attractap/reader-ui.md).

| Was                            | Deklaration                                                               | Berechtigung   |
| ------------------------------ | ------------------------------------------------------------------------- | -------------- |
| Slot-Widgets                   | `readerUi` (Provider oder `(context) => provider`)                        | `READER_UI`    |
| Schaltflächen und Bildschirme  | `onAction` am `readerUi`-Provider                                         | `READER_UI`    |
| Pre-Start-Hook                 | `preStartHook`                                                            | `ACCESS_HOOKS` |
| Beratende Frage nach dem Stopp | `sessionEndHook`                                                          | `ACCESS_HOOKS` |
| Start-blockiert-Zustand        | `startBlockedQuery` und `context.startBlocked.invalidate({ resourceId })` | `ACCESS_HOOKS` |
| Start-Kapazität                | `startCapacityHook`                                                       | `ACCESS_HOOKS` |
| Neu rendern                    | `context.readerUi.invalidate({ resourceId?, readerId? })`                 | `READER_UI`    |

Ein Plugin, das `readerUi` oder einen Hook ohne die passende Berechtigung deklariert, **wird nicht geladen** und
unter Quarantäne gestellt. Das Plugin [Reservierungen](plugins/reservations/overview.md) nutzt beide Hooks: Sein Pre-Start-Hook blockiert oder bestätigt Starts rund um Buchungen, sein Session-End-Hook fragt die buchende Person, ob sie den Rest einer Buchung behalten oder freigeben möchte. Ein lauffähiges Beispiel liegt in `examples/plugin-reader-ui`.

### Slots

| Slot-ID                    | Ort                                                                                                                                                      | Knotenbudget                                                                                                                                                                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resourceList.row.status`  | Statuszeile einer Ressourcenzeile und des Sperrbildschirms                                                                                               | 1 `text` oder `badge`, höchstens 24 Zeichen. Nur sichtbar, wenn kein Kernstatus (in Benutzung, Wartung, nicht verfügbar, Einweisung erforderlich) gilt. Der Sperrbildschirm erscheint, solange niemand angemeldet ist; dort erscheint daher nur, was Sie ohne Kartensitzung beigetragen haben. |
| `resource.details.header`  | unter der Karte der Ressourcenseite                                                                                                                      | 6 Knoten                                                                                                                                                                                                                                                                                       |
| `resource.details.body`    | unter `resource.details.header`                                                                                                                          | 8 Knoten                                                                                                                                                                                                                                                                                       |
| `resource.details.session` | unter `resource.details.body`, nur solange eine Nutzung aktiv ist (`ctx.sessionActive`); nur Kartensitzung                                               | 6 Knoten                                                                                                                                                                                                                                                                                       |
| `resource.details.actions` | zwischen den Kacheln der Ressourcenseite; nur Kartensitzung und nur Reader mit `supportsReaderScreens(ctx.capabilities)`                                 | 8 Knoten, als einziger Slot mit `button` (siehe [Plugin-Bildschirme und Schaltflächen](#plugin-bildschirme-und-schaltflächen))                                                                                                                                                                 |
| `resource.details.status`  | setzt die Statuszeile fort, solange die Ressource frei ist („Verfügbar · frei bis 14:00“); nur Reader mit `supportsReaderDetailsTexts(ctx.capabilities)` | 1 `text` oder `badge`, höchstens 24 Zeichen                                                                                                                                                                                                                                                    |
| `resource.details.card`    | auf der Karte der Ressourcenseite, beim Preis oder bei der laufenden Sitzung; nur Reader mit `supportsReaderDetailsTexts(ctx.capabilities)`              | 1 `text`                                                                                                                                                                                                                                                                                       |

`ctx.sessionActive` (optionaler Boolean) sagt Ihnen, ob die Ressource eine aktive Nutzung hat, die auf diesem Reader
sichtbar ist. Der Reader zeigt `resource.details.session` nur, solange das `true` ist. Legen Sie einen Sachverhalt
daher in diesem Slot ab, wenn es `true` ist, und sonst in `resource.details.body`, nie in beiden: Eine Buchung oder
ein freies Zeitfenster soll pro Bildschirm in einem Block stehen. Der Host ruft Ihren Provider erneut auf, wenn eine
Nutzung beginnt, endet oder übernommen wird; das Update-Limit von einmal pro 2 s je Reader und Slot gilt weiterhin.
Sendet ein Host das Feld nicht, bleibt es ungesetzt; behandeln Sie das als `false`.

Ab Reader-Firmware 2.28.0 hat die Ressourcenseite [vier feste Plätze](attractap/using-the-reader.md#die-seite-einer-ressource):
Name und Status, die Karte, die Kacheln und eine Hauptaktion, die immer unten bleibt. Die Slots funktionieren dort ohne
Änderung:

- Jede `button`-Schaltfläche in `resource.details.actions` wird zu einer Kachel in der Größe der eigenen Kacheln des
  Readers. `text` ist ihre erste Zeile, `caption` die kurze zweite. Alles andere in diesem Slot steht bei seinen Kacheln.
- `resource.details.header`, `.body` und `.session` nehmen die ganze Breite zwischen Karte und Kacheln ein und scrollen
  mit. Halten Sie sie kurz: Sie schieben die Kacheln nach unten.
- `resource.details.status` und `resource.details.card` setzen eine kurze Angabe dorthin, wo man zuerst hinsieht.
  Verwenden Sie sie, wenn `supportsReaderDetailsTexts(ctx.capabilities)` `true` ist, und lassen Sie dieselbe Angabe dann
  in den anderen Slots weg. Ein Reader mit älterer Firmware meldet `false`. Die Funktion gibt es seit
  Attraccess 2.1.0; geben Sie diese Version als Minimum an. Ein Plugin, das auch auf älteren Servern läuft, prüft selbst
  `(ctx.capabilities?.details?.version ?? 0) >= 1`.
- Ein `badge` mit dem Ton `warning` oder `danger` in `resource.details.status` ersetzt „Verfügbar“ und steht in seiner
  Farbe. Nutzen Sie ihn, wenn die Ressource nicht in Benutzung, aber auch nicht frei ist, zum Beispiel „reserviert bis
  16:00“. Bei einer Tür steht er hinter „Tür“.
- Muss die Statuszeile etwas anderes sagen, zum Beispiel „Einweisung nötig“, zeigt die erste Kachel Ihres Plugins ohne
  `caption` den Text von `resource.details.status` als zweite Zeile.
- Die Kacheln des Plugins Reservierungen stehen zuerst, danach die der anderen Plugins nach Plugin-Name.

```ts
const tree = (text: string) => ({ t: 'text' as const, text });

return supportsReaderDetailsTexts(ctx.capabilities)
  ? [
      { slotId: 'resource.details.status', key: 'free', tree: tree('frei bis 14:00') },
      { slotId: 'resource.details.card', key: 'next', tree: tree('Dann reserviert bis 15:00') },
    ]
  : [{ slotId: 'resource.details.body', key: 'free', tree: tree('Frei bis 14:00, dann reserviert bis 15:00') }];
```

Komponenten: `col`, `row`, `text`, `badge`, `icon` (`ok`, `warning`, `bell`, `lock`, `clock`), `progress`,
`countdown`, `spacer`. Nur `resource.details.actions` darf `button` enthalten. Töne: `primary`, `success`, `warning`, `danger`;
`danger` darf nicht mit dem Symbol `lock` kombiniert werden.

```ts
const readerUi: ReaderUiProvider = {
  getSlotContributions(ctx) {
    return [
      {
        slotId: 'resource.details.header',
        key: 'free-until',
        tree: {
          t: 'row',
          c: [
            { t: 'icon', name: 'clock' },
            { t: 'text', text: 'Frei bis 14:00' },
          ],
        },
        expiresAt: new Date('2026-11-01T14:00:00Z'), // dann ruft der Host den Provider erneut auf
        fallback: { text: 'Frei bis 14:00' },
      },
    ];
  },
};
```

### Plugin-Bildschirme und Schaltflächen

Auf Touch-Readern mit aktueller Firmware kann ein Plugin Schaltflächen auf der Ressourcenseite anbieten und eigene
ganze Bildschirme öffnen, zum Beispiel um eine Zeit zu wählen. Der Server bestimmt, was ein Bildschirm zeigt; der
Reader zeichnet ihn und meldet Tipps. Das gibt es seit Attraccess 2.1.0; geben Sie diese Version als Minimum an
(`attraccess.host` und `attraccessVersion.min`). Ältere Reader und Reader ohne Display melden die Fähigkeit nicht:
Prüfen Sie `supportsReaderScreens(ctx.capabilities)` und bieten Sie die Schaltfläche nur dort an.

```ts
import { READER_UI_BACK_ACTION, supportsReaderScreens, type ReaderUiProvider } from '@attraccess/plugins-backend-sdk';

const readerUi: ReaderUiProvider = {
  getSlotContributions(ctx) {
    if (ctx.userId === undefined || !supportsReaderScreens(ctx.capabilities)) return [];
    return [
      {
        slotId: 'resource.details.actions',
        key: 'material',
        tree: { t: 'button', id: 'material', text: 'Material entnehmen', variant: 'auto' },
        fallback: { text: 'Material entnehmen' },
      },
    ];
  },
  async onAction(ctx) {
    if (ctx.actionId === READER_UI_BACK_ACTION) return { close: true };
    if (ctx.actionId === 'take') {
      // Rechte und Zugehörigkeit hier prüfen: Der Bildschirm kann älter sein als Ihre Daten.
      await takeMaterial(ctx.userId, ctx.resourceId, ctx.value);
      return { close: true, notice: { text: 'Auf Ihr Konto gebucht.', tone: 'success' } };
    }
    return {
      screen: {
        key: 'amount',
        title: 'Material entnehmen',
        body: {
          t: 'row',
          c: [
            { t: 'button', id: 'take', value: 1, text: '1 Platte', variant: 'secondary' },
            { t: 'button', id: 'take', value: 5, text: '5 Platten', variant: 'secondary' },
          ],
        },
      },
    };
  },
};
```

Jeder Tipp ruft `onAction` mit der angemeldeten `userId`, der `resourceId`, der `actionId` der Schaltfläche und ihrem
`value` auf. Antworten Sie mit `{ screen }`, um Ihren Bildschirm zu zeigen oder zu ersetzen, oder mit
`{ close: true, notice? }`, um zur Ressourcenseite zurückzukehren. Der Host zeichnet die Kopfzeile mit **Zurück**,
Ihrem Titel und der restlichen Anmeldezeit.

- **Zurück** schließt den Bildschirm. Mit `back: 'action'` ruft es stattdessen `onAction` mit `READER_UI_BACK_ACTION`
  auf, sodass Sie Ihren vorherigen Bildschirm zeigen können.
- **Zustand:** `screen.state` ist einfaches JSON, das der Host aufbewahrt und beim nächsten Tipp als `ctx.screen.state`
  zurückgibt. Es geht nie an den Reader und ist weg, sobald der Bildschirm schließt.
- **Komponenten** für Bildschirme, zusätzlich zu denen für Slots: `button`, `calendar` (ein Monat; ein Tipp sendet den
  Tag als `value`) und `timeline` (ein Tag als Balken; ein Tipp sendet die Minute ab seinem Beginn). Mit `drag` (`move`
  oder `end`) kann ein Finger ab Firmware 2.30.0 auch am Balken entlang gleiten: Der Reader verschiebt `selected` unter
  dem Finger (`move` behält die Länge mit der Mitte unter dem Finger, innerhalb des Balkens; `end` behält den Beginn; ohne
  `selected` folgt nur eine Linie dem Finger) und sendet beim Loslassen
  einen Tipp mit der Minute unter dem Finger als `value` (`0` bis `spanMinutes`). Ältere Firmware ignoriert `drag`.
  Texte haben zusätzlich die Stile `large` und `display`, eine Ausrichtung und einen Ton. `actions` ist eine Zeile mit
  bis zu zwei Schaltflächen am unteren Rand.
- **Varianten von Schaltflächen:** `primary`, `secondary`, `danger` und auf der Ressourcenseite `auto`: hervorgehoben,
  solange die Seite selbst keine Start- oder Stopp-Schaltfläche hat. Ab Firmware 2.28.0 sind `auto` und `primary` dort
  normale Kacheln, damit sie nie wie die Hauptaktion aussehen; `danger` bleibt rot. Eine Kachel zeigt kein Chevron und
  ein Symbol nur, wenn die Schaltfläche keinen Text hat. Schaltflächen können außerdem eine `caption`, ein
  `icon` (`previous`, `next`, `calendar`) und ein `chevron` haben und `selected`, `current` oder `disabled` sein.

**Was der Host prüft**, bevor er Sie aufruft: Die Karte ist noch angemeldet, die Ressource gehört zum Reader, Ihr Plugin
darf dort Widgets zeigen, genau diese Schaltfläche (ID und Wert) ist auf dem aktuellen Bildschirm und aktiv, und der
Tipp wurde noch nicht verarbeitet. Pro Reader läuft höchstens ein Aufruf. **Was Sie bei jedem Aufruf prüfen müssen:**
die Berechtigungen der Person, ob Ihre Datensätze ihr gehören, und ob sich die Daten seit dem Zeichnen des Bildschirms
geändert haben.

Braucht `onAction` länger als 4 s, wirft es einen Fehler oder liefert es einen ungültigen Bildschirm, zeigt der Reader
einen Hinweis und schließt den Bildschirm. Eine abgelaufene Aktion kann in Ihrem Plugin trotzdem noch fertig werden;
machen Sie wiederholte Aktionen daher unschädlich. Der Bildschirm schließt auch, wenn sich die Person abmeldet oder das
Plugin für die Ressource oder den Reader abgeschaltet wird.

#### Gezeichnete Bildschirme mit Reitern

Touch-Reader können Bildschirme zeigen, die Sie selbst zeichnen, mit bis zu vier Reitern am unteren Rand. Das gibt es seit
Attraccess 2.1.0 mit der Reader-Firmware 2.33.0; geben Sie Attraccess 2.1.0 als Minimum an. Ob ein Reader solche Bildschirme
annimmt, sagt `supportsReaderTabs(ctx.capabilities)`; sonst lehnt der Host `tabs` und `canvas` ab.

```ts
return {
  screen: {
    key: 'filament',
    title: 'Drucker',
    status: { text: 'Bereit', tone: 'success' },
    headerButton: { id: 'light', symbol: 'light', selected: true },
    tabs: [
      { id: 'print', text: 'Drucken', symbol: 'print' },
      { id: 'filament', text: 'Filament', symbol: 'filament', selected: true },
    ],
    body: {
      t: 'canvas',
      shapes: [
        { line: [60, 120, 60, 200, 228, 200], color: '#1f79c1', width: 4 },
        { box: [20, 20, 80, 90], symbol: 'spool', color: '#1f79c1', level: 64, id: 'edit', value: 0 },
        { box: [20, 120, 80, 44], fill: 'surface-secondary', text: 'Laden', id: 'load', value: 0 },
      ],
    },
  },
};
```

- **Die Zeichenfläche** (`canvas`) ist der ganze `body`: 456 x 346 Pixel, auf denen Sie Kästen, Linien und Ringteile
  platzieren. Spätere Formen liegen über früheren, und jede Form muss ganz darin liegen. Farben sind Namen aus dem
  Farbschema des Readers oder `#rrggbb`. Ein Kasten oder Ringteil mit einer `id` ist eine Schaltfläche; machen Sie sie
  mindestens 44 Pixel breit und hoch.
- **Reiter** (`tabs`), `status` neben dem Titel und `headerButton` rahmen den Bildschirm ein. Ein Tipp auf einen Reiter
  ruft `onAction` mit seiner `id` auf; antworten Sie mit seinem Bildschirm. Ein Reiter mit `attention` hat einen Punkt.
- **`refreshScreen(ctx)`** Ihres Providers liefert den offenen Bildschirm, wie er jetzt aussieht, oder `null`, damit er
  bleibt. Der Host fragt alle 1,5 s und sendet ihn nur, wenn sich etwas geändert hat. Halten Sie die Funktion schnell und
  ohne Änderungen, und prüfen Sie die Rechte wie in `onAction`. Sie verlängert die Anmeldung nicht, und der Reader wartet
  mit dem neuen Bild, solange ein Finger aufliegt.

| Grenze für Bildschirme                   | Wert                                                       |
| ---------------------------------------- | ---------------------------------------------------------- |
| Knoten (Inhalt und `actions`) / UI-Daten | 32 / 3072 Bytes UTF-8                                      |
| Titel / Text / Text einer Schaltfläche   | 40 / 160 / 48 Zeichen                                      |
| Breiteste Schaltfläche (`w`)             | 440 px                                                     |
| Wochentag im Kalender                    | 3 Zeichen                                                  |
| Zeitleiste                               | 1500 Minuten, 288 Abschnitte, 7 Marken, 5 Legendeneinträge |
| `state`                                  | 4096 Bytes als JSON                                        |
| Tipps                                    | 40 pro 10 s und Reader; weitere werden ignoriert           |
| Zeichenfläche                            | 72 Formen, 2 bis 4 Punkte pro Linie                        |
| Reiter / Text eines Reiters / `status`   | 4 / 12 / 20 Zeichen                                        |
| UI-Daten mit Reitern                     | 3584 Bytes UTF-8                                           |

### Zeitzone auf Readern

Reader zeigen eine Uhr: die Zeitzone des Servers (`TZ`; ohne Angabe die Systemzeitzone, im Docker-Image UTC). Ein Plugin kann keine andere
wählen; schreiben Sie die Zeiten auf Ihren Reader-Bildschirmen (zum Beispiel „Frei bis 14:00“) daher in der Zone des
Servers. Schreiben Sie nicht die aktuelle Uhrzeit in Ihre Texte: Die Fußleiste des Readers zeigt sie auf jedem
Bildschirm außer Sperrbildschirm, Liste ohne Anmeldung und Sitzungszusammenfassung (diese hat keine Fußleiste, solange
keine Plugin-Frage darüber offen ist), so lässt sich „Check-in bis 14:15“ auf jetzt beziehen.

### Grenzen

| Grenze                       | Wert                                                                      |
| ---------------------------- | ------------------------------------------------------------------------- |
| UI-Nutzlast                  | 3072 Byte UTF-8 nach der Bereinigung; der Frame höchstens 4096 Byte       |
| Knoten / Tiefe               | 32 pro Baum / 5                                                           |
| Aktive Knoten pro Ressource  | 64 (bei Firmware ohne Plugin-Bildschirme pro Reader)                      |
| Text                         | 80 Zeichen (2 Zeilen, mit „...“ gekürzt)                                  |
| Button-/Auswahl-Beschriftung | 31 Byte                                                                   |
| Auswahlmöglichkeiten         | höchstens 4                                                               |
| IDs (`key`, Button, Auswahl) | `[a-z0-9_-]{1,24}`                                                        |
| Beiträge                     | höchstens 8 pro Ressource; Updates höchstens alle 2 s pro Reader und Slot |

Ungültige Beiträge lehnt der Host ab und protokolliert sie mit dem Plugin-Namen; sie erreichen den Reader nie. Der
Reader-Editor zeigt sie als **Übersprungen** mit „ungültiger Inhalt“. Texte, die einem Kernstatus entsprechen
(„Wartung“, „Zugriff gewährt“, ...), werden abgelehnt, damit Plugins keine Host-Meldungen nachahmen.

### Nur Latin-1

Die Reader-Schriften decken Latin-1 ab. Der Host transliteriert **vor** dem Zählen der Bytes (`ł` wird `l`,
typografische Anführungszeichen werden `'` und `"`, Striche U+2010-2015 werden `-`, `…` wird `...`, schmale
Leerzeichen werden ein Leerzeichen, alles andere wird `?`). Ausgaben von `Intl.DateTimeFormat` sind abgedeckt.
Prüfen Sie Ihre Texte vorab mit denselben Regeln, damit sie auch nach der Transliteration in die Grenzen passen.

### Zeilenumbrüche

Der Reader bricht Text an Leerzeichen und Satzzeichen wie `,`, `-`, `.` und `_` um, aber nie nach `:` oder `)`. Eine
Uhrzeit („14:25“) wird also nie getrennt, und eine schließende Klammer beginnt keine Zeile. Ein Bindestrich ist eine
Umbruchstelle: Ein langer Name mit Bindestrich bricht dort statt mitten im Wort um, ebenso ein Zeitraum
(„13:55-“ / „14:25“), der nicht in seine Zeile passt. Ein Wort, das länger als die Zeile ist, wird weiterhin
getrennt. Der Reader gleicht Zeilen nicht aus, und ein Zeilenumbruch im Text wird durch ein Leerzeichen ersetzt.

Schreiben Sie jede Teilaussage als eigenen `text`-Knoten in einer `col`, zum Beispiel „Frei bis 13:55,“ und „dann
reserviert von bea bis 14:25“, damit keine einzelne Uhrzeit oder Notiz allein in einer Zeile steht. Etwa 42 Zeichen
passen in eine Zeile des Detailbereichs (18 px) und eines kleinen Texts (14 px) neben einem Countdown. Teilen Sie
eine längere Teilaussage selbst, zum Beispiel zwischen einem Namen und seinen Zeiten: „Reserviert von Wolfgang
Mohrman“ über „13:55-14:25“.

### Datenschutz und Sprache

Öffentliche Slots (Reader ohne angemeldete Person) zeigen keine Namen anderer Personen. Alles, was ein Provider
während einer Kartensitzung liefert, ist benutzerbezogen, in jedem Slot, ebenso Schritte: Der Host entfernt es, wenn
die Kartensitzung endet. In welchen Slot eine Angabe gehört, richtet sich nach `ctx.sessionActive`, nicht nach dem
Datenschutz. Bevorzugen Sie „Reserviert“ statt Namen, sonst Vorname und Initial.

Jeder Kontext enthält `ctx.language` (`'en'` oder `'de'`). Für Slot-Provider ist das die Reader-Sprache oder,
solange eine Kartensitzung läuft, die Sprache der Kartenperson. In `PreStartContext` und `SessionEndContext` ist es
an Readern die Sprache der Kartenperson, im Web und über die API die Sprache der angemeldeten Person. Host-Texte wie
„Vorübergehend nicht startbar“ übersetzt der Host selbst.

### Pre-Start-Hook

```ts
const preStartHook: PreStartHook = async (ctx) => {
  if (ctx.confirmedStepKeys.includes('tidy-up')) return { decision: 'allow' };
  const de = ctx.language === 'de';
  return {
    decision: 'confirm',
    confirmation: {
      stepKey: 'tidy-up',
      title: de ? 'Vor dem Start' : 'Before you start',
      body: de ? 'Ist die Maschine sauber?' : 'Is the machine clean?',
    },
  };
};
```

```mermaid
sequenceDiagram
  accTitle: Ein Start mit einer Frage von einem Plugin
  participant U as Benutzer
  participant A as Attraccess
  participant P as Plugin
  U->>A: Start
  A->>P: preStartHook
  P-->>A: confirm: „Ist die Maschine sauber?“
  A-->>U: zeigt die Frage
  U->>A: Ja
  A->>P: preStartHook, tidy-up bestätigt
  P-->>A: allow
  A-->>U: Die Maschine startet
```

Ein Vertrag gilt für Reader, Web-UI, API-Clients und die Supervision-Freigabe. Ein Hook liefert `allow`, `confirm` oder
`block`.

- `allow` startet normal. `block` lehnt mit `{ code, title, body }` ab; der Text wird wörtlich angezeigt (auf Lite
  als rotes „blockiert“-Blinken).
- `confirm` fragt nach. Reader zeigen einen Bestätigungsschritt, die Web-UI einen Dialog, API-Clients erhalten
  `409 { code: 'CONFIRMATION_REQUIRED', stepId, confirmation }` und wiederholen mit `confirmedStepIds: [stepId]`.
  Ihr Hook wird erneut mit `confirmedStepKeys` aufgerufen (nur **Ihre** Schlüssel) und entscheidet neu.
  Schritt-IDs sind zufällig, einmalig und laufen ab (Standard 60 s, höchstens 120 s, einstellbar mit
  `expiresInSec`); Plugins sehen sie nie.
- Bei mehreren Plugins gewinnt jedes `block`; sonst werden die Bestätigungen nacheinander in Host-Reihenfolge
  gefragt. Jede Wiederholung sendet nur die neueste Schritt-ID; der Host merkt sich die früheren Bestätigungen
  desselben Startversuchs.
- `ctx.principal` ist die startende Person als `resourceAccess`-Prinzipal. Bei Starts über Web und API trägt es die
  Berechtigungen der Anfrage, sodass der Umfang eines API-Tokens gilt; bei Starts am Reader und über die
  Supervision-Freigabe ist es die reine Nutzer-ID. Übergeben Sie es statt `ctx.userId` an `context.resourceAccess`,
  wenn der Hook Berechtigungen prüft.
- Der Hook läuft nach der schreibgeschützten Start-Prüfung des Hosts; wer ohnehin abgelehnt würde, sieht keinen
  Schritt.
- Eine Übernahme ist ein Start für die neue Person (`action: 'takeover'`). **Stopp und Notaus laufen nie durch
  Hooks.**
- **Supervision-Freigabe:** Ein `confirm` blockiert dort standardmäßig mit Ihrem Grund, weil die beaufsichtigende
  Person nicht stellvertretend bestätigen kann.
- Ein Reader mit Bildschirm, der die Bestätigung nicht anzeigen kann, blockiert den Start
  (`CONFIRMATION_UNAVAILABLE`). Reader, die den Schritt gar nicht anzeigen können (Attractap Lite, ältere Firmware
  ohne Reader-UI, Reader nach wiederholten Abstürzen), folgen der Einstellung **Attractaps ohne Bildschirm** der
  Ressource: `block` (Standard), `card-confirm` (Lite: zweites Auflegen durch dieselbe Person) oder
  `allow-with-warning` (startet ohne Bestätigung). `PluginConfirmation.noScreenPolicy` setzt Ihren Standard;
  Admins können ihn pro Ressource überschreiben.

### Start-blockiert-Zustand

`preStartHook` antwortet nur, wenn jemand auf Start drückt. Damit die Ressourcenseite den Grund **anstelle des
Start-Knopfs** anzeigen kann, deklariert ein Plugin zusätzlich das abfrageseitige Gegenstück `startBlockedQuery`:

```ts
const startBlockedQuery: StartBlockedQuery = async (ctx) => {
  const until = await endOfRunningBooking(ctx.resourceId, ctx.userId); // eigene Abfrage
  if (!until) return null; // nichts blockiert
  const de = ctx.language === 'de';
  return {
    reason: {
      code: 'RESERVED',
      title: de ? 'Reserviert' : 'Reserved',
      body: de ? 'Von einer anderen Person reserviert.' : 'Reserved by another user.',
    },
    until, // optionales Date: die Oberfläche zeigt es an und aktualisiert sich dann selbst
  };
};
```

- **Gleiche Form wie ein Block.** `reason` ist das `{ code, title, body }` eines `preStartHook`-Blocks mit denselben
  Grenzen und reservierten Codes; `until` ist optional. `null` bedeutet „nicht blockiert“.
- **Nur zur Information.** Der Server führt für jeden Start weiterhin `preStartHook` aus, der Hook muss also weiter
  blockieren; ein Start, der doch durchkommt, oder eine veraltete Seite endet im üblichen Fehler-Hinweis. Reader
  nutzen weiterhin nur den Hook.
- **Datenschutz liegt bei Ihnen.** Die Abfrage läuft für die Person, die die Seite ansieht (`ctx.userId`, mit dem
  Umfang der Anfrage in `ctx.principal`). Der Grund
  wird ihr wörtlich angezeigt; wenden Sie also Ihre eigenen Sichtbarkeitsregeln an und nennen Sie niemanden, den die
  Person nicht sehen darf. Nennt der Grund eine Person, fragen Sie
  `context.resourceAccess.canSeeUsageAttribution(ctx.principal, ctx.resourceId)`, statt eine eigene Regel zu pflegen:
  Es ist die Regel, die der Kern auf den aktuellen Nutzer einer Maschine anwendet. Das Reservierungs-Plugin nennt die
  buchende Person genau dann und liefert für Verwaltende nichts, die über eine Override-Bestätigung starten.
- **Günstig halten.** Sie läuft, solange eine Ressourcenseite mit Start-Knopf offen ist (etwa alle 30 Sekunden pro
  Seite, dazu bei jedem Invalidieren). Es gilt das Hook-Timeout; Timeout, Fehler oder eine ungültige Antwort zählen als
  „nicht blockiert“ und öffnen nie den Circuit Breaker des Pre-Start-Hooks.
- **Live.** Rufen Sie `context.startBlocked.invalidate({ resourceId })` auf, wenn sich etwas ändert, das die Antwort
  bestimmt (Buchung angelegt, storniert, begonnen oder beendet). Der Host sendet ein Live-Ereignis
  `resource.start_blocked_changed`, und offene Seiten fragen sofort neu. Wer die Ressource nicht live verfolgen darf,
  aktualisiert weiterhin per Polling und zum Zeitpunkt `until`.
- Die HTTP-Seite ist `GET /api/resources/:resourceId/usage/start-blocked` und antwortet für die angemeldete Person mit
  `{ blocked, reason?, until?, plugin? }`.

### Start-Kapazität auf geteilten Maschinen

Bei einer Maschine mit `maxParallelSessions` über 1 deklariert ein Plugin, das Plätze für andere zurückhält (das
Reservierungs-Plugin tut das für laufende bestätigte Buchungen, deren Inhaber noch keine Sitzung hat), den
`startCapacityHook`. Der `preStartHook` allein kann das
nicht sicher leisten: Zwei gleichzeitige Starts könnten beide durchkommen und denselben Platz belegen.

```ts
const startCapacityHook: StartCapacityHook = async (ctx) => {
  // ctx.scope ist die Start-Transaktion des Hosts: Lesen Sie ausschließlich darüber
  const held = await countSlotsHeldForOthers(ctx.scope, ctx.resourceId, ctx.userId, ctx.now); // liest Ihre eigenen Tabellen mit { scope }
  if (!held) return { heldSlots: 0 };
  return {
    heldSlots: held,
    reason: {
      code: 'RESERVED',
      title: ctx.language === 'de' ? 'Reserviert' : 'Reserved',
      body: ctx.language === 'de' ? 'Alle freien Plätze sind reserviert.' : 'All free slots are reserved.',
    },
  };
};
```

- **Wann er läuft.** Nur auf geteilten Maschinen (Limit über 1), innerhalb der serialisierten Start-Transaktion des
  Kerns und nach dessen eigener Kapazitätsprüfung. Der Kontext enthält `sessionLimit`, `occupiedSlots` (Sitzungen und
  laufende Starts, in derselben Transaktion gelesen), `usersInSession`, `userId`, `principal`, `action`, `origin`,
  `confirmedStepKeys`, `language` und `now`.
- **`usersInSession`** (`number[]`) nennt die Personen hinter `occupiedSlots` (Sitzungen und laufende Starts), in
  derselben Transaktion gelesen. Damit erkennen Sie, ob ein Inhaber schon in einer Sitzung ist; der Hook muss die
  Sitzungstabelle des Kerns nicht abfragen.
- **`action` ist immer `start`.** Geteilte Maschinen kennen keine Übernahme: Ein Start fügt dort immer eine Sitzung
  hinzu.
- **Der Kern entscheidet.** Geben Sie `{ heldSlots, reason? }` zurück. Der Kern lehnt den Start mit Ihrem `reason` ab,
  wenn `occupiedSlots + heldSlots >= sessionLimit`; gleichzeitige Starts können so nie einen zurückgehaltenen Platz
  belegen.
- **Geben Sie immer einen `reason` zurück, wenn Ihre zurückgehaltenen Plätze die Maschine füllen können.** Ohne ihn
  lehnt der Kern mit seinem allgemeinen „nicht verfügbar“-Text ab und protokolliert ein ungültiges Ergebnis.
- **Lesen Sie nur über `ctx.scope`, verschachteln Sie nie `persistence.transaction`.** `ctx.scope` ist ein
  `PluginTransactionScope` der Start-Transaktion des Kerns (Ihre eigenen Tabellen lesen Sie mit `{ scope: ctx.scope }`):
  Schreiben Sie nie darüber und rufen Sie darauf nie `scope.afterCommit` auf. Ein Speicher-Schreibaufruf oder eine
  `persistence.transaction` im Hook, die `ctx.scope` nicht nutzt, wird abgewiesen. Beschränken Sie den Hook auf eine
  indizierte Abfrage.
- **Ausfälle.** Fehler, Timeout und ein offener Circuit Breaker folgen der Ausfallrichtlinie pro Ressource und
  Plugin (fail open oder fail closed, siehe [Ausfälle und Vertrauen](#ausfälle-und-vertrauen)) und werden
  protokolliert.
- Benötigt `ACCESS_HOOKS`. Ein Plugin, das ihn ohne die Berechtigung deklariert, wird nicht geladen. Das Lesen Ihrer
  eigenen Tabellen über `ctx.scope` braucht zusätzlich `PLUGIN_STORAGE`. Ist kein Hook registriert, ändert sich nichts.

### Frage nach dem Stopp

`sessionEndHook` läuft nach dem Ende einer Sitzung und kann `{ decision: 'choose', choice }` mit bis zu 4
Auswahlmöglichkeiten liefern. Sie ist nur beratend: Die Sitzung ist bereits beendet. Die Frage erscheint nur, wenn
die Person, die beendet hat, noch die Kartensitzung am Reader hält (nicht nach Übernahme oder Web-/API-Stopp). Sie
bleibt `choice.expiresInSec` Sekunden sichtbar (Standard 15, höchstens 30). Bei Timeout, Abbruch,
Verbindungsverlust oder ohne Bildschirm gilt `defaultOnTimeout`, und `onAnswer` wird mit der Antwort oder dem
Standard aufgerufen.

Die Session-End-Hooks aller Plugins werden aufgerufen. Die erste gültige Frage wird angezeigt; die anderen Plugins
erhalten ihr `defaultOnTimeout`.

```ts
const sessionEndHook: SessionEndHook = async (ctx) => ({
  decision: 'choose',
  choice: {
    stepKey: 'cleaned',
    title: ctx.language === 'de' ? 'Aufgeräumt?' : 'Tidied up?',
    body: ctx.language === 'de' ? 'Ist der Arbeitsplatz sauber?' : 'Is the workspace clean?',
    choices: [
      { id: 'yes', label: ctx.language === 'de' ? 'Ja' : 'Yes' },
      { id: 'no', label: ctx.language === 'de' ? 'Nein' : 'No' },
    ],
    defaultOnTimeout: 'no',
    expiresInSec: 20,
    onAnswer: (choiceId) => recordCleanup(ctx.sessionId, choiceId),
  },
});
```

### Ausfälle und Vertrauen

- Hooks laufen nach 1,5 s in ein Timeout (höchstens 3 s). Ein Timeout, eine Exception und ein ungültiges Ergebnis
  (zum Beispiel eine Bestätigung mit ungültigem Step-Key) zählen jeweils als Hook-Fehler. Standard ist **fail
  closed**: Der Start wird mit „Vorübergehend nicht startbar“ blockiert.
- Ein `block` mit ungültigem `reason` (fehlend, einen Kernstatus nachahmend oder mit einem Host-Code wie
  `CONFIRMATION_REQUIRED`, `CONFIRMATION_UNAVAILABLE`, `HOOK_UNAVAILABLE`, `STEP_EXPIRED`, `STEP_UNKNOWN`,
  `FORM_PHOTO_UNSUPPORTED` oder `MACHINE_FREE_AGAIN`) blockiert trotzdem, auch bei fail open, mit
  „Vorübergehend nicht startbar“. Er wird protokolliert und zählt nicht für den Circuit Breaker.
- Nach 5 aufeinanderfolgenden Fehlern öffnet ein Circuit Breaker für das Plugin: Die Ausfallrichtlinie gilt, ohne
  den Hook aufzurufen; nach 60 s geht der nächste Aufruf als Probe durch und schließt den Breaker, wenn er gelingt;
  außerdem entsteht ein Admin-Alarm. Session-End-Hooks haben einen eigenen Breaker. Admins können den Alarm
  vorzeitig quittieren oder pro Plugin und Ressource „Start erlauben“ (fail open) wählen (wird protokolliert).
- Lädt ein Plugin mit `ACCESS_HOOKS` nicht, werden seine Hooks nicht angewendet, und ein Admin-Alarm entsteht.
- Meldet ein Reader einen Panic-Reset, erhält er keine Plugin-Beiträge, bis ein Admin den Alarm quittiert oder 30
  Minuten ohne weiteren Panic-Reset vergehen. Bestätigungen an diesem Reader folgen solange der Einstellung für
  Reader ohne Bildschirm.
- **Plugins laufen im selben Prozess ohne Sandbox.** Eine synchrone Endlosschleife in einem Hook lässt sich nicht
  per Timeout stoppen. Die Prüfung schützt Reader und Nutzende vor Fehlern; sie ist keine Sandbox.

## Frontend-Plugins

Ein Frontend-Plugin ist ein ES-Modul, das **als Standard eine Klasse exportiert**, die `AttraccessFrontendPlugin` implementiert. Der Host lädt es zur Laufzeit als _Remote_ über [Vite Module Federation](https://github.com/originjs/vite-plugin-federation) (es stellt `./plugin` bereit), erzeugt die Klasse und ruft `getRoutes()` auf, um Ihre Seiten in den Router der App aufzunehmen.

> [!TIP]
> **Empfohlen: Bauen Sie Ihre Oberfläche mit den Bibliotheken des Hosts.** Der Host teilt seinen Komponentensatz [`@heroui/react`](https://www.heroui.com/) und seine Symbole [`lucide-react`](https://lucide.dev/) (siehe [Das Frontend verpacken](#das-frontend-verpacken)). Damit sehen Ihre Seiten aus wie Attraccess, folgen automatisch dem **hellen und dunklen Design**, und Ihr Bundle enthält nur Ihren eigenen Code.
>
> Einfache Tailwind-Klassen (`flex`, `gap-6`, `text-default-500`, …) deckt das Stylesheet des Hosts **nicht** ab: Es enthält nur die Klassen, die der Host selbst nutzt. Bündeln Sie eigene Klassen mit Präfix, siehe [Aussehen](#aussehen-eigenes-css-mitliefern).

```mermaid
flowchart LR
  accTitle: Wie die Web-App eine Frontend-Hälfte lädt
  W[Web-App] -->|lädt| E[remoteEntry.js]
  E -->|erzeugt| C[Ihre Plugin-Klasse]
  C -->|getRoutes| R[Seiten]
  C -->|getSidebarItems| S[Seitenleiste]
  C -->|getSlotContributions| X[Teile anderer Seiten]
```

Die kleinste nützliche Klasse:

```tsx
import { Card, Chip, Spinner } from '@heroui/react';
import { HandIcon } from 'lucide-react';
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import type {
  AttraccessFrontendPlugin,
  AttraccessFrontendPluginAuthData,
  RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import type { IPluginStore } from 'react-pluggable';
import { useEffect, useState } from 'react';

const api = createPluginApiClient('/api/hello-world');

function HelloWorldPage() {
  const [greetings, setGreetings] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .request<{ greetings: string[] }>('/greetings')
      .then((data) => setGreetings(data.greetings))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="hw:flex hw:flex-col hw:gap-6 hw:p-6 hw:max-w-4xl hw:mx-auto">
      <div className="hw:flex hw:items-center hw:gap-3">
        <HandIcon className="hw:w-6 hw:h-6 hw:text-primary" />
        <h1 className="hw:text-2xl hw:font-semibold hw:text-default-800">Hello World Plugin</h1>
      </div>
      <Card className="hw:border hw:border-default-200 hw:dark:border-default-100">
        <Card.Content>
          {loading ? (
            <Spinner size="sm" />
          ) : (
            <ul className="hw:flex hw:flex-col hw:gap-2">
              {greetings.map((g) => (
                <li key={g}>
                  <Chip color="accent" variant="soft">
                    {g}
                  </Chip>
                </li>
              ))}
            </ul>
          )}
        </Card.Content>
      </Card>
    </div>
  );
}

export default class HelloWorldPlugin implements AttraccessFrontendPlugin {
  getPluginName(): string {
    return 'hello-world-plugin@1.0.0';
  }
  getDependencies(): string[] {
    return [];
  }
  init(_store: IPluginStore): void {}
  activate(): void {}
  deactivate(): void {}
  onApiAuthStateChange(_authData: null | AttraccessFrontendPluginAuthData): void {}
  onApiEndpointChange(_endpoint: string): void {}

  // Die Seiten dieses Plugins.
  getRoutes(): RouteConfig[] {
    return [{ path: '/hello-world', authRequired: true, element: <HelloWorldPage /> }];
  }
}
```

Alle weiteren Methoden sind optional:

| Methode                                               | Was sie ergänzt                                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `getRoutes()`                                         | [Seiten](#routen)                                                                                |
| `getSidebarItems()`, `getSidebarGroups()`             | [Einträge der Seitenleiste](#einträge-und-gruppen-der-seitenleiste)                              |
| `onSidebarItemsChange(listener)`                      | Rufen Sie den Listener auf, wenn sich Ihre Einträge ändern, etwa nach einer Berechtigungsprüfung |
| `getSlotContributions()`                              | [Teile bestehender Seiten](#slots-eingebettete-erweiterungspunkte)                               |
| `getDashboardWidgets()`, `onDashboardWidgetsChange()` | [Dashboard-Widgets](#dashboard-widgets)                                                          |
| `getDeviceUi()`                                       | Ihre Teile der [Geräteseiten](plugins/plugin-devices.md#seiten-für-ihre-geräte)                  |

### Die API aufrufen

Bauen Sie **keine** eigene fetch-Hülle. Das SDK enthält einen fertigen Client, `createPluginApiClient(basePath?)`. Er kennt die Adresse der API, sendet das Sitzungs-Cookie mit, wandelt JSON um und macht aus einer fehlgeschlagenen Antwort einen Fehler mit der Meldung des Backends:

```ts
import { createPluginApiClient, PluginApiError } from '@attraccess/plugins-frontend-sdk';

// Ihre Backend-Routen liegen unter `/api/<Controller-Pfad>`.
const api = createPluginApiClient('/api/hello-world');

await api.request<Greeting[]>('/greetings'); // GET, JSON als Antwort
await api.request<Greeting>('/greetings', { method: 'POST', body: { text } }); // JSON-Body
await api.request<void>('/greetings/1', { method: 'DELETE' }); // leere Antwort → null
await api.request<Result>('/detection/7', { query: { refresh: true } }); // Query-Parameter
```

| Member                       | Zweck                                                                                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `request<T>(path, options?)` | JSON hinein, JSON heraus. `options` nimmt jedes Feld von `RequestInit` sowie `body` (wird automatisch umgewandelt) und `query`. Wirft bei einer Antwort außerhalb von 2xx einen `PluginApiError` (mit `.status`); eine leere Antwort ergibt `null`. |
| `fetch(path, init?)`         | Für Antworten, die kein JSON sind (Downloads, Streams). Ergänzt ebenfalls die Basisadresse und die Anmeldung.                                                                                                                                       |
| `url(path, query?)`          | Die vollständige URL, zum Beispiel für ein `<a href>` oder eine `EventSource`.                                                                                                                                                                      |

Lassen Sie `basePath` weg, um die API des Hosts direkt anzusprechen (`api.request('/api/users/me')`).

### Routen

`getRoutes()` liefert eine Liste von `RouteConfig`. Jeder Eintrag erweitert die Route-Props von React Router (`path`, `element`, …) um das Feld `authRequired`:

| `authRequired`                             | Bedeutung                                   |
| ------------------------------------------ | ------------------------------------------- |
| `false`                                    | Öffentliche Route, keine Anmeldung.         |
| `true`                                     | Jeder angemeldete Benutzer.                 |
| `"resources.update"`                       | Ein bestimmter RBAC-Berechtigungsschlüssel. |
| `["resources.update", "resources.create"]` | Irgendeiner von mehreren Schlüsseln.        |
| `[]`                                       | Niemand.                                    |

Setzen Sie `noLayout: true` für eine Seite ohne Seitenleiste und Kopfzeile, zum Beispiel für eine Anzeige an der Wand.

Mit `fullHeight: true` füllt eine Seite den ganzen Bereich neben der Seitenleiste, zum Beispiel ein Editor. Sie hat keinen Innenabstand, und der Bereich scrollt nicht: Geben Sie Ihrem äußeren Element `height: 100%` und lassen Sie seine Teile scrollen.

Alle Schlüssel finden Sie unter [Berechtigungen](user-management/permissions.md).

Der Host umgibt jede Plugin-Route mit einer Error Boundary. Eine Route, die einen Fehler wirft, kann also den Rest der App nicht mitreißen. Eine Route schützt nur die Seite: Ihr Backend muss den Zugriff selbst prüfen.

### Einträge und Gruppen der Seitenleiste

Mit `getSidebarItems()` ergänzen Sie Links zu den Routen Ihres Plugins. Setzen Sie `group` auf die ID einer vorhandenen Gruppe wie `devices`, oder deklarieren Sie mit `getSidebarGroups()` eine eigene:

```tsx
import type { PluginSidebarGroup, PluginSidebarItem } from '@attraccess/plugins-frontend-sdk';
import { PlugIcon } from 'lucide-react';

getSidebarGroups(): PluginSidebarGroup[] {
  return [{ id: 'my-plugin-tools', label: 'Mein Plugin', icon: <PlugIcon size={16} aria-hidden /> }];
}

getSidebarItems(): PluginSidebarItem[] {
  return [{ label: 'Werkzeuge', path: '/my-plugin/tools', group: 'my-plugin-tools' }];
}
```

Verwenden Sie feste, nicht leere Gruppen-IDs. Stellen Sie eigenen Gruppen den Namen Ihres Plugins voran; für Gruppen, die sich mehrere Plugins teilen, vereinbaren Sie eine ID. Eine Gruppe hat ein `label` und optional ein React-Element als `icon`; ohne Symbol zeigt der Host ein Puzzleteil. Die Beschriftungen erscheinen, wie Sie sie liefern; für die Übersetzung sorgt also Ihr Plugin.

Der Host prüft vor dem Anzeigen die Berechtigungen der Zielroute jedes Eintrags und blendet Gruppen ohne sichtbare Einträge aus. Eigene Gruppen funktionieren in der ausgeklappten Seitenleiste, in eingeklappten Menüs und in der mobilen Navigation. Einträge ohne Gruppe oder mit unbekannter Gruppen-ID stehen auf der obersten Ebene. Gruppen des Hosts behalten Beschriftung und Symbol, auch wenn ein Plugin dieselbe ID deklariert; deklarieren mehrere Plugins dieselbe ID, gilt die Angabe des zuerst geladenen.

#### Eine Gruppe mit anderen Plugins teilen

Jedes Plugin, das eine gemeinsame Gruppe braucht, deklariert sie in `getSidebarGroups()` und verwendet dieselbe ID in seinen Einträgen. Gleiche IDs werden zu einer Gruppe, die Plugins funktionieren also allein und zusammen. Zum Beispiel:

```tsx
// Im 3D-Drucker-Plugin:
getSidebarGroups(): PluginSidebarGroup[] {
  return [{ id: '3d-printer', label: '3D-Drucker' }];
}

// Im BambuLab-Plugin:
getSidebarGroups(): PluginSidebarGroup[] {
  return [{ id: '3d-printer', label: '3D-Drucker' }];
}

getSidebarItems(): PluginSidebarItem[] {
  return [{ label: 'BambuLab', path: '/printers/bambulab', group: '3d-printer' }];
}
```

Ist BambuLab allein installiert, legt es **3D-Drucker** an. Deklariert ein weiteres Drucker-Plugin ebenfalls `3d-printer`, stehen die Einträge beider in derselben Gruppe. Verwenden Sie für gemeinsame IDs dieselbe Beschriftung und dasselbe Symbol, denn die zuerst geladene Angabe gilt.

Der Host sammelt erst alle Gruppen und ordnet dann die Einträge zu. Ein Plugin kann also auch eine Gruppe nutzen, die nur ein anderes deklariert. Soll es unabhängig funktionieren, muss es die Gruppe selbst deklarieren; sonst steht sein Eintrag auf der obersten Ebene.

### Slots (eingebettete Erweiterungspunkte)

Routen geben einem Plugin eigene Seiten. **Slots** setzen eine Oberfläche an einer bekannten Stelle **in** eine Seite von Attraccess ein. Jeder Slot hat eine ID, und der Host übergibt jedem Beitrag ein kleines Kontextobjekt, das sagt, wo er steht.

Implementieren Sie `getSlotContributions()` und liefern Sie einen Eintrag je Slot:

```tsx
// Typisieren Sie jeden Beitrag mit dem Kontext des Slots, dann brauchen Sie keine Casts.
interface MqttServerSlotContext { mqttServerId: number; [key: string]: unknown; }

getSlotContributions(): PluginSlotContribution[] {
  const contributions: PluginSlotContribution<MqttServerSlotContext>[] = [
    {
      slotId: 'mqtt.server.detail',           // ID aus der Tabelle unten
      key: 'my-plugin-mqtt-detail',           // fester Schlüssel (optional)
      render: (context) => <MyPanel mqttServerId={context.mqttServerId} />,
    },
  ];
  return contributions;
}
```

- `slotId`: die Stelle, an der der Beitrag erscheint. Unbekannte IDs werden ignoriert.
- `render(context)`: liefert das React-Element. `context` ist ein einfaches Objekt, dessen Felder in der Tabelle stehen; damit bezieht sich ein Beitrag auf den richtigen Gegenstand. `PluginSlotContribution<Context>` ist über diese Form generisch; Beiträge für verschiedene Slots passen trotzdem in eine gemeinsame Liste.
- `key` ist optional und dient zugleich als Kennung des Beitrags in den Fehlerprotokollen des Hosts.
- Jeder Beitrag läuft in einer Error Boundary: Wirft er einen Fehler, wird er ausgeblendet und protokolliert, die Seite bleibt stehen.

Die Slots:

| Slot-ID                   | Ort                                                                                               | Kontext                   |
| ------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------- |
| `mqtt.server.detail`      | Detail-/Bearbeitungsansicht eines MQTT-Servers                                                    | `{ mqttServerId }`        |
| `mqtt.server.list.row`    | MQTT-Serverliste, Badge-Bereich neben dem Servernamen                                             | `{ mqttServerId }`        |
| `resource.overview`       | Ressourcen-Detailseite, als Abschnitt ([siehe unten](#abschnitte-der-ressourcenseite))            | `{ resourceId }`          |
| `resource.active-session` | Panel der aktiven Nutzung, direkt nach den Flow-Bedienelementen                                   | `{ resourceId, usageId }` |
| `resource.list.row`       | Kompakter Statusbereich einer Ressourcenzeile                                                     | `{ resourceId }`          |
| `resource.settings`       | Einstellungsseite der Ressource, für Nutzende, die sie verwalten dürfen (`resources.update`)      | `{ resourceId }`          |
| `user.account`            | Kontoseite der angemeldeten Person                                                                | `{ userId }`              |
| `admin.settings`          | Übersicht der Systemeinstellungen, nur für Nutzende mit der Berechtigung `system.settings.manage` | `{}`                      |

`user.account` und `admin.settings` werden als **Abschnitte mit Titel** dargestellt: Setzen Sie `title` am Beitrag
(sonst gilt ein allgemeiner Plugin-Titel). Ein `resource.settings`-Beitrag wird zu einer Gruppe im Verzeichnis der
Ressourceneinstellungen ([siehe unten](#einträge-im-verzeichnis-der-ressourceneinstellungen)). Die Konstanten `RESOURCE_OVERVIEW_SLOT`,
`RESOURCE_ACTIVE_SESSION_SLOT`, `RESOURCE_LIST_ROW_SLOT`, `RESOURCE_SETTINGS_SLOT`, `USER_ACCOUNT_SLOT`,
`ADMIN_SETTINGS_SLOT` und die Kontexttypen (`ResourceSlotContext`, `ResourceActiveSessionSlotContext`,
`UserSlotContext`, `AdminSettingsSlotContext`) exportiert `@attraccess/plugins-frontend-sdk`. Der Host entscheidet nur,
**wo** ein Beitrag angezeigt wird; das Backend Ihres Plugins muss Berechtigungen an der eigenen API weiterhin selbst
durchsetzen.

#### Einträge im Verzeichnis der Ressourceneinstellungen

Die Einstellungsseite der Ressource ist ein durchsuchbares Verzeichnis aus Gruppen. Ein
`resource.settings`-Beitrag wird dort zu **einer Gruppe**. `settingsItems` ist optional: Damit teilen Sie seine
Einstellungen in mehrere Einträge auf (Typ `ResourceSettingsContribution`):

```tsx
const settings: ResourceSettingsContribution = {
  slotId: RESOURCE_SETTINGS_SLOT,
  key: 'my-settings',
  title: 'Mein Plugin',
  groupLabel: 'Mein Plugin', // Überschrift der Gruppe, Standard: `title`
  settingsItems: [
    {
      key: 'rules',
      title: 'Regeln',
      description: 'Eine Zeile, die im Verzeichnis steht',
      icon: <GaugeIcon size={19} />,
      searchTerms: ['Puffer', 'Limit'], // weitere Wörter für die Suche
      render: ({ resourceId }) => <RulesEditor resourceId={resourceId} />,
    },
  ],
  // Pflicht: Hosts, die `settingsItems` nicht kennen, zeigen dies als einen Eintrag.
  render: ({ resourceId }) => <AllSettings resourceId={resourceId} />,
};
```

Jeder Eintrag öffnet sich wie die eigenen Einträge des Hosts direkt an Ort und Stelle, wird über `title`,
`description` und `searchTerms` gefunden und erst beim ersten Öffnen eingebunden. Geben Sie jedem Eintrag
eine eigene Schaltfläche zum Speichern; die Einträge teilen sich kein Formular. Ein Beitrag **ohne**
`settingsItems` erscheint als ein einzelner Eintrag mit dem Titel `title` und seinem `render()`. Einträge ohne `key`,
`title` oder `render`-Funktion lässt der Host aus; bleibt kein brauchbarer Eintrag übrig, erscheint der Beitrag als
dieser einzelne Eintrag. Nur Nutzende mit `resources.update` sehen die Plugin-Gruppen, und ein Eintrag, der einen
Fehler wirft, reißt die Seite nicht mit.

### Abschnitte der Ressourcenseite

Die Detailseite einer Ressource besteht aus Abschnitten: auf breiten Bildschirmen eine Karte, auf dem Smartphone und im
Betriebsbereich eine kleine Übersichtskarte, die die Details öffnet. Ein Beitrag zu `resource.overview` beschreibt
einen Abschnitt mit `ResourceOverviewContribution`. Alle diese Felder sind optional:

| Feld         | Bedeutung                                                                                                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zone`       | `action` (in der Aktionskarte, ohne Übersichtskarte), `controls` (eigene Karte direkt unter der Aktionskarte), `schedule`, `reference` (Standard) oder `manage` (schließt `managers` ein) |
| `audience`   | `everyone` (Standard) oder `managers` (Personen mit `resources.update`); in der Zone `manage` ohne Wirkung                                                                                |
| `title`      | Name der Karte und der Detailansicht                                                                                                                                                      |
| `icon`       | Symbol der Karte und der Detailansicht                                                                                                                                                    |
| `useSection` | Ein React-Hook, der liefert, was die Seite auch bei geschlossenem Inhalt wissen muss                                                                                                      |

`render()` bleibt der Inhalt. `useSection(context)` liefert:

| Feld        | Bedeutung                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `isEmpty`   | Abschnitt ausblenden                                                                                                                          |
| `isLoading` | Platzhalter zeigen, bis eine Zusammenfassung da ist                                                                                           |
| `summary`   | `value`, optional `hint`, `count` (Zähler) und `tone` (`danger` oder `warning`) der Übersichtskarte                                           |
| `attention` | Einträge für **Handlungsbedarf**: `id`, `severity` (`danger`, `warning`, `accent`), `title`, optional `detail` und `action` (`label`, `href`) |
| `link`      | Hauptlink des Abschnitts (Kartenkopf und Fußzeile der Detailansicht)                                                                          |
| `fact`      | Ein Eintrag in der Faktenzeile unter dem Ressourcennamen                                                                                      |

Alle `href`-Werte sind Pfade innerhalb der App. Der Host ruft den Hook in einer eigenen Komponente je Beitrag auf,
sobald die Seite angezeigt wird. Laden Sie dort nur, was die Zusammenfassung braucht, und halten Sie Dialoge, die von
selbst erscheinen müssen, aus dem Inhalt heraus. Wirft der Hook oder der Inhalt einen Fehler, verschwindet nur dieser
Abschnitt.

Ein Abschnitt in der Zone `controls` dient der Bedienung der Maschine selbst. Seine Karte ist auf jeder Bildschirmgröße
offen, und der Host zeichnet nur den Rahmen. Beginnen Sie den Inhalt daher mit einer eigenen Überschrift.

Ein Abschnitt in der Zone `manage` ist immer für Verantwortliche: Personen ohne `resources.update` sehen ihn nie, und
sein Hook läuft für sie nicht, unabhängig von `audience`.

```tsx
const section: ResourceOverviewContribution = {
  slotId: RESOURCE_OVERVIEW_SLOT,
  key: 'my-plugin-controller',
  zone: 'manage',
  audience: 'managers',
  title: 'Controller',
  icon: <CpuIcon />,
  useSection: ({ resourceId }) => useControllerSection(resourceId),
  render: ({ resourceId }) => <ControllerDetails resourceId={resourceId} />,
};

function useControllerSection(resourceId: number): ResourceSectionState {
  const { data, isPending } = useController(resourceId);
  if (data === null) return { isEmpty: true };
  return {
    isLoading: isPending,
    summary: data && { value: data.online ? 'Online' : 'Offline', tone: data.online ? undefined : 'danger' },
    attention:
      data && !data.online ? [{ id: 'offline', severity: 'danger', title: 'Controller nicht erreichbar' }] : [],
  };
}
```

> [!NOTE]
> Bei einem Beitrag ohne `zone` und ohne `useSection` zeigt der Host die Ausgabe von `render()` unverändert, ohne Karte und Detailansicht, in voller Breite im
> Referenzbereich, auf dem Smartphone unter den Übersichtskarten. Er bleibt eingebunden, solange die Seite angezeigt
> wird, und eignet sich so für einen Beobachter, der von selbst einen Dialog öffnet. Ein Inhalt, der nichts rendert,
> hinterlässt keine leere Karte.

### Dashboard-Pins

Benutzer können Seiten mit dem Stern in der Seitenkopfzeile an ihr persönliches
Dashboard anheften. Plugin-Seiten sind nur anheftbar, wenn das Plugin es
erlaubt: Listen Sie die Pfade der Seitenleiste in `attraccess.dashboardPaths`
in `package.json` (bzw. `main.frontend.dashboardPaths` in `plugin.json`) auf:

```json
"dashboardPaths": ["/my-plugin/tools"]
```

Jeder Pfad muss auch von `getSidebarItems()` und `getRoutes()` geliefert
werden, aus einfachen Segmenten bestehen und außerhalb von `/kiosk` und
`/dashboard` liegen. Die API lehnt Pins für Pfade ab, die kein aktives Plugin
auflistet. Der Host zeigt den Stern im ersten `PageHeader` aus
`@attraccess/plugins-frontend-ui` auf der Seite; rendern Sie also einen als
Seitentitel, weiterer Code ist nicht nötig. Die Seite erscheint außerdem als
kleine Verknüpfungskachel in der Gruppe Ihres Plugins in der Galerie „Widget
hinzufügen“. Die Kachel verwendet Beschriftung und Symbol Ihres
Seitenleisteneintrags, und die Berechtigungen der
Route entscheiden, ob der Benutzer sie öffnen darf. Verliert ein Benutzer den
Zugriff oder ist Ihr Plugin deaktiviert bzw. listet den Pfad nicht mehr, wird
die Karte als nicht mehr zugänglich angezeigt, bis der Benutzer sie entfernt.

### Dashboard-Widgets

Neben angehefteten Seiten können Benutzer **Widgets** zu ihrem Dashboard
hinzufügen: Kacheln mit Live-Inhalten und Schnellaktionen, die sie in der
Galerie „Widget hinzufügen“ auswählen. Ein Plugin bietet
Widgets in zwei Schritten an.

1. Listen Sie die Widget-IDs in `attraccess.dashboardWidgets` in
   `package.json` (bzw. `main.frontend.dashboardWidgets` in `plugin.json`) auf.
   IDs bestehen aus Kleinbuchstaben, Ziffern und Bindestrichen (kebab-case),
   sind höchstens 64 Zeichen lang und werden in den Dashboards der Benutzer
   gespeichert; benennen Sie also nie eine um:

   ```json
   "dashboardWidgets": ["my-plugin-summary"]
   ```

2. Geben Sie aus `getDashboardWidgets()` die Widgets zurück, die der aktuelle
   Benutzer verwenden darf:

   ```tsx
   import type { AttraccessFrontendPlugin, PluginDashboardWidget } from '@attraccess/plugins-frontend-sdk';

   export default class MyPlugin implements AttraccessFrontendPlugin {
     private readonly widgetListeners = new Set<() => void>();

     getDashboardWidgets(): PluginDashboardWidget[] {
       return [
         {
           id: 'my-plugin-summary',
           title: 'Zusammenfassung', // übersetzen: der Host fragt bei einem Sprachwechsel erneut
           description: 'Was heute passiert ist', // eine Zeile in der Galerie „Widget hinzufügen“
           icon: <ChartIcon />,
           href: '/my-plugin/summary', // dorthin führt die Kopfzeile außerhalb des Bearbeitungsmodus
           sizes: ['small', 'medium'], // Standard: ['medium']
           defaultSize: 'medium', // Standard: der erste Eintrag von sizes
           group: 'Mein Plugin', // Gruppe in der Galerie; Standard: die Gruppe Ihres Plugins, benannt nach der ersten Gruppe, die ein Widget nennt, sonst nach dem Manifest-Namen
           keywords: ['Bericht', 'Statistik'], // zusätzliche Suchbegriffe für die Galerie
           render: ({ size, isPreview }) => <SummaryWidget size={size} isPreview={isPreview} />,
         },
       ];
     }

     // Optional: Rufen Sie die Listener auf, wenn sich die Antwort von getDashboardWidgets() ändert,
     // zum Beispiel nach einer asynchronen Berechtigungsprüfung.
     onDashboardWidgetsChange(listener: () => void): () => void {
       this.widgetListeners.add(listener);
       return () => this.widgetListeners.delete(listener);
     }
     // ...
   }
   ```

Der Host rendert die Karte: die Kopfzeile mit Ihrem Symbol und Titel, die
Bearbeitungselemente und eine Error Boundary. `render()` liefert nur den
Inhalt. Wirft der Inhalt einen Fehler, zeigt seine Karte eine Fehlermeldung;
der Rest des Dashboards funktioniert weiter. Setzen Sie `hasFields: true`, wenn
der Inhalt Formularfelder enthält: Der Host rendert das Widget dann auf einem
umrandeten Abschnitt statt auf einer Kartenfläche, auf der Felder verschwinden
würden. Außerhalb des Bearbeitungsmodus führt die Kopfzeile zu `href`;
wiederholen Sie also keinen „Öffnen …“-Link im Inhalt.

#### Größen

Kacheln liegen in einem Raster mit fester Zeilenhöhe, wie Widgets auf dem
Startbildschirm eines Smartphones. Es gibt drei Größen:

| Größe    | Rasterzellen         |
| -------- | -------------------- |
| `small`  | 1 Spalte × 1 Zeile   |
| `medium` | 2 Spalten × 1 Zeile  |
| `large`  | 2 Spalten × 2 Zeilen |

Listen Sie in `sizes` die Größen auf, die Ihr Widget unterstützt; Benutzer
wählen eine beim Hinzufügen und können sie im Bearbeitungsmodus ändern.
`render()` erhält die Größe der Kachel als `size`. Eine Kachel wächst nie mit
ihrem Inhalt; zeigen Sie also je Größe eine feste Anzahl von Einträgen (zum
Beispiel 1, 3 und 7), statt zu messen, und kürzen Sie lange Texte. Inhalt, der
trotzdem nicht passt, wird abgeschnitten. Eine gespeicherte Größe, die Ihr
Widget nicht mehr unterstützt, wird in `defaultSize` gezeigt.

#### Vorschauen

Die Galerie „Widget hinzufügen“ zeigt jedes Widget als Live-Vorschau in der
gewählten Größe. Der Host ruft `render()` mit `isPreview: true` auf und setzt
das Ergebnis in einen `inert`-Rahmen, der vor Hilfstechnologien verborgen ist:
Nichts darin lässt sich fokussieren oder anklicken. Laden Sie Ihre Daten wie
gewohnt, aber öffnen Sie keine Dialoge, navigieren Sie nicht und starten Sie
nichts (zum Beispiel einen schreibenden Timer oder eine Anfrage, die Daten
ändert), solange `isPreview` gesetzt ist.

#### Standardwerte und Verfügbarkeit

Ein Widget ohne `sizes` unterstützt nur
`medium`, und ein `render()` ohne Parameter wird in seiner
Standardgröße gerendert.

Ein Widget wird nur angeboten, solange Ihr Plugin aktiv ist, seine ID im
Manifest auflistet und es aus `getDashboardWidgets()` zurückgibt. Die API lehnt
IDs ab, die kein aktives Plugin auflistet. Eine eingebaute Widget-ID hat immer
Vorrang vor Ihrer (der Host ignoriert Ihre und protokolliert eine Warnung).
Geben Sie nur zurück, was der aktuelle Benutzer verwenden darf, und prüfen Sie
jeden Link und jede Aktion im Inhalt nach derselben Regel wie ihr Ziel.
Ein verborgenes Widget ist keine Zugriffskontrolle: Jeder Benutzer kann eine
deklarierte ID anheften, daher müssen Ihre Backend-Endpunkte den Zugriff selbst
prüfen. Der
Host fragt erneut, wenn sich Benutzer oder Sprache ändern und nachdem
`onDashboardWidgetsChange` ausgelöst wurde. Verliert ein Benutzer den Zugriff
oder ist Ihr Plugin deaktiviert bzw. gibt das Widget nicht mehr zurück, wird
die Karte als nicht mehr zugänglich angezeigt, bis der Benutzer sie entfernt.

Das Widget `reservations-upcoming` des Reservierungs-Plugins
(`apps/plugins/reservations/frontend/src/dashboard/`) ist ein vollständiges
Beispiel.

### Gemeinsame UI-Komponenten

`@attraccess/plugins-frontend-ui` enthält auch die UI-Bausteine des Hosts, damit
Plugins wie der Kern aussehen und sich verhalten, statt eigene Kopien mitzubringen:

| Komponente                                              | Verwendung                                                                        |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `StatusDialog`                                          | Hinweise (`info`, `success`, `warning`, `error`)                                  |
| `ConfirmableButton`                                     | Button, der vor seiner Aktion in einem `StatusDialog` um Bestätigung bittet       |
| `TableRowActions`, `TableActionsColumnHeader`           | Aktionen einer Tabellenzeile: ⋮-Menü in der letzten Spalte „Aktionen“             |
| `DataTable`, `useTableUrlState`, `useServerTableQuery`  | Jede Tabelle: sortierbare Spalten, Suche, Filter, Seiten, Leer- und Fehlerzustand |
| `useDataTableQuery`, `DataTableLoadError`               | Lade- und Fehlerzustand einer Tabelle, deren Zeilen Sie selbst halten             |
| `SelectableCardList`                                    | Elemente aus einem Raster von Karten auswählen, ohne Radio oder Checkbox          |
| `DeleteConfirmationModal`                               | **Veraltet**: nutzen Sie `ConfirmableButton`                                      |
| `StandardModal`, `StandardDrawer`                       | Umfangreichere Modals und Drawer (Formulare, Listen)                              |
| `Button`                                                | Buttons mit Ladeanzeige                                                           |
| `AlertStatusIcon`, `StatusAlert`                        | Hinweise mit Statussymbol                                                         |
| `HelpPopover`                                           | „?“-Button mit optionalen Details; die wesentliche Hilfe steht sichtbar daneben   |
| `LabeledSwitch`, `PasswordInput`                        | Schalter mit Beschriftung, Passwortfeld mit Anzeigen/Verbergen                    |
| `EmptyState`, `TableDataLoadingIndicator`, `PageHeader` | Leere Listen, zentrierte Ladeanzeige, Seitenkopf mit Aktionen                     |
| `QrScanner`, `QrScannerModal`                           | Einen QR-Code mit der Kamera scannen, in der Seite oder in einem Dialog           |
| `DateTimeDisplay`, `useDateTimeFormatter`               | Datum und Uhrzeit nach den Einstellungen des Benutzers                            |
| `ModuleNotLicensed`                                     | Seite oder Bereich ohne Lizenzmodul: was fehlt und was zu tun ist                 |

Weitere Bausteine aus demselben Paket:

| Export                                                                                                                             | Verwendung                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `AttraccessUser`, `getUserInitials`, `UserSearch`                                                                                  | Einen Benutzer anzeigen, suchen und auswählen                                      |
| `ResourceSelector`                                                                                                                 | Maschinen auswählen                                                                |
| `FlowsUsingDevice`                                                                                                                 | Die Liste der Flows, die ein Gerät verwenden                                       |
| `FileInput`, `StringListField`                                                                                                     | Eine Datei wählen, eine Liste kurzer Texte bearbeiten                              |
| `RoutedTabs`, `TabsListContainer`                                                                                                  | Tabs mit eigener Adresse; die scrollbare Tab-Leiste mit übersetzten Beschriftungen |
| `DurationDisplay`, `SessionProgressBar`, `LiveDot`                                                                                 | Eine Dauer, der Fortschritt einer Sitzung, der Punkt einer laufenden Maschine      |
| `RollingNumber`, `GrowRow`                                                                                                         | Zahlen und Listenzeilen, die sich weich verändern                                  |
| `I18nTransComponent`                                                                                                               | Übersetzter Text mit Links oder fetten Stellen                                     |
| `useDateTimeLocale`, `useDateTimePreferences`, `useFormatDateTime`, `useFormatedDuration`, `useNumberFormatter`, `useFormatNumber` | Datum, Dauer und Zahlen im Format des Benutzers                                    |
| `useDebounce`, `useNow`, `useUrlQuery`                                                                                             | Warten, bis die Eingabe ruht, die laufende Uhrzeit, die Query der Adresse          |
| `useMotionLevel`, `useChangePulse`, `useLeavingItems`                                                                              | Animationen, die der Bewegungseinstellung des Benutzers folgen                     |

Unter 768 px zeigt der Host Titel und Zurück-Aktion des ersten `PageHeader`
der Seite in seiner oberen Leiste. Die Überschrift dieses Seitenkopfs bleibt dann
nur für Screenreader erhalten und sein Zurück-Button wird nicht wiederholt;
Untertitel, Symbol und Aktionen bleiben im Inhalt. Rendern Sie Ihren Seitentitel mit
`PageHeader`, sonst zeigt die Leiste die Beschriftung Ihres
Seitenleisteneintrags.

Ein Titel, der als Element übergeben wird, erscheint in dieser Leiste ein zweites
Mal, außerhalb Ihrer Seite und ihrer Provider; er darf also nicht vom Kontext
Ihrer Seite abhängen. Übergeben Sie bei einem Titel wie „Name + Chip“ ein `<span>` und
setzen Sie `data-title-text` auf sein Kind mit dem Namen
(`<span><span data-title-text>{name}</span><Chip/></span>`): Die Leiste kürzt dann
nur den Namen und lässt den Chip sichtbar. Halten Sie außerdem Seitenleisten-Beschriftungen kurz: Auf dem Handy
zeigt das Menü **Mehr** sie unter einer Kachel in höchstens zwei Zeilen.

QR-Codes scannen Sie mit `QrScannerModal` (oder `QrScanner` innerhalb einer Seite).
Er zeigt die Kamera, lässt den Benutzer eine auswählen und umrandet jeden Code im
Bild. `findProblem` gibt null für einen brauchbaren Code zurück (grüner Rahmen, dann
`onScan`), sonst in wenigen Worten den Grund (roter Rahmen mit diesem Text; das
Scannen geht weiter). Attraccess 2.0.0 bis 2.0.2 haben den Scanner nicht: Verlangen Sie
ein späteres Release, oder prüfen Sie `typeof QrScanner` und bieten Sie dort einen anderen Weg an.

```tsx
<QrScannerModal
  isOpen={isOpen}
  onOpenChange={setOpen}
  title={t('scan.title')}
  findProblem={(text) => (isSetupCode(text) ? null : t('scan.wrongCode'))}
  fallbackHint={t('scan.typeInstead')}
  onScan={(text) => setCode(text)}
/>
```

Verwenden Sie `StatusDialog` für kurze Hinweise und Bestätigungen. Nur `error` zeigt
eine rote (Danger-)Aktionsschaltfläche, alle anderen Status eine primäre. Escape
ruft `onClose` auf, ein Klick auf den Hintergrund bewirkt nichts. Nehmen Sie
`StandardModal` nur, wenn der Dialog umfangreichere Inhalte braucht.

Bestätigen Sie zerstörerische oder unumkehrbare Aktionen mit `ConfirmableButton`. Er
nimmt ein `label`, eine Aktion `onConfirm`, einen `status` und die Texte des
Dialogs in `confirm`. Während `onConfirm` läuft, bleibt der Dialog offen und zeigt
den Ladezustand; er schließt sich, wenn die Aktion gelingt, und bleibt offen, wenn
sie einen Fehler wirft. Melden Sie den Fehler also selbst (zum Beispiel als Toast).
`renderActivator` ersetzt den Standard-Button.

```tsx
<ConfirmableButton
  label={t('revoke')}
  status="error"
  onConfirm={() => revokeKey.mutateAsync(key.id)}
  confirm={{ title: t('revokeTitle'), message: t('revokeMessage', { name: key.name }) }}
/>
```

Geben Sie jeder Tabelle mit Zeilenaktionen eine letzte Spalte mit der Überschrift
`<TableActionsColumnHeader />` und setzen Sie in ihre Zellen ein `TableRowActions`.
Jede Aktion hat ein `label` und ein `icon`; `tone: 'danger'` markiert
zerstörerische Aktionen, die einen eigenen letzten Abschnitt bekommen, und
`confirm` fragt nach, bevor `onPress` läuft:

```tsx
<TableHeader>
  <TableColumn isRowHeader>{t('name')}</TableColumn>
  <TableColumn><TableActionsColumnHeader /></TableColumn>
</TableHeader>
…
<TableRowActions
  itemName={server.name}
  actions={[
    { key: 'edit', label: t('edit'), icon: PencilIcon, onPress: () => edit(server) },
    {
      key: 'delete',
      label: t('delete'),
      icon: Trash2Icon,
      tone: 'danger',
      onPress: () => remove(server.id),
      confirm: { title: t('deleteTitle'), message: t('deleteMessage', { name: server.name }) },
    },
  ]}
/>
```

Bauen Sie jede Tabelle mit `DataTable`, damit alle Tabellen gleich sortieren, suchen
und blättern. Sie umhüllt die HeroUI-Tabelle und braucht **Attraccess
`2.0.0-beta.2` oder neuer**: Tragen Sie das als `attraccess.host`,
`attraccessVersion.min` und in den Bereich der Peer-Abhängigkeit ein, wenn Sie sie
nutzen. Jede Spalte hat eine `id`, einen `header` und einen `cell`-Renderer;
`sortable`-Spalten sortieren beim Klick auf die Überschrift (erster Klick
aufsteigend, zweiter absteigend, immer nur eine Spalte) und `searchable`-Spalten
durchsucht das Suchfeld, das `search` hinzufügt. Eine Spalte mit `isActions`
enthält die `TableRowActions`: Sie bleibt am rechten Rand fixiert und sortiert
nie.

```tsx
const columns: DataTableColumn<Server>[] = [
  {
    id: 'name',
    header: t('name'),
    isRowHeader: true,
    sortable: true,
    searchable: true,
    sortValue: (server) => server.name,
    cell: (server) => server.name,
  },
  {
    id: 'lastSeen',
    header: t('lastSeen'),
    sortable: true,
    className: 'hidden md:table-cell',
    sortValue: (server) => server.lastSeenAt && new Date(server.lastSeenAt),
    cell: (server) => <DateTimeDisplay date={server.lastSeenAt} />,
  },
  { id: 'actions', header: t('actions'), isActions: true, cell: (server) => <ServerActions server={server} /> },
];

<DataTable
  aria-label={t('servers')}
  columns={columns}
  rows={servers}
  search
  pageSize={25}
  defaultSort={{ column: 'name', direction: 'ascending' }}
  isLoading={isLoading}
  getRowHref={(server) => `/my-plugin/servers/${server.id}`}
  rowProps={(server) => ({ 'data-cy': `server-${server.id}` })}
/>;
```

Eine Zeile für etwas, das sich öffnen lässt, öffnet es bei einem Klick irgendwo
in der Zeile oder mit Enter. `getRowHref` macht die Zeile zu einem Link auf die
Seite des Eintrags: Er öffnet sie im selben Tab, ein Klick mit der mittleren
Maustaste oder mit Cmd/Strg öffnet sie in einem neuen Tab. Geben Sie für eine
Zeile ohne Seite `undefined` zurück. Eine Zeile, die stattdessen einen Drawer
oder ein Modal öffnet, bekommt `onAction` in `rowProps`. Geben Sie einer
Zeile nicht beides: Der Link gewinnt, und `onAction` fällt mit einer Warnung in
der Entwicklung weg. Zeilen mit Link oder Aktion bekommen den Zeiger-Cursor von
der Tabelle, setzen Sie `cursor-pointer` also nicht selbst. Bedienelemente in
einer Zelle, etwa das Menü `TableRowActions`, Schaltflächen, Schalter,
Auswahlfelder und Links, behalten ihre eigene Aktion und öffnen die Zeile nicht.
Eine Tabelle mit `renderRow` setzt `dataTableRowProps(props, href)` auf ihre
eigene `TableRow`, um dasselbe Verhalten zu bekommen, und `DataTableCell` für
jede Zelle mit einem einfachen `<a>` oder `<button>`, damit dieses
Bedienelement die Zeile nicht zusätzlich öffnet. Attraccess 2.1.0 hat
`getRowHref`, `dataTableRowProps` und `DataTableCell` eingeführt. Ein
älterer Host ignoriert `getRowHref`, seine Zeilen sind also keine Links, aber
`dataTableRowProps` und `DataTableCell` fehlen ihm: Ein Plugin, das sie verwendet, gibt 2.1.0
als Minimum an (`attraccess.host` und `attraccessVersion.min`).

Standardmäßig sortiert, filtert und blättert die Tabelle die übergebenen Zeilen
im Speicher. Texte sortieren nach Sprache und numerisch („Laser 2“ vor
„Laser 10“), Zahlen und Daten nach Wert, und leere Werte stehen immer am Ende.
Sortierung, Suchtext und Seite stehen in der URL (`sort=<spalte>:<asc|desc>`,
`q`, `page`), sodass ein Neuladen oder ein geteilter Link die Ansicht
wiederherstellt. Geben Sie jeder Tabelle ein `urlPrefix`, wenn eine Seite mehrere
zeigt, und einer Tabelle in einem Dialog `persistInUrl={false}`.

Filter deklarieren Sie mit `filters`, damit jede Tabelle sie gleich zeigt: nach
dem Suchfeld, eine Änderung springt zurück auf Seite 1, und ein leeres Ergebnis
bietet an, zurückzusetzen, was es einschränkt: **Suche zurücksetzen**, **Filter
zurücksetzen** oder **Suche und Filter zurücksetzen**. Ein Filter ist ein
beschriftetes Auswahlfeld: eine `id` (sein URL-Parameter, mit Präfix wie die
anderen, oder ein fester `urlKey`, wenn ein Link weiter funktionieren muss), ein
`label`, seine `options` und sein `defaultValue`, der nie in die URL geschrieben
wird. Ein Wert in der URL, der nicht zu den `options` gehört, gilt als Standard.
Ein Ja/Nein-Filter ist ein Auswahlfeld mit zwei Werten, kein Schalter. Im
Client-Modus entscheidet `matches(row, value)`, welche Zeilen passen; für den
Standardwert, der meist nichts filtert, wird es nicht aufgerufen. Werte in
`expandingValues` zeigen mehr Zeilen als der Standard (etwa „Archivierte
anzeigen“): Sie zählen nicht als Filter, ein leeres Ergebnis ist dort also kein
„keine Treffer“, Zurücksetzen behält sie, und im Client-Modus ist der Standard
eines solchen Filters die engere Ansicht, daher läuft `matches` auch für ihn.
Ein Editor, der für ein Auswahlfeld zu umfangreich ist,
ist ein Filter `{ kind: 'custom', content, isActive, onClear }` in einer
eigenen Zeile; `clearUrlParams` entfernt seine URL-Parameter in derselben
Änderung wie die Suche. Der Slot `toolbar` ist für andere Bedienelemente, etwa
eine Schaltfläche zum Anlegen. `smallScreenContent`, etwa eine Liste von
Karten, ersetzt die Tabelle unterhalb des Breakpoints `md`, solange es Zeilen
gibt; Lade-, Fehler- und Leerzustand kommen weiter von der Tabelle.

```tsx
const filters: DataTableFilter<Server>[] = [
  {
    id: 'status',
    label: t('status'),
    defaultValue: 'all',
    options: [
      { value: 'all', label: t('allStatuses') },
      { value: 'online', label: t('online') },
    ],
    matches: (server, value) => server.status === value,
  },
];

<DataTable aria-label={t('servers')} columns={columns} rows={servers} search filters={filters} />;
```

Für eine Liste, die die API seitenweise liefert, verbindet `useServerTableQuery`
die Tabelle mit einem generierten Abfrage-Hook. Er hält Sortierung, Suche, Filter
und Seite in der URL, schickt sie als `page`, `limit`, `search` (ohne Leerzeichen
am Rand, etwa 300 ms nach der letzten Eingabe) und `sortBy`/`sortDirection` und
liefert die Props der Tabelle: Zeilen, Gesamtzahl, Ladezustand, die bisherigen
Zeilen, solange die nächste Seite lädt, einen Fehler mit Wiederholen-Button und
die Rückkehr zur letzten Seite, wenn die angeforderte hinter dem Ende liegt.
Typisieren Sie die Spalten als `ServerDataTableColumn<Row, SortField>`: Die ID
einer `sortable`-Spalte muss eines der Sortierfelder der API sein, ebenso die
Spalte von `defaultSort`; ein Tippfehler führt also zu einem Kompilierfehler.
Übergeben Sie den Hook mit seinem Antworttyp, denn TypeScript kann ihn bei einem
generischen Hook, der als Wert übergeben wird, nicht ableiten. Eigene Parameter
gehören in `query`, als Funktion des Tabellenzustands, wenn sie aus einem Filter
kommen; `path` und `queryOptions` (etwa `enabled`) werden durchgereicht. Eine
geänderte Sortierung, Suche oder ein geänderter Filter springt zurück auf Seite 1.

```tsx
const columns: ServerDataTableColumn<Server, `${ServerSortField}`>[] = [
  { id: 'name', header: t('name'), isRowHeader: true, sortable: true, cell: (server) => server.name },
  { id: 'status', header: t('status'), cell: (server) => server.status },
];
const filters: DataTableFilter<Server>[] = [/* der Status-Filter von oben, ohne `matches` */];
const { tableProps } = useServerTableQuery(useListServers<ListServersResponse>, {
  columns,
  defaultSort: { column: 'name', direction: 'ascending' },
  filters,
  pageSize: 25,
  search: true,
  // `status` ist hier ein einfacher Text-Parameter der API; einen Enum-Parameter grenzen Sie vorher ein.
  query: (state) => (state.filters.status === 'all' ? {} : { status: state.filters.status }),
});

<DataTable {...tableProps} aria-label={t('servers')} columns={columns} search filters={filters} />;
```

Die Zeilen kommen standardmäßig aus `data` der Antwort, die Gesamtzahl aus
`total`; `selectRows` und `selectTotal` lesen andere Felder. Halten Sie einen
Selektor, der weitere Werte liest, mit `useCallback` stabil, sonst ändern sich
die Zeilen bei jedem Rendern. Jede Prop der Tabelle lässt sich nach dem Spread
überschreiben, etwa `emptyMessage`.

Eine Tabelle, deren Zeilen Sie selbst halten, bekommt denselben Fehlerzustand
von `useDataTableQuery(query, { errorMessage, resetKey })`: Der Hook nimmt das Ergebnis
der Abfrage und liefert `isLoading` und `error` für `DataTable`. Der Fehler und
seine Schaltfläche zum Wiederholen bleiben stehen, während ein neuer Versuch
oder Poll läuft, und verschwinden, sobald Daten da sind oder sich `resetKey`
(wonach die Abfrage fragt) ändert. Solange Daten angezeigt werden, ist `error`
null; dass eine Aktualisierung fehlschlug, sagen Sie selbst, etwa mit
`<StatusAlert status="warning" role="alert" title={…} />` über der Tabelle; durch
`role` lesen Screenreader die Meldung vor. `DataTableLoadError` zeigt denselben
Fehler außerhalb einer Tabelle. Den Hook, `DataTableLoadError` und `role` an
`StatusAlert` gibt es seit Attraccess 2.1.0; geben Sie diese Version als Minimum
an.

```tsx
const query = useListServers<Server[]>();
const state = useDataTableQuery(query);

<DataTable {...state} aria-label={t('servers')} columns={columns} rows={query.data} />;
```

Die Exporte `StandardModal` und `StandardDrawer` aus
`@attraccess/plugins-frontend-sdk` sind **veraltet** (Re-Exports der obigen
Komponenten); importieren Sie sie aus `@attraccess/plugins-frontend-ui`.

Jeder Host ab Attraccess 2.0 und `@attraccess/plugins-frontend-ui` 2.0 enthalten
diese Komponenten, sofern oben nichts anderes steht; das Minimum `2.0.0-0`, das ein Plugin mit SDK 2.0 ohnehin
deklariert, genügt also. Für Komponenten aus einem späteren Release heben Sie
`attraccess.host`, `attraccessVersion.min` und die Peer-Abhängigkeit entsprechend an.

### Übersetzungen und Sprachwechsel

Verwenden Sie `useTranslations` aus `@attraccess/plugins-frontend-ui` mit eigenen
englischen und deutschen Übersetzungskatalogen. Der Hook übernimmt die Sprache
des Hosts und aktualisiert Plugin-Seiten, Dialoge und Slot-Beiträge automatisch
beim Sprachwechsel. Plugins benötigen weder eigene Spracherkennung noch eine
eigene gespeicherte Sprachpräferenz.

```tsx
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';

export function DevicesPage() {
  const { t } = useTranslations({ en, de });
  return <h1>{t('title')}</h1>;
}
```

Übersetzen Sie auch Beschreibungen, Platzhalter und Barrierefreiheitsbeschriftungen.
Verwenden Sie `{{name}}` für dynamische Werte, Nachrichten der Form `{ one, many }` mit
`t('key', { count })` für Einzahl und Mehrzahl und den zurückgegebenen `language`-Wert
für Datums- und Zahlenformatierung. Fehlende deutsche Einträge fallen auf Englisch
zurück. Benutzereingaben und Protokollkennungen bleiben unverändert. Speichern Sie
für Meldungen im React-Zustand Übersetzungsschlüssel und Parameter statt bereits
übersetzter Texte, damit sie beim Sprachwechsel ebenfalls aktualisiert werden.

Interpolierte Werte werden als reiner Text eingesetzt, ein Name wie `R&D <Lab>`
erscheint also genau so, wie er eingegeben wurde; React maskiert den Text beim
Rendern. Übergeben Sie `{ escapeValues: true }` nur, wenn der übersetzte Text als HTML
eingefügt wird, etwa über `dangerouslySetInnerHTML` oder als HTML-String für eine
Fremdbibliothek. Setzen Sie unmaskierte `t()`-Ausgaben nie in `dangerouslySetInnerHTML`
ein; Code, der `t()`-Ausgaben als Markup auswertet (Tags, Markdown, Rich Text),
zählt ebenfalls als HTML. Die Option maskiert nur eingesetzte Werte: Der Katalogtext selbst und Werte
in dreifachen Klammern wie `{{{name}}}` werden nie maskiert.
`I18nTransComponent`
ordnet nur die im Katalogtext geschriebenen Tags Komponenten zu; Tag-artiger
Text in einem Wert, etwa `<bold>`, bleibt reiner Text, auch in verschachtelten
Objekten und Arrays. Seine Vorlagen dürfen Werte nur einsetzen, nicht in Helfern
vergleichen. Gespeicherte lokale Meldungen legen Sie als `{ key: 'saved', data: { name } }` ab und zeigen sie mit
`tMessage(message)` an. Wörtliche Fehlertexte des Servers lässt `tMessage` unverändert.

**Teilen Sie `@attraccess/plugins-frontend-ui` über Module Federation.** Eine eigene Kopie
würde einen separaten Sprachzustand erzeugen, und der Sprachwechsel käme nicht an:

```ts
'@attraccess/plugins-frontend-ui': {
  requiredVersion: '*', import: false, generate: false,
}
```

Die gemeinsame Konfiguration
`createPluginFederationConfig` enthält diesen Eintrag bereits. Deklarieren Sie die
Bibliothek als Peer-Abhängigkeit (`^2.0.0-0`). Jedes Plugin mit SDK 2.0 verlangt
ohnehin Attraccess ab `2.0.0-0` in `attraccess.host` und `attraccessVersion.min`,
und diese Hosts teilen die Bibliothek.

### Das Frontend verpacken

Bauen Sie das Frontend als Module-Federation-Remote, das `./plugin` bereitstellt. In `shared` muss jedes Paket des Hosts stehen, das Ihr Plugin **zur Laufzeit importiert**; dann nutzt es die Kopie des Hosts, statt eine eigene mitzubringen. Der Host teilt: `react`, `react-dom`, `react-router-dom`, `react-pluggable`, `@heroui/react`, `lucide-react`, `@tanstack/react-query` und `@attraccess/plugins-frontend-ui` (mit den Übersetzungs-Hooks).

> [!TIP]
> Führen Sie `@heroui/react` und `lucide-react` hier auf, wenn Sie der Empfehlung oben folgen. Beide sind groß; geteilt bleibt Ihr Bundle klein, und es gibt nur eine Instanz des Komponentensatzes mit dem richtigen Design.

```ts
// frontend/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';
import tailwindcss from '@tailwindcss/vite';

// Attraccess bringt diese Pakete mit; das Plugin verweist nur darauf.
const host = { singleton: true, requiredVersion: '*', import: false, generate: false };

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(), // übersetzt src/styles.css, siehe „Aussehen“ unten
    federation({
      name: 'plugin-hello-world',
      filename: 'remoteEntry.js',
      exposes: { './plugin': './src/plugin.tsx' },
      // Jedes Host-Paket, das das Plugin zur Laufzeit importiert.
      shared: {
        react: host,
        'react-dom': host,
        'react-router-dom': host,
        '@heroui/react': host,
        'lucide-react': host,
        '@tanstack/react-query': host,
        '@attraccess/plugins-frontend-ui': host,
      },
    }),
  ],
  build: {
    target: 'esnext',
    minify: false,
    cssCodeSplit: false,
    // remoteEntry.js und style.css ohne Hash in der obersten Ebene, damit das Manifest sie findet.
    assetsDir: '',
    rolldownOptions: { output: { assetFileNames: '[name][extname]' } },
  },
});
```

`rolldownOptions` heißt es ab Vite 8; bis Vite 7 schreiben Sie `rollupOptions`. Plugins im Repository und das Beispiel hello-world bekommen all das aus `createPluginFederationConfig` in `apps/plugins/scripts/vite-federation.config.mjs`.

Der Build erzeugt `frontend/remoteEntry.js` und weitere Dateien. Tragen Sie sie als `attraccess.frontend` in der `package.json` (oder als `main.frontend` in der `plugin.json`) ein.

### Aussehen: eigenes CSS mitliefern

Ihr Plugin erscheint innerhalb der Seite des Hosts, dessen Stylesheet enthält aber nur die Tailwind-Klassen, die der _Host selbst_ verwendet. Jede andere Klasse bliebe ohne Wirkung. Deshalb liefert jedes Plugin eigenes CSS mit und nennt es im Manifest (`attraccess.styles` in der `package.json`, `main.frontend.styles` in der `plugin.json`). Der Host bindet es als `<link>` ein, wenn er das Plugin lädt.

Ihre Klassen brauchen ein **Präfix** (ein kurzes, eindeutiges, etwa die Initialen Ihres Plugins). Zwei vollständige Tailwind-Builds ohne Präfix in einem Dokument stören sich gegenseitig: Ihr `.fixed` würde das `md:relative` des Hosts aufheben und das `.p-4` des Hosts Ihr `md:p-6`, weil die Rangfolge der Cascade Layers vor der Reihenfolge der Dateien gilt. Ein umschließendes Element hilft nicht, denn Drawer und Modals von HeroUI hängen direkt an `<body>`. Klassen mit Präfix funktionieren überall und kollidieren nie.

Mit Tailwind (`@tailwindcss/vite`, in der Konfiguration oben) legen Sie `src/styles.css` an und importieren sie in Ihrer `plugin.tsx`:

```css
/* Nur die Klassen, die dieses Plugin nutzt, mit Ihrem Präfix; kein Preflight, den bringt der Host mit.
   Theme-Werte werden zu --hw-*-Variablen und stören die des Hosts nicht. Die HeroUI-Werte werden nur
   referenziert, `hw:bg-surface` nutzt also direkt die CSS-Variablen des Hosts. */
@import 'tailwindcss/theme.css' prefix(hw);
@import '@heroui/styles/themes/shared/theme.css' theme(reference);
@import 'tailwindcss/utilities.css' source(none);
@source './';

/* Muss der Dunkelmodus-Variante des Hosts entsprechen. */
@custom-variant dark (&:where(.dark, .dark *));
```

Schreiben Sie dann jede Klasse mit dem Präfix; es steht ganz vorn, vor den Varianten:

```tsx
<div className="hw:flex hw:flex-col hw:gap-6 hw:p-4 hw:md:p-6">
  <h1 className="hw:text-2xl hw:font-semibold hw:dark:text-default-800">…</h1>
</div>
```

Mit `cssCodeSplit: false` und den `assetFileNames` von oben erzeugt der Build genau eine Datei `frontend/style.css`. Tragen Sie sie im Feld `styles` Ihres Manifests ein. HeroUI-_Komponenten_ brauchen das alles nicht, der Host gestaltet sie; es betrifft nur die Klassen in Ihrem eigenen Markup.

## Sitzung auf Ihrer Seite starten

Auf einer Seite oder in einem Dialog Ihres Plugins können Personen eine Sitzung starten, ohne die Seite zu verlassen.
`PluginSessionStart` zeigt dieselben Bedienelemente wie die Seite der Ressource: Einweisungen, Aufsicht, Projekte,
Notizen, Formulare, die geschätzte Dauer, Preis und Guthaben, Wartung, Übernahme, parallele Sitzungen und Rückfragen
anderer Plugins vor dem Start.

```tsx
import { PluginSessionStart } from '@attraccess/plugins-frontend-sdk';

<PluginSessionStart
  resourceId={resourceId}
  onSession={() => setStep('print')}
  fallback={<a href={`/resources/${resourceId}`}>Ressource öffnen</a>}
/>;
```

`onSession` wird aufgerufen, sobald die angemeldete Person eine laufende Sitzung auf der Ressource hat, auch wenn diese
schon lief. Die Sitzung startet der Host, nicht Ihr Plugin: Ihr Backend muss trotzdem prüfen, ob eine läuft, bevor es
etwas tut, das eine braucht. Hosts ohne diese Funktion zeigen `fallback`.

## Live-Updates

Offene Seiten können Änderungen sofort zeigen, ohne immer wieder nachzufragen. Der Host teilt dafür seine angemeldete
Live-Verbindung mit Plugins: Das Backend meldet ein Thema mit `context.liveUpdates.register` an, das Frontend folgt ihm
mit `usePluginLiveUpdates<T>`.

Themen werden pro Plugin registriert; Kennungen und Berechtigungen müssen
im Backend bei jeder Anmeldung und Erneuerung geprüft werden. Für UI-Updates ist
keine eigene SSE- oder WebSocket-Verbindung nötig.
Der optionale Callback `onUnavailable` meldet eine Themenablehnung oder eine
Transportunterbrechung. Vorhandene Werte bleiben bis zum nächsten Snapshot als
nicht verfügbar im Cache; wiederkehrendes REST-Polling ist nicht erforderlich.
Der Callback wird wie `onUpdate` und `onReconnect` bei Bereinigung und Wechsel
des Authentifizierungskontexts geschützt.
Der Host gibt Ausnahmen aus Autorisierung und Quellen nicht an den Browser weiter.
Bei `createSharedLiveSampler` bleibt die Sperre pro Kennung bis zum Abschluss
einer laufenden Abfrage bestehen, auch nach dem letzten Abmelden; neue Verbraucher
erhalten frische Werte. Der Host stellt die Verbindung bei gültigem
Sitzungswechsel desselben Benutzers ohne Löschen des Abfragecaches wieder her und
behält sie bei Abmelden/Anmelden im selben React-Batch. Plugin-Ereignisse werden
lokal nicht erneut zugestellt.
Der [Vertrag mit Beispielen](https://github.com/Attraccess/Attraccess/blob/main/docs/development/live-updates.md#plugin-live-updates)
beschreibt auch Wiederverbindung und Freigabe von Abonnements.
Die [WAGO-Abfrageintervalle](https://github.com/Attraccess/Attraccess/blob/main/docs/development/live-updates.md#wago-sampling-schedule)
listen die gemeinsamen Backend-Intervalle für alle neun WAGO-Themen auf.

## Bauen, verpacken und installieren

```mermaid
flowchart TD
  accTitle: Vom Quellcode zum laufenden Plugin
  S[Quellcode] -->|bauen| P[Ordner package/]
  P -->|npm publish| N[npm-Registry]
  P -->|zip| Z[ZIP-Datei]
  N --> I[Einstellungen → Plugins]
  Z --> I
  I -->|Jetzt neu starten| R[Plugin läuft]
```

**Als npm-Paket**

1. Bauen Sie beide Hälften in einen Ordner mit einer `package.json`. Die [`build.mjs`](https://github.com/Attraccess/Attraccess/blob/main/examples/plugin-hello-world/build.mjs) des Beispiels zeigt, wie.
2. Prüfen Sie das Paket mit `npm pack ./package` und veröffentlichen Sie es in einer npm-kompatiblen Registry.
3. Öffnen Sie **Einstellungen → Plugins → Plugin installieren → Marktplatz durchsuchen** und wählen Sie Paket und Version.
4. Prüfen Sie die angeforderten Berechtigungen und bestätigen Sie.
5. Klicken Sie im Banner **Neustart erforderlich** auf **Jetzt neu starten**. Erst danach gibt es Ihre Routen und Seiten.

**Als ZIP-Datei**

1. Bauen Sie wie oben und legen Sie die `plugin.json` neben die gebauten Ordner.
2. Packen Sie den **Inhalt** des Ordners in eine ZIP-Datei.
3. Laden Sie sie unter **Einstellungen → Plugins → Plugin installieren → ZIP-Datei hochladen** hoch und starten Sie neu.

Attraccess führt die npm-Skripte eines Pakets nie aus; liefern Sie also fertig gebaute Dateien. Updates, Entfernen und Fehlermeldungen erklärt [Plugins installieren](plugins/installing-plugins.md).

## Offizielle und Community-Plugins

Plugin-Pakete gelten zunächst als Community. Offiziell nennt Attraccess ein Paket nur, wenn es aus der öffentlichen npm-Registry (`https://registry.npmjs.org`) installiert ist und sein Name mit `@attraccess/plugin-` beginnt. npm lässt nur Mitglieder der npm-Organisation `attraccess` unter `@attraccess` veröffentlichen; deshalb belegt der Name die Herkunft. Angaben im Paket (etwa ein Feld `official`) ändern daran nichts, und derselbe Name aus einer anderen Registry oder einem Spiegel bleibt Community. Die Regel steht in `apps/api/src/plugin-system/plugin-classification.service.ts`.

Offizielle Pakete veröffentlichen die GitHub-Actions-Workflows dieses Repositorys über npm Trusted Publishing. Jede Version trägt so einen Herkunftsnachweis, der sie mit dem Commit und dem Workflow verknüpft, der sie gebaut hat. Offiziell heißt: von Attraccess gepflegt. Es bedeutet weder eine Sandbox noch eine Sicherheitsgarantie. Prüfen Sie vor der Installation trotzdem Quelle und angeforderte Berechtigungen.

## Erstanbieter-Plugins (nx-Apps in diesem Repo)

Plugins von Dritten sind eigenständige Pakete mit eigener `build.mjs` (siehe [`examples/plugin-hello-world`](https://github.com/Attraccess/Attraccess/tree/main/examples/plugin-hello-world)). Plugins, die **innerhalb dieses Monorepos** gepflegt werden, sind vollwertige **nx-Apps** und teilen sich Werkzeuge, Cache und CI des Workspaces.

**Konvention:**

- **Ablageort:** ein Verzeichnis je Plugin unter `apps/plugins/<name>/`, mit demselben Aufbau wie jedes Plugin (`package.json`, `backend/plugin.ts`, `frontend/src/plugin.tsx`, …).
- **nx-Tag:** Jede Plugin-App ist in ihrer `project.json` mit **`type:plugin`** getaggt. Der `plugins`-Job der CI testet und packt alle Plugin-Apps (Auswahl über diesen Tag); der allgemeine Build überspringt sie deshalb. Lint und Typecheck schließen sie ein. Die Ausschlüsse stehen zentral in `scripts/ci/ci-nx-exclude.mjs`. Alle Plugin-Apps auflisten:

  ```bash
  pnpm nx show projects --projects=tag:type:plugin
  ```

- **Build-Rezept:** Die Schritte mit esbuild, Vite und npm pack von oben teilen sich die Plugin-Apps über `apps/plugins/scripts/` (`esbuild-backend.mjs`, `vite-federation.config.mjs`, `verify-packed-plugin.mjs`). Die `project.json` jedes Plugins macht daraus nx-Targets.

  Für die lokale Entwicklung baut und installiert `pnpm serve --with-plugin=shelly` Plugins, bevor die Server starten. In eine laufende Umgebung installieren Sie eines so:

  ```bash
  pnpm nx install-dev plugin-shelly
  ```

  Jede Plugin-App hat dieses Target. `install-dev` hängt von `build` ab und kopiert den Inhalt von `package/` nach `storage/plugins/<Manifest-Name>/`. Die bisherige lokale Installation wird ersetzt, veraltete Dateien verschwinden, andere Plugins bleiben erhalten. `PLUGIN_DIR` hat Vorrang vor `STORAGE_ROOT`, jeweils aus der Umgebung oder der `.env` des Workspaces; relative Pfade beziehen sich auf das Workspace-Verzeichnis. Starten Sie eine laufende API danach neu. Das Target überwacht die Quellen nicht: Führen Sie es nach jeder Änderung erneut aus.

  | Target           | Ergebnis                                                                            |
  | ---------------- | ----------------------------------------------------------------------------------- |
  | `build-backend`  | `package/dist/index.js` (esbuild, CommonJS, Host-Pakete externalisiert)             |
  | `build-frontend` | `package/frontend/remoteEntry.js` (Vite-Federation-Remote)                          |
  | `build`          | legt `package.json` und `plugin.json` in `package/` ab (hängt von beiden Builds ab) |
  | `zip`            | `dist/plugin-<name>.zip`, zum Hochladen in der Oberfläche (nicht für Matter)        |
  | `pack`           | `dist/*.tgz`, das npm-Paket (hängt von `build` ab)                                  |
  | `pack-test`      | prüft den gepackten Tarball und lädt sein Backend                                   |
  | `publish`        | veröffentlicht eine neue Paketversion auf npm                                       |

  ```bash
  # Eine einzelne Plugin-App bauen und packen:
  pnpm nx pack plugin-rabbitmq
  # Eine ZIP für den Upload in der Oberfläche bauen:
  pnpm nx zip plugin-rabbitmq
  # … oder alle Plugin-Apps auf einmal:
  pnpm nx run-many --target=pack --projects=tag:type:plugin
  # … oder ZIPs für alle Plugin-Apps:
  pnpm nx run-many --target=zip --projects=tag:type:plugin
  ```

- **CI:** Pull Requests testen und packen jede Plugin-App. Was veröffentlicht wird, richtet sich danach, was npm hat, nicht nach den gepushten Commits (`apps/plugins/scripts/plugin-publish-plan.mjs`). Jedes veröffentlichte Manifest nennt in `gitHead` den Commit, aus dem es gebaut wurde (ersatzweise in `attraccess.publishedCommit`). Der Plan liest je Plugin den Commit am Dist-Tag des Kanals und veröffentlicht nur, wenn sich die Eingaben des Plugins (eigene Dateien, die SDK-Bibliotheken, weitere Nx-Eingaben) seitdem geändert haben. Ein nie veröffentlichtes Plugin oder eines ohne bekannten Commit wird immer veröffentlicht. Änderungen aus einem fehlgeschlagenen Lauf nimmt deshalb der nächste grüne mit, und ein älterer, spät fertiger Lauf setzt nie ein Tag zurück.
  - **Nightly** (main, einmal pro Woche, wenn alle Build-, Test- und Hardware-Prüfungen bestanden sind und der Owner den Lauf freigegeben hat) veröffentlicht die Version aus der `package.json` ohne Prerelease-Zusatz plus `-nightly.<run>.<attempt>` (z. B. `0.2.0-nightly.1180.1`) unter `next`, zusammen mit dem Image `nightly-<sha>`.
  - **Release** veröffentlicht die Version aus der `package.json` ohne Prerelease-Zusatz (aus `0.2.0-alpha.0` wird `0.2.0`) unter `latest`. Vor dem ersten Veröffentlichen prüft das Release alle geplanten Versionen. Gibt es eine schon, erhöhen Sie die Major-, Minor- oder Patch-Nummer dieses Plugins; nur den Prerelease-Zusatz zu ändern, genügt nicht. Setzen Sie das Plugin nach einem Release auf die nächste Prerelease-Version (z. B. `0.2.1-alpha.0`), damit Nightlies über der veröffentlichten Version einsortiert werden. Der Job `plugins` des Releases prüft, packt und testet die Plugins, während die Hardware-Tests laufen, und beginnt mit `--dry-run --check`: Er scheitert innerhalb von Minuten, wenn eine geplante Version schon existiert oder ein geplantes Plugin noch nie auf npm war. Die CI veröffentlicht über npm Trusted Publishing, das npm nur für vorhandene Pakete einrichtet. Veröffentlichen Sie ein neues Plugin deshalb einmal von Hand (mit einer anderen Version als der des Releases, ein Prerelease genügt) und richten Sie Trusted Publishing ein, mit erlaubtem `npm publish`: für `docker-nightly-latest.yml` mit der Umgebung `nightly-publish`, unmittelbar bevor der Owner sein erstes Nightly freigibt, und für `release.yml` mit der Umgebung `release-publish`, unmittelbar vor seinem ersten Release. npm verwirft einen Eintrag, über den nicht innerhalb von 2 Tagen veröffentlicht wird ([Publishing environments](https://github.com/Attraccess/Attraccess/blob/main/CONTRIBUTING.md#publishing-environments)). Nur der Job `publish-plugins` veröffentlicht, nachdem die Hardware-Tests und der Job `plugins` bestanden sind.
  - Die Tags erklärt der Abschnitt [Release-Kanäle](plugins/installing-plugins.md#release-kanäle).
  - **Ladeprüfung der Pakete:** Der `plugins`-Job von Pull Requests, Nightlies und Releases führt nach dem Packen auch `pnpm nx run api:verify-packed-plugins` aus. Sie installiert jeden gepackten Plugin-Tarball unter seinem npm-Paketnamen (`@attraccess/plugin-<name>`) über den npm-Installationsweg des Hosts, startet einen echten API-Host auf PostgreSQL (Core- und Plugin-Migrationen, Plugin-Erkennung, `AppModule`) und schlägt fehl, wenn ein Plugin nicht den Zustand „geladen“ erreicht. Lizenzpflichtige Plugins laden, weil die Prüfung die von ihnen deklarierten Lizenzmodule gewährt; ihre Storage-Kompilierung und Migrationen laufen also trotzdem. `pack-test` prüft nur den Tarball und sieht daher nicht, was ein Host bei Installation oder Laden ablehnt. Die `publish-plugins`-Jobs von Nightly und Release laufen erst, wenn sie bestanden wurde. Lokal führen Sie sie nach `pnpm nx run-many --target=pack --projects=tag:type:plugin` aus; sie braucht PostgreSQL und eine administrative `TEST_DATABASE_URL`.
  - **Prüfung der veröffentlichten Pakete:** `pnpm nx run api:verify-published-plugins --dist-tag=<tag>` führt dieselbe Installations- und Startprüfung mit den Builds aus, auf die ein Dist-Tag auf npm zeigt, also mit dem, was Nutzer aus dem Marktplatz erhalten. Ein Paket, das aus einem älteren Commit veröffentlicht wurde, kann der aktuelle Host ablehnen. Ein Paket oder Dist-Tag, das es auf npm nicht gibt, wird übersprungen und genannt. Der nächtliche Workflow prüft nach `publish-plugins` jedes Dist-Tag in einem eigenen Job, „Check published plugin packages (next)“ und „(latest)“; diese Jobs blockieren keine Veröffentlichung, färben den Lauf aber rot. Sind die Builds auf npm solche, die der Host von main ablehnt (zum Beispiel nach einer geänderten Speicherregel), schlägt die Prüfung dieses Dist-Tags in jedem nächtlichen Lauf fehl, der veröffentlicht, bis ein Release Builds veröffentlicht, die er lädt; ein geplanter Lauf auf einem bereits veröffentlichten Commit überspringt die Prüfung. Das Release prüft `latest` in einem eigenen Job, „Check published plugin packages“, nach dem Job `publish-plugins` und mit reinen Leserechten; die Image-Builds warten auf ihn. Nach einer Veröffentlichung wartet die Prüfung (bis zu 10 Minuten), bis npm die ersetzte Version nicht mehr ausliefert, denn der Cache von npm kann einige Minuten nachhängen. Sie schlägt fehl, wenn die Liste der im Lauf veröffentlichten Plugins auf dem Weg von `publish-plugins` verloren geht oder unvollständig ankommt, denn sonst könnte die Prüfung mit den vorherigen Builds bestehen.
  - Den Plan sehen Sie lokal gegen die echte Registry mit `node apps/plugins/scripts/plugin-publish-plan.mjs --channel=next --dry-run` (oder `--channel=latest`). `--out=plan.json` schreibt ihn maschinenlesbar, und `--check` schlägt wie das Release auch bei einem Plugin fehl, das npm noch nicht kennt.

## Siehe auch

- [Ihr erstes Plugin](plugins/first-plugin.md): das Beispiel bauen und installieren
- [Plugins Überblick](plugins/overview.md): Was sind Plugins?
- [Plugins installieren](plugins/installing-plugins.md): Plugins hochladen und verwalten
- [Quellcode des Beispiels](https://github.com/Attraccess/Attraccess/tree/main/examples/plugin-hello-world): der Code von `plugin-hello-world`
- [Entwicklerhandbuch](developer/overview.md): Architektur und Entwicklung von Attraccess
- [API-Referenz](developer/api-reference.md): die REST-API von Attraccess
