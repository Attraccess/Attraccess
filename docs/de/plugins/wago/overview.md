# WAGO

<!-- llms-description: Das Plugin WAGO verbindet WAGO-CC100-Controller über MQTT, um Ausgänge zu schalten, Eingänge und Modbus-Zähler zu lesen und Flows auszulösen; Überblick und Voraussetzungen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Das Plugin **WAGO** verbindet WAGO-CC100-SPS-Controller über einen MQTT-Server mit Attraccess. Sie nehmen einen Controller
im Browser in Betrieb, benennen seine Ein- und Ausgänge, lesen Modbus-Zähler und nutzen den Controller in Flows
(Ausgang schalten, auf einen Eingang oder ein Ereignis reagieren).

> [!WARNING]
> **Keine Sicherheitsfunktion.** Die WAGO-Integration steuert Ausgänge nur für betriebliche Zwecke. Sie ist nicht
> sicherheitsbewertet, kein Not-Halt und kein Personenschutz. Lesen Sie die [Sicherheitsgrenze](plugins/wago/safety-boundary.md),
> bevor Sie Anlagen anschließen. Der physische Einsatz ist bis
> [ATT-984](https://linear.app/attraccess/issue/ATT-984/validate-the-four-wago-package-assemblies) unqualifiziert.

## Voraussetzungen

- Eine bezahlte Attraccess-Lizenz, die das Lizenzmodul **`wago`** enthält. Das WAGO-Plugin ist ein kommerzielles Add-on:
  Der Community-Schlüssel für gemeinnützige Nutzung allein schaltet es **nicht** frei. Ein WAGO-Lizenzschlüssel kann
  unter **Einstellungen → Allgemein → Lizenzschlüssel** neben dem Community-Schlüssel hinzugefügt werden (siehe
  [Lizenzschlüssel](settings/overview.md#lizenzschlüssel)). Ohne das Modul wird das Plugin nicht geladen und erscheint in
  **Einstellungen → Plugins** als **Lizenz fehlt**. Fügen Sie einen gültigen Lizenzschlüssel mit dem Modul hinzu,
  startet Attraccess neu und lädt das Plugin. Siehe
  [Plugins installieren](plugins/installing-plugins.md#lizenz-fehlt). Lizenzen:
  [contact@attraccess.com](mailto:contact@attraccess.com).
- Attraccess 2.1.0-beta.0 oder neuer und das Plugin `wago`, installiert wie unter
  [Plugins installieren](plugins/installing-plugins.md) beschrieben. Es benötigt die Berechtigungen `PLUGIN_STORAGE`,
  `ACCESS_MQTT_SERVERS`, `TRIGGER_FLOWS`, `MANAGE_SECRETS` und `PUBLISH_SCADA_DATA`.
- Das Upgrade einer 1.x-Installation (SQLite) übernimmt die Daten des Plugins nicht: Das Plugin startet auf
  PostgreSQL leer und muss neu eingerichtet werden (siehe
  [Umzug von SQLite auf PostgreSQL](installation/updating.md#umzug-von-sqlite-auf-postgresql)).
- Ein in Attraccess eingerichteter [MQTT-Server](mqtt/server-setup.md), den der Controller erreichen kann.
- WAGO-CC100-Hardware (`751-9301`, `751-9401`, `751-9402` oder `751-9403`, Firmware 31 oder 32) im selben privaten
  Netzwerk wie Attraccess. Nur der `751-9301` und der `751-9402` sind an Hardware getestet. Siehe
  [unterstützte Controller-Varianten](plugins/wago/cc100-commissioning.md#unterstützte-controller-varianten). Die getestete Kompatibilität
  steht unter [Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md).
- Optional: Modbus-Geräte an der RS-485-Schnittstelle des Controllers, zum Beispiel ein WAGO-879-3020-Zähler.

## Wo es erscheint

- WAGO hat keinen Eintrag in der Seitenleiste. Ein Controller ist ein Gerät wie jedes andere, mit der üblichen
  [Geräteseite](devices/overview.md#die-seite-eines-geräts) unter `/devices/wago/<id>`. **Geräte** → **Alle Geräte** mit dem
  Filter **Herkunft** = **WAGO** listet die Controller (die alte Adresse `/wago` öffnet sie). **Gerät hinzufügen** →
  **WAGO-CC100-Controller** nimmt einen Controller in Betrieb oder registriert ihn.
- Die Geräteseite hat die Tabs **Übersicht** (Live-Werte, Testaktionen), **Einstellungen** (**Allgemein**, die Karte
  **Controller** mit Details, Software, Netzwerk und Entfernen), **Flows**, **Konfiguration · WAGO** (die Frontplatte: Eingänge,
  Ausgänge und Modbus-Geräte) und **Verlauf · WAGO** (Revisionen, Ablehnungen, Zurücksetzen). Der Standard-MQTT-Server für neue
  Controller ist ein Bereich **WAGO** unter **Einstellungen**.
- Jeder beanspruchte Controller auf der Seite **Alle Geräte** und in den [Geräteknoten](flows/device-nodes.md) der
  Flows, mit einem Teil je Kanal. Siehe [Steuerungen in Flows](plugins/wago/cc100-runtime.md#steuerungen-in-flows).

Controller zeigen als [Bild](devices/overview.md#bilder-der-geräte) eine Abbildung des CC100, für alle Varianten dieselbe. Sie ist Teil des Plugins und braucht keinen Download. Das Bild gehört seinem Inhaber; Sie können für jeden Controller ein eigenes hochladen.

## Hier beginnen

| Seite                                                                     | Inhalt                                                              |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [Geführte CC100-Inbetriebnahme](plugins/wago/cc100-commissioning.md)      | Einen Controller Schritt für Schritt in Betrieb nehmen              |
| [CC100-Docker-Laufzeit](plugins/wago/cc100-runtime.md)                    | Frontplatten-Konfiguration, Live-Steuerung, Laufzeit-Bereitstellung |
| [Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md) | Getestete Kompatibilität, Broker-Einstellungen, Grenzwerte          |
| [Wiederherstellungs-Runbooks](plugins/wago/recovery-runbooks.md)          | Kompromittierte Zugangsdaten, Broker-Ausfall, Controller-Austausch  |
| [Bedrohungsmodell und Pen-Test-Briefing](plugins/wago/threat-model.md)    | Akteure, Vertrauensgrenzen, Angriffsflächen                         |
| [Sicherheitsgrenze](plugins/wago/safety-boundary.md)                      | Was die Integration nicht ist, mit Formulierungs-Checkliste         |

## Referenzseiten

- [Modbus RTU mit dem Zähler 879-3020](plugins/wago/879-3020-modbus-rtu.md)
- [Messwert-Vertrag](plugins/wago/measurement-contract.md)
- [Diagnose](plugins/wago/diagnostics.md)
- [Rotation der Zugangsdaten](plugins/wago/credential-rotation.md)
- [Audit-Integration](plugins/wago/audit-integration.md)
- [FW31-Unterstützungsgrenzen](plugins/wago/fw31-support.md)
- [Software der Inbetriebnahme-Plattform](plugins/wago/commissioning-platform.md)
- [Abnahmenachweise](plugins/wago/acceptance-evidence.md)
