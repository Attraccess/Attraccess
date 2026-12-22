# API-Referenz

<!-- llms-description: Beschreibt die REST-API mit OpenAPI-Dokumentation, generiertem API-Client und React-Query-Hooks, Authentifizierung und wichtigen Modulen. -->

Attraccess stellt eine REST-API für alle Operationen bereit. Die API ist vollständig mit der OpenAPI-(Swagger-)Spezifikation dokumentiert.

## Interaktive API-Dokumentation

Die Swagger-Oberfläche ist auf jeder laufenden Attraccess-Instanz verfügbar unter:

```
https://ihre-attraccess-instanz/api
```

Im Entwicklungsmodus typischerweise unter:

```
http://localhost:3000/api
```

<!-- TODO: Screenshot der Swagger-Oberfläche -->

Die Swagger-Oberfläche ermöglicht es Ihnen, alle Endpunkte zu durchsuchen, Anfrage-/Antwort-Schemas einzusehen und API-Aufrufe direkt im Browser auszuprobieren.

## Generierter API-Client

Das Projekt enthält einen vorgenerierten TypeScript-API-Client in der Bibliothek `libs/api-client`. Dieser Client wird automatisch aus der OpenAPI-Spezifikation des Backends generiert.

**Speicherort:** `libs/api-client/src/generated/Api.ts`

Der API-Client bietet typsichere Methoden für alle Endpunkte, sodass Sie keine HTTP-Aufrufe manuell schreiben müssen.

## Generierte React-Query-Hooks

Für das React-Frontend werden TanStack-Query-Hooks automatisch in der Bibliothek `libs/react-query-client` generiert.

**Wichtige Dateien:**

| Datei            | Beschreibung                          |
| ---------------- | ------------------------------------- |
| `schemas.gen.ts` | Generierte Anfrage-/Antwort-Schemas   |
| `types.gen.ts`   | Generierte TypeScript-Typdefinitionen |

Diese Hooks übernehmen Datenabruf, Caching und Zustandsverwaltung automatisch.

## Authentifizierung

Die API verwendet **Session-Cookies** zur Authentifizierung. Wenn Sie sich über den Endpunkt `/api/auth/login` anmelden, wird ein Session-Cookie gesetzt. Dieses Cookie wird bei allen nachfolgenden Anfragen mitgesendet.

> [!NOTE]
> Im Vite-Entwicklungssetup leitet das Frontend alle `/api`-Anfragen an das Backend weiter, sodass Cookies nahtlos über denselben Ursprung funktionieren.

### Konten ändern

| Route                              | Wer                                  | Hinweise                                                                                                                                    |
| ---------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/users/me/password`      | Nur Sitzung                          | Body: `currentPassword`, `password` und bei aktivierter Zwei-Faktor-Authentifizierung `twoFactorCode`. Beendet alle anderen Sitzungen.      |
| `PATCH /api/users/me/email`        | Nur Sitzung                          | Body: `email` und `identityCheck`.                                                                                                          |
| `GET /api/users/me/identity-check` | Nur Sitzung                          | Womit sich der Benutzer ausweisen kann: `password`, `passkey` oder `sso`. Das Hinzufügen eines Passkeys verwendet dasselbe `identityCheck`. |
| `POST /api/users/:id/password`     | `users.update`                       | Die eigene ID ergibt `400 ChangeOwnPasswordUseSelfEndpoint`.                                                                                |
| `PATCH /api/users/:id/email`       | `users.update`, kein MCP-Werkzeug    | Die eigene ID ergibt `400 ChangeOwnEmailUseSelfEndpoint`.                                                                                   |
| `DELETE /api/users/:id`            | `users.delete`                       |                                                                                                                                             |
| `/api/auth/two-factor/policy`      | Sitzung und `system.settings.manage` | Liest (`GET`) und ändert (`POST`) die Zwei-Faktor-Richtlinie.                                                                               |

Die drei Routen mit `:id` antworten mit `403 UserPermissionsExceedYourOwn`, wenn der Benutzer eine Berechtigung hat, die dem Aufrufer fehlt. Ein API-Token wird an seiner eigenen Berechtigungsliste gemessen: Nur mit `users.update` kann es kein Passwort eines Benutzers setzen, der `resources.read` hat. Fehlgeschlagene Identitätsprüfungen ergeben `403`, nie `401`; ein gesperrtes Konto ergibt `423` mit `Retry-After`.

## Wichtige API-Module

| Modul         | Basispfad        | Beschreibung                                                              |
| ------------- | ---------------- | ------------------------------------------------------------------------- |
| **Auth**      | `/api/auth`      | Anmeldung, Abmeldung, Registrierung, SSO                                  |
| **Users**     | `/api/users`     | Benutzerverwaltung                                                        |
| **Resources** | `/api/resources` | Ressourcen-CRUD, Nutzungssitzungen                                        |
| **Projects**  | `/api/projects`  | Projektverwaltung                                                         |
| **Settings**  | `/api/settings`  | Systemkonfiguration                                                       |
| **Attractap** | `/api/attractap` | RFID-Leser-Verwaltung                                                     |
| **MQTT**      | `/api/mqtt`      | MQTT-Server-Konfiguration                                                 |
| **Geräte**    | `/api/devices`   | Alle Geräte; `/api/devices/http` und `/api/devices/mqtt` für Ihre eigenen |
| **Billing**   | `/api/billing`   | Abrechnung und Transaktionen                                              |
| **Plugins**   | `/api/plugins`   | Plugin-Verwaltung                                                         |

## Attractap-WebSocket: Sitzung beenden

Der authentifizierte Leser sendet ein `EVENT` mit `data.type: "STOP_RESOURCE_USAGE_SESSION"` und `data.payload: { resourceId: number, requestId?: number }`. Die Antwort nutzt denselben Ereignistyp und übernimmt die optionale Anfrage-ID. Pflichtformulare verschieben das Beenden und die Erfolgsantwort bis zum Absenden. Fehler liefern `error: string` statt einer Erfolgsantwort. Ein abgelehntes Beenden antwortet nur mit einem Code: `SESSION_ALREADY_ENDED` (die benannte eigene Sitzung und jede Fortsetzung davon sind beendet; nichts wurde beendet), `SESSION_CHANGE_IN_PROGRESS` (ein Projektwechsel steht aus oder ein anderer Start oder Stopp hält die Maschine noch; erneut versuchen), `MachineBusyError` (die Maschine war zu lange beschäftigt; erneut versuchen), `SessionChangeInterruptedError` (der Server wurde während einer Sitzungsänderung neu gestartet; nichts wurde erfasst), `SESSION_NOT_ACTIVE` (die benannte oder einzige Sitzung läuft nicht mehr), `NoOwnActiveSessionError` (der Karteninhaber hat auf einer geteilten Maschine keine eigene Sitzung; die zu beendende Sitzung wählen), `NOT_ALLOWED_TO_END_SESSION`, `USER_NOT_FOUND`, die Codes der Endformulare oder `STOP_FAILED` für alles andere (die Meldung steht im Server-Log). Nach `SESSION_ALREADY_ENDED`, `SESSION_NOT_ACTIVE` und den wiederholbaren Codes erhält der Leser zusätzlich eine neue Zeile der Ressource. Die Web-Endpunkte behalten ihre Meldungen.

Bei Erfolg enthält die Antwort `success: true` und `endedOwnSession: boolean`: Der Eigentümer der beendeten Nutzung wird mit dem authentifizierten Akteur verglichen. `durationSeconds?: number` ist die vergangene Sitzungszeit aus den gespeicherten Start-/Endzeitpunkten, auf ganze Sekunden abgerundet und mindestens null. Ungültige oder fehlende Zeitpunkte lassen das Feld entfallen. Dies ist weder Betriebszeit noch abgerechnete Zeit.

`billingSummary?: { amount: number, total: string }` erscheint nur für eine eigene Gebühr ungleich null. `amount` nutzt die Datenbank-Währungseinheiten; `total` ist der bestehende formatierte Währungs-/Credits-Text und wird unverändert angezeigt. Ein Fehler beim Laden der Gebühr macht das erfolgreiche Beenden nicht zum Fehler und entfernt Dauer/Eigentümer nicht. Neue Firmware akzeptiert ganze Dauern von 0–4294967295 und nutzt die bisherige Rückmeldung bei fehlenden oder ungültigen Zusammenfassungsdaten. Ältere Firmware ignoriert die zusätzlichen Felder.

```json
{
  "event": "EVENT",
  "data": {
    "type": "STOP_RESOURCE_USAGE_SESSION",
    "payload": {
      "success": true,
      "requestId": 42,
      "endedOwnSession": true,
      "durationSeconds": 1440,
      "billingSummary": { "amount": 290, "total": "2,90 EUR" }
    }
  }
}
```

Antwort ohne Gebühr (einschließlich Nullbeträgen):

```json
{
  "event": "EVENT",
  "data": {
    "type": "STOP_RESOURCE_USAGE_SESSION",
    "payload": { "success": true, "requestId": 43, "endedOwnSession": true, "durationSeconds": 1440 }
  }
}
```

**Wartungsabfrage.** Ein Leser, der „Ist die Maschine in Ordnung?“ gefragt und „Wartung nötig“ als Antwort bekommen hat, ergänzt den STOP-Payload um `maintenanceRequest: { reason: string }` (3–2000 Zeichen) und sendet dieselbe Antwort mit dem STOP nach den Endformularen erneut. Der Server legt die Anfrage im Namen der Karteninhaberin oder des Karteninhabers erst an, wenn die Sitzung beendet ist; ein fehlgeschlagenes Beenden legt nichts an. Die Erfolgsantwort enthält dann `maintenanceRequestFiled: boolean`. Der Wert ist `false` ohne das Lizenzmodul für Wartung, bei einem ungültigen Grund oder wenn das Anlegen fehlschlug; die Sitzung ist trotzdem beendet. Ohne `maintenanceRequest` fehlt das Feld. Der Web-Aufruf zum Beenden (`PUT /api/resources/{resourceId}/usage/end`) nimmt dasselbe `maintenanceRequest` an und antwortet mit demselben Feld; anders als der STOP des Lesers lehnt er einen Grund außerhalb von 3–2000 Zeichen mit `400` ab, und die Sitzung läuft weiter. Der Server verlangt die Antwort nie.

## Attractap-WebSocket: Problem melden

Der Leser sendet `data.type: "CREATE_MAINTENANCE_REQUEST"` mit `data.payload: { resourceId: number, reason: string, requestId?: number }`, während eine Karte angemeldet ist. Der Server legt für diese Person eine Wartungsanfrage an, wie `POST /api/resources/{resourceId}/maintenance-requests`, mit denselben Benachrichtigungen. Er antwortet mit demselben Ereignistyp, der übernommenen Anfrage-ID und entweder `success: true` oder `error: string`: den Codes der anderen Leser-Aktionen (zum Beispiel `RESOURCE_NOT_ASSOCIATED_WITH_READER` oder `USER_NOT_AUTHENTICATED`), `MAINTENANCE_NOT_LICENSED`, `RESOURCE_NOT_FOUND` (die Person darf die Ressource nicht sehen, wie in der Web-App), `INVALID_REASON` (nicht 3–2000 Zeichen) oder `REQUEST_FAILED`.

Die Ressourcenliste sagt der angemeldeten Karte je Ressource, ob das angeboten wird: `canRequestMaintenance` (Lizenzmodul für Wartung, die Person darf die Ressource sehen und kann ihre Wartung nicht selbst verwalten) und `askMaintenanceCheckOnEnd` (`canRequestMaintenance` und die Ressourceneinstellung `askMaintenanceCheckOnSessionEnd`).

## Attractap-WebSocket: Wartung, Problemmeldungen und Störungen

Ein Server, der das unterstützt, meldet `capabilities.maintenance: true` in `READER_AUTHENTICATED`; ein Leser meldet dasselbe in `READER_FIRMWARE_INFO`. Nur solche Leser erhalten die folgenden Listenfelder. Alle Anfragen brauchen eine angemeldete Karte und enthalten `resourceId`, `requestId` und `cardSessionId`; die Antwort hat denselben Ereignistyp, wiederholt `requestId` und enthält entweder `success: true` oder `error`. Sie wiederholt auch `resourceId`, außer bei den allgemeinen Ablehnungen jeder Leseraktion, zum Beispiel `USER_NOT_AUTHENTICATED`. Der Server prüft Berechtigung, Sichtbarkeit und Lizenz bei jeder Anfrage erneut: Starten, Beenden und Meldungen brauchen das Lizenzmodul für Wartung und das Recht, die Wartung der Ressource zu verwalten, das Entfernen einer Störung nur dieses Recht.

`RESOURCE_LIST` enthält je Ressource zusätzlich:

| Feld                    | Für wen                                            | Inhalt                                                                                                                                                                                                                       |
| ----------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maintenance`           | alle, während einer Wartung                        | `count`, `reason` (höchstens 160 Zeichen; mehrere Gründe durch Zeilenumbrüche getrennt; leer ohne Grund), `reasonShortened`, `startTime`, `endTime` (ISO, `null` wenn offen), jeweils mit `…UtcOffsetMinutes`, und `overdue` |
| `maintenanceManagement` | die angemeldete Person, die Wartung verwalten darf | `licensed`, `openReports` und `newestReportAgeSeconds` (oder `null`)                                                                                                                                                         |

| Ereignis                     | Anfrage                                            | Antwort                                                                                                                            |
| ---------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `MAINTENANCE_DETAILS`        | –                                                  | `maintenances` (`id`, ganzer `reason`, Zeiten, `overdue`) und `faults` (`id`, `name`, `text`, `reportedAt`); für alle Angemeldeten |
| `START_MAINTENANCE`          | `reason?`, `expectedDurationMinutes?`, `reportId?` | `success`. Mit `reportId` wird die Meldung zur Wartung; ohne `reason` ist ihr ganzer Text der Grund                                |
| `FINISH_MAINTENANCE`         | `maintenanceId`                                    | `activeMaintenances`, `remainingFaults`, `firstFault?`                                                                             |
| `MAINTENANCE_REPORTS`        | `page?`                                            | `page`, `limit`, `total` und `reports` (`id`, gekürzter `text`, `reporter`, `createdAt`)                                           |
| `MAINTENANCE_REPORT`         | `reportId`                                         | `report` mit dem ganzen `text`                                                                                                     |
| `DISMISS_MAINTENANCE_REPORT` | `reportId`                                         | `openReports`                                                                                                                      |
| `CLEAR_RESOURCE_FAULT`       | `faultId`                                          | wie `FINISH_MAINTENANCE`                                                                                                           |

Fehlercodes: `MAINTENANCE_NOT_LICENSED`, `MAINTENANCE_NOT_ALLOWED`, `RESOURCE_NOT_FOUND`, `MAINTENANCE_ALREADY_ACTIVE`, `MAINTENANCE_ALREADY_FINISHED`, `MAINTENANCE_REPORT_RESOLVED`, `FAULT_NOT_FOUND`, `INVALID_REASON`, `INVALID_PARAMS`, `REQUEST_FAILED` und die Codes der anderen Leseraktionen. Wer die eigene Aktion innerhalb von zwei Minuten wiederholt, weil die Antwort verloren ging, erhält `success: true`; nichts geschieht doppelt (ein Start gilt nur mit demselben Grund und derselben Dauer als Wiederholung). Nur ein wiederholtes `CLEAR_RESOURCE_FAULT` erhält `FAULT_NOT_FOUND`: Die Störung ist dann schon entfernt.

## Attractap-WebSocket: Einweisungen und Anleitung

Ein Leser meldet `introductions: true` und `documentation: true` in den Fähigkeiten von `READER_FIRMWARE_INFO`. Nur solche Leser erhalten die folgenden Listenfelder; ein Leser bietet eine Aktion nur an, wenn ihr Feld vorhanden ist. Alle Anfragen brauchen eine angemeldete Karte und enthalten `resourceId`, `requestId` und `cardSessionId`; die Antwort hat denselben Ereignistyp, wiederholt `requestId` und enthält `resourceId` mit dem Ergebnis oder `error`. Ein Fehler der ersten Prüfungen (Ressource an diesem Leser, angemeldete Person) kann ohne `resourceId` kommen. Der Server prüft Berechtigung, Sichtbarkeit und Ziel bei jeder Anfrage erneut.

`RESOURCE_LIST` enthält je Ressource zusätzlich:

| Feld                     | Für wen                                              | Inhalt                                                                                                                                                                        |
| ------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `introductionRequest`    | die angemeldete Person ohne Einweisung               | `state` (`allowed`, `nobody` ohne Einweiser, `denied`), `receivers` (höchstens 8 Namen), `receiverCount`, `requestedAt` und `requestedAtUtcOffsetMinutes` der letzten Anfrage |
| `introductionManagement` | die angemeldete Person, die einweisen darf           | `groups` (`id`, `name`, `resourceCount`), für die sie einweisen darf                                                                                                          |
| `hasDocumentation`       | die angemeldete Person, die die Ressource sehen darf | `true`, wenn ein Text oder ein Link hinterlegt ist                                                                                                                            |

Jede Ressource in `RESOURCE_LIST` trägt `imageVersion`: eine kurze Zeichenfolge, die sich ändert, sobald sich das Bild der Ressource ändert, und leer ist, wenn es keines gibt. Der Reader holt das Bild mit `GET_RESOURCE_IMAGE`, Stück für Stück (`offset` ist die Zahl der Bytes, die er schon hat), und lädt es erneut, wenn die Version abweicht. Eine Antwort mit `error: "IMAGE_NOT_AVAILABLE"` und `stale: true` bedeutet, dass die Version veraltet ist; die nächste `RESOURCE_LIST` hat die neue. Der Server schneidet jede Variante um das Hauptobjekt des Bildes, der Reader muss also nicht weiter skalieren.

| Ereignis                     | Anfrage                                      | Antwort                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REQUEST_INTRODUCTION`       | `message`, `attempt?`                        | `success`, `requestedAt`, `requestedAtUtcOffsetMinutes`                                                                                                                                                                                                                                                                                                          |
| `CONFIRM_INTRODUCTION_GRANT` | `grantId`, `groupId?`                        | `success`, `alreadyIntroduced`                                                                                                                                                                                                                                                                                                                                   |
| `START_MASS_INTRODUCTION`    | `groupId?`                                   | `success`; der Scan-Bildschirm selbst kommt als `MASS_INTRODUCTION_START`                                                                                                                                                                                                                                                                                        |
| `GET_DOCUMENTATION`          | `page?`, `version?`                          | `kind: "url"` mit `url` und `qrUrl` oder `kind: "markdown"` mit `version`, `truncated`, `pages` (nur ohne `page`), `page`, `blocks` und `links`; beide mit `webUrl` (oder `null`)                                                                                                                                                                                |
| `GET_DOCUMENTATION_IMAGE`    | `version`, `image`, `offset`                 | `image`, `offset`, `size`, `width`, `height` und `data`: bis zu 12 KB eines Baseline-JPEG als Base64. `image` ist eine Nummer aus dem Text, nie eine Adresse                                                                                                                                                                                                     |
| `GET_RESOURCE_IMAGE`         | `resourceId`, `variant`, `version`, `offset` | `offset`, `size` und `data`: bis zu 12 KB eines Baseline-JPEG als Base64. `variant` ist `thumb` (72 x 72), `badge` (136 x 136), `banner` (480 x 190) oder `background` (480 x 480); `version` ist das `imageVersion` der Ressource. Ein Reader darf die Bilder der Ressourcen in seiner Liste anfragen, auch ohne angemeldete Person; sonst `RESOURCE_NOT_FOUND` |

Die Karte der anderen Person ist ein gewöhnliches `CARD_DETECTED` mit `purpose: "introduction-grant"`, `resourceId` und `cardSessionId`. Der Server prüft die Karte und antwortet mit `INTRODUCTION_GRANT_CARD`, das `grantId` und `displayName` oder `error` enthält. Bis `CONFIRM_INTRODUCTION_GRANT` wird nichts gespeichert; eine `grantId` gilt fünf Minuten, nur auf dieser Verbindung und nur für diesen Einweiser.

Bei einer am Leser gestarteten Sammeleinweisung enthält `MASS_INTRODUCTION_START` zusätzlich `startedAtReader: true` und alles für die Teilnahme mit dem Handy (`joinUrl`, `codes`, `codeChangesInMs` für den ersten und `codePeriodMs` für jeden weiteren Code). `MASS_INTRODUCTION_UPDATE` meldet Personen, die mit dem Handy teilnehmen, und `MASS_INTRODUCTION_FINISH` mit `sessionId` beendet sie überall. `MASS_INTRODUCTION_END` enthält dann die Zusammenfassung: `participantCount` und `participants` (höchstens 8, jeweils mit `displayName` und `alreadyIntroduced`).

Ein Leser, der auf `REQUEST_INTRODUCTION` keine Antwort bekam, wiederholt die Anfrage mit derselben Nummer in `attempt`, damit die Nachricht nur einmal gesendet wird. `qrUrl`, auch in jedem Eintrag von `links`, ist die Adresse für den QR-Code: die Adresse selbst oder `webUrl`, wenn sie dafür zu lang ist. Text, der für einen Leser zu groß oder zu aufwendig ist, wird wie ein Link auf `webUrl` beantwortet.

Fehlercodes: `NO_INTRODUCER`, `INVALID_MESSAGE`, `RATE_LIMITED`, `NOT_AUTHORIZED`, `OWN_CARD`, `CARD_NOT_FOUND`, `CARD_NOT_ACTIVE`, `UID_ONLY_CARDS_DISABLED`, `GRANT_EXPIRED`, `READER_BUSY`, `NO_DOCUMENTATION`, `DOCUMENTATION_CHANGED` (ohne `version` neu beginnen), `PAGE_NOT_FOUND`, `IMAGE_NOT_AVAILABLE`, `INVALID_VARIANT`, `RESOURCE_NOT_FOUND`, `INVALID_PARAMS`, `REQUEST_FAILED` und die Codes der anderen Leseraktionen.

## Sitzungsdauer und Verlängerung

Maschinen können eine **maximale Sitzungsdauer** haben und eine **Dauerschätzung verlangen** (Ressourcenfelder `maxSessionDurationMinutes`, `requireSessionDurationEstimate` und `defaultSessionDurationEstimateMinutes`; nur Maschinen, Türen ignorieren sie). Eine Sitzung speichert ihr Ende beim Start: `autoEndAt` (wann der Server sie beendet), `maxAutoEndAt` (das späteste Ende, auf das verlängert werden kann; `null` ohne maximale Sitzungsdauer, dann gilt die Grenze von 30 Tagen) und `estimatedDurationMinutes`. Spätere Änderungen der Ressourceneinstellungen ändern laufende Sitzungen nicht.

**Starten.** `POST /api/resources/{resourceId}/usage/start` akzeptiert das optionale `estimatedDurationMinutes` (1–43200). Bei Ressourcen ohne verlangte Schätzung wird es ignoriert. Fehler sind `400` mit einem maschinenlesbaren `code`:

| Code                                        | Bedeutung                                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_DURATION_ESTIMATE_REQUIRED`        | Die Ressource verlangt eine Schätzung und die Anfrage hat keine. Der Body nennt `maxSessionDurationMinutes` (oder `null`). |
| `SESSION_DURATION_ESTIMATE_EXCEEDS_MAXIMUM` | Die Schätzung liegt über der maximalen Sitzungsdauer.                                                                      |

> [!WARNING]
> API-Token- und MCP-Clients, die Sitzungen starten, scheitern mit `SESSION_DURATION_ESTIMATE_REQUIRED` bei jeder Ressource, bei der ein Admin **Dauerschätzung verlangen** einschaltet. Senden Sie dort `estimatedDurationMinutes`. Das gilt auch für eine Anfrage auf einen beaufsichtigten Start (`POST /api/resources/{resourceId}/usage/supervision/request`): Der Server prüft die Schätzung bei der Anfrage, nicht erst bei der Freigabe durch die Aufsicht.

**Verlängern.** `POST /api/resources/{resourceId}/usage/extend` verschiebt `autoEndAt` nach hinten. Der Body enthält `usageId`, `extendByMinutes` oder `toMax`:

```json
{ "usageId": 123, "extendByMinutes": 60 }
```

`usageId` ist optional; `extendByMinutes` ist 60, 120, 240, 360, 720 oder 1440; `toMax` (Boolean) ersetzt es. Ohne `usageId` wird die eigene Sitzung verlängert. Der Sitzungsbesitzer und alle, die die Sitzung beenden dürfen, können sie verlängern. `toMax: true` setzt exakt Start plus maximale Sitzungsdauer. Die Antwort ist die Sitzung mit neuem `autoEndAt`; die Änderung wird im Audit-Log festgehalten (`usage_session.extended`) und an die Web-App und die Leser gesendet. Fehler sind `400` mit einem `code` (oder `403`, wenn Sie die Sitzung nicht beenden dürfen); es wird nichts gekürzt:

| Code                                | Bedeutung                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_EXTENSION_EXCEEDS_MAXIMUM` | Das neue Ende läge nach `maxAutoEndAt` (oder der Grenze von 30 Tagen). Der Body enthält `maxAutoEndAt`.                                                             |
| `SESSION_EXTENSION_NOT_POSSIBLE`    | Die Sitzung hat kein automatisches Ende, ihr Ende ist schon erreicht, die Sitzung wird gerade beendet, oder `toMax` bei einer Maschine ohne maximale Sitzungsdauer. |
| `SESSION_EXTENSION_INVALID`         | Weder ein erlaubtes `extendByMinutes` noch `toMax` wurde gesendet.                                                                                                  |

**Automatisches Ende.** Ein Job beendet Sitzungen, die `autoEndAt` erreicht haben, als System, normalerweise innerhalb einer Minute: Endformulare werden übersprungen, Stopp-Flows laufen, die Abrechnung bleibt unverändert, und die Endnotiz lautet „Automatically ended: maximum session time reached“ oder „Automatically ended: estimated duration elapsed“. Der Audit-Eintrag enthält den Endgrund (`auto_maximum` oder `auto_estimate`).

## Attractap-WebSocket: Sitzungsdauer

Ein Leser meldet in `READER_FIRMWARE_INFO` `capabilities.sessionDuration: true`, wenn er eine Zeiteingabe und Verlängern-Schaltflächen hat. Die Ressourcenliste enthält dann pro Maschine `requireSessionDurationEstimate` und `maxSessionDurationMinutes`. Jede aufgeführte Sitzung kann `autoEndAt` (ISO), `autoEndUtcOffsetMinutes`, `autoEndInSeconds`, `hasMaxSessionTime` und `extendLimitInSeconds` (Sekunden bis zum spätestmöglichen Ende) enthalten, gerechnet ab dem Zeitpunkt, zu dem die Liste erstellt wurde.

`START_RESOURCE_USAGE_SESSION` akzeptiert das optionale `estimatedDurationMinutes`; der Server prüft es wie bei einem Web-Start. Ein Start von einem Leser ohne diese Fähigkeit wird nie wegen einer fehlenden Schätzung abgelehnt: Das Ende ist die maximale Sitzungsdauer, ohne Maximum die Standardschätzung (60 Minuten, wenn nicht gesetzt).

`EXTEND_RESOURCE_USAGE_SESSION` mit `payload: { resourceId, usageId?, extendByMinutes?, toMax?, requestId? }` verlängert die Sitzung des Karteninhabers nach denselben Identitätsregeln wie ein Stopp. Die Antwort ist `{ success: true, usageId }` oder `{ error }` mit den oben genannten Codes. Der Leser erhält eine neue Ressourcenliste, auch wenn die Sitzung anderswo verlängert wurde.

## Projektwechsel

`POST /api/resources/{resourceId}/usage/sessions/active/project` ordnet Ihre eigene laufende Maschinensitzung einem anderen Ihrer Projekte oder keinem Projekt zu, ohne die Maschine anzuhalten (siehe [Das Projekt einer laufenden Sitzung wechseln](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln)). Der Inhalt:

```json
{ "mode": "whole-session", "projectId": 12, "usageId": 123, "formSubmissions": [] }
```

`mode` ist erforderlich und hat keinen Standardwert:

| `mode`          | Was passiert                                                                                                                                                              | Antwort (`201`)                                                      | Formulare und Flow-Auslöser                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------- |
| `whole-session` | Nur das Projekt des laufenden Nutzungseintrags ändert sich. Nichts wird abgelesen oder abgerechnet. Frühere Abschnitte einer aufgeteilten Sitzung behalten ihre Projekte. | Derselbe Eintrag                                                     | `project-reassign`, `input.resource.usage.project-reassigned` |
| `split`         | Der laufende Eintrag endet und behält sein Projekt; im selben Augenblick beginnt eine Fortsetzung.                                                                        | Die Fortsetzung; ihr `previousUsageId` nennt den beendeten Abschnitt | `project-switch`, `input.resource.usage.project-switched`     |

`projectId` ist ein Projekt, in dem Sie Mitglied sind, oder `null` für kein Projekt. `usageId` ist optional und benennt die laufende Sitzung, damit eine inzwischen beendete oder aufgeteilte Sitzung nicht mit ihrer Nachfolgerin verwechselt wird. `expectedProjectId` ist ebenfalls optional: das Projekt, auf dem Sie die Sitzung gesehen haben, oder `null` für kein Projekt. Ist die Sitzung inzwischen auf einem anderen Projekt, etwa weil die ganze Sitzung anderswo gewechselt wurde, wird der Wechsel mit `409` abgewiesen, auch wenn sie bereits auf `projectId` ist; kein Flow läuft und nichts ändert sich. Ohne das Feld wird das aktuelle Projekt nicht geprüft. `formSubmissions` beantwortet die für die Aktion der gewählten Art erforderlichen Formulare. Schlägt ein erforderlicher Flow oder bei `split` eine Zählerablesung oder die Guthabenprüfung fehl, ändert sich nichts. Für beendete Sitzungen gilt weiterhin `PUT /api/resources/{resourceId}/usage/sessions/{usageId}/project`. Fehler:

| Status | Bedeutung                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `400`  | `mode` fehlt oder ist unbekannt, `projectId` fehlt oder ist keine positive ganze Zahl, die Sitzung gehört bereits zu diesem Projekt, sie ist keine laufende Maschinensitzung oder ein erforderliches Formular fehlt. Bei `split` zusätzlich: Das Guthaben reicht nicht für eine neue Sitzung (wenn die Ressource eine Aufteilung wie eine solche abrechnet), oder ein abgerechneter Zähler war nicht lesbar (`METER_SWITCH_FAILED`). |
| `403`  | Die mit `usageId` benannte Sitzung gehört jemand anderem (nur die Person, der sie gehört, kann sie ändern), oder die Netzwerkbeschränkung für den Sitzungsstart greift.                                                                                                                                                                                                                                                              |
| `404`  | Keine laufende Sitzung von Ihnen an der Ressource, oder das Projekt existiert nicht (mehr) bzw. Sie sind kein Mitglied.                                                                                                                                                                                                                                                                                                              |
| `409`  | Eine andere Änderung an den Sitzungen der Maschine läuft gerade, oder die Sitzung hat sich während des Wechsels geändert: Versuchen Sie es erneut. Oder `The project of this session was changed meanwhile`: Die Sitzung ist nicht auf `expectedProjectId`; lesen Sie sie neu, bevor Sie entscheiden.                                                                                                                                |
| `422`  | Ein Flow der gewählten Art ist fehlgeschlagen (`FLOW_EXECUTION_ERROR`).                                                                                                                                                                                                                                                                                                                                                              |
| `503`  | Ein Gerät oder Dienst, den ein Flow der gewählten Art braucht, ist fehlgeschlagen (`External effect failed`), die Maschine war zu lange mit einer anderen Sitzungsänderung beschäftigt (`MachineBusyError`), oder der Wechsel wurde unterbrochen (`SessionChangeInterruptedError`).                                                                                                                                                  |

`GET /api/billing/usages/{usageId}/running-part` liefert, wie der laufende Abschnitt einer Fortsetzung abgerechnet wird, um seine Kosten zu schätzen: `flatCredits` (die Gebühr pro Nutzung dieses Abschnitts, `0`, wenn ein früherer Abschnitt sie bezahlt hat), `roundingStartTime` (ab hier werden Minuten gezählt) und `priorCredits` (was frühere Abschnitte derselben Rundung berechnet haben, vor dem Abrechnungsfaktor). Es antwortet der Person, der die Sitzung gehört, Abrechnungs- und Ressourcenverwaltenden; allen anderen und für eine nicht laufende Sitzung antwortet es mit `404`.

## Attractap-WebSocket: Projektwechsel

Ein Leser meldet in `READER_FIRMWARE_INFO` `capabilities.projectSwitch: true`, wenn er das Projekt einer laufenden Sitzung wechseln kann. Nur solche Leser erhalten die folgenden Felder und dürfen das Ereignis senden; andere werden mit `PROJECT_SWITCH_NOT_SUPPORTED` abgewiesen.

| Richtung       | Ereignis                 | Payload                                                                                                                                                                                                                                                                                                                              |
| -------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Server → Leser | `RESOURCE_LIST`          | pro Maschine mit einer laufenden Sitzung des Karteninhabers: `canSwitchProject: true`, `ownProjectId` (Zahl oder `null`), `ownProjectName` (Text oder `null`) und `ownSessionContinued` (ob der laufende Eintrag eine Aufteilung fortsetzt). Fehlt, wenn die Sitzung kein Projekt hat und der Karteninhaber keines zum Wechseln hat. |
| Leser → Server | `SWITCH_SESSION_PROJECT` | `resourceId`, `usageId` (die angezeigte laufende Sitzung), `mode` (`whole-session` oder `split`, erforderlich), `projectId` (Zahl oder `null` für kein Projekt), `expectedProjectId` (optional: das Projekt, auf dem der Leser die Sitzung anzeigt, Zahl oder `null`), `cardSessionId`, `requestId`                                  |
| Server → Leser | `SWITCH_SESSION_PROJECT` | `success: true` mit `usageId` (der laufende Eintrag: bei `whole-session` unverändert, bei `split` die Fortsetzung) und `projectName` (oder `null`), oder `error`                                                                                                                                                                     |

Fehlercodes: `PROJECT_SWITCH_NOT_SUPPORTED`, `INVALID_PROJECT_ID`, `INVALID_PROJECT_CHANGE_MODE`, `USER_NOT_FOUND`, `INSUFFICIENT_BALANCE` (mit `sumUpEnabled`), `METER_SWITCH_FAILED`, `FLOW_EXECUTION_ERROR`, `PROJECT_SWITCH_SESSION_CHANGED` (die benannte Sitzung läuft nicht mehr, aber eine andere Sitzung des Karteninhabers, etwa die Fortsetzung nach einer anderswo vorgenommenen Aufteilung, oder die Sitzung ist nicht auf `expectedProjectId`; geprüft, bevor Formulare abgefragt werden, und erneut beim Wechsel), `BUSY` (die Sitzung wird gerade beendet oder geändert, oder die Maschine war zu lange beschäftigt), `NoOwnActiveSessionError` (keine Sitzung des Karteninhabers läuft mehr); jede andere Ablehnung enthält die Meldung des Servers. Erforderliche Formulare der gewählten Art laufen über denselben Formularaustausch wie ein Start. Wird der Wechsel selbst abgelehnt, erhält der Leser eine neue Zeile der Ressource (eine als ungültig abgewiesene Anfrage oder eine von einem Leser ohne diese Fähigkeit erhält nur den Fehler), nach einem Wechsel, ob dort oder anderswo, eine neue Ressourcenliste.

## Attractap-WebSocket: Guthaben, Preise, Kosten und Aufladen

Ein Leser meldet `capabilities.billing: true` in `READER_FIRMWARE_INFO`, wenn er die Abrechnung der Karteninhaberin oder des Karteninhabers anzeigt. Nur solche Leser erhalten die folgenden Felder, und nur solange jemand angemeldet ist und die Lizenz die Abrechnung enthält. Jede Anfrage betrifft die an dieser Verbindung angemeldete Person; ein Leser kann keinen Benutzer nennen. Beträge sind formatierte Texte in der eingestellten Währung (`12,50 EUR`): Der Server rechnet, der Leser zeigt nur an.

| Richtung       | Event                  | Payload                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server → Leser | `RESOURCE_LIST`        | `billing: { currency }` und pro kostenpflichtiger Maschine `price`: `use`, `min` und `op` (Beträge pro Nutzung, Minute und Betriebsminute), `meter` und `items` (`true`, wenn es solche Preise gibt), `factor` (Zahlungsfaktor der Person in Prozent, fehlt bei 100)                                                                                                                        |
| Leser → Server | `BILLING_GET_BALANCE`  | `requestId`                                                                                                                                                                                                                                                                                                                                                                                 |
| Server → Leser | `BILLING_GET_BALANCE`  | `requestId`, `balance`, `negative`, `topUpAvailable` (es gibt ein Zahlungsterminal), `runningSession` oder `error`                                                                                                                                                                                                                                                                          |
| Leser → Server | `BILLING_GET_PRICES`   | `requestId`, `resourceId`                                                                                                                                                                                                                                                                                                                                                                   |
| Server → Leser | `BILLING_GET_PRICES`   | `requestId`, `resourceId`, `rows` (`kind`: `use`, `minute`, `operatingMinute`, `meter` oder `item`; `name`; `amount`), `factor`, `omitted` (Zeilen, die nicht in die Nachricht passten) oder `error`                                                                                                                                                                                        |
| Server → Leser | `RESOURCE_USAGE_STATS` | `usage.cost` für die eigene Sitzung der Person: `state` (`amount`, `waiting`, `afterUse` oder `unavailable`), `total`, `rows` (`kind`: `use`, `minutes`, `meter` oder `factor`; `minutes`, `quantity` oder `factor`; `name`, `rate`, `shared`, `amount`), `omitted`, `missing` (erst am Ende bekannte Teile: `operating`, `items`, `moreItems`), `provisional`, `provisionalMeter`, `split` |
| Leser → Server | `BILLING_TOPUP_START`  | `requestId`, `amount` (ganze Einheiten der Währung), `cardSessionId`                                                                                                                                                                                                                                                                                                                        |
| Server → Leser | `BILLING_TOPUP_START`  | `requestId`, `topUpId`, `amount`, `terminal` oder `error`                                                                                                                                                                                                                                                                                                                                   |
| Server → Leser | `BILLING_TOPUP_RESULT` | `topUpId`, `status` (`paid` oder `failed`), `amount`, `balance` (nur bei `paid`). Geht nur an die Verbindung, die das Aufladen gestartet hat, und nur solange dort dieselbe Person angemeldet ist. Eine später bestätigte Zahlung wird ohne dieses Event gutgeschrieben.                                                                                                                    |

Fehlercodes: `BILLING_NOT_LICENSED`, `BILLING_UNAVAILABLE`, `USER_NOT_AUTHENTICATED`, `USER_NOT_FOUND`, `INVALID_AMOUNT`, `SUMUP_NOT_ENABLED`, `NO_SUMUP_TERMINALS_AVAILABLE`, `SUMUP_TOPUP_FAILED`, `TOPUP_IN_PROGRESS`; bei `BILLING_GET_PRICES` auch `INVALID_RESOURCE_ID`, `READER_NOT_FOUND`, `RESOURCE_NOT_ASSOCIATED_WITH_READER`, `RESOURCE_NOT_FOUND`. Leser ohne diese Fähigkeit verwenden weiterhin `BILLING_REQUEST_TOPUP`.

## Clients neu generieren

Nach Änderungen an API-Endpunkten müssen die Client-Bibliotheken neu generiert werden, um sie mit dem Backend synchron zu halten. Die genauen Regenerierungsbefehle finden Sie in den Build-Skripten des Projekts.

## Siehe auch

- [Entwickler-Überblick](developer/overview.md) – Erste Schritte
- [Architektur](developer/architecture.md) – Projektstruktur
- [Mitwirken](developer/contributing.md) – So können Sie beitragen
