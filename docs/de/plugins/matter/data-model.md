# Matter: Datenmodell und Lebenszyklus

<!-- llms-description: Matter-Gerätedatenmodell: Begriffe, Nodes, Endpoints, Lebenszyklus, Zustandssemantik, Abgleich, Gerätezustand, Verlauf, Admin-Aktionen und Datenaufbewahrung. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

> **Das Deinstallieren des Matter-Plugins löscht alle Matter-Daten in Attraccess.** Beim Deinstallieren entfernt der Host die deklarierten Tabellen des Plugins. Dabei werden alle Tabellen `plugin_matter_*` gelöscht: die Geräteeinträge, Ihre Namen, Beschreibungen und Standorte sowie die Verbindungseinstellungen. Die Matter-Fabric im Sidecar bleibt **unberührt**. Nach einer Neuinstallation erscheinen die bereits in Betrieb genommenen Nodes daher als **Nicht übernommen** und müssen erneut übernommen werden. Flow-Nodes, die auf die alten Einträge verwiesen, verlieren ihre Verweise. Das ist die einzige Ausnahme von „Matter-Daten werden nie stillschweigend gelöscht“. Beim Deaktivieren und Aktualisieren des Plugins bleiben alle Daten erhalten (siehe [Deaktivieren, Aktualisieren und Deinstallieren](#deaktivieren-aktualisieren-und-deinstallieren)).

Diese Seite beschreibt, wie Attraccess Matter-Geräte speichert, was der gespeicherte Zustand bedeutet und welche Administrator-Aktionen es gibt. Sie baut auf der [Architektur](plugins/matter/architecture.md) auf. Die [Administrationsseite](plugins/matter/admin-ui.md) zeigt diese Daten, und Benutzer mit `matter.devices.read` können sie über die [unten](#rest-endpunkte) aufgeführten REST-Endpunkte lesen.

## Begriffe

| Deutsch                  | English               | Bedeutung                                                                                                                                                                                                                        |
| ------------------------ | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node                     | Node                  | Ein in Betrieb genommenes Matter-Gerät, wie Attraccess es kennt. Bestimmt durch Fabric und Node-ID.                                                                                                                              |
| Endpoint                 | Endpoint              | Ein einzeln ansprechbarer Teil eines Nodes, etwa eine Steckdose einer Steckdosenleiste. Bestimmt durch Node und Endpoint-ID.                                                                                                     |
| Überbrücktes Gerät       | Bridged device        | Ein Gerät hinter einer Matter-Bridge. Es erscheint als Endpoint der Bridge und hat eine eigene eindeutige ID.                                                                                                                    |
| Cluster                  | Cluster               | Eine Gruppe von Attributen und Befehlen, die ein Endpoint unterstützt, etwa On/Off.                                                                                                                                              |
| Fähigkeitsprofil         | Capability profile    | Was ein Endpoint kann (etwa `onOff` oder `temperature`), aus seinen Clustern abgeleitet; der erste Treffer (nach Gerätetyp verfeinert) ist sein primäres Profil. Siehe [Standard-Fähigkeitsprofile](plugins/matter/profiles.md). |
| Angeforderter Zustand    | Requested State       | Der Wert, den Attraccess vom Gerät verlangt hat. Eine Anforderung, keine Tatsache.                                                                                                                                               |
| Angenommener Befehl      | Accepted Command      | Das Gerät hat den Befehl mit Erfolg beantwortet (Protokollannahme). Das heißt **nicht**, dass es ihn physisch ausgeführt hat.                                                                                                    |
| Gemeldeter Zustand       | Reported State        | Der zuletzt vom Gerät gemeldete Wert mit dem Zeitpunkt der Beobachtung.                                                                                                                                                          |
| Veraltet                 | Stale                 | Die letzte Meldung ist älter als die Zeit, in der sie erneuert werden sollte. Wird als Frische `stale` angezeigt.                                                                                                                |
| Externe Zustandsänderung | External State Change | Das Gerät meldete einen anderen Wert, obwohl kein Befehl unterwegs war: Jemand hat das Gerät direkt bedient.                                                                                                                     |
| Störung                  | Fault                 | Gerät oder Sidecar meldeten eine Störung für einen Wert. Die Qualität des Werts ist `fault`, bis eine gute Meldung eintrifft.                                                                                                    |
| Unsichere Ausführung     | Uncertain Actuation   | Ob ein physischer Befehl gewirkt hat, ist unbekannt (Zeitüberschreitung, Verbindungsverlust, Neustart, keine Bestätigung). Er wird nie automatisch wiederholt und nie nachträglich zu Erfolg oder Fehlschlag.                    |
| Nicht übernommen         | Unclaimed             | Der Sidecar listet den Node, aber kein Administrator hat ihn übernommen. In Quarantäne: Nichts kann ihn verwenden.                                                                                                               |
| Übernommen               | Claimed               | Ein Administrator hat den Node übernommen.                                                                                                                                                                                       |
| Getrennt                 | Detached              | Der Eintrag existiert in Attraccess, aber der Sidecar listet ihn in der erwarteten Fabric nicht (mehr). Nichts wird gelöscht.                                                                                                    |
| Archiviert               | Archived              | Von einem Administrator beiseitegelegt. Der Abgleich fasst ihn nicht an.                                                                                                                                                         |
| Entfernt                 | Removed               | Stillgelegt. Die Zeile bleibt als Historie. Dieselbe Identität kann später als neuer Eintrag wieder auftauchen.                                                                                                                  |

## Wer wofür maßgeblich ist

- Der **Sidecar** ist maßgeblich für die Fabric: welche Nodes und Endpoints es gibt und ihre Protokoll-Identität (Hersteller, Produkt, Seriennummer, Softwareversion, Attestierung, Cluster).
- **Attraccess** ist maßgeblich für Namen, Beschreibungen, Standorte, Lebenszyklus-Entscheidungen, das Audit-Log und die stabilen IDs.

Der Abgleich schreibt nie in den Sidecar und überschreibt nie einen Namen, eine Beschreibung oder einen Standort. Eine Änderung durch einen Administrator verändert nie die Protokoll-Identität.

## Stabile Verweise

Jeder Node und jeder Endpoint hat eine von Attraccess erzeugte UUID. Flow-Nodes verweisen auf diese UUIDs, nie auf rohe Matter-IDs, sodass ein Verweis ein [Neu verknüpfen (relink)](#aktionen) übersteht. Im Audit-Log zeigt der Gegenstand eines Eintrags eine aus der UUID abgeleitete Zahl; die vollständige UUID steht in den Details des Eintrags (`nodeRef`, `endpointRef`, `fabricRef`, siehe [Audit](#audit)). Die 64-Bit-IDs von Matter werden als Dezimalzeichenketten gespeichert. Eine Node-ID ist nur **innerhalb einer Fabric** eindeutig, deshalb wird ein Node immer durch die Fabric **und** die Node-ID bestimmt; dieselbe Node-ID in einer anderen Fabric ist ein anderer Node.

Das Datenmodell hat keine Spalte, die einen Matter-Eintrag mit einer Attraccess-Ressource verknüpft. Solche Verknüpfungen gibt es nur in der Konfiguration von Flow-Nodes.

## Lebenszyklus

| Zustand     | Bedeutung                                           | Verlassen durch                                                                                                                                   |
| ----------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unclaimed` | Vom Sidecar gelistet, nicht übernommen (Quarantäne) | Übernehmen, Archivieren, Zwangsentfernen, Neu verknüpfen als Quelle (zu `removed`, merged), oder Abgleich, wenn der Sidecar ihn nicht mehr listet |
| `claimed`   | Von einem Administrator übernommen                  | Zwangsentfernen, oder Abgleich, wenn der Sidecar ihn nicht mehr listet                                                                            |
| `detached`  | Attraccess bekannt, vom Sidecar nicht gelistet      | Abgleich (nicht bei `fabric_mismatch`) oder Reparatur, wenn wieder gelistet, Neu verknüpfen, Archivieren, Zwangsentfernen                         |
| `archived`  | Beiseitegelegt; der Abgleich ändert ihn nie         | Wiederherstellen (zu `detached`), Zwangsentfernen                                                                                                 |
| `removed`   | Stillgelegt; die Zeile bleibt als Historie          | Nichts                                                                                                                                            |

Ein getrennter Node merkt sich den Grund: `absent_from_sidecar` (der Sidecar listet ihn nicht mehr), `fabric_absent` (der Sidecar hat keine Fabric) oder `fabric_mismatch` (der Sidecar betreibt eine andere Fabric, siehe [unten](#wiederhergestellte-datenbanken-und-ersetzte-sidecars)). Ein mit `fabric_mismatch` getrennter Node bleibt **Getrennt** (`detached`), auch wenn seine ursprüngliche Fabric zurückkehrt; nur Reparieren oder Neu verknüpfen holt ihn zurück.

```text
 Sidecar listet neuen Node ─► unclaimed ──übernehmen──► claimed
                               │     ▲                   │   ▲
           nicht mehr gelistet │     │ wieder verbinden  │   │ wieder verbinden
                               ▼     │                   ▼   │
                            ┌──────────────────────────────────────┐
                            │               detached               │
                            └──────────────────────────────────────┘

 wieder verbinden   wieder gelistet (Abgleich, nicht bei fabric_mismatch) oder Reparieren:
                    zurück zu claimed, wenn der Node je übernommen war, sonst unclaimed
 neu verknüpfen     detached ─► claimed oder unclaimed, wie beim Wiederverbinden
                    (gleiche UUID, neue Identität); der nicht übernommene Quell-Node ─► removed (merged)
 archivieren        detached oder unclaimed ─► archived
 wiederherstellen   archived ─► detached
 zwangsentfernen    jeder Zustand außer removed ─► removed
```

Der Abgleich übernimmt nie von selbst einen Node, löscht nie einen Eintrag und fügt nie stillschweigend einen hinzu.

## Abgleich

Der Abgleich vergleicht die Node-Liste des Sidecars mit den Einträgen in Attraccess. Er läuft, wenn die Verbindung `connected` erreicht, wenn der Event-Stream ihn anfordert, wenn die Beobachtung eines Geräts abgerissen ist (siehe [Wiederherstellung nach unbeobachteter Zeit](#wiederherstellung-nach-unbeobachteter-zeit)), nach einer erfolgreichen Inbetriebnahme und auf Anforderung (`POST /matter/reconciliation`). Läufe überlappen nie: Auslöser, die während eines Laufs eintreffen, werden zu einem Folgelauf zusammengefasst. Es gibt keinen Timer.

Er ändert **nur dann** etwas, wenn der Sidecar `inventory.list` mit `authoritative: true` beantwortet. In jedem anderen Fall bleibt alles unverändert und das Ergebnis wird festgehalten:

| `lastResult`                | Wann                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `applied`                   | Ein maßgebliches Inventar wurde angewendet                                         |
| `skipped_unavailable`       | Der Sidecar ist nicht verbunden, eingeschränkt oder unterstützt das Inventar nicht |
| `skipped_non_authoritative` | Der Sidecar antwortete mit `authoritative: false` (eine unvollständige Sicht)      |
| `failed`                    | Eine Zeitüberschreitung oder ein anderer Fehler                                    |

Bei einem maßgeblichen Inventar:

1. Ein Node, den der Sidecar listet und den Attraccess nicht kennt, wird **Nicht übernommen** (`unclaimed`) (Audit `matter.node_quarantined`).
2. Ein übernommener oder nicht übernommener Eintrag, den der Sidecar nicht listet, wird **Getrennt** (`detached`) (`matter.node_detached`).
3. Ein getrennter Eintrag, dessen exakte Identität (Fabric und Node-ID) wieder gelistet wird, wird **wieder verbunden**: zurück zu **Übernommen** (`claimed`), wenn er je übernommen war, sonst zu **Nicht übernommen** (`unclaimed`) (`matter.node_reattached`). Ausnahme ist ein mit `fabric_mismatch` getrennter Eintrag: Er bleibt getrennt, und nur die Zusammenfassung des Laufs vermerkt ihn.
4. Ein archivierter Eintrag wird nie verändert. Taucht er wieder auf, vermerkt nur die Zusammenfassung des Laufs das.
5. Endpoints, Cluster und Fähigkeiten werden aktualisiert. Verschwundene werden als entfernt markiert, nie gelöscht. Ändert sich die eindeutige ID eines überbrückten Endpoints, wird der Eintrag stillgelegt (Grund `replaced`) und ein neuer angelegt, sodass ein Flow-Verweis nie stillschweigend auf andere Hardware zeigt.

`lastSeenAt` von Nodes und Endpoints ist der Beobachtungszeitpunkt des Sidecars, nicht der Zeitpunkt des Laufs. Ein erneuter Lauf gegen dieselbe Antwort ändert daher nichts und schreibt keine Audit-Einträge.

### Wiederhergestellte Datenbanken und ersetzte Sidecars

Wird die Attraccess-Datenbank aus einem anderen Zeitpunkt wiederhergestellt oder der Sidecar-Speicher zurückgesetzt oder ersetzt, meldet der Sidecar eine Fabric, die von der bekannten abweicht. Dann gilt:

- Die alte Fabric wird `absent`; ihre übernommenen und nicht übernommenen Nodes werden **Getrennt** (`detached`) mit `fabric_mismatch`. Sie bleiben getrennt, auch wenn die alte Fabric später zurückkehrt; nur Reparieren oder Neu verknüpfen holt sie zurück.
- Die Nodes der neuen Fabric werden **Nicht übernommen** (`unclaimed`). Sie werden **nie automatisch zugeordnet**, auch nicht bei gleichen Node-IDs oder Seriennummern, weil das einen Flow an das falsche physische Gerät binden könnte. Zuordnen geht nur ausdrücklich per [Neu verknüpfen (relink)](#aktionen).
- Das Audit-Log erhält `matter.fabric_mismatch_detected`.

Hat der Sidecar gar keine Fabric, werden die übernommenen und nicht übernommenen Nodes mit `fabric_absent` getrennt. Was danach passiert, hängt von der Fabric ab, die der Sidecar später meldet:

- Dieselbe Fabric: Die mit `fabric_absent` getrennten Nodes werden wie oben anhand ihrer exakten Identität wieder verbunden.
- Eine **andere** Fabric (ein geleerter Sidecar startet zuerst ohne Fabric und erst dann mit einer neuen): Das ist dieselbe Abweichung wie nach einer Wiederherstellung. Die mit `fabric_absent` getrennten Nodes erhalten `fabric_mismatch`, und das Audit-Log erhält `matter.fabric_mismatch_detected`.

Ist die Attraccess-Datenbank **älter** als der Sidecar, werden die ihr unbekannten Nodes als **Nicht übernommen** (`unclaimed`) in Quarantäne genommen. Ist sie **neuer**, werden die Nodes getrennt, die der Sidecar nicht mehr listet.

## Inbetriebnahme, Entfernen und weitere Administratoren

Die Inbetriebnahme (siehe [Inbetriebnahme](plugins/matter/commissioning.md)) legt den Node direkt als `claimed` durch den ausführenden Benutzer an, samt Endpunkten, in einer Transaktion. Wird ein Node aus der Fabric entfernt oder das Entfernen erzwungen, steht `lifecycleState` auf `removed` mit `removalReason` `removed_from_fabric` oder `forced_from_fabric`; das Nur-Datensatz-„Entfernen erzwingen“ behält seinen eigenen Grund. Endpunkte werden stillgelegt, die Historie bleibt. Ein `removed`-Node wird nie wieder übernommen; eine erneute Inbetriebnahme legt einen neuen Datensatz an.

Ein Node trägt seine weiteren Administratoren (Fabric-Index, Hersteller-ID, Fabric-Label und ob die Fabric die von Attraccess ist) als JSON-Textspalte `administrators`. Die Plugin-Speichermigration 3 ergänzt sie zusammen mit der booleschen Spalte `attestation_overridden`, die einen mit dem Entwicklungs-Override der Attestierung in Betrieb genommenen Node kennzeichnet (siehe [Inbetriebnahme](plugins/matter/commissioning.md#entwicklungs-override)). Beide Spalten sind nullbar; Zeilen von vor der Migration tragen null. Sie wird schreibgeschützt angezeigt. Aktionen einer externen Fabric werden nie einem Attraccess-Benutzer zugeordnet: Solche Audit- und Verlaufseinträge tragen keine `userId`.

## Aktionen

Alle Aktionen brauchen `matter.devices.manage`, validieren ihre Eingabe, werden im Audit-Log festgehalten und antworten mit `409` bei einem nicht erlaubten Übergang und mit `404` bei einer unbekannten ID.

| Aktion                         | Von                                     | Wirkung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Übernehmen (claim)             | `unclaimed`                             | Übernimmt den Node, optional mit Namen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Neu verknüpfen (relink)        | `detached` (Ziel), `unclaimed` (Quelle) | Verschiebt Protokoll-Identität, Endpoints, Cluster und Zustand der Quelle auf den getrennten Eintrag. Dessen UUID, Namen und Flow-Verweise bleiben. Der Eintrag kehrt in den Zustand zurück, den er vor dem Trennen hatte: **Übernommen** (`claimed`), wenn er je übernommen war, sonst **Nicht übernommen** (`unclaimed`). Neu verknüpfen übernimmt den Node nicht implizit. Die Quelle wird `removed` (merged). Weichen Hersteller, Produkt oder Seriennummer ab, antwortet der Aufruf mit `409`, außer `confirmIdentityMismatch: true` wird gesendet. |
| Reparieren (repair)            | `unclaimed`, `claimed`, `detached`      | Liest einen Node erneut vom Sidecar und aktualisiert Identität, Endpoints und Fähigkeiten. Verbindet einen getrennten Node wieder, den der Sidecar mit gleicher Identität meldet. Antwortet mit `409` („Run a reconciliation first“), wenn die Fabric des Nodes nicht die aktive ist, damit nie zwei Fabrics gleichzeitig aktiv sind; mit `409`, wenn der Sidecar eine andere oder gar keine Fabric betreibt oder den Node nicht meldet; mit `503`, wenn der Sidecar nicht antworten kann. In all diesen Fällen ändert sich nichts.                      |
| Archivieren (archive)          | `detached`, `unclaimed`                 | Legt den Node beiseite.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Wiederherstellen (restore)     | `archived`                              | Zurück zu `detached`, mit dem Grund, aus dem er getrennt wurde (bei einem Node, der archiviert wurde, als er nicht übernommen war: `absent_from_sidecar`, oder `fabric_mismatch`, wenn seine Fabric nicht mehr die aktive ist). Ein durch eine Fabric-Abweichung getrennter Node bleibt `fabric_mismatch` und wird daher nicht von selbst wieder verbunden. Jeden anderen verbindet der nächste Abgleich wieder, wenn der Sidecar ihn listet.                                                                                                            |
| Zwangsentfernen (force-remove) | jeder Zustand außer `removed`           | Legt den Eintrag und seine Endpoints still. Die Historie bleibt. **Nur Attraccess:** Der Sidecar wird nicht berührt. Listet er den Node weiter, nimmt der nächste Abgleich ihn erneut als **neuen** nicht übernommenen Eintrag in Quarantäne. Braucht `confirm: true`.                                                                                                                                                                                                                                                                                   |
| Bearbeiten (PATCH)             | jeder Zustand außer `removed`           | Ändert Name, Beschreibung oder Standort (und sonst nichts).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

Die Anfrage zum Neu verknüpfen geht an das getrennte Ziel (`POST /matter/nodes/:id/relink`), mit diesem Body:

```json
{ "sourceNodeId": "<die id (UUID) des Quell-Eintrags, nicht seine Matter-nodeId>", "confirmIdentityMismatch": true }
```

`confirmIdentityMismatch` ist optional. Endpoints werden anhand der Endpoint-ID (und, wenn bekannt, der eindeutigen ID des überbrückten Geräts) zugeordnet; die Zustandszeilen eines zugeordneten Endpoints werden durch den aktuellen Zustand der Quelle ersetzt.

Ein Sidecar-Release, das einzelne Nodes nicht lesen kann, antwortet mit `unsupported_capability`; Reparieren antwortet dann mit `503` und ändert nichts.

## Zustand

Jeder Endpoint hat pro Zustandsschlüssel wie `onOff.onOff` eine Zeile, die an Ort und Stelle aktualisiert wird. Häufige Meldungen aktualisieren nur diese Zeile. Sie erzeugen keine Historie und keine Audit-Einträge.

`GET /matter/endpoints/:id/state` liefert `{ endpointRef, states: [...], capabilities: [...] }`. `capabilities` enthält die zugeordneten [Standardprofile](plugins/matter/profiles.md) des Endpoints mit normalisierten Werten und Einheiten. `states` hat einen Eintrag pro Zustandsschlüssel mit diesen Feldern:

| Feld                     | Bedeutung                                                                                                                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stateKey`               | `<cluster>.<attribute>`, zum Beispiel `onOff.onOff`                                                                                                                                                                     |
| `reported`               | Der letzte Wert, wann er beobachtet und empfangen wurde, woher er kam (`subscription_report`, `read`, `command_response`) und seine Qualität                                                                            |
| `freshness`              | `fresh`, `stale` oder `unknown` (nie gemeldet), beim Lesen aus `observedAt` und `staleAfterMs` berechnet                                                                                                                |
| `staleAfterMs`           | Millisekunden nach `observedAt`, ab denen der Wert als veraltet gilt: standardmäßig 600000 (10 Minuten) oder das Doppelte des maximalen Subscription-Intervalls, wenn bekannt                                           |
| `requested`              | Der angeforderte Wert, wann, von wem, mit Request-ID und Korrelations-ID                                                                                                                                                |
| `command`                | `none`, `requested`, `accepted`, `reported` (bestätigt), `uncertain` oder `failed`, mit den Zeiten für angenommen und gemeldet                                                                                          |
| `confirmed`              | `true` nur, wenn **nach** der Anforderung eine Meldung mit dem angeforderten Wert eintraf, diese Meldung den angenommenen Befehl abgeschlossen hat und seitdem keine externe Zustandsänderung stattfand                 |
| `externalChange`         | Eine Meldung, die vom letzten Wert abweicht, während kein Befehl unterwegs war (`requested` oder `accepted`), auch nachdem ein Befehl abgeschlossen ist; der angeforderte Wert nach einem ungewissen Befehl zählt nicht |
| `fault`                  | Störungscode, Meldung und Zeit; wird von der nächsten guten Meldung gelöscht                                                                                                                                            |
| `changedWhileUnobserved` | `{ at }`, wenn ein Abgleich den Wert nach einer unbeobachteten Zeit verändert vorfand (siehe [Wiederherstellung](#wiederherstellung-nach-unbeobachteter-zeit)), sonst `null`                                            |
| `uncertainActuation`     | `true`, solange der Befehl `uncertain` ist                                                                                                                                                                              |

**Angenommen heißt nie erledigt.** Ein angenommener Befehl bleibt „angenommen“, bis er ein Ergebnis hat: eine passende Meldung, das Bestätigungslesen oder ein Verbindungsverlust bzw. Neustart (siehe [Phasen und Ergebnisse](plugins/matter/data-model.md#phasen-und-ergebnisse)). „Nach der Anforderung“ vergleicht die eigene Empfangszeit des Plugins mit der Zeit der Anforderung, eine nachgehende Uhr in Gerät oder Sidecar spielt also keine Rolle. Ein `uncertain`-Befehl bleibt unsicher bis zu einer neuen Anforderung: Eine spätere Meldung aktualisiert den Wert und wird als späte Meldung festgehalten, mehr nicht.

**Der Abgleich schließt nie einen Befehl ab.** Ein Wert aus einem Abgleich-Snapshot oder aus der ersten Meldung eines neuen Abonnements wurde nicht beim Ändern beobachtet. Er aktualisiert den aktuellen Wert (und kann `changedWhileUnobserved` setzen), bestätigt aber nie einen Befehl, lässt ihn nie fehlschlagen und ist keine späte Meldung.

Eine externe Zustandsänderung wird auch festgehalten, nachdem ein Befehl abgeschlossen ist (`reported` oder `failed`), etwa wenn jemand das Gerät von Hand zurückschaltet. `confirmed` wird dann `false`.

Eine Störungsmeldung setzt die Qualität `fault` und die Störungsfelder, behält aber den letzten guten gemeldeten Wert. Sie bestätigt keinen Befehl und zählt nicht als externe Zustandsänderung. Die nächste gute Meldung löscht die Störung.

Stillgelegte Endpoints (vom Sidecar entfernt, ersetzte überbrückte Hardware, ein zwangsentfernter Node) behalten ihre Zustandszeilen, sodass `GET /matter/endpoints/:id/state` für sie weiterhin antwortet.

Das Protokoll angeforderter Befehle ist begrenzt: die neuesten 1.000 Zeilen und nichts, was älter als 30 Tage ist. Eine
Befehls-ID wird nur so lange als Wiederholung erkannt, wie ihre Zeile aufbewahrt wird.

## Direkte Befehle

`POST /matter/endpoints/:id/commands` sendet einen typisierten [Profilbefehl](plugins/matter/profiles.md#befehle) an ein
Gerät:

```json
{ "commandId": "<eine neue UUID>", "profileKey": "onOff", "command": "on", "confirm": true }
```

Dimmer erwarten `"args": { "level": 128 }`. Rohe Cluster- und Befehls-IDs werden abgewiesen. Ein optionaler Header
`x-correlation-id` (eine UUID) wird mit dem Befehl gespeichert und an den Sidecar gesendet. Denselben Dienst wird der
Befehls-Flow-Node nutzen.

**Die Befehls-ID macht eine Anfrage gefahrlos wiederholbar.** Das Plugin speichert den Befehl, bevor es ihn sendet, und
sendet ihn nur einmal. Eine Wiederholung mit derselben ID und demselben Body liefert das gespeicherte Ergebnis, ohne
etwas zu senden; dieselbe ID mit anderem Endpoint, Befehl oder anderen Argumenten antwortet `409 command_id_conflict`.

### Abgewiesen, bevor etwas gesendet wird

Die Prüfungen laufen in dieser Reihenfolge. Eine Abweisung antwortet `{ "result": "refused", "reason": "…" }`; nichts
wird gesendet, gespeichert oder protokolliert.

| `reason`                                                | Status | Wann                                                                                                                                                        |
| ------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unknown_endpoint`, `unknown_device`, `unknown_command` | 404    | Endpoint oder Gerät gibt es nicht, oder das Profil hat diesen Befehl nicht                                                                                  |
| `invalid_arguments`                                     | 400    | Fehlendes, unbekanntes oder außerhalb der Grenzen liegendes Argument                                                                                        |
| `not_claimed`                                           | 409    | Das Gerät ist nicht übernommen                                                                                                                              |
| `unsupported_feature`                                   | 422    | Features oder angenommene Befehle des Geräts schließen ihn aus                                                                                              |
| `device_unreachable`                                    | 409    | Zustand `unreachable`, `faulted`, `detached` oder `unknown` (bei verbundenem Sidecar), oder die Bridge meldet `Reachable` false (unbekannt blockiert nicht) |
| `device_stale`                                          | 409    | Zustand `stale`                                                                                                                                             |
| `sidecar_unavailable`                                   | 503    | Das Plugin ist nicht mit dem Sidecar verbunden                                                                                                              |
| `sidecar_incompatible`                                  | 503    | Der Sidecar bietet keine Befehle an                                                                                                                         |
| `confirmation_required`                                 | 409    | Ein Einschaltbefehl ohne `confirm: true`                                                                                                                    |
| `command_in_flight`                                     | 409    | Ein anderer Befehl für denselben Zustand dieses Endpoints hat noch kein Ergebnis                                                                            |
| `state_unknown`                                         | 409    | `toggle` ohne aktuellen Ein/Aus-Wert                                                                                                                        |

Eine fehlende Berechtigung antwortet wie bei jeder Route mit `403`.

### Phasen und Ergebnisse

Die Antwort (und `GET /matter/commands/:commandId`) ist das Ergebnis des Befehls: `commandId`, `correlationId`,
`endpointRef`, `profileKey`, `command`, `args`, `origin`, `confirmationGiven`, `requestedValue`, `requestedAt`, `requestedBy`, `phase` (`requested`,
`accepted`, `settled`), `result` (null, solange offen), `reason`, `acceptedAt`, `rejectedStatus`, `rejectedAt`,
`reportedAt`, `reportedValue`, `timedOutAt`, `lateReport` und `uncertainActuation`. Das POST antwortet, sobald der
Sidecar geantwortet hat; es wartet nicht auf die Bestätigung. Eine Ablehnung, die erst nach einem `uncertain`-Ergebnis
eintrifft, füllt `rejectedAt` und `rejectedStatus`; das Ergebnis bleibt `uncertain`.

Hat das Gerät den Befehl angenommen, wartet Attraccess bis zu 10 Sekunden auf eine Meldung mit dem angeforderten Wert.
Ohne eine liest es den Wert **einmal** vom Gerät (5 Sekunden). Ein Lesen ist nie ein zweiter Befehl.

| `result`                        | Bedeutung                                                                                                                   | Unsichere Ausführung |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `confirmed`                     | Angenommen; eine Meldung seit der Anforderung oder das Bestätigungslesen zeigt den Wert                                     | nein                 |
| `rejected`                      | Das Gerät hat ihn abgelehnt, mit seinem Status (`rejectedStatus`, etwa `BUSY`)                                              | nein                 |
| `not_sent`                      | Nachweislich nie an das Gerät gesendet                                                                                      | nein                 |
| `contradicted`                  | Angenommen, aber der Wert nach dem Fenster weicht vom angeforderten ab                                                      | nein                 |
| `unconfirmed`                   | Angenommen, keine passende Meldung; Lesen fehlgeschlagen oder Neustart                                                      | ja                   |
| `uncertain`                     | Keine Antwort: `reason` ist `timeout`, `sidecar_lost_before_acceptance` oder `interrupted` (Attraccess wurde neu gestartet) | ja                   |
| `sidecar_lost_after_acceptance` | Angenommen, dann brach die Sidecar-Verbindung vor einer Bestätigung ab                                                      | ja                   |

**Ein Ergebnis ändert sich nie.** Ein Befehl wird **nie automatisch erneut gesendet**: nicht nach einer
Zeitüberschreitung, einem Verbindungsabbruch, einer Wiederverbindung oder einem Neustart. Beim Start schließt das Plugin
offen gebliebene Befehle als `uncertain` (`interrupted`) oder, wenn das Gerät sie angenommen hatte, als `unconfirmed`;
ein wiederhergestelltes Backup ebenso. Eine Live-Meldung nach einem ungewissen Ergebnis wird als `lateReport` (`at`,
`value`, `matchesRequested`) festgehalten; das Ergebnis bleibt.

Ein schlafendes (zeitweise verbundenes) Gerät kann länger als die Aufruffrist von 10 Sekunden brauchen. Ein solcher
Befehl endet absichtlich als `uncertain`.

### Jetzt auslesen

`POST /matter/endpoints/:id/read` liest die Werte der Profile des Endpoints frisch vom Gerät und liefert dieselbe Form
wie der Zustands-Endpunkt. Am Gerät ändert sich nichts. Ein Lesen pro Gerät zur selben Zeit (`409 read_in_flight`);
weitere Fehler sind `sidecar_unavailable` oder `sidecar_incompatible` (503), `device_unreachable` (409) und `timeout`
(504).

### Was gespeichert wird

Jede Befehlszeile hält die Anforderung (ID, Endpoint, Profil und Befehl, Argumente, Herkunft `direct` oder `flow`, das
Bestätigungskennzeichen, Anforderer, Korrelations-ID, angeforderter Wert und Zeit), die Annahme oder Ablehnung (Zeit
und Status), die Meldung, die bestätigt oder widersprochen hat (Zeit und Wert), die Zeitüberschreitung, ob es eine
Unsichere Ausführung ist, Ergebnis und Grund sowie eine späte Meldung. Die Zeilen gehören zu den Matter-Backups.

### Ereignisse

Die Ereignisse `device.state` und `command.outcome` des Sidecars aktualisieren die Zustandszeilen:

- Beide Payloads können optional eine `fabricId` tragen. Ist sie vorhanden, gilt das Ereignis nur für den Node dieser Fabric. Ereignisse erreichen nur die aktive Fabric.
- Eine Meldung, die älter als die gespeicherte ist, wird ignoriert (Auslieferung in falscher Reihenfolge). Eine Meldung, die mehr als 5 Minuten in der Zukunft beobachtet wurde (gemessen an der Uhr des Plugins), wird ignoriert, ebenso ein Wert, der serialisiert größer als 4 KiB ist.
- Ein `command.outcome` gilt nur, wenn es den Endpoint nennt, für den der Befehl festgehalten wurde.
- Ereignisse für unbekannte, entfernte oder archivierte Endpoints werden ignoriert und nur gezählt.
- Ereignisse warten in einer begrenzten Warteschlange (10.000) und werden in Stapeln geschrieben (200 pro Transaktion). Darüber hinaus werden sie verworfen und gezählt.

`GET` und `POST /matter/reconciliation` liefern die Zähler seit dem Start des Plugins als `events`: `applied`, `outOfOrder`, `unknownEndpoint`, `inactiveNode`, `unmappedCluster`, `unknownCommand`, `futureTimestamp`, `oversizedValue` und `dropped`.

## Zustand und Verlauf der Geräte

Der Sidecar hält je Node ein verwaltetes Abonnement (Subscription) und meldet darüber: Attributwerte als `device.state`,
Matter-Ereignisse als `device.event` und den Zustand des Abonnements als `subscription.report`. Niemand legt diese
Abonnements von Hand an oder löscht sie: `POST /v1/subscriptions` und `DELETE /v1/subscriptions/{subscriptionId}`
antworten mit `unsupported_capability`.

### Zustand

Jeder Node hat einen Zustand, abgeleitet aus den Meldungen des Abonnements und aus der verstrichenen Zeit:

| Zustand       | Bedeutung                                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reachable`   | Das Gerät hat sich innerhalb seines Fensters der Funkstille gemeldet. Abonniert der Sidecar innerhalb des Fensters neu, bleibt der Node `reachable`        |
| `sleeping`    | Ein zeitweise verbundenes Gerät (ein ICD, ein schlafendes Endgerät) ist gerade nicht verbunden, aber noch innerhalb seines Fensters. Es ist nicht offline  |
| `stale`       | Der Sidecar ist mit dem Gerät verbunden, aber das Gerät hat sich nicht innerhalb seines Fensters gemeldet                                                  |
| `unreachable` | Der Sidecar ist nicht mit dem Gerät verbunden und das Fenster ist abgelaufen, oder der Sidecar hat einen ausdrücklichen Verlust gemeldet (siehe unten)     |
| `faulted`     | Das Gerät meldet eine Störung, die es blockiert, etwa ein klemmendes Schloss oder eine klemmende Tür. Der nächste erfolgreiche Schließvorgang hebt sie auf |
| `detached`    | Der Node ist getrennt (siehe [Lebenszyklus](#lebenszyklus))                                                                                                |
| `unknown`     | Das Plugin ist nicht mit dem Sidecar verbunden, oder der Sidecar hat den Node seit dem Verbindungsaufbau des Plugins noch nicht gemeldet                   |

Das **Fenster der Funkstille** ergibt sich aus dem, was das Gerät ausgehandelt hat: dem längsten Wert aus dem maximalen
Intervall des Abonnements, seiner ICD-Ruhezeit, seinem maximalen ICD-Check-in-Back-off und seinem
Session-Idle-Intervall, plus einer Toleranz von der Hälfte davon (mindestens 30 Sekunden). Nur solange nichts davon
bekannt ist, gelten 10 Minuten. Ein Schloss mit langer Ruhezeit (LIT), das sich einmal pro Stunde meldet, ist daher etwa
90 Minuten lang `sleeping`, bevor es als `unreachable` gilt.

Innerhalb des Fensters macht Funkstille allein einen Node nie unerreichbar. Das tut nur ein ausdrücklicher Verlust: Der
Sidecar meldet `check_in_missed` oder `peer_left`. Das gilt auch für ein Gerät, das schlafen darf: Ein verpasster
Check-in ist ein Verlust, kein Schlaf. Die Geräteseite zeigt neben dem Zustand den letzten Grund des Sidecars (zum
Beispiel „Check-in verpasst“ oder „Verbindet neu“).

Ein Wechsel zu `unreachable` oder `faulted` und eine Rückkehr zu `reachable` aus `unreachable`, `stale` oder `faulted`
(`recovered`) werden im [Verlauf](#verlauf) eingetragen. `sleeping`, `stale` und `unknown` sind erwartete Zustände und
werden nicht eingetragen. Ein Wechsel wird am letzten Zustand außer `unknown` gemessen: Ein Node, der vor einem Ausfall
des Sidecars `unreachable` war und danach `reachable` ist, hat sich erholt, und eine Störung, die den Ausfall überdauert,
wird nicht ein zweites Mal eingetragen.

### Wiederherstellung nach unbeobachteter Zeit

Die Beobachtung kann abreißen: Das Abonnement geht verloren, das Gerät startet neu, der Sidecar startet neu, oder dem
Ereignisstrom des Plugins fehlen Ereignisse. Eine live gemeldete Änderung der Anzahl der Administratoren eines Geräts
frischt außerdem seine Administratorenliste auf. Das Plugin gleicht dann ausdrücklich ab, trägt den Auslöser als
`lastTrigger` im Abgleichsstatus ein (angezeigt im Reiter **Systemzustand**) und führt die Schritte unten aus. Die
Auslöser sind:

| Auslöser                     | Wann                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `subscription_reestablished` | Das Abonnement eines Nodes ist zurück, nachdem es verloren war                                 |
| `node_restarted`             | Das Gerät hat neu gestartet (einmal je Neustart, nicht einmal je Meldung)                      |
| `administrators_changed`     | Die Fabric-Anzahl des Geräts hat sich live geändert: Ein anderes Ökosystem kam hinzu oder ging |
| `sidecar_restart`            | Der Sidecar hat neu gestartet                                                                  |
| `missed_sequence`            | Dem Ereignisstrom des Plugins fehlen Ereignisse                                                |
| `fabric_mismatch`            | Der Sidecar betreibt eine andere Fabric                                                        |
| `connect`                    | Die Verbindung zum Sidecar hat `connected` erreicht                                            |
| `commissioned`               | Eine Inbetriebnahme war erfolgreich                                                            |
| `manual`                     | Ein Administrator hat einen Lauf gestartet (`POST /matter/reconciliation`)                     |

Auslöser, die während eines Laufs eintreffen, werden zusammengefasst; der Lauf wird unter dem Auslöser eingetragen, der
am meisten über verpassten Zustand sagt. Die Schritte sind:

1. das Inventar wie bisher übernehmen,
2. die aktuellen Werte des Sidecars übernehmen (`GET /v1/state`). Ein Wert, der vom gespeicherten abweicht, wird als
   **unbeobachtet geändert** mit dem Zeitpunkt markiert, zu dem er gefunden wurde. Er ist keine externe Änderung, es
   wird kein Übergang erfunden und nichts dafür auditiert,
3. die Ereignisse lesen, die das Gerät noch hat, ab der ersten Ereignisnummer, die verpasst sein kann (`POST
/v1/nodes/{nodeId}/events/read`). Sie werden mit den eigenen Zeitstempeln des Geräts eingetragen und als
   nachträglich gelesen markiert. Hat das Gerät die ältesten nicht mehr, nennt genau ein Eintrag **Lücke im Verlauf**
   (`matter.history_gap`) den verlorenen Bereich. Ein schlafendes oder nicht erreichbares Gerät bleibt offen und wird
   beim nächsten Lauf gelesen.

Jedes Ereignis läuft zuerst durch ein Duplikat-Register (nach Fabric-ID, Node-ID und Ereignisnummer;
Befehlsergebnisse nach Request-ID und Ergebnis). So trägt weder ein wiederholter Strom noch die erste Meldung eines
neuen Abonnements noch ein Nachlesen dasselbe Ereignis zweimal ein. Ereignisse aus der Zeit, bevor das Plugin den Node
erstmals beobachtet hat, gehören nicht zum Verlauf.

Das Plugin speichert seine Position im Ereignisstrom des Sidecars und setzt nach einem Neustart dort fort. Hat der
Sidecar diese Ereignisse nicht mehr, verlangt der Strom einen Abgleich, und die Schritte oben holen nach, was sich
nachholen lässt. Ereignisse, die das Plugin erreicht haben, aber nicht gespeichert werden konnten (seine Warteschlange
war voll oder ein Schreibvorgang schlug fehl), werden genauso behandelt: Das Plugin liest die Ereignisse dieser Nodes ab
dem ersten verpassten erneut und gleicht mit dem Auslöser `missed_sequence` ab.

Ein Lücken-Eintrag sagt, dass Ereignisse verpasst worden sein **können**, nicht dass sie es wurden. Matter nummeriert die
Ereignisse eines Geräts über alle seine Fabrics, und das Gerät gibt die privaten Ereignisse eines anderen Ökosystems
(zum Beispiel dessen Änderungen der Zugriffssteuerung) nur an dieses Ökosystem heraus. Nummern solcher Ereignisse sehen
für Attraccess wie eine Lücke aus.

### Verlauf

Der Verlauf eines Nodes besteht aus Einträgen in der Audit-Domäne `matter`. Er umfasst, was das Gerät gemeldet hat, nie
Telemetrie:

| Kategorie     | Einträge                                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `security`    | `matter.lock_operated`, `lock_operation_failed`, `lock_alarm`, `door_state_changed`, `lock_user_changed`, `lock_state_changed` (außerhalb von Attraccess geändert), `command_outcome`, `administrators_changed`, `history_gap` |
| `operational` | `matter.node_health_changed` (nur `unreachable`, `faulted` und `recovered`, höchstens einmal je Node und Übergang in 15 Minuten)                                                                                               |
| `ota`         | `matter.ota_update`, reserviert für Firmware-Updates; bisher trägt nichts ihn ein                                                                                                                                              |

`matter.reconciliation_run` gehört zur Fabric, nicht zu einem Node. Er steht daher im Audit-Log, aber nicht im Verlauf
eines Nodes. Er wird nur eingetragen, wenn ein Lauf fehlschlug, Ereignisse nachlas, eine Lücke fand oder auf einen
Sidecar-Neustart, verpasste Ereignisse oder eine Fabric-Abweichung folgte. Von den Lebenszyklus-Einträgen unter
[Audit](#audit) zeigt der Verlauf die Inbetriebnahme des Nodes (`matter.node_commissioned`) und sein Entfernen aus der
Fabric (`matter.node_removed_from_fabric`, `matter.node_force_removed_from_fabric`). Die übrigen (übernommen, archiviert
und so weiter) stehen nur im Audit-Log.

Jeder Eintrag im Verlauf eines Nodes wird dem **System** zugeschrieben, nie einem Attraccess-Benutzer, der nicht
gehandelt hat; die einzige
Ausnahme ist der Eintrag `requested` eines direkten Befehls, dessen Akteur der Benutzer ist, der ihn gesendet hat. Das Detail `origin` sagt, woher ein Vorgang kam: `attraccess_command`, `external_fabric` (ein anderes
Ökosystem wie Apple Home), `manual`, `keypad`, `automatic`, `schedule`, `device` oder `unknown`. Ein Fernzugriff über
die eigene Fabric von Attraccess gilt nur dann als `attraccess_command`, wenn ein Befehl des Plugins ihn erklärt. Ein
`command_outcome` trägt den Benutzer, der den Befehl angefordert hat, als `requestedBy`. Dieses Detail steht nur im
Audit-Log: Die Verlaufs-API lässt es weg.

Jeder Eintrag hat `nodeRef` und `observation` (`live` oder `recovered`). Nur Einträge aus einem Geräteereignis
(Schließvorgänge, Schlossfehler und -alarme, Türzustände, Änderungen der Schlossbenutzer) tragen die `eventNumber` des
Geräts und, wenn das Gerät eine Uhr hat, `deviceTimestamp`. Die übrigen haben keine Ereignisnummer:

- `command_outcome` ist über Request-ID und Ergebnis eindeutig: `requested` (mit dem Benutzer als Akteur, siehe
  [Direkte Befehle](#direkte-befehle)), dann ein Ergebnis und gegebenenfalls eine späte Meldung (`lateReport`,
  `matchesRequested`). Er hält außerdem `reason`, `command`, `profile`, `confirmed`, `commandOrigin` und die
  Korrelations-ID fest,
- `node_health_changed` leitet das Plugin selbst ab,
- `lock_state_changed` stammt aus einem geänderten Attributwert,
- `history_gap` nennt den verlorenen Bereich als `fromEventNumber` und `toEventNumber`,
- `administrators_changed` stammt aus der Fabric-Anzahl des Geräts (OperationalCredentials `CommissionedFabrics`):
  `change` ist `fabric_added` oder `fabric_removed`. Die erste Anzahl, die das Plugin sieht, ist der Ausgangswert und
  wird nicht eingetragen.

Der Verlauf folgt den Einstellungen des Audit-Logs. Solange die Audit-Erfassung pausiert oder die Domäne `matter`
abgeschaltet ist (siehe [Auditprotokoll](settings/audit-log.md#protokollierung-einstellen)), wird nichts eingetragen, und
diese Ereignisse fehlen dauerhaft im Verlauf. Es gilt die globale Aufbewahrungsfrist des Audit-Logs; das Plugin hält
keine Kopie.

`GET /matter/nodes/:id/history` liefert standardmäßig Seiten mit 25 Einträgen (`limit` bis 100), neueste zuerst, mit
`nextCursor` für die nächste Seite. Weil die Lebenszyklus-Einträge des Nodes übersprungen werden, liest das Plugin weiter
(bis zu fünfmal), um eine Seite zu füllen; nach einer langen Folge von Lebenszyklus-Einträgen kann eine Seite trotzdem
kürzer sein, und `nextCursor` führt weiter. Ein fehlerhafter Cursor (keine positive ganze Zahl) liefert eine leere
Seite, keinen Fehler.

## Deaktivieren, Aktualisieren und Deinstallieren

| Ereignis                                                                                                          | Was mit den Matter-Daten passiert                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin deaktiviert oder nicht geladen (Plugins global deaktiviert, fehlgeschlagenes Laden, Boot-Guard-Quarantäne) | Nichts wird verändert oder gelöscht. Es läuft kein Abgleich, und der gespeicherte Zustand gilt anhand seiner Zeitstempel einfach als veraltet. Beim nächsten Laden läuft nach dem Verbindungsaufbau ein Abgleich.                             |
| Plugin-Aktualisierung                                                                                             | Es laufen nur additive neutrale Migrationen. Alle Daten bleiben erhalten.                                                                                                                                                                     |
| **Plugin-Deinstallation**                                                                                         | **Alle Matter-Tabellen und -Zeilen werden gelöscht**, auch die Verbindungseinstellungen. Die Fabric im Sidecar bleibt unberührt. Nach einer Neuinstallation erscheinen die Nodes als nicht übernommen; Namen und Flow-Verweise sind verloren. |

Sichern Sie vor dem Deinstallieren, was Sie brauchen, und planen Sie ein, die Nodes danach erneut zu übernehmen.

## REST-Endpunkte

Alle Endpunkte liegen unter `/api/matter/…`. Lesen braucht `matter.devices.read`, jede Änderung an Attraccess-Datensätzen `matter.devices.manage` (siehe [Berechtigungen](plugins/matter/permissions.md)). Nur `POST /matter/endpoints/:id/commands` sendet einen Befehl an ein Gerät; er braucht `matter.devices.command-direct` (siehe [Direkte Befehle](#direkte-befehle)).

| Endpunkt                                                                                 | Zweck                                                                                       |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `GET /matter/nodes?lifecycleState=&includeInactive=`                                     | Nodes auflisten (archivierte und entfernte nur auf Anfrage)                                 |
| `GET /matter/nodes/:id`                                                                  | Ein Node mit Endpoints, Clustern, Fähigkeiten und zugeordneten Profilen                     |
| `PATCH /matter/nodes/:id`, `PATCH /matter/endpoints/:id`                                 | `displayName`, `description`, `location` bearbeiten                                         |
| `POST /matter/nodes/:id/claim`, `relink`, `repair`, `archive`, `restore`, `force-remove` | Die Aktionen oben                                                                           |
| `GET /matter/endpoints/:id/state`                                                        | `{ endpointRef, states, capabilities }`: Zustandseinträge und normalisierte Profilwerte     |
| `POST /matter/endpoints/:id/commands`                                                    | Direkten Befehl senden (`matter.devices.command-direct`)                                    |
| `GET /matter/commands/:commandId`                                                        | Ergebnis eines Befehls (`matter.devices.read`)                                              |
| `POST /matter/endpoints/:id/read`                                                        | Jetzt auslesen (`matter.devices.read`)                                                      |
| `GET /matter/profiles`                                                                   | Der [Profilkatalog](plugins/matter/profiles.md)                                             |
| `GET /matter/nodes/:id/health`                                                           | Der Zustand des Nodes (auch Teil von `GET /matter/nodes` und `/nodes/:id`)                  |
| `GET /matter/nodes/:id/history?cursor=&limit=`                                           | Der Verlauf des Nodes, neueste zuerst, aus dem Audit-Log (503, solange es nicht lesbar ist) |
| `GET /matter/reconciliation`, `POST /matter/reconciliation`                              | Letztes Ergebnis und die Ereigniszähler (`events`); jetzt einen Abgleich ausführen          |

## Audit

Die Audit-Domäne `matter` erfasst `matter.node_quarantined`, `matter.node_detached`, `matter.node_reattached`, `matter.node_claimed`, `matter.node_relinked`, `matter.node_repaired`, `matter.node_archived`, `matter.node_restored`, `matter.node_force_removed`, `matter.node_metadata_updated`, `matter.endpoint_metadata_updated` und `matter.fabric_mismatch_detected`. In der Oberfläche des Audit-Logs erscheinen sie mit lesbaren Namen, etwa „Matter node quarantined“. Der Gegenstand eines Eintrags zeigt eine aus der Plugin-UUID abgeleitete Zahl; die vollständige UUID steht in den Details des Eintrags (`nodeRef`, `endpointRef`, `fabricRef`). Die Einträge enthalten nur IDs, Aufzählungswerte und Kennzeichen, nie freien Text von Geräten oder Geheimnisse. Die Details von `matter.node_detached` und `matter.node_reattached` enthalten `fabricId` und `nodeId`. Telemetrie wird nie auditiert. Die Verlaufseinträge beschreibt [Verlauf](#verlauf).

Inbetriebnahme, Teilen und Entfernen aus der Fabric (siehe [Inbetriebnahme](plugins/matter/commissioning.md)) erfassen:

| Aktion                                        | Wann                                                                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `matter.commissioning_started`                | Ein Inbetriebnahme-Versuch hat begonnen; `attestationOverride` sagt, ob er den Entwicklungs-Override trägt                        |
| `matter.commissioning_failed`                 | Der Versuch ist gescheitert: Fehlercode, Schritt, Befundtypen der Attestierung und bei `already_commissioned` die Node-ID         |
| `matter.commissioning_interrupted`            | Der Versuch wurde unterbrochen: Neustart von Sidecar oder Plugin, Verbindungsabbruch oder Zeitüberschreitung                      |
| `matter.commissioning_cancelled`              | Der Benutzer hat den Versuch abgebrochen                                                                                          |
| `matter.commissioning_attestation_overridden` | Der Versuch lief trotz gescheiterter Attestierung weiter (Entwicklungs-Override), mit den Befundtypen                             |
| `matter.node_commissioned`                    | Der Node wurde als übernommen registriert; `attestation` ist `verified` oder `overridden`, mit etwaigen Befundtypen auf Warnstufe |
| `matter.commissioning_finished`               | Der Benennungsschritt hat einen Namen, einen Ort oder Endpunktnamen gespeichert                                                   |
| `matter.node_removed_from_fabric`             | Das Gerät hat die Attraccess-Fabric verlassen, mit dem vorherigen Zustand und der neuen Fabric-Generation                         |
| `matter.node_force_removed_from_fabric`       | Der Sidecar hat den Node vergessen, ohne das Gerät zu kontaktieren, mit dem vorherigen Zustand und der neuen Generation           |
| `matter.node_removal_failed`                  | Ein Entfernen ist gescheitert: Modus (`normal` oder `force`) und Grund                                                            |
| `matter.node_shared`                          | Ein Freigabefenster wurde geöffnet, mit seiner Dauer in Sekunden                                                                  |
| `matter.node_share_revoked`                   | Ein Benutzer hat das Freigabefenster geschlossen; `closed` sagt, ob das Gerät es noch offen hatte                                 |
| `matter.node_share_expired`                   | Das Freigabefenster ist abgelaufen                                                                                                |

Gegenstand von `matter.commissioning_started`, `matter.commissioning_failed`, `matter.commissioning_interrupted`, `matter.commissioning_cancelled` und `matter.commissioning_attestation_overridden` ist die Inbetriebnahme-Sitzung (`sessionRef` in den Details), bei den übrigen der Node. Kein Eintrag enthält je einen Setup- oder Freigabecode.

Einträge des Abgleichs (`matter.node_quarantined`, `matter.node_detached`, `matter.node_reattached`, `matter.fabric_mismatch_detected`) tragen `initiator`: `system`, wenn ein automatischer Auslöser den Abgleich gestartet hat, `administrator` bei einem manuellen `POST /matter/reconciliation`. Automatische Einträge zeigen **System oder anonym** als Akteur, manuelle nennen den Benutzer, der sie gestartet hat.
