# Matter: Standard-Fähigkeitsprofile

<!-- llms-description: Matter-Standard-Fähigkeitsprofile (Schalter, Sensoren, Batterie, Energie, Erreichbarkeit, Zustand): Zuordnung, normalisierte Werte und Einheiten, Unterstützung und Teststatus. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Ein **Fähigkeitsprofil** beschreibt, was ein Endpoint in Attraccess-Begriffen kann: eine Last schalten, eine Temperatur
messen, einen Batteriestand melden. Das Matter-Plugin leitet die Profile jedes Endpoints aus seinen Standard-Clustern,
Features und Attributen ab. Eine Hersteller- oder Produktliste gibt es nicht: Jedes Gerät, das die Cluster umsetzt,
bekommt dieselben Profile, egal von wem es stammt.

Die Profile **beschreiben** Geräte: Sie zeigen normalisierte Werte auf der Geräteseite und in der API und nennen die
typisierten Befehle, die ein Profil kennt. Genau diese Befehle, und nichts sonst, lassen sich als
[direkte Befehle](plugins/matter/data-model.md#direkte-befehle) senden; rohe Cluster- und Befehls-IDs werden nie
ausgeführt.

## Der Katalog

| Profil             | Gruppe         | Zugeordnet über                                                               | Werte (Einheit)                                                                         |
| ------------------ | -------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `dimmable`         | Aktor          | On/Off und Level Control (0x0008). Varianten: Licht, Steckdose, Laststeuerung | `level` (0 bis 254)                                                                     |
| `onOff`            | Aktor          | On/Off (0x0006). Varianten nach Gerätetyp: Steckdose, Licht, Relais           | `on` (an/aus)                                                                           |
| `contact`          | Sensor         | Boolean State (0x0045), nicht bei Frost-, Wasser- oder Regenmelder            | `closed` (`true` heißt: Kontakt geschlossen)                                            |
| `humidity`         | Sensor         | Relative Humidity Measurement (0x0405)                                        | `humidity` (%)                                                                          |
| `occupancy`        | Sensor         | Occupancy Sensing (0x0406)                                                    | `occupied`                                                                              |
| `temperature`      | Sensor         | Temperature Measurement (0x0402)                                              | `temperature` (°C)                                                                      |
| `battery`          | Batterie       | Power Source (0x002F) mit dem Batterie-Feature                                | `percent` (%), `chargeLevel` (`ok`, `warning`, `critical`), `replacementNeeded`         |
| `electricalEnergy` | Energie        | Electrical Energy Measurement (0x0091)                                        | Bezogene und eingespeiste Energie, kumuliert und periodisch (kWh), jeweils mit Zeitraum |
| `electricalPower`  | Energie        | Electrical Power Measurement (0x0090)                                         | `activePower` (W), `voltage` (V), `current` (A)                                         |
| `reachability`     | Erreichbarkeit | Bridged Device Basic Information (0x0039) oder Basic Information (0x0028)     | `reachable`, aus dem Attribut Reachable und dem Zustand des Nodes                       |
| `health`           | Zustand        | Jeder Endpoint                                                                | `state` (Zustand des Nodes), `valueQuality` (die schlechteste Qualität des Endpoints)   |

`GET /matter/profiles` liefert den Katalog in dieser Reihenfolge: für jedes Profil Cluster, Gerätetypen, Features,
Werte mit Einheiten und Grenzen, Befehle mit ihren Argumenten und Verfügbarkeitsregeln (`availabilityRules`), Sicherheitsklasse, Übersetzungsschlüssel und
`testedByAttraccess` (die Produkte, mit denen Attraccess es getestet hat).

### Aktoren sind nie Sicherheitsfunktionen

`onOff` und `dimmable` sind Komfortschaltungen. Ihre Sicherheitsklasse ist `non_safety`: Eine eingeschaltete Steckdose
ist nie eine Freigabe im Sinne der Maschinensicherheit. Die Geräteseite sagt das bei jedem Aktor.

## Zuordnung

Ein Endpoint kann mehrere Profile haben: Eine Steckdose mit Leistungsmessung ist zugleich `onOff`, `electricalPower`,
`electricalEnergy` und `health`. Die Profile stehen in fester Reihenfolge (Aktoren, Sensoren, Batterie, Energie,
Erreichbarkeit, Zustand; bei Gleichstand nach Schlüssel), sodass derselbe Endpoint immer dieselbe Liste ergibt.

Das **primäre Profil** stammt aus der ersten passenden Gruppe (Erreichbarkeit und Zustand zählen nicht). Innerhalb
dieser Gruppe entscheiden die Gerätetypen des Endpoints: Ein Temperatursensor, der auch die Luftfeuchte misst, ist
`temperature`, und nennt der Endpoint mehrere passende Gerätetypen, gewinnt der zuerst genannte. Ohne passenden
Gerätetyp entscheidet die Reihenfolge oben. Das primäre Profil benennt den Endpoint auf der Geräteseite in
verständlichen Worten. Ein Türschloss behält das primäre Profil `lock`, der Aggregator-Endpoint einer Bridge
`bridge_aggregator`; ein Endpoint ohne Profil ist `generic`. Gerätetypen wählen die Variante (Steckdose, Licht, Relais)
und das primäre Profil und schließen einzelne Bedeutungen eines gemeinsamen Clusters aus; ob ein Profil passt,
entscheiden sie nie.

Vor dem Katalog gespeicherte Endpoints funktionieren weiter: Das Plugin-Update schreibt ihre alten Schlüssel für das
primäre Profil (etwa `on_off_actuator` oder `contact_sensor`) auf die neuen Schlüssel um, und ein Schlüssel aus einer
älteren Sicherung wird bis zum nächsten Abgleich als sein neuer Schlüssel gelesen. Das Update entfernt außerdem
Zustandseinträge unter unbenannten Attributschlüsseln (etwa `electricalPowerMeasurement.attr4`), die jetzt einen Namen
haben; neue Meldungen landen unter dem benannten Schlüssel.

## Unterstützung und Teststatus

| Feld      | Werte                                                            | Bedeutung                                                                                                                                                                                |
| --------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `support` | `supported`, `partial`, `unsupported`                            | Ob das Plugin das Profil auf diesem Endpoint bedienen kann. `partial`: Ein erwartetes Attribut (etwa der Messbereich eines Sensors) fehlt; die vorhandenen Werte funktionieren trotzdem. |
| `missing` | `attribute:<cluster>.<attribute>`, `feature:<cluster>.<feature>` | Was dem Endpoint für das Profil fehlt. Ein optionales Attribut (etwa Basic Information `Reachable` auf Endpoint 0) steht hier, das Profil bleibt aber `supported`                        |
| `tested`  | `tested_by_attraccess`, `not_tested`                             | Nur zur Information: ob Attraccess dieses Produkt mit diesem Profil getestet hat. Es schränkt nie ein, was Sie mit einem Gerät tun können.                                               |

## Werte

Jeder Wert eines Profils hat:

- `value`: den normalisierten Wert, oder `null` mit `unknownReason`: `not_reported` (noch nichts gemeldet),
  `null_from_device` (das Gerät hat keinen Wert gesendet), `malformed` (unlesbar), `out_of_range` oder
  `unsupported_feature` (das Gerät führt das Attribut nicht),
- `unit`: `Cel`, `%`, `W`, `V`, `A` oder `kWh`,
- `quality`, `freshness` (`fresh`, `stale`, `unknown`) und `observedAt`, nach denselben Regeln wie die
  [Zustandseinträge](plugins/matter/data-model.md#zustand); ein schlafendes Gerät bleibt innerhalb seines
  Schlaffensters aktuell,
- `constraints`: Minimum, Maximum und Schrittweite. Sensoren engen sie auf den Bereich ein, den das Gerät meldet,
- `raw`: Cluster, Attribut, Zustandsschlüssel, Rohwert und seine Herkunft. Die Geräteseite zeigt das nur unter
  **Diagnose**.

Umrechnungen: Temperatur und Luftfeuchte kommen in Hundertsteln, der Batteriestand in halben Prozent, Leistung,
Spannung und Strom in Milliwatt, Millivolt und Milliampere, Energie in Milliwattstunden. Große Zähler kommen als
Zeichenketten und behalten ihre Genauigkeit. Ein fehlerhafter Wert eines Attributs macht nur diesen Wert unbekannt;
alles andere am Endpoint funktioniert weiter.

### Erreichbarkeit

Erreichbarkeit gehört zu dem Endpoint, der ein Reachable-Attribut hat: dem Root-Endpoint 0 (Basic Information) und
jedem überbrückten Endpoint (Bridged Device Basic Information). Ein Node, der nicht erreichbar oder getrennt ist, ist
nicht erreichbar, egal was das Attribut zuletzt meldete. Fehlt dem Root-Endpoint das optionale Attribut, entscheidet
der Zustand seines Nodes. Die anderen Endpoints des Nodes zeigen nur das Profil `health`.

### Energiezähler

Kumulierte Energie wächst nur. Meldet ein Gerät einen kleineren kumulierten Wert, hält Attraccess ein **Zählerereignis**
mit dem Wert davor und dem Zeitpunkt fest: `wrap`, wenn der Zähler in der oberen Hälfte seines Bereichs war (Matter
erlaubt 0 bis 2^62 mWh), sonst `reset` (auch, wenn das Gerät einen neuen Startzeitpunkt meldet). Der neue Wert wird so
angezeigt, wie er ist; Attraccess berechnet nie eine negative Menge. Periodische Energie ist die Energie eines Zeitraums
und wird mit Beginn und Ende angezeigt.

### Befehle

Jedes Profil nennt seine Befehle mit `available` und, wenn nicht verfügbar, `reason`: `feature_missing` (die Features
des Geräts schließen ihn aus, etwa „An“ bei einem Nur-Aus-Schalter), `not_accepted` (nicht in der Liste der angenommenen
Befehle des Endpoints), `not_claimed` oder `unreachable` (der Node ist weder erreichbar noch schlafend, oder eine Bridge
meldet das Gerät hinter diesem Endpoint als nicht erreichbar). Meldet eine Bridge `Reachable` nie, bleibt es unbekannt: Das blockiert keinen Befehl; ist das Gerät hinter der Bridge
weg, endet er als abgelehnt oder ungewiss.

| Profil     | Befehl                 | Argumente                                                           | Angeforderter Wert      | `confirm: true` |
| ---------- | ---------------------- | ------------------------------------------------------------------- | ----------------------- | --------------- |
| `onOff`    | `on`                   | keine                                                               | ein                     | ja              |
| `onOff`    | `off`                  | keine                                                               | aus                     | nein            |
| `onOff`    | `toggle`               | keine                                                               | das Gegenteil von jetzt | ja              |
| `dimmable` | `moveToLevelWithOnOff` | `level` (0 bis 254), optional `transitionTime` (0 bis 65534, 0,1 s) | die Stufe (über 0: ein) | ab Stufe 1      |

Ein Gerät, das die Stufe begrenzt (viele Leuchten gehen nie unter 1), endet als `contradicted`. Eine `transitionTime`,
die länger als das Bestätigungsfenster (10 s) ist, endet ebenfalls als `contradicted`, weil die Stufe noch nicht
erreicht ist. Ohne `transitionTime` nutzt das Gerät seine eigene Ein/Aus-Übergangszeit.

## API

| Endpunkt                          | Profile in der Antwort                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /matter/nodes/:id`           | Für jeden Endpoint `profile` (primär) und `profiles`: jeder Treffer mit Unterstützung, Teststatus, Fehlendem und Befehlen |
| `GET /matter/endpoints/:id/state` | `states` unverändert, dazu `capabilities`: jeder Treffer mit seinen normalisierten Werten                                 |
| `GET /matter/profiles`            | Der Katalog                                                                                                               |

Alle brauchen `matter.devices.read` (siehe [Berechtigungen](plugins/matter/permissions.md)).
