# WAGO-Wiederherstellungs-Runbooks

<!-- llms-description: Sechs Runbooks für den Betrieb der WAGO-CC100-Integration, etwa bei Zugangsdaten-Kompromittierung, Broker-Ausfall und Controller-Austausch. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Sechs Szenarien für den Betrieb der WAGO-CC100-Integration. Sie verweisen auf die vorhandenen Verfahren, statt sie zu
wiederholen.

**Die Einrichtung ist destruktiv, und es gibt kein Backup der Workloads.** Sie ersetzt, was auf dem Controller liegt, und deaktiviert CODESYS dauerhaft. Weder ein Runbook hier noch irgendetwas in Attraccess erstellt eine Sicherungskopie früherer Anwendungen oder Daten eines Controllers oder stellt sie wieder her. Speichern Sie vor der Einrichtung selbst, was Sie benötigen.

## 1. Attraccess-Konfiguration und Laufzeit wiederherstellen

**Wann:** Der Attraccess-Server wurde aus einem Backup wiederhergestellt, umgezogen oder neu installiert, und die Controller sollen weiter funktionieren.

**Bevor Sie beginnen:** Die Wiederherstellung benötigt das **[Hauptgeheimnis](settings/security.md#hauptgeheimnis) des Originals**. Stellen Sie daher das Speicherverzeichnis zusammen mit der Datenbank wieder her. Das Plugin verschlüsselt seine gespeicherten SSH-Schlüssel und Root-Passwörter mit einem Schlüssel, der aus diesem Wert abgeleitet wird. Mit einem anderen Hauptgeheimnis lassen sie sich nicht lesen.

1. Stellen Sie die Attraccess-Datenbank und die Dateien wieder her und starten Sie den Server. Zu den Dateien gehört das ursprüngliche Hauptgeheimnis (`secrets/`).
2. Lassen Sie den in Attraccess konfigurierten MQTT-Servereintrag unverändert. Die Controller verbinden sich mit ihren gespeicherten Zugangsdaten wieder mit demselben Broker.
3. Warten Sie auf Heartbeats. Die Controller behalten ihre akzeptierte Konfiguration, solange der Server ausfällt. Messwerte werden nicht gehalten: Ein unveränderter Messwert hat keinen Wert, bis der Controller ihn erneut veröffentlicht, innerhalb von etwa 30 s plus dem Abfrageintervall des Geräts ([Veröffentlichungstakt](plugins/wago/measurement-contract.md#veröffentlichungsrhythmus)).
4. Vergleichen Sie den **Verlauf · WAGO** jedes Controllers mit dem, was auf ihm läuft. Wenden Sie nichts an, solange beides nicht abweicht.
5. Ein Controller, dessen gespeicherter Zugang sich nicht lesen lässt: SSH lehnt dort Passwörter ab. Setzen Sie den Controller daher auf Werkseinstellungen zurück und wählen Sie dann **Erneut einrichten**.
6. Prüfen Sie auf veraltete Controller und auf [verworfene Nachrichten](plugins/wago/diagnostics.md#verworfene-nachrichten).

Vorhandenes Verfahren: [Wiederherstellung der Laufzeit](plugins/wago/cc100-runtime.md#wiederherstellung).

## 2. Kompromittierte Zugangsdaten

**Wann:** Das MQTT-Passwort, das Enrollment-Secret oder der SSH-Schlüssel eines Controllers ist möglicherweise offengelegt worden.

1. MQTT-Passwort: Öffnen Sie am Controller **Verbindung ändern** und speichern Sie mit demselben Server und derselben Adresse. Der Controller erhält ein neues Passwort und startet seine Software neu. Tun Sie das zuerst: Das offengelegte Login kann diesen Controller steuern und seine Konfiguration ersetzen ([Bedrohungsmodell](plugins/wago/threat-model.md#_2-mqtt-autorisierung)). Bei einem Controller, der **Erneut einrichten** benötigt, tun Sie stattdessen das.
2. Prüfen Sie, ob ein Hinweis alte Logins nennt, und löschen Sie diese auf dem MQTT-Server.
3. Enrollment-Secret: Es läuft nach 15 Minuten ab. **Einrichtung abbrechen** widerruft es sofort.
4. SSH-Schlüssel: Wer ihn hat, hat Root-Zugriff auf diesen Controller. Wählen Sie **Erneut einrichten**: Das installiert einen neuen Schlüssel und löscht alle anderen SSH-Schlüssel von root. Schlüssel anderer Konten auf dem Controller bleiben: Prüfen Sie diese selbst.
5. Rotieren Sie die Administrator-Zugangsdaten des Brokers selbst. Attraccess kann das nicht.
6. Prüfen Sie den [Audit-Verlauf](plugins/wago/audit-integration.md).

## 3. Broker-Ausfall

**Wann:** Der MQTT-Broker ist ausgefallen, nicht erreichbar oder wurde ersetzt.

1. Rechnen Sie damit, dass Befehle in ein Timeout laufen und jeder Ausgang seiner Einstellung bei Verbindungsverlust folgt (`hold`, `immediate`, `watchdog`). Das sind Betriebskontrollen, keine Sicherheitskontrollen.
2. Stellen Sie den Broker mit den **gleichen Konten und Topic-Berechtigungen** wieder her. Controller und Server verbinden sich von selbst neu.
3. Prüfen Sie die physischen Ausgänge, bevor Sie den normalen Betrieb wieder aufnehmen.
4. Prüfen Sie den letzten Heartbeat.
5. Wurde der Broker ersetzt und seine Konten sind weg, können sich die Controller nicht anmelden. Ziehen Sie jeden mit **Verbindung ändern** auf den neuen MQTT-Server um oder richten Sie ihn erneut ein.
6. Setzen Sie die maximale Nachrichtengröße des Brokers auf 2 MiB. Siehe [Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md#broker-einstellungen).

Vorhandenes Verfahren: [Brokerverlust](plugins/wago/cc100-runtime.md#brokerverlust).

## 4. Einen Controller ersetzen

**Wann:** Ein CC100 ist ausgefallen oder wird gegen ein anderes Gerät getauscht.

1. Notieren Sie Namen, Kanalzuordnung und Konfiguration des alten Controllers, **bevor** Sie ihn entfernen. Das Entfernen löscht seinen Konfigurationsverlauf.
2. Sichern Sie angeschlossene Anlagen ab und [entfernen Sie dann den alten Controller](plugins/wago/cc100-runtime.md#einen-controller-entfernen). Ein erreichbares Gerät wird aufgeräumt und erhält das Werks-Login zurück. Ist das Gerät defekt oder nicht erreichbar, wählen Sie trotzdem zuerst **Entfernen**. Ist das fehlgeschlagen, bietet die Karte zusätzlich **Löschen erzwingen** an; das widerruft seinen MQTT-Zugang und lässt das Gerät unangetastet (vor einer Wiederverwendung kann ein Zurücksetzen auf Werkseinstellungen nötig sein).
3. [Richten Sie](plugins/wago/cc100-commissioning.md) den neuen CC100 ein. Das ist **destruktiv**: Es ersetzt die Software und deaktiviert CODESYS, und Attraccess erstellt keine Sicherungskopie von dem, was auf dem Gerät ist.
4. Übertragen Sie die bisherige Kanalkonfiguration auf den neuen Controller und wenden Sie sie an. Prüfen Sie vorher die betroffenen Flows.
5. Lehnt der neue Controller die Konfiguration mit `configuration_limit_exceeded` ab, verkleinern Sie sie und wenden Sie sie erneut an. Ein neuer oder zurückgesetzter Controller hat keine gespeicherte akzeptierte Konfiguration und prüft deshalb bei jeder empfangenen Konfiguration die Grenzen. Beispiel: Zwei eingebaute 879-3020-Zähler mit allen 131 aktivierten Messwerten überschreiten die Grenze von 256 aktivierten Kanälen; klicken Sie in den Einstellungen jedes Zählers auf **Nur empfohlene Messwerte** und wenden Sie erneut an.
6. Aktualisieren Sie Flows, die auf den alten Controller verweisen.
7. Prüfen Sie die physischen Ausgänge, bevor Sie den Controller wieder in Betrieb nehmen.

## 5. Laufzeit-Upgrade und Rollback

**Wann:** Eine neue Laufzeitversion erscheint oder ein Update ist fehlgeschlagen.

Attraccess [aktualisiert Controller von selbst](plugins/wago/cc100-runtime.md#software-updates). Startet die neue Version nicht und meldet sie sich nicht, geht der Controller von selbst auf die alte Version zurück.

1. Beobachten Sie den Software-Status in der Karte **Controller**. Höchstens zwei Updates laufen gleichzeitig.
2. Prüfen Sie nach einem fehlgeschlagenen Update den Grund und ob bestätigt ist, dass die alte Version läuft. Konnte der Controller nicht zur alten Version zurückkehren, versucht er es bei seinem nächsten Start erneut: Schalten Sie ihn aus und wieder ein. Wählen Sie dann **Erneut versuchen** oder **Erneut einrichten**.
3. Ein Controller, der **Erneut einrichten** benötigt, wird erst danach wieder aktualisiert.
4. Um zu einer früheren Konfiguration zurückzukehren, wählen Sie im Verlauf **Wiederherstellen** und dann **Auf Controller anwenden**. Bearbeiten Sie niemals `state.json`.
5. Gemischte Versionen: Eine ältere Laufzeit arbeitet weiter mit einem neueren Server und umgekehrt; Zähler verworfener Nachrichten erscheinen nur für Laufzeiten, die `bounded-messages-v1` melden.
6. Laufzeiten älter als `0.3.0` veröffentlichen Ablehnungsberichte beliebiger Größe, und der Server ignoriert jede Controller-Nachricht über 64 KiB oder mit mehr als 8 Verschachtelungsebenen. Aktualisieren Sie einen solchen Controller, bevor Sie sich auf Ablehnungsberichte verlassen.
7. Führen Sie kein Downgrade von Server oder Laufzeit auf eine Version ohne Unterstützung für deaktivierte Kanäle durch, solange ein Kanal deaktiviert ist: Diese lehnt die gespeicherte Konfiguration ab („persisted configuration is invalid“). Wenden Sie vor einem Downgrade eine Konfiguration an, in der alle Kanäle aktiviert sind.

## 6. Disaster Recovery

**Wann:** Server, Broker und möglicherweise Controller gehen gemeinsam verloren.

1. Bauen Sie in dieser Reihenfolge neu auf: Broker, Attraccess-Server (Datenbank und Speicherverzeichnis mit dem ursprünglichen Hauptgeheimnis wiederherstellen), dann Controller.
2. Legen Sie die Broker-Konten und Topic-Berechtigungen neu an. Ohne sie können sich Controller nicht anmelden: Ziehen Sie sie mit **Verbindung ändern** um, wenn Attraccess sie erreicht, andernfalls richten Sie sie erneut ein.
3. Controller, die noch laufen, behalten ihre akzeptierte Konfiguration und wenden ihre Einstellungen bei Verbindungsverlust an, solange der Broker fehlt.
4. Ersetzen Sie einen verlorenen Controller (Szenario 4). Seine bisherige Workload lässt sich nicht wiederherstellen.
5. Prüfen Sie vor der Wiederaufnahme des Betriebs jeden Ausgang und die angeschlossenen Anlagen.
