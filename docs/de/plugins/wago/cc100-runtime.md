# WAGO-CC100-Docker-Laufzeitumgebung

<!-- llms-description: Betrieb einer WAGO CC100 im Alltag: Frontplatte und Live-Steuerung, Software-Updates, Verbindung ändern, SSH-Zugang und Entfernen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Diese Seite beschreibt eine Steuerung nach ihrer [Einrichtung](plugins/wago/cc100-commissioning.md). Attraccess installiert die Laufzeitumgebung bei der Einrichtung auf der Steuerung und hält sie aktuell.

## Frontplatten-Konfiguration und Live-Steuerung

Der Tab **Konfiguration · WAGO** der Geräteseite der Steuerung (`/devices/wago/<id>/configuration`) zeigt alle vier Ausgänge (DO1–DO4 bzw. X5 DIO1–DIO4 auf dem `751-9402`) und acht Eingänge. Die übrigen Klemmen des in Betrieb genommenen Modells (je nach Modell analoge Ein- und Ausgänge, RTD, weitere DIO, CAN oder DALI) zeigt er unter **Noch nicht unterstützt**; sie lassen sich nicht konfigurieren. Benennen Sie eine Klemme, um sie zu verwenden; wird ihr Name gelöscht, entfällt die Zuordnung. Klemmen- und Geräteeinstellungen öffnen sich in Seitenpanels. Die RS-485-Einstellungen gelten für alle Geräte gemeinsam, während jedes Modbus-Gerät seine Adresse, sein Profil, sein Abfrageintervall und seine serielle oder TCP-Verbindung selbst festlegt. Integrierte Profile sind schreibgeschützt; **Anpassen** erstellt eine bearbeitbare Kopie, einschließlich Funktionscodes der Register, Adressbasen und Byte-/Wortreihenfolge.

Änderungen bleiben unangewendet, bis Sie **Auf Controller anwenden** wählen. **Verwerfen** stellt die angewendete Konfiguration wieder her. Das Anwenden fragt nur dann nach, wenn Flows nicht mehr funktionieren würden, und listet die betroffenen Teile und Flows auf; wählen Sie **Trotzdem anwenden** oder **Abbrechen**. Der Tab **Verlauf · WAGO** (`/devices/wago/<id>/history`) listet die Versionen auf; **Wiederherstellen** lädt eine davon als unangewendete Änderungen. Ihre Änderungen bleiben als Entwurf auf dem Server erhalten; ein Wechsel zu einem anderen Tab verliert sie nicht.

Die Live-Steuerung setzt eine aktuelle Laufzeitumgebung voraus, die `front-panel-v1` meldet, sowie eine übereinstimmende angewendete Version. Sie verwendet stets die angewendeten Kanalidentitäten und das angewendete Verhalten, auch wenn die Einstellungen noch nicht angewendete Änderungen enthalten. Manuelle Befehle sind bestätigte MQTT-Befehle mit `source: "manual"`; die Laufzeitumgebung meldet `manualOutputChannelIds` in ihrem retained State. Der nächste erfolgreiche Flow-Befehl übernimmt diesen Ausgang. **Freigeben** hebt die manuelle Zuständigkeit auf, ohne Hardware zu beschreiben oder den aktuellen Zustand zu ändern; das automatische Ende eines Impulses und die Richtlinien bei Verbindungsverlust gelten weiterhin. Freigeben stellt keinen früheren Flow-Zustand wieder her.

Die Invertierung von Eingängen wirkt sich auf den gemeldeten Eingangszustand, auf Freigabebedingungen (Guards) und auf Rückmeldungen aus. Modbus-Schalter lesen Coils mit FC01 und Holding-Register mit FC03; das Zurücklesen läuft in der Abfrageschleife, statt die Annahme der Konfiguration oder Befehlsbestätigungen zu blockieren. Der Modbus-Zustand wird nie allein aus einem Befehl abgeleitet. Die Abfrage verwendet das konfigurierte Intervall des jeweiligen Geräts. Die Seite aktualisiert empfangene Diagnosedaten alle zwei Sekunden; dies ist eine Live-Abfrageansicht, kein Push-Stream.

## Die Karte Controller

Öffnen Sie die Geräteseite der Steuerung und wählen Sie **Einstellungen**. Die Karte **Controller** zeigt Status, Modell und Firmware, die Softwareversion mit ihrem Zustand und die Verbindung (IP-Adresse und MQTT-Server). Sie bietet **Verbindung ändern**, **Erneut einrichten**, **Root-Passwort anzeigen** und **Entfernen**.

Die Software ist **aktuell**, wird **aktualisiert** (alte → neue Version) oder ist **fehlgeschlagen**.

## Software-Updates

Attraccess liefert eine Version der Laufzeitumgebung mit. Meldet eine Steuerung eine andere Version, aktualisiert Attraccess sie von selbst; Sie müssen nichts starten. Attraccess sucht etwa alle 30 Sekunden nach solchen Steuerungen und aktualisiert höchstens zwei gleichzeitig. Aktualisiert werden nur erreichbare Steuerungen mit SSH-Zugang.

Die alte Software arbeitet weiter, während die neue Version übertragen wird. Danach ist die Steuerung einige Minuten nicht verfügbar. Bevor die alte Software stoppt, folgt jeder Ausgang seiner [Einstellung bei Verbindungsverlust](#brokerverlust). Die neue Software lehnt Befehle ab, bis jeder Ausgang in seinem sicheren Zustand ist.

Startet die neue Version nicht und meldet sich nicht, **stellt die Steuerung selbst die alte Version wieder her**. Das geschieht auch dann, wenn Attraccess sie nicht erreicht, und auch nach einem Stromausfall während des Wechsels.

Ein fehlgeschlagenes Update zeigt, was schiefgelaufen ist und ob die alte Version wieder läuft. Attraccess sagt das nur, wenn die Steuerung es bestätigt hat. War die Steuerung nach Beginn des Wechsels nicht erreichbar, sagt die Karte, dass das Ergebnis nicht bestätigt ist, und aktualisiert dies, sobald die Steuerung wieder da ist. Ließ sich die alte Version nicht wiederherstellen, versucht die Steuerung es bei ihrem nächsten Start erneut. Wählen Sie dann:

- **Erneut versuchen** wiederholt das Update. Attraccess wiederholt ein fehlgeschlagenes Update auf dieselbe Version nicht von selbst; eine neuere Version des Servers wird automatisch versucht.
- **Erneut einrichten** installiert die Steuerung neu (etwa vier Minuten). Name, Konfiguration und Flows bleiben erhalten.
- **Details für den Support** zeigt die technischen Einzelheiten.

Lässt sich ein automatisches Update nicht vorbereiten, weil die Steuerung nicht über SSH erreichbar ist, läuft die alte Software weiter. Attraccess versucht es mit wachsenden Pausen erneut. Nach etwa einer Stunde zeigt die Karte **Aktualisierung fehlgeschlagen** mit **Erneut versuchen**.

## Verbindung ändern

**Verbindung ändern** öffnet einen Dialog mit der **IP-Adresse** und dem **MQTT-Server** und einer Schaltfläche **Speichern**.

- **Neuer MQTT-Server:** Die Steuerung startet ihre Software neu und ist einige Minuten nicht verfügbar. Die Ausgänge folgen ihren Einstellungen bei Verbindungsverlust. Kann sie sich am neuen Server nicht anmelden, kehrt sie von selbst zum alten Server zurück, und die Karte sagt, warum. Gelingt auch das nicht, versucht die Steuerung es bei ihrem nächsten Start erneut.
- **Neue IP-Adresse:** Attraccess übernimmt sie nur, wenn die Steuerung dort denselben SSH-Hostschlüssel hat. Ohne weitere Änderung startet die Software nicht neu. Der Dialog ändert, wohin sich Attraccess verbindet; er konfiguriert nicht das Netzwerk der Steuerung.
- **Derselbe MQTT-Server und dieselbe Adresse:** Attraccess gibt der Steuerung ein neues MQTT-Passwort; dabei startet die Software neu.

Nach einem Serverwechsel löscht Attraccess die alte MQTT-Anmeldung der Steuerung. Gelingt das nicht, nennt ein Hinweis die Anmeldung und den Server. Sie funktioniert auf diesem MQTT-Server weiter, bis Sie sie dort löschen.

Updates, Verbindungsänderungen, Einrichtung und Entfernen laufen nie gleichzeitig auf einer Steuerung.

## SSH-Zugang und Root-Passwort

Die Einrichtung gibt Attraccess je Steuerung einen SSH-Schlüssel mit Root-Zugriff, setzt ein zufälliges Root-Passwort und schaltet die SSH-Anmeldung mit Passwort für alle Konten ab. Sie ersetzt alle SSH-Schlüssel von root; danach öffnet nur der Schlüssel von Attraccess root über SSH. SSH-Schlüssel anderer Konten auf der Steuerung bleiben unverändert. Schlüssel und Passwort werden verschlüsselt gespeichert. Was das bedeutet, beschreibt das [Bedrohungsmodell](plugins/wago/threat-model.md#_7-ssh-zugang).

**Root-Passwort anzeigen** fragt nach, hält die Anzeige im [Audit-Protokoll](plugins/wago/audit-integration.md) fest und zeigt das Passwort. Dafür ist `resources.update` (Ressourcen bearbeiten) nötig. SSH nimmt das Passwort nicht an; es dient dem lokalen Zugriff auf die Steuerung.

Bevor Sie die Steuerung produktiv nutzen, ermitteln Sie die physische oder vom Hersteller vorgesehene Wiederherstellungsschnittstelle, die Sie verwenden können, und prüfen Sie, dass das Root-Passwort dort funktioniert. Sind sowohl der SSH-Zugang als auch der Server nicht verfügbar, gehen Sie nicht davon aus, dass SSH, WBM oder eine serielle Konsole noch funktionieren.

## Vor dieser Änderung eingerichtete Steuerungen

Eine mit einer früheren Version eingerichtete Steuerung behält Gerät, Name, Konfiguration, Verlauf und Flows. Ihre Karte sagt, dass sie für Software-Updates und Verbindungsänderungen **Erneut einrichten** braucht. Attraccess stellt sie nicht um und versucht nichts für sie erneut. Wählen Sie **Erneut einrichten**, wenn es passt (etwa vier Minuten). Kann sich Attraccess nicht mehr anmelden, setzen Sie die Steuerung zuerst auf Werkseinstellungen zurück: Eine von Attraccess eingerichtete Steuerung lehnt Passwort-Anmeldungen über SSH in der Regel ab. Sie können eine solche Steuerung auch entfernen.

## Auf der Steuerung

Die Laufzeitumgebung läuft im Docker-Container `attraccess-wago` auf einer CC100 `751-9301`, `751-9401`, `751-9402` oder `751-9403` mit Firmware 31 oder 32. Sie verwendet kein CODESYS und nimmt keinen hochgeladenen Steuerungscode an. Ihre Protokollversion ist `1.0.0`; die aktuelle Laufzeitversion steht unter [Kompatibilität](plugins/wago/production-support.md#kompatibilität).

- `/etc/attraccess-wago/runtime.env` enthält die Einstellungen und die MQTT-Anmeldung der Einrichtung.
- `/var/lib/attraccess-wago/state.json` enthält die angenommene Konfiguration, den Ausgangszustand, die letzten Befehle und die dauerhafte MQTT-Anmeldung. Das Verzeichnis `/var/lib/attraccess-wago` wird in den Container eingehängt.
- Die Neustartrichtlinie von Docker ist `no`. Ein Boot-Hook startet den Container, nachdem er CODESYS, den exklusiven Zugriff auf die Ausgänge und den eng begrenzten Registerzugriff geprüft hat. Siehe [Software der Inbetriebnahme-Plattform](plugins/wago/commissioning-platform.md#hardware-und-neustart-grenze).
- Die letzte fehlgeschlagene Startprüfung steht in `/etc/attraccess-wago/supervisor.last-error`.

Beide Dateien enthalten Zugangsdaten. Kopieren Sie sie nie in Tickets oder Support-Pakete. Ein Attraccess-Backup enthält sie nicht.

### Registrierung

Die Einrichtung erzeugt eine einmalige MQTT-Anmeldung für die Erkennung. Die Steuerung meldet sich an `attraccess/wago/discovery/<hardware-id>`, Attraccess beansprucht sie innerhalb von 15 Minuten, gibt ihr eine eigene Anmeldung zurück und widerruft die Erkennungsanmeldung.

### MQTT-Topics

Mit dem Standardpräfix verwendet die Laufzeitumgebung diese Topic-Wurzel:

```text
attraccess/wago/v1/controllers/<hardware-id>/
```

Sie abonniert mit QoS 1 `configuration/desired` (retained) und `commands` (nicht retained). Sie veröffentlicht mit QoS 1:

- `configuration/reported` (retained) mit Revision, Inhalts-Hash und Validierungsfehlern
- `state` (retained) mit Verbindungszustand, angenommener Revision und Hash sowie Ausgangszuständen
- `heartbeat` alle 10 Sekunden (gefolgt von `state`) mit Hardware-ID, Versionen, Fähigkeiten und einer Sequenznummer
- `last-will`, vom Broker veröffentlicht, wenn die Verbindung ohne Abmeldung verloren geht
- `measurements` für konfigurierte Messkanäle: bei Änderung und mindestens etwa alle 30 Sekunden
- `faults`, wenn das Lesen eines Messwerts oder ein Gerätezugriff beim Schreiben fehlschlägt
- `acknowledgements` für angenommene, doppelte oder abgelehnte Befehle

Die Steuerung verbindet sich mit einem MQTT-Keepalive von 10 Sekunden und registriert den Last Will. Der Broker veröffentlicht ihn spätestens etwa 15 Sekunden nach dem Verschwinden der Steuerung; Attraccess wertet die Verbindung dann sofort als verloren. Eine Steuerung ohne Heartbeat gilt nach 25 Sekunden als veraltet (90 Sekunden bei Laufzeitumgebungen ohne den 10-Sekunden-Heartbeat). Werte einer veralteten Steuerung stehen Flows nicht zur Verfügung: Beim Lesen läuft der Flow an **Nicht verfügbar** weiter, und beim Warten passen sie nicht.

Lehnt der Broker die Anmeldung ab, zum Beispiel während er neu startet, versucht es die Laufzeitumgebung nach 5, 10, 20 und 40 Sekunden erneut, danach jede Minute.

Die Protokolle liegen auf der Steuerung: `docker logs attraccess-wago`.

## Sicherheitsgrenze

Diese Laufzeitumgebung ist **nicht sicherheitsbewertet**. Sie darf nicht als Not-Halt, Personenschutzfunktion oder Ersatz für zertifizierte Sicherheitsschaltungen verwendet werden. Halten Sie alle vorgeschriebenen Not-Halt- und Sicherheitskreise unabhängig. Ein Laufzeitfehler, ein Verlust von MQTT, ein Container-Absturz, ein Neustart oder ein Konfigurationsfehler ist als Betriebsstörung zu behandeln, nicht als Beweis für einen sicheren Zustand.

## Steuerungen in Flows

Eine beanspruchte Steuerung mit angewendeter Konfiguration ist ein [Gerät](devices/overview.md). Sie verwenden sie in Flows mit den [Geräteknoten](flows/device-nodes.md), in Ressourcen-Flows und in globalen Flows. Die Einstellungen, Ausgänge und Ergebnisse der Knoten stehen dort.

Jeder Kanal der angewendeten Konfiguration ist ein **Teil** der Steuerung, mit dem Namen, den Sie ihm gegeben haben. Deaktivierte Kanäle tragen den Zusatz **(deaktiviert)**.

| Kanal                | Zustände                                                               | Aktionen                                                    |
| -------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------- |
| Geschalteter Ausgang | **Ausgang** (ein oder aus, wie die Steuerung ihn zuletzt gemeldet hat) | **Ein-/ausschalten** mit der Angabe **Ausgang ein**         |
| Impulsausgang        | **Ausgang**                                                            | **Impuls auslösen**, dahinter steht die konfigurierte Dauer |
| Digitaler Eingang    | **Eingang** (ein oder aus)                                             |                                                             |
| Messung              | **Messwert** oder **Zählerstand**, in der konfigurierten Einheit       |                                                             |

Jeder Kanal hat außerdem das Ereignis **Störung gemeldet**. `device.data` enthält dann `code`, `message`, `streamId` und `sequence`.

### Ausgänge schalten

> [!WARNING]
> Nur betriebliche Steuerung. Nicht sicherheitsbewertet, kein Not-Halt, kein Personenschutz. Siehe [Sicherheitsgrenze](plugins/wago/safety-boundary.md).

- Eine Aktion gilt als erledigt, wenn die Steuerung sie bestätigt hat. Attraccess wartet bis zu 30 Sekunden und sendet einen Befehl nie zweimal; nur [nach einer Unterbrechung](devices/overview.md#nach-einer-unterbrechung) stellt es wieder her, was Flows zuletzt eingestellt haben. Die Bestätigung sagt, dass die Steuerung den Befehl ausgeführt hat, nicht, dass das angeschlossene Gerät angelaufen ist oder steht.
- Ein Flow folgt dem **Kanal**, nicht einer Konfigurationsrevision. Nach dem Umbenennen eines Kanals, nach Änderungen an anderen Kanälen oder nach einer neuen Revision funktioniert er weiter. Er folgt auch einer geänderten physischen Zuordnung; prüfen Sie das, bevor Sie die Konfiguration anwenden.
- Die Aktion schlägt fehl, bevor etwas gesendet wird, wenn der Kanal entfernt oder deaktiviert wurde, kein Ausgang mehr ist oder das gewählte Verhalten nicht mehr hat. **Auf Controller anwenden** nennt die betroffenen Flows, bevor etwas geändert wird.
- Schalten mehrere Flows denselben Ausgang, gilt der letzte Befehl. Attraccess erlaubt das und zeigt einen Hinweis.

Wählen Sie auf der Frontplatte **Ein- & Ausgänge** eine Ausgangsklemme, um unter **Wenn ein Flow den Ausgang einschaltet** ihr Verhalten festzulegen: **Eingeschaltet bleiben, bis er ausgeschaltet wird** (geschaltet) oder **Impuls, danach automatisch ausschalten** (impulsartig, mit **Impulsdauer (Sekunden)**). **Wenn Attraccess nicht erreichbar ist** legt das Verhalten bei Verbindungsverlust fest. Sie können einen Ausgang jederzeit zwischen geschaltet und impulsartig umstellen; wählen Sie **Auf Controller anwenden**, um die Änderung an die Steuerung zu senden. Impulsdauer, betriebliche Freigabebedingungen (Guards), Rückmeldungsüberwachung und das Verhalten bei Verbindungsverlust gehören zur Konfiguration der Steuerung. Flows bestimmen, wann der Ausgang geschaltet wird; sie können diese Einstellungen nicht überschreiben oder eine andere Dauer vorgeben. Guards werden geprüft und konfigurierte Rückmeldungen überwacht, und zwar bei Befehlen beider Ausgangsverhalten.

Im Konfigurations-Snapshot der Version 1 definieren die Fähigkeit `pulse` und eine positive `pulse.durationMs` zusammen das impulsartige Verhalten. Die Aktionen des Befehls-Wire-Formats sind `set` (mit einem booleschen `value`) und `pulse`. Ein Set-Befehl auf einem Impuls-Kanal wird abgelehnt, auch Set-Aus. Auch Laufzeitumgebungen lehnen unpassende direkte MQTT-Befehle mit `unsupported_operation` ab. Die interne Abschaltung nach Impulsen sowie die Richtlinien `immediate` und `watchdog` schalten Ausgänge weiterhin aus.

### Kanäle lesen

- Alle Werte sind die **zuletzt gemeldeten**; eine Steuerung lässt sich nicht fragen. Die Knoten bieten deshalb **Gerät, jetzt** nicht an.
- Werte stehen in der Einheit, die Sie für den Kanal eingestellt haben, nicht in den Tausendsteln, die die Steuerung sendet.
- Ist die Steuerung veraltet oder getrennt oder ihre Konfiguration nicht bestätigt, sind ihre Werte **nicht verfügbar**. Sie sind nie 0 oder aus.

Lassen Sie einen Flow zum Beispiel mit **Gerätezustand geändert** auf einem Eingang starten und lesen Sie dann mit **Gerätezustand lesen** einen anderen Kanal. Soll der Flow erst weitergehen, wenn ein Eingang den erwarteten Zustand meldet, setzen Sie **Auf Gerät warten** hinter **Gerät steuern**.

## Wiederherstellung

### Brokerverlust

Die Laufzeitumgebung markiert den Zustand als getrennt, wenn ihre MQTT-Verbindung schließt. Jeder konfigurierte Ausgang hat eine Einstellung bei Verbindungsverlust:

- `hold`: den Ausgang unverändert lassen
- `immediate`: sofort ausschalten
- `watchdog`: nach dem konfigurierten Timeout ausschalten, gerechnet ab Beginn der Trennung, auch über einen Neustart der Laufzeitumgebung hinweg

Kehrt die Verbindung zurück, werden ausstehende Watchdogs abgebrochen. Ein Software-Update und ein Wechsel des MQTT-Servers wenden dieselben Einstellungen an. Läuft kein Laufzeitprozess, setzt nichts eine Frist durch; ein `watchdog`, der in dieser Zeit abläuft, schaltet seinen Ausgang ab, sobald die Laufzeitumgebung wieder startet.

Dies sind betriebliche Steuerungen, keine Sicherheitsfunktionen. Stellen Sie die Broker-Verbindung wieder her, prüfen Sie den letzten Heartbeat und verifizieren Sie dann die physischen Ausgänge, bevor Sie den Betrieb wieder aufnehmen.

### Abgelehnte Konfiguration

Die Steuerung behält ihre zuletzt angenommene Konfiguration. Die Frontplatte zeigt die Ablehnung bis zum nächsten **Auf Controller anwenden**. Korrigieren Sie die Einstellungen und wenden Sie sie erneut an. Bearbeiten Sie die Zustandsdatei auf der Steuerung nicht.

### Die Laufzeitumgebung läuft nicht

Prüfen Sie zuerst Strom, Netzwerk und Broker. `docker ps -a`, `docker logs attraccess-wago` und `/etc/attraccess-wago/supervisor.last-error` auf der Steuerung zeigen, warum sie nicht startet. Starten Sie den Container nicht mit `docker start` und ändern Sie seine Neustartrichtlinie nicht. Lässt sich das Problem nicht beheben, wählen Sie **Erneut einrichten**.

Warten Sie nach einem Neustart der Steuerung auf einen neuen Heartbeat und prüfen Sie die Ausgänge, bevor Sie sie nutzen.

## Einen Controller entfernen

**Entfernen** in der Karte **Controller** (das **Löschen** der Geräteseite wird für einen Controller nicht angeboten) macht die Einrichtung rückgängig, bevor Attraccess etwas löscht. Dafür sind `resources.update` (Ressourcen bearbeiten) und eine erreichbare Steuerung ohne anderen laufenden Vorgang nötig. Der Ablauf:

1. schaltet jeden Ausgang ab, onboard und Modbus, unabhängig von seiner Einstellung bei Verbindungsverlust (auch `hold`- und `watchdog`-Ausgänge);
2. stoppt und entfernt die Laufzeitumgebung, ihr Image, ihren Zustand und die MQTT-Anmeldung sowie den Boot-Hook;
3. erlaubt wieder die SSH-Anmeldung mit Passwort, entfernt den SSH-Schlüssel von Attraccess und setzt das Root-Passwort auf den WAGO-Werksstandard `wago` zurück.

Danach widerruft Attraccess die MQTT-Anmeldungen und löscht die Registrierung, ihren Konfigurationsverlauf, ihre Einrichtungseinträge und den gespeicherten Zugang. IP-Adresse und Docker bleiben unverändert, und CODESYS wird nicht wieder aktiviert. Die Steuerung kann danach mit der Werksanmeldung erneut eingerichtet werden, auch von einem anderen Attraccess-Server. Ändern Sie dieses Passwort oder halten Sie die Steuerung bis dahin in einem geschützten Netz.

Eine MQTT-Anmeldung, die sich nicht löschen lässt, verhindert das Entfernen nie. Ein Hinweis nennt die Anmeldung und den MQTT-Server; die Anmeldung **funktioniert auf diesem Server weiter, bis Sie sie löschen**. Löschen Sie dort den Benutzer samt seinen Berechtigungen.

Schlägt ein Schritt auf der Steuerung fehl, bricht das Entfernen ab, in Attraccess wird nichts gelöscht, und die Meldung nennt den Schritt. Jeder Schritt lässt sich wiederholen. Wählen Sie auch bei einer nicht erreichbaren Steuerung zuerst **Entfernen**. Ist das fehlgeschlagen, bietet die Karte zusätzlich **Löschen erzwingen** an. Damit entfernt Attraccess die Registrierung und den Konfigurationsverlauf und widerruft die MQTT-Anmeldungen, ohne die Steuerung anzufassen. Die Steuerung behält dann die Laufzeitumgebung, den Schlüssel von Attraccess und das erzeugte Root-Passwort. Attraccess behält seinen verschlüsselten Zugang und verwendet ihn, wenn dieselbe Steuerung erneut eingerichtet wird, kann das Passwort aber nicht mehr anzeigen: Notieren Sie es vorher mit **Root-Passwort anzeigen**, falls Sie es brauchen. Eine nie beanspruchte Registrierung wird ohne Zugriff auf die Steuerung entfernt. Entfernen und erzwungenes Löschen werden getrennt protokolliert.
