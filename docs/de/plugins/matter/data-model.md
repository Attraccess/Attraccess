# Matter: Datenmodell und Verlauf

<!-- llms-description: Matter-Gerätedatenmodell: Begriffe, Live-Geräte und Namen, Zustand und Erreichbarkeit, direkte Befehle, Verlauf, Deinstallation, REST-Endpunkte und Audit-Einträge. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Was weiß Attraccess über ein Matter-Gerät, und woher kommt es? Kurz gesagt: Alles Aktuelle wird vom Gerät gelesen, alles Vergangene steht im Audit-Log. Attraccess selbst führt keine Geräteliste.

```mermaid
flowchart LR
  accTitle: Woher die Daten über ein Matter-Gerät kommen
  D[Matter-Gerät] --> S[Sidecar]
  S -->|Name, Werte, Erreichbarkeit| L[Live angezeigt]
  S -->|Ereignisse, Ergebnisse| H[Audit-Log<br>= Verlauf]
  C[Direkter Befehl] --> S
```

Die [Verwaltungsseite](plugins/matter/admin-ui.md) zeigt diese Daten, und Benutzer mit `matter.devices.read` können sie über die [REST-Endpunkte](#rest-endpunkte) lesen. Wie die Teile zusammenarbeiten, steht in der [Architektur](plugins/matter/architecture.md), vor allem unter [Wer was besitzt](plugins/matter/architecture.md#wer-was-besitzt).

> [!WARNING]
> **Das Löschen der Daten des Matter-Plugins löscht die Matter-Fabric endgültig.** Die Fabric liegt in den Datenbanktabellen des Plugins. Das Deinstallieren behält sie, egal wie das Plugin installiert wurde, und eine erneute Installation setzt mit derselben Fabric fort. Nur wenn die Administration die Daten des Plugins zusätzlich löscht, werden sie gelöscht: **Danach müssen alle Geräte auf Werkseinstellungen zurückgesetzt und neu in Betrieb genommen werden**, und der einzige Weg zurück ist eine Datenbanksicherung von vorher. Das Plugin erklärt seine Daten als geschützt; zum Löschen muss der Plugin-Name zur Bestätigung eingegeben werden. Erstellen Sie vorher eine [Datenbanksicherung](plugins/matter/backup-restore.md). Deaktivieren oder Aktualisieren des Plugins erhält die Fabric. Siehe [Deaktivieren, Aktualisieren und Deinstallieren](#deaktivieren-aktualisieren-und-deinstallieren).

## Begriffe

| Deutsch               | English             | Bedeutung                                                                                                                                                                                                     |
| --------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node                  | Node                | Ein Gerät in der Attraccess-Fabric. Bestimmt durch Fabric und Node-ID.                                                                                                                                        |
| Endpoint              | Endpoint            | Ein einzeln ansprechbarer Teil eines Nodes, etwa eine Steckdose einer Steckdosenleiste. Bestimmt durch Node-ID und Endpoint-Nummer.                                                                           |
| Überbrücktes Gerät    | Bridged device      | Ein Gerät hinter einer Matter-Bridge. Es erscheint als Endpoint der Bridge und hat eine eigene Unique ID.                                                                                                     |
| Eindeutige ID         | Unique ID           | Eine Kennung, die das Gerät über sich selbst meldet (`uniqueId`).                                                                                                                                             |
| NodeLabel             | NodeLabel           | Der Name, der auf dem Gerät selbst gespeichert ist, höchstens 32 Bytes (Umlaute und andere Sonderzeichen zählen als zwei oder mehr Bytes).                                                                    |
| Cluster               | Cluster             | Eine Gruppe von Attributen und Befehlen, die ein Endpoint unterstützt, etwa On/Off.                                                                                                                           |
| Fähigkeitsprofil      | Capability profile  | Was ein Endpoint kann (etwa `onOff` oder `temperature`), aus seinen Clustern abgeleitet. Siehe [Standard-Fähigkeitsprofile](plugins/matter/profiles.md).                                                      |
| Angeforderter Zustand | Requested State     | Der Wert, den Attraccess vom Gerät verlangt hat. Eine Anforderung, keine Tatsache.                                                                                                                            |
| Angenommener Befehl   | Accepted Command    | Das Gerät hat den Befehl mit Erfolg beantwortet. Das heißt **nicht**, dass es ihn physisch ausgeführt hat.                                                                                                    |
| Gemeldeter Zustand    | Reported State      | Der Wert, den das Gerät meldet.                                                                                                                                                                               |
| Unsichere Ausführung  | Uncertain Actuation | Ob ein physischer Befehl gewirkt hat, ist unbekannt (Zeitüberschreitung, Verbindungsverlust, Neustart, keine Bestätigung). Er wird nie automatisch wiederholt und nie nachträglich zu Erfolg oder Fehlschlag. |

## Live-Geräte

Die Geräteliste, ein Gerät und sein Zustand werden **bei jeder Anfrage vom Sidecar gelesen**. Attraccess führt kein Geräteregister und keinen Cache.

- Ein Gerät steht in der Liste, wenn es in der Fabric ist. Ein entferntes Gerät steht nicht mehr darin; sein [Verlauf](#verlauf) bleibt.
- Eine Node-ID ist nur **innerhalb einer Fabric** eindeutig. Node-IDs sind große Zahlen (siehe [Wer was besitzt](plugins/matter/architecture.md#wer-was-besitzt)). Die 64-Bit-IDs von Matter werden als Dezimalzeichenketten übertragen.
- Geräte und Teile werden über **Node-ID und Endpoint-Nummer** angesprochen. Die Matter-`uniqueId` des Geräts oder des überbrückten Geräts wird mitgeliefert.
- Kann der Sidecar nicht antworten, schlägt die Anfrage fehl, und die Seite sagt, warum. Alte Daten zeigt sie nie als aktuell.

| Antwort                   | Wann                                                          |
| ------------------------- | ------------------------------------------------------------- |
| `404 not_found`           | In der Fabric gibt es dieses Gerät oder diesen Endpoint nicht |
| `409 fabric_absent`       | Es gibt noch keine Fabric                                     |
| `503 sidecar_unavailable` | Der Sidecar ist nicht verbunden oder antwortet nicht          |
| `503 storage_unavailable` | Der Sidecar hat keinen Speicher angehängt: Matter pausiert    |
| `504 timeout`             | Der Sidecar hat nicht rechtzeitig geantwortet                 |

### Namen

Attraccess speichert keine eigenen Namen, Beschreibungen oder Standorte. Der Name eines Geräts **ist sein NodeLabel**, jeder Controller des Geräts sieht also denselben Namen.

- Ein Name hat höchstens 32 Bytes (UTF-8, so zählt Matter). Umlaute und andere Sonderzeichen zählen als zwei oder mehr Bytes, „Küchentür Werkstatt Erdgeschoß“ (30 Buchstaben, 33 Bytes) ist also zu lang. Ein Gerät lehnt einen längeren Namen ab.
- Er lässt sich ändern, wo das Gerät es erlaubt (`labelWritable`). Das Umbenennen braucht `matter.devices.manage` und schreibt auf das Gerät, das Gerät muss also erreichbar sein.
- Ein Teil (Endpoint) zeigt seine eigene Bezeichnung (NodeLabel oder ein User- bzw. Fixed-Label des Geräts) oder, ohne eine, Typ und Nummer. Nur manche Teile, etwa überbrückte Geräte, lassen sich umbenennen.
- Das Umbenennen wird als `matter.node_label_changed` im Audit-Log festgehalten.

`PUT /matter/nodes/:nodeId/label` nimmt `{ "endpointId": 0, "label": "Steckdose Lasercutter" }`. `endpointId` ist standardmäßig `0`, also das Gerät selbst.

## Zustand

`GET /matter/nodes/:nodeId/endpoints/:endpointId/state` liefert `{ nodeId, endpointId, states: [...], capabilities: [...] }`. `capabilities` enthält die passenden [Standardprofile](plugins/matter/profiles.md) des Endpoints mit normalisierten Werten und Einheiten. `states` hat je Zustandsschlüssel einen Eintrag mit diesen Feldern:

| Feld                 | Bedeutung                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `stateKey`           | `<cluster>.<attribute>`, zum Beispiel `onOff.onOff`                                              |
| `reported`           | Der Wert, den der Sidecar jetzt hat, mit `observedAt`, `quality` und `source`                    |
| `freshness`          | `fresh`, `stale` oder `unknown`, abgeleitet aus der [Erreichbarkeit](#erreichbarkeit) des Geräts |
| `requested`          | Was der letzte Befehl verlangt hat, wann und mit welcher Request-ID                              |
| `command`            | `state`: `none`, `requested`, `accepted`, `reported` (bestätigt), `uncertain` oder `failed`      |
| `confirmed`          | `true` nur, wenn der letzte Befehl bestätigt wurde und der Wert noch dem verlangten entspricht   |
| `uncertainActuation` | `true`, solange der Ausgang des letzten Befehls unbekannt ist                                    |

Ein Gerät, das `reachable`, `sleeping` oder `faulted` ist, gilt als `fresh`, weil ein laufendes Abonnement für unveränderte Werte bürgt. `stale` und `unreachable` Geräte sind `stale`.

Die Befehlsfelder stammen aus Befehlen im Arbeitsspeicher. Nach einem Neustart von Attraccess sind sie leer; die Ergebnisse stehen im Audit-Log.

## Direkte Befehle

`POST /matter/nodes/:nodeId/endpoints/:endpointId/commands` sendet einen typisierten [Profilbefehl](plugins/matter/profiles.md#befehle) an ein Gerät:

```json
{ "commandId": "<eine neue UUID>", "profileKey": "onOff", "command": "on", "confirm": true }
```

Dimmer nehmen `"args": { "level": 128 }`. Rohe Cluster- und Befehls-IDs werden abgelehnt. Ein optionaler
`x-correlation-id`-Header (eine UUID) wird an den Sidecar gesendet und festgehalten. Aktionen in
[Flows](plugins/matter/flow-node.md) nutzen denselben Dienst.

**Die Befehls-ID macht eine Anfrage sicher wiederholbar.** Eine Wiederholung mit derselben ID und demselben Body
liefert das gemerkte Ergebnis, ohne etwas zu senden. Dieselbe ID mit anderem Gerät, Befehl oder Argumenten antwortet
`409 command_id_conflict`. Attraccess merkt sich bis zu 1.000 Befehle im Arbeitsspeicher. Nach einem Neustart von
Attraccess weigert sich der Sidecar noch 10 Minuten lang, dieselbe Request-ID erneut zu senden.

### Abgewiesen, bevor etwas gesendet wird

Eine Abweisung antwortet `{ "result": "refused", "reason": "…" }`. Es wird nichts gesendet und nichts auditiert.

| `reason`                             | Status | Wann                                                                                                                   |
| ------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------- |
| `unknown_device`, `unknown_endpoint` | 404    | Dieses Gerät oder diesen Endpoint gibt es in der Fabric nicht                                                          |
| `unknown_command`                    | 404    | Das Profil des Endpoints hat keinen solchen Befehl                                                                     |
| `invalid_arguments`                  | 400    | Fehlendes, unbekanntes oder außerhalb des Bereichs liegendes Argument                                                  |
| `unsupported_feature`                | 422    | Die Features oder angenommenen Befehle des Geräts schließen ihn aus                                                    |
| `device_unreachable`                 | 409    | Erreichbarkeit `unreachable` oder `unknown`, oder die Bridge meldet `Reachable` falsch (unbekannt blockiert nicht)     |
| `device_faulted`                     | 409    | Erreichbarkeit `faulted`: Das Gerät meldet eine Störung, etwa ein verklemmtes Schloss. Beheben Sie sie zuerst am Gerät |
| `device_stale`                       | 409    | Erreichbarkeit `stale`                                                                                                 |
| `sidecar_unavailable`                | 503    | Das Plugin ist nicht mit dem Sidecar verbunden                                                                         |
| `sidecar_incompatible`               | 503    | Der Sidecar bietet keine Befehle an                                                                                    |
| `confirmation_required`              | 409    | Ein Befehl zum Einschalten, Entriegeln oder Riegelzurückziehen ohne `confirm: true`                                    |
| `pin_required`                       | 409    | Entriegeln oder Riegelzurückziehen an einem Schloss, das für die Fernbedienung eine PIN verlangt                       |
| `command_in_flight`                  | 409    | Ein anderer Befehl für denselben Zustand dieses Endpoints hat noch kein Ergebnis                                       |
| `state_unknown`                      | 409    | `toggle` ohne aktuellen Ein/Aus-Wert                                                                                   |

Eine fehlende Berechtigung antwortet wie auf jeder Route mit `403`.

### Phasen und Ergebnisse

Die Antwort (und `GET /matter/commands/:commandId`) ist das Ergebnis des Befehls: `commandId`, `correlationId`,
`nodeId`, `endpointId`, `profileKey`, `command`, `args`, `origin`, `confirmationGiven`, `requestedValue`,
`requestedAt`, `requestedBy`, `phase` (`requested`, `accepted`, `settled`), `result` (null, solange offen), `reason`,
`acceptedAt`, `rejectedStatus`, `rejectedAt`, `reportedAt`, `reportedValue`, `timedOutAt`, `lateReport` und
`uncertainActuation`. Das POST antwortet, sobald der Sidecar geantwortet hat; es wartet nicht auf die Bestätigung. Eine
Ablehnung, die erst nach einem `uncertain`-Ergebnis eintrifft, füllt `rejectedAt` und `rejectedStatus`; das Ergebnis
bleibt `uncertain`.

```mermaid
flowchart TD
  accTitle: Wie ein direkter Befehl endet
  A[Befehl gesendet] --> B{Antwort des<br>Geräts?}
  B -->|abgelehnt| R[rejected]
  B -->|keine| U[uncertain]
  B -->|angenommen| C{Wert innerhalb<br>von 10 s gemeldet?}
  C -->|ja| K[confirmed]
  C -->|nein| E[Wert einmal auslesen]
  E -->|wie angefordert| K
  E -->|anders| X[contradicted]
  E -->|Auslesen gescheitert| N[unconfirmed]
```

Nachdem das Gerät den Befehl angenommen hat, wartet Attraccess bis zu 10 Sekunden auf eine Meldung mit dem verlangten
Wert. Kommt keine, liest es den Wert **einmal** vom Gerät (5 Sekunden). Ein Lesen ist nie ein zweiter Befehl.

| `result`                        | Bedeutung                                                                                                        | Unsichere Ausführung |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------- |
| `confirmed`                     | Angenommen, und eine Meldung seit der Anforderung oder das Bestätigungslesen zeigt den Wert                      | nein                 |
| `rejected`                      | Das Gerät hat ihn abgelehnt, mit seinem Status (`rejectedStatus`, etwa `BUSY`)                                   | nein                 |
| `not_sent`                      | Nachweislich nie an das Gerät gesendet                                                                           | nein                 |
| `contradicted`                  | Angenommen, aber der Wert nach dem Fenster weicht vom verlangten ab                                              | nein                 |
| `unconfirmed`                   | Angenommen, keine passende Meldung, und das Lesen schlug fehl oder Attraccess wurde gestoppt                     | ja                   |
| `uncertain`                     | Keine Antwort: `reason` ist `timeout`, `sidecar_lost_before_acceptance` oder `interrupted` (Attraccess gestoppt) | ja                   |
| `sidecar_lost_after_acceptance` | Angenommen, dann brach die Sidecar-Verbindung vor einer Bestätigung ab                                           | ja                   |

**Ein Ergebnis ändert sich nie.** Ein Befehl wird **nie automatisch erneut gesendet**: nicht nach einer
Zeitüberschreitung, einem Verbindungsabbruch, einer Wiederverbindung oder einem Neustart. Ein Plugin, das stoppt,
schließt offene Befehle als `uncertain` (`interrupted`) oder, falls das Gerät sie angenommen hatte, als `unconfirmed` ab
und hält das im Audit-Log fest. Stürzt Attraccess ab, steht nur der Eintrag `requested` im Audit-Log. Eine Live-Meldung
nach einem ungewissen Ergebnis wird als `lateReport` (`at`, `value`, `matchesRequested`) festgehalten; das Ergebnis
bleibt.

Ein schlafendes (zeitweise verbundenes) Gerät kann länger brauchen als die Aufruffrist von 10 Sekunden. Ein solcher
Befehl endet absichtlich als `uncertain`.

### Jetzt auslesen

`POST /matter/nodes/:nodeId/endpoints/:endpointId/read` liest die Werte der Profile des Endpoints frisch vom Gerät und
liefert dieselbe Form wie der Zustands-Endpunkt. Am Gerät ändert sich nichts. Je Gerät läuft nur ein Lesen gleichzeitig
(`409 read_in_flight`); weitere Fehler sind `sidecar_unavailable` oder `sidecar_incompatible` (503),
`device_unreachable` (409) und `timeout` (504).

## Zustand und Verlauf der Geräte

Der Sidecar hält je Gerät ein verwaltetes Abonnement und berichtet darüber: Attributwerte als `device.state`,
Matter-Ereignisse als `device.event` und den Zustand des Abonnements als `subscription.report`. Von Hand legt oder
löscht niemand diese Abonnements an: `POST /v1/subscriptions` und `DELETE /v1/subscriptions/{subscriptionId}`
antworten `unsupported_capability`.

### Erreichbarkeit

Der Sidecar leitet die Erreichbarkeit jedes Geräts aus dem Abonnement und der verstrichenen Zeit ab:

| Zustand       | Bedeutung                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reachable`   | Das Gerät hat sich innerhalb seines Fensters der Funkstille gemeldet. Abonniert der Sidecar innerhalb des Fensters neu, bleibt es `reachable`                             |
| `sleeping`    | Ein zeitweise verbundenes Gerät (ein ICD, ein schlafendes Endgerät) ist gerade nicht verbunden, aber noch innerhalb seines Fensters                                       |
| `stale`       | Der Sidecar ist mit dem Gerät verbunden, aber das Gerät hat sich nicht innerhalb seines Fensters gemeldet                                                                 |
| `unreachable` | Der Sidecar ist nicht mit dem Gerät verbunden und das Fenster ist abgelaufen, oder der Sidecar hat einen ausdrücklichen Verlust gesehen (s. u.)                           |
| `faulted`     | Das Gerät meldet eine Störung, die es blockiert, etwa ein verklemmtes Schloss. Beheben Sie sie am Gerät; die nächste Schlossbedienung, die das Gerät meldet, hebt sie auf |
| `unknown`     | Seit der Sidecar beobachtet, hat sich das Gerät noch nicht gemeldet, oder sein Zustand ist nicht verfügbar                                                                |

Das **Fenster der Funkstille** kommt aus dem, was das Gerät ausgehandelt hat: dem längsten Wert aus maximalem
Abonnementintervall, ICD-Ruhedauer, maximalem ICD-Check-in-Backoff und Sitzungs-Ruheintervall, plus einer Karenz der
Hälfte davon (mindestens 30 Sekunden). Ist nichts davon bekannt, gelten 10 Minuten. Ein Schloss mit langer Ruhezeit
(LIT), das stündlich eincheckt, ist daher etwa 90 Minuten lang `sleeping`, bevor es als `unreachable` gilt.

Innerhalb des Fensters macht Stille allein ein Gerät nie unerreichbar. Nur ein ausdrücklicher Verlust tut das:
`check_in_missed` oder `peer_left`. Das gilt auch für Geräte, die schlafen dürfen: Ein verpasster Check-in ist ein
Verlust, kein Schlaf. Die Geräteseite zeigt neben dem Zustand den letzten Grund des Sidecars. Eine aktive Störung
übersteht einen Neustart von Sidecar oder Attraccess.

Ein Wechsel zu `unreachable` oder `faulted` und eine Rückkehr zu `reachable` aus `unreachable`, `stale` oder `faulted`
(`recovered`) werden im [Verlauf](#verlauf) festgehalten. `sleeping`, `stale` und `unknown` sind erwartete Zustände und
werden nicht festgehalten. Ein Wechsel wird gegen den letzten Zustand außer `unknown` beurteilt.

### Wiederherstellung nach unbeobachteter Zeit

Attraccess kann Ereignisse verpassen: während eines Neustarts, während Matter pausiert, bei verlorenem Abonnement, bei
einem Neustart des Geräts oder wenn der Event-Stream nicht fortgesetzt werden kann. Matter-Geräte führen ein eigenes
Ereignisprotokoll, deshalb liest Attraccess die verpassten Ereignisse dann vom Gerät (`POST
/v1/nodes/{nodeId}/events/read`). Sie werden mit den Zeitstempeln des Geräts eingetragen und als nachgeholt markiert.
Hält das Gerät die ältesten nicht mehr, nennt genau ein Eintrag **Lücke im Verlauf** (`matter.history_gap`) den
verlorenen Bereich. Ein schlafendes oder unerreichbares Gerät wird später gelesen.

Jedes Ereignis wird zuerst gegen die Buchführung zum Verlauf geprüft, sodass ein erneut abgespielter Stream, die erste
Meldung eines neuen Abonnements und ein nachholendes Lesen nie dasselbe Ereignis zweimal eintragen. Ereignisse aus der
Zeit, bevor Attraccess ein Gerät erstmals beobachtet hat, gehören nicht zum Verlauf.

Eine Lücke bedeutet, dass Ereignisse verpasst worden **sein können**, nicht dass sie es wurden. Matter nummeriert die
Ereignisse eines Geräts über alle seine Fabrics, und das Gerät zeigt private Ereignisse eines anderen Ökosystems (etwa
Änderungen an dessen Zugriffssteuerung) nur diesem. Von solchen Ereignissen belegte Nummern sehen wie eine Lücke aus.

### Verlauf

Der Verlauf eines Geräts ist eine Menge von Einträgen in der Audit-Domäne `matter`. Er hält fest, was mit dem Gerät
passiert ist, nie Telemetrie. Er wird nur aus dem Audit-Log gelesen und **bleibt daher, nachdem das Gerät die Fabric
verlassen hat**.

| Kategorie     | Einträge                                                                                                                                                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security`    | `matter.lock_operated`, `lock_operation_failed`, `lock_alarm`, `door_state_changed`, `lock_user_changed`, `lock_state_changed` (außerhalb von Attraccess geändert), `command_outcome`, `administrators_changed`, `history_gap` sowie Inbetriebnahme, Teilen und Entfernen (siehe [Audit](#audit)) |
| `operational` | `matter.node_health_changed` (nur `unreachable`, `faulted` und `recovered`, je Gerät und Wechsel höchstens einmal in 15 Minuten) und `matter.node_label_changed`                                                                                                                                  |
| `ota`         | `matter.ota_update`, für Firmware-Updates reserviert; nicht verwendet                                                                                                                                                                                                                             |

**Jeder Eintrag ist für sich lesbar.** Er enthält eine Momentaufnahme des Geräts zu diesem Zeitpunkt: `subjectLabel`,
`fabricId`, `nodeId`, `endpointId`, `uniqueId`, `nodeLabel`, `vendorName`, `productName` und `serialNumber`, soweit
bekannt. Zahlen, die für etwas stehen (etwa die Art einer Schlossbedienung), haben eine lesbare Bezeichnung
(`lockOperationTypeLabel`).

Einträge über das, was das Gerät getan hat, werden dem **System** zugeschrieben, nie einem Attraccess-Benutzer, der
nichts getan hat. Ausnahme ist der Eintrag `requested` eines direkten Befehls; sein Akteur ist der Benutzer, der ihn
gesendet hat. Das Detail `origin` sagt, woher eine Betätigung kam: `attraccess_command`, `external_fabric` (ein anderes
Ökosystem wie Apple Home), `manual`, `keypad`, `automatic`, `schedule`, `device` oder `unknown`. Ein `command_outcome`
enthält den anfordernden Benutzer als `requestedBy`. Dieses Detail steht nur im Audit-Log; die Verlaufs-API lässt es
weg.

Vom Gerät stammende Einträge haben `observation` (`live` oder `recovered`). Einträge aus einem Geräteereignis
(Schlossbedienungen, Fehler und Alarme, Türzustände, Änderungen von Schlossbenutzern) tragen zusätzlich die
`eventNumber` des Geräts und, falls es eine Uhr hat, `deviceTimestamp`.

Der Verlauf folgt den Einstellungen des Audit-Logs. Solange die Audit-Erfassung pausiert oder die Domäne `matter`
abgeschaltet ist (siehe [Audit-Protokoll](settings/audit-log.md)), wird nichts eingetragen, und diese Ereignisse fehlen
dauerhaft. Die Aufbewahrung folgt der globalen Frist des Audit-Logs; das Plugin hält keine Kopie.

`GET /matter/nodes/:nodeId/history` liefert standardmäßig Seiten mit 25 Einträgen (`limit` bis 100), neueste zuerst,
mit `nextCursor` für die nächste Seite. Es nimmt die aktuelle Fabric oder die neueste, die das Audit-Log kennt;
`fabricId` wählt eine andere. Solange das Audit-Log nicht gelesen werden kann, antwortet es `503`, und `404`, wenn es
keine Fabric gibt, deren Verlauf gelesen werden könnte.

## Deaktivieren, Aktualisieren und Deinstallieren

| Ereignis                                                                                       | Was mit den Matter-Daten passiert                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin deaktiviert oder nicht geladen (Plugins global aus, Ladefehler, Boot-Schutz-Quarantäne) | Nichts wird gelöscht. Der Sidecar verliert seinen Speicher und pausiert Matter, bis das Plugin wieder lädt. Ereignisse werden von den Geräten nachgeholt, soweit sie sie noch haben.                                                                    |
| Plugin-Update                                                                                  | Fabric und Verbindungseinstellungen bleiben. Eine Ausnahme: siehe [Update von einem früheren Matter-Release](plugins/matter/operator.md#update-von-einem-früheren-matter-release).                                                                      |
| Plugin entfernt (jede Installationsart), Daten behalten                                        | Die Matter-Tabellen bleiben erhalten. Matter pausiert, bis das Plugin wieder installiert ist (auf jedem Weg), und läuft dann mit derselben Fabric weiter ([Plugin entfernen](plugins/installing-plugins.md#plugin-entfernen)).                          |
| **Plugin-Daten gelöscht** (beim Entfernen oder später unter **Daten entfernter Plugins**)      | **Alle Matter-Tabellen werden gelöscht, einschließlich der Fabric.** Jedes Gerät muss zurückgesetzt und neu in Betrieb genommen werden, außer Sie spielen eine Datenbanksicherung von vorher ein. Vorhandene Audit-Einträge sind keine Matter-Tabellen. |

## REST-Endpunkte

Alle Endpunkte liegen unter `/api/matter/…`. Lesen braucht `matter.devices.read`. Zu den anderen Schlüsseln siehe [Berechtigungen](plugins/matter/permissions.md).

| Endpunkt                                                                       | Zweck                                                                                                                                    |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /matter/nodes`                                                            | Die Geräte, die jetzt in der Fabric sind, mit Identität und Zustand                                                                      |
| `GET /matter/nodes/:nodeId`                                                    | Ein Gerät mit Endpoints, Clustern, passenden Profilen und weiteren Administratoren                                                       |
| `GET /matter/nodes/:nodeId/health`                                             | Die Erreichbarkeit des Geräts                                                                                                            |
| `GET /matter/nodes/:nodeId/history?cursor=&limit=&fabricId=`                   | Der Verlauf des Geräts, neueste zuerst, aus dem Audit-Log                                                                                |
| `PUT /matter/nodes/:nodeId/label`                                              | Gerät oder Teil umbenennen (`matter.devices.manage`)                                                                                     |
| `GET /matter/nodes/:nodeId/endpoints/:endpointId/state`                        | Die Zustandseinträge und normalisierten Profilwerte                                                                                      |
| `POST /matter/nodes/:nodeId/endpoints/:endpointId/commands`                    | Direkten Befehl senden (`matter.devices.command-direct`)                                                                                 |
| `GET /matter/commands/:commandId`                                              | Ergebnis eines Befehls, solange Attraccess ihn sich merkt                                                                                |
| `POST /matter/nodes/:nodeId/endpoints/:endpointId/read`                        | Jetzt auslesen                                                                                                                           |
| `GET /matter/profiles`                                                         | Der [Profilkatalog](plugins/matter/profiles.md)                                                                                          |
| `GET /matter/fabric`, `POST /matter/fabric/create`                             | Fabric- und Speicherzustand; Fabric anlegen (`matter.devices.manage`)                                                                    |
| `GET /matter/overview`                                                         | Alle Batterien und alle aktiven Alarme der Geräte in der Fabric                                                                          |
| `GET`, `PUT`, `DELETE /matter/connection`, `POST /matter/connection/reconnect` | Verbindung zum Sidecar lesen, speichern oder entfernen; neu verbinden (`matter.devices.manage`)                                          |
| `GET /matter/connection/status`                                                | Ob der Sidecar verbunden ist                                                                                                             |
| `GET`, `PUT /matter/battery-settings`                                          | Ab welchem Batteriestand Administratoren benachrichtigt werden (`matter.devices.manage`), siehe [Batterien](plugins/matter/batteries.md) |

Inbetriebnahme, Teilen und Entfernen haben eigene Endpunkte, siehe [Inbetriebnahme](plugins/matter/commissioning.md).

## Audit

Die Audit-Domäne `matter` hält die folgenden Einträge fest, jeweils mit lesbarem Namen im Audit-Log. Der Gegenstand
eines Geräteeintrags zeigt eine aus Fabric und Node-ID abgeleitete Zahl; die Details enthalten die IDs und die unter
[Verlauf](#verlauf) beschriebene Momentaufnahme. Kein Eintrag enthält das Service-Token, Fabric-Schlüssel, einen
Einrichtungs- oder Freigabecode. Telemetrie wird nie auditiert.

| Aktion                                                                            | Wann                                                                                                           |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `matter.connection_saved`, `connection_removed`, `connection_reconnect_requested` | Verbindungseinstellungen geändert oder erneutes Verbinden gewählt                                              |
| `matter.fabric_created`                                                           | Die Fabric wurde angelegt                                                                                      |
| `matter.commissioning_started`                                                    | Ein Inbetriebnahmeversuch begann; `attestationOverride` sagt, ob er den Entwicklungs-Override trägt            |
| `matter.commissioning_failed`                                                     | Der Versuch scheiterte: Fehlercode, Schritt, Attestierungsbefunde und, bei `already_commissioned`, die Node-ID |
| `matter.commissioning_interrupted`                                                | Der Versuch wurde unterbrochen: Neustart von Sidecar oder Plugin, Verbindungsverlust oder Zeitüberschreitung   |
| `matter.commissioning_cancelled`                                                  | Der Benutzer hat den Versuch abgebrochen                                                                       |
| `matter.commissioning_attestation_overridden`                                     | Der Versuch lief trotz fehlgeschlagener Attestierung weiter (Entwicklungs-Override), mit den Befundtypen       |
| `matter.node_commissioned`                                                        | Ein Gerät ist beigetreten; `attestation` ist `verified` oder `overridden`, mit etwaigen Warnbefunden           |
| `matter.commissioning_finished`                                                   | Der Benennen-Schritt hat Namen gespeichert                                                                     |
| `matter.node_label_changed`                                                       | Ein Gerät oder Teil wurde umbenannt, mit dem vorherigen Namen                                                  |
| `matter.node_removed_from_fabric`                                                 | Das Gerät hat die Attraccess-Fabric verlassen                                                                  |
| `matter.node_force_removed_from_fabric`                                           | Der Sidecar hat das Gerät vergessen, ohne es zu kontaktieren                                                   |
| `matter.node_removal_failed`                                                      | Ein Entfernen scheiterte: Art (`normal` oder `force`) und Grund                                                |
| `matter.node_shared`, `node_share_revoked`, `node_share_expired`                  | Ein Freigabefenster wurde geöffnet, von einem Benutzer geschlossen oder ist abgelaufen                         |
| Die Verlaufseinträge oben                                                         | Siehe [Verlauf](#verlauf)                                                                                      |

Der Gegenstand von `matter.commissioning_started`, `_failed`, `_interrupted`, `_cancelled`,
`_attestation_overridden` und `_finished` ist die Inbetriebnahme-Sitzung (`sessionRef` in den Details).
