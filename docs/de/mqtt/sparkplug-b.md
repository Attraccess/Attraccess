# SCADA-Feed (Sparkplug B)

<!-- llms-description: So veröffentlichen Sie den Zustand aller Ressourcen als Sparkplug-B-Edge-Node, richten RabbitMQ und WAGO VC Hub dafür ein und finden alle Metriken. -->

Attraccess kann den aktuellen Zustand aller Ressourcen als **Sparkplug-B-Edge-Node** veröffentlichen. Sparkplug B ist ein offener Industriestandard (Eclipse Foundation) auf Basis von MQTT, den SCADA-Systeme wie WAGO VC Hub oder Ignition direkt lesen. Sie müssen dafür keine Flows bauen.

Der Feed ist **nur lesend**. Attraccess verarbeitet genau einen Befehl, `Node Control/Rebirth`. Gerätebefehle (DCMD) werden protokolliert und ignoriert.

> Der Feed benötigt das Lizenzmodul `scada`. Die Non-Profit-Lizenz enthält es.

## Einrichtung

1. [Legen Sie den MQTT-Server an](mqtt/server-setup.md), den Ihr SCADA-System nutzt.
2. Öffnen Sie **Geräte → MQTT-Server**, bearbeiten Sie den Server und suchen Sie den Abschnitt **SCADA-Feed (Sparkplug B)**. Alle, die Ressourcen bearbeiten dürfen (`resources.update`), können den Feed ändern, auch seine Einstellung für personenbezogene Daten.
3. Füllen Sie die Felder aus, aktivieren Sie **SCADA-Feed veröffentlichen** und klicken Sie auf **SCADA-Feed speichern**. Der Feed wird getrennt von den Servereinstellungen gespeichert: **Server aktualisieren** speichert ihn nicht.

| Feld                              | Standard            | Beschreibung                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Group-ID                          | `Attraccess`        | Die Sparkplug-Gruppe, unter der das SCADA-System diese Instanz findet. 1 bis 64 Zeichen ohne `+`, `/` oder `#`, nicht nur Leerzeichen.                                                                                                                                                                                                           |
| Edge-Node-ID                      | aus der Instanz-URL | Name dieser Attraccess-Instanz in der Gruppe. Gleiche Regeln.                                                                                                                                                                                                                                                                                    |
| Primary-Host-ID                   | leer                | Die Host-ID Ihrer SCADA-Host-Anwendung. Ist sie gesetzt, sendet Attraccess Birth-Nachrichten nur, solange dieser Host sich als online meldet.                                                                                                                                                                                                    |
| Datenkategorien                   | alle an             | Welche Daten der Feed enthält, siehe [Kategorien](#kategorien).                                                                                                                                                                                                                                                                                  |
| Personenbezogene Daten            | Aus                 | Siehe [Datenschutz](#datenschutz).                                                                                                                                                                                                                                                                                                               |
| Aktuelle Werte nach Births senden | An                  | Sendet nach jedem NBIRTH und DBIRTH dieselben Werte noch einmal als NDATA und DDATA, für SCADA-Hosts wie [WAGO VC Hub](#wago-vc-hub-als-scada-host), die aus Births keine Werte übernehmen. Für Hosts, die Werte aus Births übernehmen (z. B. Ignition), kann die Option ausgeschaltet werden; das spart je Gerät und Birth etwa eine Nachricht. |

Jede Änderung startet die Sitzung des Edge-Nodes neu: ein NDEATH, danach neue Birth-Nachrichten. Die Statusanzeige zeigt, ob der Node verbunden ist oder auf seinen Primary Host wartet, den Verbindungszähler `bdSeq`, die letzte vollständige Veröffentlichung (NBIRTH), die Anzahl der Geräte und der auf dieser Verbindung gesendeten Nachrichten sowie den letzten Fehler. **Rebirth jetzt senden** schickt alle Birth-Nachrichten erneut; die Schaltfläche ist verfügbar, solange der Feed verbunden ist. Ist **Aktuelle Werte nach Births senden** an, wird eine neue Verbindung (auch nach jedem Speichern) erst als verbunden angezeigt, wenn ihre Werte gesendet sind, etwa 10 Sekunden nach den Births.

Jeder aktivierte Feed auf einem Broker braucht eine eigene Identität. Attraccess lässt einen Feed nicht aktivieren, der dieselbe Group-ID und Edge-Node-ID oder dieselbe MQTT-Client-ID (Client-ID des Servers plus Edge-Node-ID) wie ein anderer aktivierter Feed auf demselben Host und Port nutzen würde. Aus demselben Grund lehnt es (409) eine Änderung von Host, Port oder Client-ID eines MQTT-Servers ab, die dazu führen würde: Ändern Sie zuerst die Edge-Node-ID im SCADA-Feed-Abschnitt dieses Servers, oder behalten Sie den bisherigen Host, Port und die bisherige Client-ID. Für andere Installationen oder eine zweite Adresse desselben Brokers lässt sich das nicht prüfen. Teilen sich zwei Clients eine Client-ID, trennt der Broker immer wieder einen von beiden: der Feed verbindet sich dann in wachsenden Abständen neu, und der Status zeigt, dass die Verbindung geschlossen wurde.

### Abonnieren mit VC Hub oder Ignition

- Richten Sie den Sparkplug-Konsumenten (VC Hub oder Ignition mit dem Modul MQTT Engine) auf denselben Broker, mit Zugangsdaten, die `spBv1.0/#` lesen und `spBv1.0/<group>/NCMD/#` schreiben dürfen. Ein Primary Host muss zusätzlich `spBv1.0/STATE/<hostId>` veröffentlichen dürfen.
- Attraccess verwendet Metrik-**Namen**, keine Aliase und keine Templates.
- Ein später gestarteter Konsument erhält den vollständigen Zustand, indem er `Node Control/Rebirth = true` schreibt, oder wenn Sie auf **Rebirth jetzt senden** klicken. Ist **Aktuelle Werte nach Births senden** an, wird dieser Zustand zusätzlich in Datennachrichten gesendet. Ein Primary Host erhält ihn automatisch: Tragen Sie seine Host-ID als **Primary-Host-ID** ein.
- Für VC Hub siehe [WAGO VC Hub als SCADA-Host](#wago-vc-hub-als-scada-host). Bei RabbitMQ schalten Sie zuerst dessen [Sparkplug-Modus](#rabbitmq-als-broker) ein.
- Das Broker-Konto von Attraccess muss `spBv1.0/<group>/#` veröffentlichen und `spBv1.0/<group>/NCMD/<node>`, `spBv1.0/<group>/DCMD/<node>/+` und bei einem Primary Host `spBv1.0/STATE/<hostId>` und `STATE/<hostId>` abonnieren dürfen.
- Beschränken Sie mit den ACLs des Brokers, wer auf `spBv1.0/<group>/NCMD/<node>` und auf die STATE-Topics Ihres Primary Hosts veröffentlichen darf. Wer das darf, kann beliebig Rebirths anfordern oder den Feed offline nehmen, indem er den Primary Host als offline meldet.

## Topics und Verhalten

| Topic                                    | Nachricht                                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `spBv1.0/<group>/NBIRTH/<node>`          | Node-Birth: `seq` 0, `bdSeq` und alle Node-Metriken                                                                     |
| `spBv1.0/<group>/NDEATH/<node>`          | Node-Death, als MQTT Will gesetzt (QoS 1, nicht retained)                                                               |
| `spBv1.0/<group>/NDATA/<node>`           | Geänderte Node-Metriken; mit Werten nach Births zusätzlich alle nach einem Birth                                        |
| `spBv1.0/<group>/DBIRTH/<node>/<device>` | Geräte-Birth mit allen Metriken und Werten                                                                              |
| `spBv1.0/<group>/DDATA/<node>/<device>`  | Geänderte Geräte-Metriken; mit Werten nach Births zusätzlich alle nach seinem Birth                                     |
| `spBv1.0/<group>/DDEATH/<node>/<device>` | Gerät entfernt                                                                                                          |
| `spBv1.0/<group>/NCMD/<node>`            | Rebirth-Befehl (abonniert)                                                                                              |
| `spBv1.0/STATE/<hostId>`                 | Zustand des Primary Hosts (abonniert). Das 2.2-Topic `STATE/<hostId>` mit `ONLINE`/`OFFLINE` wird ebenfalls akzeptiert. |

- Das Verhalten folgt Sparkplug B 3.0. Jeder Feed hat eine eigene MQTT-Verbindung (Client-ID `<Client-ID des Servers oder attraccess>-spb-<Edge-Node-ID>`, Clean Session). `bdSeq` zählt mit jeder Verbindung hoch und beginnt nach 255 wieder bei 0.
- Birth- und Datennachrichten nutzen QoS 0, nicht retained. Jede Nachricht und jede Metrik hat einen UTC-Zeitstempel in Millisekunden. `seq` zählt von 0 bis 255 und beginnt dann von vorn.
- Abgesehen von den Werten nach Births (nächster Punkt) werden Daten nur bei Änderungen gesendet. Änderungen innerhalb von etwa 200 ms werden zusammengefasst.
- Ist **Aktuelle Werte nach Births senden** an (Standard), folgen auf jeden Birth die aktuellen Werte als Daten, aus demselben Lesevorgang: Die Reihenfolge ist NBIRTH (`seq` 0), alle DBIRTHs, ein NDATA mit allen Node-Metriken außer `bdSeq`, dann je Gerät ein DDATA in der Reihenfolge der DBIRTHs, jeweils mit allen Metriken seines DBIRTH. `seq` zählt einfach weiter. Bei einer neuen Verbindung folgen die Werte 10 Sekunden nach den Births, weil VC Hub Daten verwirft, die zu kurz nach den Births eines zuvor offline gewesenen Nodes ankommen; nach einem Rebirth folgen sie sofort. Ein Gerät, das erst später ein DBIRTH erhält (eine neue Ressource, ein neuer Leser oder ein Gerät mit geänderten Metriken), erhält sein DDATA direkt nach seinem DBIRTH. Eine Änderung während eines Birth oder dieser Wartezeit wird nach den Werten wie üblich als Daten gesendet.
- Eine Metrik ohne Wert (z. B. `Session/Id`, wenn nichts läuft) wird mit `is_null` gesendet. Sie gehört trotzdem zur Birth-Nachricht.
- Eine Metrik, die nicht in der aktuellen Birth-Nachricht steht, wird nie als Daten gesendet. Ändern sich die Metriken eines Geräts (Zähler hinzugefügt oder entfernt, ein Plugin ändert seine Metriken, eine Firmware-Version wird bekannt), erhält das Gerät ein DDEATH und ein neues DBIRTH.
- Eine neue Ressource, ein neuer Leser oder ein neues Plugin-Gerät erhält ein DBIRTH, ein entferntes ein DDEATH.
- Wird der Feed deaktiviert, geht das Lizenzmodul verloren oder wird die API beendet, sendet Attraccess ein NDEATH, bevor es die Verbindung trennt. Eine Lizenzänderung wirkt innerhalb einer Minute.
- Alle 60 Sekunden liest Attraccess den gesamten Zustand neu ein. Das erfasst auch Änderungen, die durch Zeitablauf entstehen, etwa den Beginn einer geplanten Wartung.

### RabbitMQ als Broker

Das MQTT-Plugin von RabbitMQ bildet `.` und `/` der MQTT-Topics auf AMQP-Routing-Keys ab und zurück. Ohne seinen Sparkplug-Modus kommt `spBv1.0/...` deshalb als `spBv1/0/...` an, und Sparkplug-Hosts sehen den Feed nie. Schalten Sie den Sparkplug-Modus in `rabbitmq.conf` ein, oder in einer eigenen Datei in `/etc/rabbitmq/conf.d/`:

```ini
mqtt.sparkplug = true
```

Starten Sie RabbitMQ danach neu. Die Docker-Compose-Dateien von Attraccess (Entwicklungsdienste, Coolify, balena, WAGO-CC100-Simulator) schreiben diese Einstellung bereits nach `/etc/rabbitmq/conf.d/90-attraccess-sparkplug.conf`, bevor RabbitMQ startet. Lässt sich die Datei nicht schreiben (etwa weil Sie ein eigenes `/etc/rabbitmq` einbinden), startet RabbitMQ ohne Sparkplug-Modus; prüfen Sie es daher wie unten beschrieben.

> [!WARNING]
> Auf einem Broker, der schon genutzt wird, ändert die Einstellung den AMQP-Routing-Key von `spBv1.0/...`-Topics: Er beginnt dann mit `spBv1___0.` (z. B. `spBv1___0.Attraccess.NBIRTH.Makerspace`). Prüfen Sie AMQP-Konsumenten, die an den alten Key gebunden sind, und Topic-Berechtigungen, die für ihn geschrieben wurden. Das RabbitMQ-Plugin von Attraccess kann keine Topic-Berechtigungen mit Punkt anlegen. Schränken Topic-Berechtigungen das Konto des Feeds ein, setzen Sie sie von Hand passend zum neuen Key, etwa `^spBv1___0\.Attraccess\..*` für die eigenen Topics des Feeds. Mit Primary Host muss das Konto zusätzlich `^spBv1___0\.STATE\..*` und `^STATE\..*` lesen dürfen.

Zum Prüfen abonnieren Sie alle Sparkplug-Topics, etwa mit `mosquitto_sub` (oder MQTT Explorer oder dem Nachrichten-Explorer von Attraccess):

```bash
mosquitto_sub -h <broker> -u <benutzer> -P <passwort> -t 'spBv1.0/#' -v
```

Klicken Sie in der Statusanzeige des Feeds auf **Rebirth jetzt senden**. Die Topics müssen `spBv1.0/<group>/NBIRTH/<node>` lauten, nicht `spBv1/0/...`. Auf dem Broker selbst gibt `rabbitmqctl eval 'application:get_env(rabbitmq_mqtt, sparkplug).'` den Wert `{ok,true}` aus.

### WAGO VC Hub als SCADA-Host

WAGO VC Hub liest den Feed mit seinem Treiber **MQTT SparkplugB**. Es kann dafür seinen eingebauten Broker nutzen:

1. Öffnen Sie in VC Hub **Node → MQTT Broker**, aktivieren Sie **Enable TCP** (**TCP Port** `1883`) und bestätigen Sie die **Security Warning**. Speichern Sie dann mit **OK** am Ende der Seite. Reines TCP überträgt die Zugangsdaten und, bei eingeschalteten personenbezogenen Daten, auch Namen oder Pseudonyme unverschlüsselt: Nutzen Sie es nur in einem vertrauenswürdigen Netz.
2. Öffnen Sie **Devices → Devices**, Reiter **MQTT SparkplugB**. Klicken Sie auf **Add Group** (**Group Name**, etwa `Attraccess`), dann in der Gruppenzeile auf **Add Node** (**Node Name**, etwa `Makerspace`). Beide Namen müssen der **Group-ID** und der **Edge-Node-ID** des Feeds entsprechen. Ein neuer Node ist deaktiviert: Setzen Sie seinen **Enabled Status** auf aktiviert. **View** am Node zeigt im Abschnitt **Basic** die Edge-Zugangsdaten: den **Username** `<Group>.<Node>` (hier `Attraccess.Makerspace`) und das **Password**.
3. [Legen Sie in Attraccess einen MQTT-Server an](mqtt/server-setup.md), mit dem VC-Hub-Rechner als Host, Port `1883` und diesen Zugangsdaten. Tragen Sie im Abschnitt SCADA-Feed dieselbe **Group-ID** und **Edge-Node-ID** ein (die Edge-Node-ID ist vorausgefüllt, ersetzen Sie sie also), aktivieren Sie **SCADA-Feed veröffentlichen** und klicken Sie auf **SCADA-Feed speichern**.
4. Öffnen Sie in VC Hub **Tags → Asset**, klicken Sie bei einem Asset auf **Manage Tags**, dann auf **+ → I/O Tag**. Setzen Sie zuerst **Name** und **Data Type**, denn die Auswahl zeigt nur Metriken dieses Typs. Klicken Sie auf das Verknüpfungssymbol neben **Data Source**, wählen Sie **MQTT SparkplugB → Attraccess → Makerspace** (für eine Ressource zusätzlich `resource-<id>`), haken Sie die Metrik an und bestätigen Sie mit **OK**. Die **Quality** sehen Sie, wenn Sie die Tag-Zeile aufklappen.

VC Hub 5.2.0 übernimmt aus Birth-Nachrichten nur die Metrik-Definitionen, nie ihre Werte. Lassen Sie **Aktuelle Werte nach Births senden** an (Standard), damit die Tags nach jedem Verbinden (etwa 10 Sekunden nach den Births) und nach jedem Rebirth Werte erhalten, auch statische wie `Info/Name`, `Info/Version` oder `Stats/Resources`. Nach dem Hinzufügen oder Löschen von Tags lädt VC Hub sie neu: Sie behalten ihren letzten Wert, zeigen aber `Bad_NotConnected`. Klicken Sie auf **Rebirth jetzt senden**, um sie zu füllen.

- Eine Metrik ohne Wert (etwa `Session/Id` ohne laufende Sitzung) zeigt VC Hub bei einem Integer-Tag als `0` mit Qualität `Good`.
- Nach dem Löschen einer Ressource kann VC Hub ihre Tags bis zum nächsten Verbinden mit dem letzten Wert und Qualität `Good` behalten.

### Mehrere API-Instanzen

Bei mehreren API-Instanzen veröffentlicht **genau eine** jeden Feed. Eine PostgreSQL-Advisory-Lock wählt sie aus. Beendet sie sich oder verliert sie die Datenbankverbindung, übernimmt eine andere Instanz mit neuer `bdSeq` und vollständigen Birth-Nachrichten. Änderungen auf anderen Instanzen erreichen die veröffentlichende Instanz über Valkey (`VALKEY_URL`); das Neueinlesen alle 60 Sekunden gleicht verlorene Nachrichten aus.

## Geräte

| Geräte-ID                   | Inhalt                                               |
| --------------------------- | ---------------------------------------------------- |
| `resource-<id>`             | Eines je Ressource                                   |
| `reader-<id>`               | Eines je Attractap-Leser (Kategorie _Gerätezustand_) |
| `reader-plugin-<id>`        | Eines je Plugin-Leser (Kategorie _Gerätezustand_)    |
| `plugin-<pluginName>-<key>` | Geräte, die Plugins gehören                          |

Geräte-IDs bestehen aus IDs, daher bleibt die Historie in Ihrem SCADA-System auch nach einer Umbenennung erhalten. Namen stehen in der Metrik `Info/Name`.

## Kategorien

Ressourcen-Metriken sind in Kategorien gruppiert. Die Metriken einer deaktivierten Kategorie fehlen in den Birth-Nachrichten. `Info/*` wird immer veröffentlicht. Die Kategorien sind **Ressourcenzustand**, **Nutzungssitzungen**, **Freigabeentscheidungen**, **Zähler & Verbrauch**, **Wartung** und **Gerätezustand**. Außerdem hat jedes Plugin, das Daten liefert, einen eigenen Eintrag. Er ist standardmäßig aktiv, außer das Plugin kennzeichnet einen Teil seiner Daten als personenbezogen: dann bleibt er aus, bis Sie ihn einschalten.

## Datenschutz

**Personenbezogene Daten sind standardmäßig aus.** Solange sie aus sind, enthält keine Metrik des Kerns einen Namen, Benutzernamen, eine E-Mail-Adresse, Benutzer-ID oder ein Pseudonym.

| Einstellung | Wert der Benutzer-Metriken                                                                                                                                                                                                                |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aus         | Die Benutzer-Metriken werden gar nicht veröffentlicht                                                                                                                                                                                     |
| Pseudonym   | Die ersten 16 Hex-Zeichen von HMAC-SHA256(Benutzer-ID) mit einem zufälligen Schlüssel des Feeds. Je Feed stabil. **Pseudonyme neu erzeugen** legt einen neuen Schlüssel an; alte und neue Einträge lassen sich dann nicht mehr verbinden. |
| Name        | Vor- und Nachname, sonst der Benutzername                                                                                                                                                                                                 |

Beachten Sie:

- Pseudonyme sind im Sinne der DSGVO weiterhin personenbezogene Daten.
- Die Freitexte `Health/Reason` und `Maintenance/Reason` werden von Administratoren, Flows oder Plugins eingegeben. Wird eine Wartungsanfrage ohne neuen Grund in eine Wartung umgewandelt, übernimmt `Maintenance/Reason` den Text der meldenden Person. Diese Texte gelten nicht als personenbezogen und werden veröffentlicht, sobald ihre Kategorie aktiv ist. Schreiben Sie keine Namen hinein. Das gilt auch für Namen von Ressourcen, Zählern, Lesern und Projekten.
- Ein Plugin, das einen Teil seiner Metriken als personenbezogen markiert, ist aus, bis Sie es in den Datenkategorien einschalten. Auch dann werden seine personenbezogenen Metriken nur veröffentlicht, wenn personenbezogene Daten nicht _Aus_ sind. Attraccess teilt den Plugins die Einstellung jedes Feeds mit, und ein Plugin schreibt seine personenbezogenen Werte für jeden Feed getrennt: bei _Name_ mit Namen, bei _Pseudonym_ ohne Namen, mit denselben Pseudonymen wie in den Benutzer-Metriken. Ein Feed veröffentlicht nur, was unter seiner aktuellen Einstellung für ihn geschrieben wurde; bis dahin, und erneut, nachdem Sie _Personenbezogene Daten_ ändern (auch zurück zu einem früheren Wert), den Feed aus- und wieder einschalten oder Pseudonyme neu erzeugen, hat eine solche Metrik keinen Wert. Jeder dieser Schritte löscht die personenbezogenen Werte, die Plugins für den Feed geschrieben haben, ebenso das Löschen seines MQTT-Servers; die Plugins schreiben sie erneut, sobald Attraccess ihnen die Änderung mitteilt. Attraccess kann nicht prüfen, was ein Plugin schreibt. Das setzt voraus, dass das Plugin ehrlich angibt, was personenbezogen und was anonym ist.
- Ein Plugin mit der Berechtigung `PUBLISH_SCADA_DATA` kann in einem Feed mit _Pseudonym_ das Pseudonym jedes Benutzers abfragen und so erkennen, wer hinter einem Code steht. Erteilen Sie diese Berechtigung nur Plugins, denen Sie vertrauen.
- Ohne das Lizenzmodul `scada` sehen Plugins keine Feeds und erhalten keine Pseudonyme, und ihre personenbezogenen Werte werden nicht gespeichert. Ein deinstalliertes Plugin, dessen Code bis zum nächsten Neustart weiterläuft, erhält ebenfalls keine Feeds und keine Pseudonyme.

## Freigabeentscheidungen

Jeder Versuch, eine Sitzung zu starten oder zu übernehmen (Web, API, Attractap-Leser, Plugin-Leser oder Aufsichtsanfrage), wird genau einmal mit seinem endgültigen Ergebnis gezählt. Ein Versuch an einer Ressource, die der Benutzer nicht sehen kann und die deshalb wie eine nicht vorhandene beantwortet wird (404), wird nicht gezählt. Ein Projektwechsel in einer laufenden Sitzung ist kein Versuch. Eine Türfreigabe (entriegeln, Falle ziehen, öffnen) zählt ebenfalls, Verriegeln nicht. Bricht der Benutzer den Versuch bei einer Rückfrage ab, zählt er weder als gewährt noch als abgelehnt. Eine abgelehnte oder nicht rechtzeitig beantwortete Aufsichtsanfrage zählt als `not_permitted`. Ebenso zählt eine Anfrage, die an den Aufsichtsregeln scheitert (Aufsicht nicht unterstützt, keine berechtigte oder die falsche Aufsichtsperson). Eine Anfrage, die die anfragende Person abbricht oder die der gewählte Leser nicht annehmen kann (offline, belegt, oder eine andere ihrer Anfragen wartet noch an einem Leser), wird nicht gezählt. Die Zähler überstehen Neustarts, gelten für alle API-Instanzen, werden vom Feed nie zurückgesetzt und mit der Ressource gelöscht.

Karten-Tipps an Lesern, die keinen Start anfragen, sind keine Versuche, mit einer Ausnahme: eine unbekannte Karte an einem Leser der Ressource zählt als `unknown_card`. Eine deaktivierte Karte, die schon bei der Prüfung am Leser abgewiesen wird, wird daher nicht gezählt.

Attraccess bewertet nicht, ob eine Entscheidung richtig war. Vergleichen Sie die Zähler in Ihrem SCADA- oder Auswertungssystem mit Ihren eigenen Vergleichsdaten.

## Metrik-Referenz

Der Typ ist der Sparkplug-Datentyp.

### Edge-Node

| Metrik                 | Typ     | Bedeutung und Einheit                                                                                                                      |
| ---------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `bdSeq`                | Int64   | Birth/Death-Sequenznummer der Verbindung, 0–255. Auch im NDEATH.                                                                           |
| `Node Control/Rebirth` | Boolean | Beschreibbar. Schreiben Sie `true` per NCMD, um alle Birth-Nachrichten erneut zu erhalten. Der einzige Befehl, den Attraccess verarbeitet. |
| `Info/Version`         | String  | Attraccess-Version                                                                                                                         |
| `Info/SchemaVersion`   | Int32   | Version dieses Metrik-Katalogs, derzeit 1                                                                                                  |
| `Info/InstanceUrl`     | String  | URL der Attraccess-Instanz, leer wenn nicht konfiguriert                                                                                   |
| `Stats/Resources`      | Int32   | Anzahl der Ressourcen                                                                                                                      |
| `Stats/ResourcesInUse` | Int32   | Ressourcen mit mindestens einer laufenden Sitzung                                                                                          |
| `Stats/ActiveSessions` | Int32   | Laufende Nutzungssitzungen                                                                                                                 |
| `Stats/ReadersOnline`  | Int32   | Verbundene Attractap-Leser                                                                                                                 |
| `Release/GrantedCount` | UInt64  | Gewährte Versuche über alle Ressourcen. Sinkt, wenn eine Ressource gelöscht wird, um deren Versuche. Kategorie _Freigabeentscheidungen_.   |
| `Release/DeniedCount`  | UInt64  | Abgelehnte Versuche über alle Ressourcen. Sinkt, wenn eine Ressource gelöscht wird. Kategorie _Freigabeentscheidungen_.                    |

### Ressourcen-Geräte: immer

| Metrik      | Typ    | Bedeutung und Einheit |
| ----------- | ------ | --------------------- |
| `Info/Name` | String | Name der Ressource    |
| `Info/Id`   | Int64  | ID der Ressource      |

### Ressourcenzustand

| Metrik                | Typ     | Bedeutung und Einheit                                                                                     |
| --------------------- | ------- | --------------------------------------------------------------------------------------------------------- |
| `State/Status`        | String  | `free`, `in_use`, `out_of_order` oder `maintenance`. Vorrang: maintenance > out_of_order > in_use > free. |
| `State/StatusCode`    | Int32   | Der Status als Zahl für Alarmierung: 0 free, 1 in_use, 2 out_of_order, 3 maintenance                      |
| `State/InUse`         | Boolean | Mindestens eine Sitzung läuft                                                                             |
| `State/OutOfOrder`    | Boolean | Der Zustand der Ressource ist „unhealthy“                                                                 |
| `State/InMaintenance` | Boolean | Eine Wartung ist aktiv (begonnen, nicht abgeschlossen)                                                    |
| `State/Operating`     | Boolean | Die Maschine läuft (von Flows gemeldete Betriebsintervalle)                                               |
| `Health/Reason`       | String  | Gründe der fehlerhaften Zustandseinträge, mit `; ` verbunden. Leer, wenn alles in Ordnung ist. Freitext.  |

### Nutzungssitzungen

| Metrik                        | Typ      | Bedeutung und Einheit                                                                                                                                                                                         |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Session/Active`              | Boolean  | Eine Sitzung läuft                                                                                                                                                                                            |
| `Session/ActiveCount`         | Int32    | Laufende Sitzungen (eine Ressource kann mehrere haben)                                                                                                                                                        |
| `Session/Id`                  | Int64    | Zuletzt gestartete laufende Sitzung. Null, wenn keine läuft.                                                                                                                                                  |
| `Session/StartedAt`           | DateTime | Ihr Beginn (UTC). Daraus berechnen Sie die laufende Dauer.                                                                                                                                                    |
| `Session/ProjectId`           | Int64    | Ihr Projekt, 0 für keines                                                                                                                                                                                     |
| `Session/ProjectName`         | String   | Name des Projekts, leer für keines                                                                                                                                                                            |
| `Session/Supervised`          | Boolean  | Die Sitzung ist beaufsichtigt                                                                                                                                                                                 |
| `LastSession/Id`              | Int64    | Zuletzt beendete Sitzung. Null vor der ersten.                                                                                                                                                                |
| `LastSession/EndedAt`         | DateTime | Ihr Ende (UTC)                                                                                                                                                                                                |
| `LastSession/DurationSeconds` | Int64    | Ihre Dauer in Sekunden                                                                                                                                                                                        |
| `LastSession/ProjectId`       | Int64    | Ihr Projekt, 0 für keines                                                                                                                                                                                     |
| `LastSession/ProjectName`     | String   | Name dieses Projekts                                                                                                                                                                                          |
| `LastSession/EndReason`       | String   | `user` (Inhaber), `supervisor` (Aufsicht), `admin` (eine andere berechtigte Person), `takeover` (Übernahme), `auto_end` (Zeitlimit erreicht) oder `flow`. Leer bei Sitzungen, die vor dieser Version endeten. |

Eine Sitzung bleibt dieselbe, wenn ihr [Projekt während der Laufzeit geändert](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln) wird, egal ob die ganze Sitzung umzieht oder in einen Teil je Projekt geteilt wird. Der Feed sendet nur die neuen Werte von `Session/ProjectId` und `Session/ProjectName`: `Session/Id` und `Session/StartedAt` bleiben, `SessionConsumption` der Zähler zählt weiter, keine Sitzung endet oder beginnt, und keine Freigabeentscheidung wird gezählt. Endet die Sitzung, beschreiben die `LastSession/*`-Metriken die ganze Sitzung: ID und Dauer ab ihrem ersten Start, den Verbrauch aller Teile sowie das Projekt und den Endgrund, mit denen sie endete. Nach einer Teilung speichert Attraccess je Teil einen Nutzungsdatensatz; `Session/Id` ist die ID des ersten.

#### Personenbezogene Daten

Nur veröffentlicht, wenn _Personenbezogene Daten_ nicht _Aus_ ist und _Nutzungssitzungen_ aktiv ist.

| Metrik             | Typ    | Bedeutung und Einheit                                                                                                 |
| ------------------ | ------ | --------------------------------------------------------------------------------------------------------------------- |
| `Session/User`     | String | Benutzer der laufenden Sitzung                                                                                        |
| `LastSession/User` | String | Benutzer der zuletzt beendeten Sitzung                                                                                |
| `Release/LastUser` | String | Benutzer der neuesten Freigabeentscheidung; leer bei unbekannter Karte. Benötigt zusätzlich _Freigabeentscheidungen_. |

### Freigabeentscheidungen

| Metrik                                   | Typ      | Bedeutung und Einheit                                                                                                                                                                                                                                                                |
| ---------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Release/LastDecision`                   | String   | `granted` oder `denied`, leer vor dem ersten Versuch                                                                                                                                                                                                                                 |
| `Release/LastReason`                     | String   | Ablehnungsgrund der neuesten Entscheidung (siehe unten), leer bei Gewährung                                                                                                                                                                                                          |
| `Release/LastAt`                         | DateTime | Zeitpunkt der neuesten Entscheidung                                                                                                                                                                                                                                                  |
| `Release/GrantedCount`                   | UInt64   | Gewährte Versuche                                                                                                                                                                                                                                                                    |
| `Release/DeniedCount`                    | UInt64   | Abgelehnte Versuche                                                                                                                                                                                                                                                                  |
| `Release/Denied/NoIntroductionCount`     | UInt64   | Abgelehnt als `no_introduction`: keine Einweisung                                                                                                                                                                                                                                    |
| `Release/Denied/RetrainingRequiredCount` | UInt64   | Abgelehnt als `retraining_required`: eingewiesen, aber Nachschulung sperrt den Zugang                                                                                                                                                                                                |
| `Release/Denied/MaintenanceCount`        | UInt64   | Abgelehnt als `maintenance`: Ressource in Wartung                                                                                                                                                                                                                                    |
| `Release/Denied/OutOfOrderCount`         | UInt64   | Abgelehnt als `out_of_order`: Ressource meldet sich als defekt                                                                                                                                                                                                                       |
| `Release/Denied/InUseCount`              | UInt64   | Abgelehnt als `in_use`: belegt, voll, oder der Benutzer hat dort schon eine Sitzung                                                                                                                                                                                                  |
| `Release/Denied/NotPermittedCount`       | UInt64   | Abgelehnt als `not_permitted`: anderweitig nicht erlaubt: Aufsichts- und Übernahmeregeln, Netzwerkbeschränkung, abgelehnte oder unbeantwortete Aufsichtsanfrage, Auslösen an einem Plugin-Leser abgelehnt, weil die Karte oder ihr Besitzer nach der Kartenprüfung deaktiviert wurde |
| `Release/Denied/PluginBlockedCount`      | UInt64   | Abgelehnt als `plugin_blocked`: ein Plugin hat den Start abgelehnt, z. B. wegen einer Reservierung oder außerhalb erlaubter Zeiten                                                                                                                                                   |
| `Release/Denied/UnknownCardCount`        | UInt64   | Abgelehnt als `unknown_card`: eine unbekannte Karte wurde an einem Leser der Ressource vorgehalten                                                                                                                                                                                   |
| `Release/Denied/OtherCount`              | UInt64   | Abgelehnt als `other`: jeder andere Fehler, z. B. zu wenig Guthaben oder ein fehlschlagender Start-Flow                                                                                                                                                                              |

### Zähler & Verbrauch

| Metrik                                    | Typ      | Bedeutung und Einheit                                                                                     |
| ----------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------- |
| `Meter/<meterId>/Name`                    | String   | Name des Zählers. Zähler haben keine physikalische Einheit; der Name trägt sie.                           |
| `Meter/<meterId>/Value`                   | Double   | Gesamtwert des Zählers über seine Lebensdauer                                                             |
| `Meter/<meterId>/ObservedAt`              | DateTime | Zeitpunkt der neuesten Ablesung, null vor der ersten                                                      |
| `Meter/<meterId>/SessionConsumption`      | Double   | Bisheriger Verbrauch der laufenden Sitzung (bei gemeinsam genutztem Zähler ihr Anteil), null ohne Sitzung |
| `LastSession/Meter/<meterId>/Consumption` | Double   | Verbrauch der zuletzt beendeten Sitzung, null solange unbekannt                                           |

Je nicht archiviertem Zähler gibt es einen Satz Zähler-Metriken.

### Wartung

| Metrik                     | Typ      | Bedeutung und Einheit                                                                                                                          |
| -------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `Maintenance/Active`       | Boolean  | Eine Wartung ist aktiv (begonnen, nicht abgeschlossen)                                                                                         |
| `Maintenance/Reason`       | String   | Ihr Grund, Freitext. Eine von einem Zeitplan angelegte Wartung hat einen erzeugten englischen Text: Name des Zeitplans und was erreicht wurde. |
| `Maintenance/Since`        | DateTime | Ihr Beginn. Das erwartete Ende wird nicht veröffentlicht, das „Überfällig“ der Web-App gibt es hier daher nicht.                               |
| `Maintenance/Due`          | Boolean  | Eine aktive Wartung wurde von einem Zeitplan angelegt: Service ist fällig                                                                      |
| `Maintenance/OpenRequests` | Int32    | Offene Wartungsanfragen                                                                                                                        |

### Gerätezustand an Ressourcen

| Metrik           | Typ   | Bedeutung und Einheit            |
| ---------------- | ----- | -------------------------------- |
| `Readers/Total`  | Int32 | Der Ressource zugeordnete Leser  |
| `Readers/Online` | Int32 | Davon verbundene Attractap-Leser |

### Leser-Geräte

| Metrik            | Typ      | Bedeutung und Einheit                                                                                   |
| ----------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| `Info/Name`       | String   | Name des Lesers                                                                                         |
| `Online`          | Boolean  | Mit einer API-Instanz verbunden. Null bei Plugin-Lesern: Attraccess weiß nicht, ob sie erreichbar sind. |
| `LastConnection`  | DateTime | Letzte Verbindung, null bei Plugin-Lesern                                                               |
| `FirmwareVersion` | String   | Firmware-Version; nur vorhanden, solange sie bekannt ist                                                |

### Plugin-Daten

An Ressourcen-Geräten heißen die Metriken eines Plugins `Plugins/<pluginName>/<metric>`. Eigene Geräte heißen `plugin-<pluginName>-<key>` und tragen die Metriken unter den Namen des Plugins. Namen, Typen und Bedeutung legt jedes Plugin fest. Ergeben zwei Plugins dieselbe Geräte-ID oder denselben Metriknamen (Namen und Schlüssel dürfen `-` und `/` enthalten), wird keines davon veröffentlicht und der Server protokolliert eine Warnung. Siehe den [Leitfaden für Plugin-Entwickler](plugins/developing-plugins.md#scada-feed-daten).

### WAGO CC100

Das WAGO-Plugin veröffentlicht ein Gerät `plugin-wago-cc100-<controllerId>` je Controller, der übernommen ist oder einen Namen hat:

| Metrik           | Typ     | Bedeutung und Einheit                                                 |
| ---------------- | ------- | --------------------------------------------------------------------- |
| `Info/Name`      | String  | Name des Controllers                                                  |
| `Online`         | Boolean | Verbindung ist `online`                                               |
| `Connectivity`   | String  | `online`, `stale`, `untrusted`, `runtime_check` oder `runtime_update` |
| `RuntimeVersion` | String  | Laufzeitversion auf dem Controller; nur vorhanden, solange bekannt    |

An jeder Ressource, deren Flows einen CC100 verwenden, ergänzt es `Plugins/wago/ControllerOnline` (Boolean): wahr, solange alle diese Controller online sind. Das Plugin aktualisiert die Werte alle paar Sekunden.

## Stabilitätsregeln

Die oben genannten Metrik-Namen und -Typen sind eine öffentliche Schnittstelle. SCADA-Projekte bauen darauf auf.

- Eine Metrik wird **nie umbenannt und nie umtypisiert**.
- Neue Metriken sind **zusätzlich**: sie können in jedem Release auftauchen. `Info/SchemaVersion` bleibt gleich. Ein Konsument muss unbekannte Metriken ignorieren.
- `Info/SchemaVersion` wird nur bei einer **inkompatiblen** Änderung erhöht.
- Eine Metrik wird **nur in einer Hauptversion entfernt**, nach einer dokumentierten Abkündigung.
- Textaufzählungen können neue Werte erhalten (neuer Status, Endgrund oder Ablehnungsgrund). Behandeln Sie unbekannte Werte als „sonstiges“.

Diese Regeln gelten für die Metriken des Kerns. Für seine eigenen Metriken ist jedes Plugin selbst verantwortlich.
