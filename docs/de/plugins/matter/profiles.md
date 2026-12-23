# Matter: Standard-Fähigkeitsprofile

<!-- llms-description: Matter-Standard-Fähigkeitsprofile (Schalter, Leuchten, Schlösser, Beschattung, Ventile, Lüfter, Sensoren, Batterie, Energie): Zuordnung, Werte, Alarme und Befehle. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Ein **Fähigkeitsprofil** beschreibt, was ein Endpoint in Attraccess-Begriffen kann: eine Last schalten, eine Temperatur
messen, einen Batteriestand melden. Das Matter-Plugin leitet die Profile jedes Endpoints aus seinen Standard-Clustern,
Features und Attributen ab. Eine Hersteller- oder Produktliste gibt es nicht: Jedes Gerät, das die Cluster umsetzt,
bekommt dieselben Profile, egal von wem es stammt.

Die Profile **beschreiben** Geräte: Sie zeigen normalisierte Werte auf der Geräteseite und in der API und nennen die
typisierten Befehle, die ein Profil kennt. Genau diese Befehle, und nichts sonst, lassen sich als
[direkte Befehle](plugins/matter/data-model.md#direkte-befehle) senden oder als
Aktion in [Flows](plugins/matter/flow-node.md) verwenden; rohe Cluster- und Befehls-IDs werden nie
ausgeführt.

### Ein Manifest

Jedes Profil ist genau einmal beschrieben, in einem Manifest: seine Cluster, Werte, Einheiten, Befehle, Argumente,
Bedienelemente, Gruppen, Alarme und Warnungen. Die Bedienelemente auf der Geräteseite und die Zustände und Aktionen des
Geräts in Flows werden beide daraus erzeugt. Ein neues Profil erscheint daher in beiden ohne weitere Arbeit,
und beide bieten immer dieselben Befehle mit denselben Grenzen und Auswahlmöglichkeiten.

Ein Profil kann nur die Attribute lesen und schreiben, die der Sidecar weiterleitet (siehe
[Architektur](plugins/matter/architecture.md)). Ein neuer Cluster oder ein neues Attribut wird zuerst im Vertrag
ergänzt, sonst schlägt ein Plugin-Test fehl.

## Der Katalog

| Profil                | Gruppe         | Zugeordnet über                                                               | Werte (Einheit)                                                                                                                                                                                   |
| --------------------- | -------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `colorLight`          | Aktor          | Color Control (0x0300)                                                        | `colorMode` (`hueSaturation`, `xy`, `colorTemperature`), `colorTemperature` (K)                                                                                                                   |
| `dimmable`            | Aktor          | On/Off und Level Control (0x0008). Varianten: Licht, Steckdose, Laststeuerung | `level` (0 bis 254)                                                                                                                                                                               |
| `doorLock`            | Aktor          | Door Lock (0x0101)                                                            | `lockState`, `condition` (`ok`, `jammed`, `asleep`, `offline`), `doorState`, `lastAlarm`, `lastChange` (`attraccess`, `external`), `requirePinForRemoteOperation`                                 |
| `fan`                 | Aktor          | Fan Control (0x0202)                                                          | `mode` (`off`, `low`, `medium`, `high`, `on`, `auto`, `smart`), `speed` (%), `speedSetting` (%)                                                                                                   |
| `onOff`               | Aktor          | On/Off (0x0006). Varianten nach Gerätetyp: Steckdose, Licht, Relais           | `on` (an/aus)                                                                                                                                                                                     |
| `valve`               | Aktor          | Valve Configuration and Control (0x0081)                                      | `state` (`closed`, `open`, `transitioning`), `level` (%), `remainingDuration` (s), `fault`                                                                                                        |
| `windowCovering`      | Aktor          | Window Covering (0x0102)                                                      | `liftPosition` (%), `tiltPosition` (%), `movement` (`stopped`, `moving`)                                                                                                                          |
| `airQuality`          | Sensor         | Air Quality (0x005B)                                                          | `airQuality` (`good` bis `extremelyPoor`)                                                                                                                                                         |
| `co2`                 | Sensor         | Carbon Dioxide Concentration Measurement (0x040D)                             | `measuredValue` (in der Einheit, die das Gerät nennt: ppm, ppb, ppt, mg/m³, µg/m³, ng/m³, Partikel/m³ oder Bq/m³), `level` (`low`, `medium`, `high`, `critical`)                                  |
| `contact`             | Sensor         | Boolean State (0x0045), nicht bei Frost-, Wasser- oder Regenmelder            | `closed` (`true` heißt: Kontakt geschlossen)                                                                                                                                                      |
| `flow`                | Sensor         | Flow Measurement (0x0404)                                                     | `flow` (m³/h)                                                                                                                                                                                     |
| `freeze`              | Sensor         | Boolean State an einem Frostmelder (Water Freeze Detector)                    | `detected` (ein Alarm)                                                                                                                                                                            |
| `humidity`            | Sensor         | Relative Humidity Measurement (0x0405)                                        | `humidity` (%)                                                                                                                                                                                    |
| `illuminance`         | Sensor         | Illuminance Measurement (0x0400)                                              | `illuminance` (lx)                                                                                                                                                                                |
| `leak`                | Sensor         | Boolean State an einem Wassermelder (Water Leak Detector)                     | `detected` (ein Alarm)                                                                                                                                                                            |
| `occupancy`           | Sensor         | Occupancy Sensing (0x0406)                                                    | `occupied`                                                                                                                                                                                        |
| `pm1`, `pm25`, `pm10` | Sensor         | PM1, PM2.5 und PM10 Concentration Measurement (0x042C, 0x042A, 0x042D)        | `measuredValue` und `level`, wie bei `co2`                                                                                                                                                        |
| `pressure`            | Sensor         | Pressure Measurement (0x0403)                                                 | `pressure` (kPa)                                                                                                                                                                                  |
| `rain`                | Sensor         | Boolean State an einem Regensensor (Rain Sensor)                              | `detected` (ein Alarm)                                                                                                                                                                            |
| `smokeCoAlarm`        | Sensor         | Smoke CO Alarm (0x005C)                                                       | `expressedState`, `smokeState`, `coState`, `batteryAlert` (`normal`, `warning`, `critical`), `testInProgress`, `hardwareFaultAlert`, `endOfServiceAlert`                                          |
| `temperature`         | Sensor         | Temperature Measurement (0x0402)                                              | `temperature` (°C)                                                                                                                                                                                |
| `tvoc`                | Sensor         | Total Volatile Organic Compounds Concentration Measurement (0x042E)           | `measuredValue` und `level`, wie bei `co2`                                                                                                                                                        |
| `battery`             | Batterie       | Power Source (0x002F) mit dem Batterie-Feature                                | `percent` (%), `chargeLevel` (`ok`, `warning`, `critical`), `replacementNeeded`, `type` (Typ und Anzahl, „4 × AA“), `rechargeable`, `chargeState`, `chargingFault`, `voltage` (V), `lastReplaced` |
| `electricalEnergy`    | Energie        | Electrical Energy Measurement (0x0091)                                        | Bezogene und eingespeiste Energie, kumuliert und periodisch (kWh), jeweils mit Zeitraum                                                                                                           |
| `electricalPower`     | Energie        | Electrical Power Measurement (0x0090)                                         | `activePower` (W), `voltage` (V), `current` (A)                                                                                                                                                   |
| `reachability`        | Erreichbarkeit | Bridged Device Basic Information (0x0039) oder Basic Information (0x0028)     | `reachable`, aus dem Attribut Reachable und dem Zustand des Nodes                                                                                                                                 |
| `health`              | Zustand        | Jeder Endpoint                                                                | `state` (Zustand des Nodes), `valueQuality` (die schlechteste Qualität des Endpoints)                                                                                                             |

Wasser-, Regen- und Frostmelder nutzen denselben Cluster wie ein Kontaktsensor: Der Gerätetyp entscheidet, was es ist.
Ein Wert, dessen Attribut von einem Feature abhängt (der `doorState` eines Schlosses, die Lamellen einer Beschattung,
die Öffnung eines Ventils), erscheint nur, wenn das Gerät das Feature hat. Türschlösser beschreibt
[Matter: Türschlösser](plugins/matter/door-locks.md), Batterien [Matter: Batterien und Alarme](plugins/matter/batteries.md).

`GET /matter/profiles` liefert den Katalog in dieser Reihenfolge: für jedes Profil Cluster, Gerätetypen, Features,
Werte mit Einheiten und Grenzen, Befehle mit ihren Argumenten, ihrer Bestätigungspflicht (`confirmation`) und Verfügbarkeitsregeln (`availabilityRules`), Sicherheitsklasse, Übersetzungsschlüssel und
`testedByAttraccess` (die Produkte, mit denen Attraccess es getestet hat).

### Aktoren sind nie Sicherheitsfunktionen

Schalter, Leuchten, Beschattungen, Ventile und Lüfter sind Komfortfunktionen. Ihre Sicherheitsklasse ist `non_safety`:
Eine eingeschaltete Steckdose ist nie eine Freigabe im Sinne der Maschinensicherheit. Die Geräteseite
sagt das bei jedem von ihnen.

Ein Türschloss ist anders: Seine Sicherheitsklasse ist `physical_security`. Wer Entriegeln ausführen kann, öffnet eine
Tür. Die Geräteseite zeigt bei jedem Schloss einen Warnhinweis zur physischen Sicherheit.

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

## Unterstützung und Teststatus

| Feld      | Werte                                                            | Bedeutung                                                                                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `support` | `supported`, `partial`, `unsupported`                            | Ob das Plugin das Profil auf diesem Endpoint bedienen kann. `partial`: Ein erwartetes Attribut (etwa der Messbereich eines Sensors) fehlt; die vorhandenen Werte funktionieren trotzdem.                                                  |
| `missing` | `attribute:<cluster>.<attribute>`, `feature:<cluster>.<feature>` | Was dem Endpoint für das Profil fehlt. Ein optionales Attribut (etwa Basic Information `Reachable` auf Endpoint 0) steht hier, das Profil bleibt aber `supported`                                                                         |
| `tested`  | `tested_by_attraccess`, `not_tested`                             | Nur zur Information: ob Attraccess dieses Produkt mit diesem Profil getestet hat. Es schränkt nie ein, was Sie mit einem Gerät tun können. Siehe [Mit echter Hardware getestet](plugins/matter/operator.md#mit-echter-hardware-getestet). |

## Werte

Jeder Wert eines Profils hat:

- `value`: den normalisierten Wert, oder `null` mit `unknownReason`: `not_reported` (noch nichts gemeldet),
  `null_from_device` (das Gerät hat keinen Wert gesendet), `malformed` (unlesbar), `out_of_range` oder
  `unsupported_feature` (das Gerät führt das Attribut nicht),
- `unit`: `Cel`, `%`, `W`, `V`, `mV`, `A`, `kWh`, `ppm`, `ppb`, `ppt`, `mg/m3`, `ug/m3`, `ng/m3`, `1/m3`, `Bq/m3`,
  `lx`, `kPa`, `m3/h`, `mired`, `K` oder `s`. Die Seite zeigt jede mit ihrem Zeichen (°C, µg/m³, m³/h),
- `alarm` und `attention`: Ein Alarm (Rauch, CO, Wasser, Regen, Frost, ein verklemmtes Schloss, ein Ventilfehler)
  erscheint rot auf der Geräteseite und als Chip in der Geräteliste. Ein Wert, der Aufmerksamkeit braucht (eine
  schwache Batterie, eine angelehnte Tür, das Lebensende eines Melders), erscheint gelb,
- `quality`, `freshness` (`fresh`, `stale`, `unknown`) und `observedAt`, nach denselben Regeln wie die
  [Zustandseinträge](plugins/matter/data-model.md#zustand); ein schlafendes Gerät bleibt innerhalb seines
  Schlaffensters aktuell,
- `constraints`: Minimum, Maximum und Schrittweite. Sensoren engen sie auf den Bereich ein, den das Gerät meldet,
- `raw`: Cluster, Attribut, Zustandsschlüssel, Rohwert und seine Herkunft. Die Geräteseite zeigt das nur unter
  **Diagnose**.

Ein Wert, den das Gerät nicht meldet, ist **unbekannt**, nie 0: Ein nicht gemeldeter Batteriestand heißt „unbekannt“,
nicht 0 %.

Umrechnungen: Temperatur und Luftfeuchte kommen in Hundertsteln, der Batteriestand in halben Prozent, Leistung,
Spannung und Strom in Milliwatt, Millivolt und Milliampere, Energie in Milliwattstunden, Positionen einer Beschattung
in Hundertstelprozent, die Farbtemperatur in Mired (angezeigt in Kelvin), die Beleuchtungsstärke auf einer
logarithmischen Skala (angezeigt in Lux), der Druck in Zehntel-Kilopascal und der Durchfluss in Zehntel-Kubikmetern pro
Stunde. Große Zähler kommen als
Zeichenketten und behalten ihre Genauigkeit. Ein fehlerhafter Wert eines Attributs macht nur diesen Wert unbekannt;
alles andere am Endpoint funktioniert weiter.

### Erreichbarkeit

Erreichbarkeit gehört zu dem Endpoint, der ein Reachable-Attribut hat: dem Root-Endpoint 0 (Basic Information) und
jedem überbrückten Endpoint (Bridged Device Basic Information). Ein Node, der nicht erreichbar ist, gilt als nicht
erreichbar, egal was das Attribut zuletzt meldete. Fehlt dem Root-Endpoint das optionale Attribut, entscheidet
der Zustand seines Nodes. Die anderen Endpoints des Nodes zeigen nur das Profil `health`.

### Energiezähler

Kumulierte Energie wächst nur. Meldet ein Gerät einen kleineren kumulierten Wert, hält Attraccess ein **Zählerereignis**
mit dem Wert davor und dem Zeitpunkt fest: `wrap`, wenn der Zähler in der oberen Hälfte seines Bereichs war (Matter
erlaubt 0 bis 2^62 mWh), sonst `reset` (auch, wenn das Gerät einen neuen Startzeitpunkt meldet). Der neue Wert wird so
angezeigt, wie er ist; Attraccess berechnet nie eine negative Menge. Zählerereignisse
liegen im Arbeitsspeicher und sind daher nach einem Neustart von Attraccess weg. Periodische Energie ist die Energie eines Zeitraums
und wird mit Beginn und Ende angezeigt.

### Befehle

Jedes Profil nennt seine Befehle mit `available` und, wenn nicht verfügbar, `reason`: `feature_missing` (die Features
des Geräts schließen ihn aus, etwa „Ein“ bei einem Nur-Aus-Schalter), `not_accepted` (nicht in der Liste der angenommenen
Befehle des Endpoints), `faulted` (das Gerät meldet eine Störung, etwa ein verklemmtes Schloss, und kann erst wieder
handeln, wenn sie am Gerät behoben ist) oder `unreachable` (der Node ist weder erreichbar noch schlafend, oder eine Bridge
meldet das Gerät hinter diesem Endpoint als nicht erreichbar). Meldet eine Bridge `Reachable` nie, bleibt es unbekannt: Das blockiert keinen Befehl; das Ergebnis hängt dann davon ab,
was die Bridge antwortet und meldet.

| Profil           | Befehl                                      | Art                   | Argumente                                                                                                                                                     | `confirm: true` |
| ---------------- | ------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `onOff`          | `on`, `off`, `toggle`                       | Aufruf                | –                                                                                                                                                             | `on`, `toggle`  |
| `dimmable`       | `moveToLevelWithOnOff`                      | Aufruf                | `level` (0 bis 254), optional `transitionTime` (Zehntelsekunden)                                                                                              | ab Stufe 1      |
| `doorLock`       | `lock`                                      | Zeitgebundener Aufruf | –                                                                                                                                                             | nein            |
| `doorLock`       | `unlock`                                    | Zeitgebundener Aufruf | –                                                                                                                                                             | ja              |
| `doorLock`       | `unbolt` (nur mit dem Feature `unbolting`)  | Zeitgebundener Aufruf | –                                                                                                                                                             | ja              |
| `windowCovering` | `upOrOpen`, `downOrClose`, `stopMotion`     | Aufruf                | –                                                                                                                                                             | nein            |
| `windowCovering` | `goToLiftPercentage`, `goToTiltPercentage`  | Aufruf                | Position (0 bis 100 %)                                                                                                                                        | nein            |
| `colorLight`     | `moveToColorTemperature`                    | Aufruf                | Farbtemperatur (K, im Bereich der Leuchte)                                                                                                                    | nein            |
| `colorLight`     | `moveToHueAndSaturation` oder `moveToColor` | Aufruf                | eine Farbe (gewählt; gesendet als Farbton und Sättigung oder als x/y)                                                                                         | nein            |
| `valve`          | `open`                                      | Aufruf                | optional `openDuration` (s), optional `targetLevel` (%, mit `level`; ohne ihn öffnet das Ventil ganz, und Stufen rasten auf die Schrittweite des Ventils ein) | nein            |
| `valve`          | `close`                                     | Aufruf                | –                                                                                                                                                             | nein            |
| `fan`            | `setMode`                                   | Attribut schreiben    | `mode`: nur die Modi, die die Modusfolge des Lüfters anbietet                                                                                                 | nein            |
| `fan`            | `setSpeed`                                  | Attribut schreiben    | `percent` (0 bis 100)                                                                                                                                         | nein            |

Ein Schloss, das für die Fernbedienung eine PIN verlangt (`requirePinForRemoteOperation`), lehnt Entriegeln und „Tür öffnen“
mit `pin_required` ab: Attraccess speichert und sendet nie eine PIN. Schlossbefehle warten bis zu 30 Sekunden auf
eine Antwort, weil ein batteriebetriebenes Schloss spät antworten kann; wiederholt werden auch sie nie. Bestätigt wird
ein Befehl nur durch den gemeldeten Wert: Ein Schloss ist entriegelt, wenn sein `lockState` das sagt, nicht wenn es den
Befehl angenommen hat.

Ein Gerät, das die Stufe begrenzt (viele Leuchten gehen nie unter 1), endet als `contradicted`. Eine `transitionTime`,
die länger als das Bestätigungsfenster (10 s) ist, endet ebenfalls als `contradicted`, weil die Stufe noch nicht
erreicht ist. Ohne `transitionTime` nutzt das Gerät seine eigene Ein/Aus-Übergangszeit.

## API

| Endpunkt                                                | Profile in der Antwort                                                                                                    |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /matter/nodes/:nodeId`                             | Für jeden Endpoint `profile` (primär) und `profiles`: jeder Treffer mit Unterstützung, Teststatus, Fehlendem und Befehlen |
| `GET /matter/nodes/:nodeId/endpoints/:endpointId/state` | `states`, dazu `capabilities`: jeder Treffer mit seinen normalisierten Werten                                             |
| `GET /matter/profiles`                                  | Der Katalog                                                                                                               |
| `GET /matter/overview`                                  | Alle Batterien (die schwächste zuerst) und alle Werte, die gerade ein Alarm sind, über alle Geräte                        |

Alle brauchen `matter.devices.read` (siehe [Berechtigungen](plugins/matter/permissions.md)).
