# Shelly

<!-- llms-description: Das Plugin Shelly verwaltet Shelly-Geräte: Suche, Bluetooth-Einrichtung, Geräteinfos, Admin-Passwörter, Firmware, MQTT, Flow-Knoten zum Schalten und Reagieren und eine Kachel auf der Ressourcenseite. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Shelly** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Das Plugin **Shelly** führt ein Register der Shelly-Geräte in Ihrem Netzwerk; Sie verwalten die Geräte direkt in Attraccess.
Das Hinzufügen oder Entfernen eines Eintrags im Register verändert die Geräte selbst nicht.

## Voraussetzungen

- Attraccess 2.0 oder neuer und das Plugin `shelly`, installiert wie unter
  [Plugins installieren](plugins/installing-plugins.md) beschrieben. Es benötigt die Berechtigung `PLUGIN_STORAGE` für seine eigenen Tabellen
  und `MANAGE_SECRETS`, um Admin-Passwörter der Geräte verschlüsselt zu speichern. Version 0.4.0 hat `MANAGE_SECRETS`
  hinzugefügt: Eine Administratorin oder ein Administrator muss die Berechtigung beim Update bestätigen, denn
  automatische Updates installieren nie eine Version, die mehr Berechtigungen verlangt. Version 0.5.0 fügt
  `ACCESS_MQTT_SERVERS` für die [MQTT](#mqtt)-Einstellungen hinzu (Broker-Benutzer über die MQTT-Server von Attraccess
  anlegen und entfernen) sowie `TRIGGER_FLOWS`, mit der die [Ressourcenseite](#auf-der-ressourcenseite) die Geräte
  findet, die die Flows einer Ressource nutzen, und der Knoten
  [Shelly state changed](plugins/shelly/flow-nodes.md#shelly-state-changed) Flows startet; auch diese Berechtigungen müssen beim Update bestätigt werden. Bis
  dahin bleibt die Instanz auf der alten Version.
- Das Upgrade einer 1.x-Installation (SQLite) übernimmt die Daten des Plugins nicht: Das Plugin startet auf
  PostgreSQL leer und muss neu eingerichtet werden (siehe
  [Umzug von SQLite auf PostgreSQL](installation/updating.md#umzug-von-sqlite-auf-postgresql)).
- Shelly-Geräte, die der Attraccess-Server über das Netzwerk per IP-Adresse erreicht. Ein neues Gerät, das noch nicht im
  Netzwerk ist, lässt sich über Bluetooth einrichten (siehe unten); es muss danach aber per IP-Adresse erreichbar sein.
- Nutzer benötigen die Berechtigung **Ressourcen verwalten** (`resources.update`), um die Seite zu öffnen.
- Läuft Attraccess in einem Container, ist dessen Netzwerk nicht Ihr LAN. Geben Sie beim Suchen das Subnetz Ihrer Geräte
  an.

## Wo es erscheint

**Shelly** in der Gruppe **Geräte** der Seitenleiste öffnet die Seite **Shelly-Geräte**, eine Tabelle mit Gerät, Adresse, Modell,
Authentifizierungsstatus und Firmware. Bei einem Gerät mit Authentifizierung zeigt die Spalte, ob Attraccess sein
Admin-Passwort hat: **Passwort hinterlegt**, **Passwort fehlt** oder **Passwort abgelehnt**.

## Admin-Passwörter

Attraccess speichert das Admin-Passwort eines geschützten Geräts einmal und verwendet es für jeden Aufruf, der es
braucht: Geräteinformationen, Firmware-Prüfung und -Update, das Ändern des Passworts und die Flow-Knoten. Sie werden nicht erneut
danach gefragt.

- Das Passwort wird vor dem Speichern am Gerät geprüft. Ein falsches Passwort wird abgelehnt; ein nicht erreichbares
  Gerät lässt sich erst freischalten, wenn es wieder antwortet.
- Es wird verschlüsselt auf dem Server gespeichert (mit einem Schlüssel, der aus `AUTH_SESSION_SECRET` des Servers
  abgeleitet wird), und es wird nie angezeigt, zurückgegeben oder exportiert. Es gibt ein Passwort pro Gerät für alle,
  die Ressourcen verwalten dürfen. Der Benutzername ist immer `admin`.
- Ein geschütztes Gerät ohne hinterlegtes Passwort bietet in seinem Menü nur **Admin-Passwort hinterlegen** und
  **Gerät löschen** an. **Admin-Passwort hinterlegen** prüft das Gerät erneut, prüft das Passwort und speichert es. Hat
  das Gerät keine Authentifizierung mehr (zum Beispiel nach einem Zurücksetzen), wird nichts gespeichert und das Gerät
  ist freigeschaltet.
- Lehnt das Gerät das hinterlegte Passwort ab (es wurde außerhalb von Attraccess geändert oder das Gerät
  zurückgesetzt), schlägt der Aufruf fehl, die Zeile zeigt **Passwort abgelehnt**, und nur
  **Admin-Passwort hinterlegen** und **Gerät löschen** bleiben. Dasselbe passiert, wenn sich das Passwort nicht mehr
  entschlüsseln lässt, zum Beispiel nachdem sich `AUTH_SESSION_SECRET` geändert hat.
- Findet Attraccess ein Gerät ohne Authentifizierung (zum Beispiel nach einem Zurücksetzen), verwirft es das
  hinterlegte Passwort. Bekommt das Gerät wieder ein Passwort, zeigt es **Passwort fehlt**, bis Sie das neue hinterlegen.
- Das hinterlegte Passwort wird nur so gesendet, wie es die Generation des Geräts erwartet (Gen1 Basic, ab Gen2
  Digest). Findet eine Prüfung unter der Adresse ein Gerät einer anderen Generation, verwirft Attraccess das
  hinterlegte Passwort ebenfalls.
- Ein Knoten [Shelly state changed](plugins/shelly/flow-nodes.md#wie-attraccess-das-gerät-beobachtet) sendet das
  Passwort an ein geschütztes Gen1-Gerät alle 5 Sekunden, für jeden im lokalen Netz lesbar.
- Über **Suchen** gefundene Geräte werden ohne Passwort hinzugefügt. Hinterlegen Sie es über das Menü des Geräts.

## Was Sie tun können

- **Über Bluetooth einrichten:** Nehmen Sie ein zurückgesetztes Gerät aus Ihrem Browser heraus in Ihr WLAN auf, siehe
  [Neues Gerät über Bluetooth einrichten](#neues-gerät-über-bluetooth-einrichten).
- **Gerät hinzufügen:** Geben Sie die IP-Adresse des Geräts ein. Attraccess prüft `GET /shelly`, um Generation und
  Modell zu erkennen. Der Name ist optional. Bei einem Gerät mit Authentifizierung können Sie zusätzlich sein
  **Admin-Passwort** angeben: Attraccess prüft es am Gerät und speichert es. Ist das Passwort falsch (oder antwortet
  das Gerät nicht), wird nichts hinzugefügt, damit Sie es korrigieren können. Ohne Passwort wird das Gerät mit
  **Passwort fehlt** hinzugefügt.
- **Suchen:** Der Bereich **Geräte suchen** lauscht auf Geräte, die sich per mDNS melden, und prüft danach jede Adresse
  eines Subnetzes. Lassen Sie das Subnetz leer, um die eigenen Netze des Servers zu durchsuchen. Erlaubt sind nur
  private Bereiche bis höchstens /22. Alles Gefundene wird ins Register übernommen.
- **Geräteinformationen anzeigen:** Name, Generation, Zeitzone, Betriebszeit, Netzwerk und WLAN-Signal sowie der
  Ausgangszustand mit Leistung, Spannung und Stromstärke.
- **Admin-Passwort festlegen:** Legen Sie das Admin-Passwort fest oder ändern Sie es; es schützt die lokale
  Weboberfläche und API des Geräts. Nur das neue Passwort wird abgefragt: Attraccess meldet sich mit dem hinterlegten
  an und speichert danach das neue.
- **Firmware verwalten:** Prüfen Sie, ob im stabilen oder im Beta-Kanal Firmware-Aktualisierungen
  verfügbar sind, und installieren Sie sie. Das Gerät startet
  beim Update neu und ist kurz offline.
- **MQTT konfigurieren:** Richten Sie den eigenen MQTT-Client des Geräts auf einen Broker aus, siehe [MQTT](#mqtt).
- **Gerät erneut prüfen** aktualisiert Generation, Modell und Authentifizierungsstatus, **Gerät löschen** entfernt es aus
  dem Register. Hat Attraccess für das Gerät einen Broker-Benutzer angelegt, wird dieser beim Löschen ebenfalls
  entfernt.

## Flow-Knoten: Shelly-Steuerung

Der Knoten **Shelly control** schaltet einen Ausgang eines Shelly aus einem [Flow](flows/overview.md) heraus. Er
funktioniert in Ressourcen-Flows und in [globalen Flows](flows/global-flows.md), zum Beispiel um beim Start einer
Nutzung die Absaugung einer Maschine einzuschalten.

| Einstellung    | Was Sie wählen                                                                                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gerät**      | Ein Gerät aus dem Register. Fügen Sie es zuerst auf der Shelly-Seite hinzu.                                                                                                                                                                                                     |
| **Komponente** | Die Art (**Schaltausgang**) und den Ausgang, wie das Gerät sie meldet (Gen1-Relais, ab Gen2 `switch:N`). Ist das Gerät gerade nicht lesbar, bleibt der gespeicherte Ausgang gewählt; ein Ausgang, den das Gerät nicht mehr meldet, ist mit **(nicht am Gerät)** gekennzeichnet. |
| **Aktion**     | **Ein**, **Aus** oder **Umschalten**.                                                                                                                                                                                                                                           |
| **Bei Fehler** | **Flow abbrechen** (Standard), **Fehlerausgang nutzen** oder **Protokollieren und weiter**.                                                                                                                                                                                     |

Der Knoten sendet die Aktion per HTTP an die Adresse des Geräts, mit seinem gespeicherten Admin-Passwort (Gen1
`/relay/<id>?turn=`, ab Gen2 `Switch.Set` oder `Switch.Toggle`). Er geht über **output** weiter und ergänzt die
Payload um ein Objekt `shelly`: die Geräte-ID, die Komponente, die Aktion und `on`, den Zustand des Ausgangs, den das
Gerät danach gemeldet hat (`null`, wenn es ihn nicht nennt). Gen1-Geräte bekommen das Admin-Passwort per
HTTP-Basic-Authentifizierung, die jeder im lokalen Netz mitlesen kann.

Der Knoten schlägt fehl, und der Flow tut, was **Bei Fehler** sagt, wenn:

- das Gerät nicht antwortet (es ist offline, oder die Adresse hat sich geändert),
- das Gerät geschützt ist und kein Admin-Passwort gespeichert ist oder das Gerät es ablehnt (das Gerät zeigt dann auf
  der Shelly-Seite **Passwort abgelehnt**),
- das Gerät aus dem Register gelöscht wurde oder seine Generation unbekannt ist (prüfen Sie es erneut),
- das Gerät keinen solchen Ausgang hat.

Eine Aktion wird **nie zweimal gesendet**: nicht bei einem Fehler, einer Zeitüberschreitung oder einer Wiederholung des
Flow-Laufs, denn ein zweimal gesendetes Umschalten hebt sich auf. Ein Knoten ohne Gerät, Ausgang und Aktion oder mit
einem Gerät, das nicht mehr im Register ist, wird beim Speichern des Flows mit einem Fehler markiert und schaltet
nichts. Der Knoten läuft als System: Wer den Flow bearbeiten darf (`resources.update`), kann damit jedes Gerät des
Registers schalten.

Die Shelly-Knoten verbinden auch einen Shelly mit einer Ressource: Die Ressourcenseite findet die Geräte einer Ressource
nur über sie. Flows, die einen Shelly über die allgemeinen HTTP- oder MQTT-Knoten nutzen, zeigen das Gerät dort nicht;
bauen Sie sie mit den Shelly-Knoten neu.

## Flow-Knoten: Shelly state changed und Shelly read state

**Shelly state changed** startet einen Flow, wenn ein Ausgang schaltet oder die Leistung eine Grenze überschreitet.
**Shelly read state** liest einen Ausgang, seine Leistung oder seinen Energiezähler, etwa um eine Sitzung abzurechnen.
Siehe [Shelly: Zustands-Flow-Knoten](plugins/shelly/flow-nodes.md).

## Auf der Ressourcenseite

Verwenden die Flows einer Ressource einen Shelly-Knoten (**Shelly control**, **Shelly state changed** oder
**Shelly read state**), bekommen Personen mit `resources.update` im
Bereich **Betrieb dieser Maschine** ihrer [Detailseite](resources/resource-details.md) eine Kachel **Shelly-Geräte**.
Sie zeigt **Online**, **N von M offline** in Rot oder die Zahl der Probleme und nennt die Geräte.

Unter **Handlungsbedarf** steht, jeweils mit einer Schaltfläche, die zur Lösung führt:

| Eintrag                                            | Farbe | Schaltfläche                              |
| -------------------------------------------------- | ----- | ----------------------------------------- |
| **… nicht erreichbar**, mit der Adresse des Geräts | rot   | die Shelly-Seite, auf das Gerät gefiltert |
| **Admin-Passwort von … fehlt** oder **abgelehnt**  | gelb  | die Shelly-Seite, auf das Gerät gefiltert |
| **Ein Flow nutzt ein gelöschtes Shelly-Gerät**     | gelb  | der Flow, Knoten ausgewählt               |

Die Detailansicht listet jedes Gerät mit Modell, **Online** oder **Offline**, **Zuletzt geprüft** mit der Uhrzeit und
den Flows, die es nutzen (jeweils ein Link zum Knoten im Flow-Editor), darunter die gelöschten Geräte, die Flows noch
nennen. Der Name eines Geräts öffnet die Shelly-Seite mit der Gerätetabelle, nach diesem Gerät durchsucht.

Es zählen nur die eigenen Flows der Ressource, auch ausgeschaltete; globale Flows nicht. Außer diesen Knoten verbindet
nichts ein Gerät mit einer Ressource. Ob ein Gerät online ist, ergibt eine kurze Anfrage an das Gerät (`GET /shelly`,
höchstens 3 Sekunden, höchstens vier Geräte gleichzeitig). Die Antwort gilt 30 Sekunden, und die Kachel aktualisiert
sich alle 30 Sekunden. Lässt sich die Kachel nicht aktualisieren, zeigt sie für jedes Gerät **Status unbekannt** statt des
letzten Ergebnisses; das zählt nicht als Problem.

## MQTT

**MQTT konfigurieren** im Menü eines Geräts zeigt dessen eigene MQTT-Einstellungen (an oder aus, Broker-Host und -Port, TLS,
Benutzername, Client-ID, Topic-Präfix) und ob das Gerät mit dem Broker **Verbunden** ist. Sie können sie ändern und
speichern: Attraccess sendet sie an das Gerät (Gen1 `/settings/mqtt`, ab Gen2 `MQTT.SetConfig`). Attraccess selbst
nutzt diese Verbindung noch nicht.

- Die Wahl eines **Attraccess-MQTT-Servers** kopiert nur Host, Port und TLS-Einstellung eines in Attraccess
  eingerichteten MQTT-Servers, nie dessen Benutzernamen oder Passwort. Alle Felder bleiben bearbeitbar: Das Gerät
  braucht oft eine andere Adresse als Attraccess, zum Beispiel die LAN-IP des Hosts statt eines Docker-Hostnamens wie
  `mosquitto`. Bei `localhost`, `127.*`, `::1` und einteiligen Namen erinnert der Bereich daran, dass das Gerät die
  Adresse aus seinem eigenen Netzwerk erreichen muss. Wählen Sie für ein Gen1-Gerät einen Server mit TLS, erscheint
  eine Warnung: Geben Sie dann den unverschlüsselten MQTT-Port des Brokers ein.
- **Zugangsdaten:**
  - **Manuell:** Geben Sie Benutzername und Passwort ein, die das Gerät am Broker verwendet. Bleibt das Passwort leer,
    behält das Gerät sein aktuelles; nötig ist es, wenn MQTT auf dem Gerät aus war oder sich der Benutzername ändert.
    Den Benutzernamen eines Broker-Benutzers, den Attraccess für das Gerät angelegt hat, können Sie hier nicht
    verwenden.
  - **Broker-Benutzer automatisch anlegen:** Wird angeboten, wenn der gewählte Attraccess-MQTT-Server ein
    Broker-Plugin hat, das Benutzer anlegen kann (zum Beispiel das RabbitMQ-Plugin). Attraccess legt den Benutzer
    `shelly-<Geräte-ID>` an (die eigene ID des Shelly, zum Beispiel `shelly-shellypro1-a8032ab12345`), der nur die eigenen Topics des Geräts nutzen darf, und sendet sein Passwort an das Gerät.
    Erneutes Speichern ersetzt das Passwort. Der Wechsel zu manuellen Zugangsdaten oder einem anderen Server, das
    Abschalten von MQTT und das Löschen des Geräts entfernen den Benutzer. Schlägt das fehl, zeigt Attraccess den
    Benutzernamen an, damit Sie ihn am Broker von Hand entfernen können.
- Passwörter werden nie in Attraccess gespeichert oder erneut angezeigt. Von einem automatisch angelegten Benutzer
  behält Attraccess nur Benutzername und Server, um ihn später ersetzen oder entfernen zu können.
- **TLS** (ab Gen2): aus, an mit den eingebauten Zertifizierungsstellen des Geräts oder an ohne Zertifikatsprüfung.
  Eigene CA-Zertifikate werden nicht unterstützt. Gen1-Geräte unterstützen kein MQTT über TLS.
- Wenn Sie MQTT auf einem Gen1-Gerät einschalten, schaltet es dort Shelly Cloud ab.
- Das Gerät startet neu, um die Einstellungen zu übernehmen; seine Ausgänge schalten dabei kurz ab. Danach wartet der
  Bereich bis zu einer Minute, bis sich das Gerät verbindet. Klappt das nicht, prüfen Sie, ob das Gerät die
  Broker-Adresse erreicht, ob die Zugangsdaten stimmen und ob die TLS-Einstellung passt, und wählen Sie dann
  **Erneut prüfen**.
- Ein Gen4-Gerät im Zigbee-Modus wird stattdessen über Zigbee2MQTT erreicht. Der Bereich erklärt das, und seine
  MQTT-Einstellungen lassen sich nicht ändern.

## Neues Gerät über Bluetooth einrichten

Ein zurückgesetzter Shelly ist nicht in Ihrem Netzwerk, daher erreicht Attraccess ihn nicht per IP-Adresse.
**Über Bluetooth einrichten** verbindet sich aus Ihrem Browser mit dem Gerät, vergibt ein Admin-Passwort, trägt Ihr
WLAN ein, fügt das Gerät dem Register hinzu und hinterlegt sein Admin-Passwort, sodass das Gerät ohne weitere Abfrage
einsatzbereit ist.

**Voraussetzungen**

- Chrome oder Edge auf einem Desktop- oder Android-Gerät. Firefox und Safari unterstützen Web Bluetooth nicht.
- Attraccess wird über HTTPS oder auf `localhost` geöffnet. Browser erlauben Bluetooth nur auf sicheren Seiten.
- Ein Shelly der Generation Gen2, Gen3 oder Gen4 in Bluetooth-Reichweite. Gen1-Geräte lassen sich nicht über
  Bluetooth einrichten. Bei manchen Gen2-Firmwares muss zuerst **RPC über Bluetooth** in der Weboberfläche des Geräts
  aktiviert werden. Ohne diese Option verbinden Sie das Gerät über seinen eigenen Access Point mit dem WLAN und
  nutzen **Gerät hinzufügen** oder **Suchen**.
- Ein 2,4-GHz-WLAN. Shelly-Geräte können keinem 5-GHz-Netzwerk beitreten.

**Ablauf**

1. Öffnen Sie die Seite **Shelly-Geräte**, wählen Sie **Über Bluetooth einrichten** und dann **Gerät auswählen**.
   Wählen Sie den Shelly in der Liste des Browsers aus (sein Name beginnt mit `Shelly`). Attraccess zeigt Modell,
   Generation, Geräte-ID, MAC-Adresse und Firmware an. Meldet Attraccess, dass Bluetooth ausgeschaltet ist, schalten
   Sie Bluetooth an Ihrem Computer ein.
2. Wählen Sie Ihr WLAN aus der Liste, die das Gerät gefunden hat. Bei einem versteckten Netzwerk oder wenn die Suche
   fehlschlägt, wählen Sie **Anderes Netzwerk (Name eingeben)** und geben den Namen ein. Geben Sie das WLAN-Passwort ein; lassen Sie es
   bei einem offenen Netzwerk leer.
3. Geben Sie das Passwort unter **Neues Admin-Passwort** und **Admin-Passwort bestätigen** ein. Es ist erforderlich: Es wird vor dem WLAN auf dem Gerät gesetzt,
   damit das Gerät nie ungeschützt in Ihrem Netzwerk ist. Der Benutzername ist `admin`. Hat das Gerät bereits ein
   Admin-Passwort, geben Sie stattdessen dessen aktuelles Passwort unter **Aktuelles Admin-Passwort** ein.
4. Ändern Sie optional den Namen. Standard ist der Bluetooth-Name des Geräts.
5. Entscheiden Sie über **Bluetooth am Gerät nach der Einrichtung ausschalten**, standardmäßig aktiviert. Lassen Sie
   es aktiviert, außer Sie nutzen das Gerät als BLU- oder BTHome-Gateway. Solange Bluetooth an ist, kann jeder in der
   Nähe versuchen, sich zu verbinden.
6. Wählen Sie **Einrichtung starten**. Attraccess setzt das Admin-Passwort, konfiguriert das WLAN, wartet bis zu 60
   Sekunden auf eine IP-Adresse, fügt das Gerät dem Register hinzu, hinterlegt sein Admin-Passwort und schaltet danach
   auf Wunsch Bluetooth aus. Lassen Sie den Bereich geöffnet, bis alles abgeschlossen ist.

**Gut zu wissen**

- Das WLAN-Passwort geht aus Ihrem Browser direkt über Bluetooth an das Gerät. Es wird nicht an den
  Attraccess-Server gesendet, nicht gespeichert und nicht protokolliert.
- Das Admin-Passwort geht ebenfalls über Bluetooth an das Gerät. Sobald das Gerät hinzugefügt ist, sendet Ihr Browser
  es zusätzlich an den Attraccess-Server, der es am Gerät prüft und verschlüsselt speichert (siehe
  [Admin-Passwörter](#admin-passwörter)). Schlägt das fehl, wird die Einrichtung trotzdem abgeschlossen; hinterlegen
  Sie das Passwort später über **Admin-Passwort hinterlegen** im Menü des Geräts.
- Muss das Gerät neu starten, um die WLAN-Einstellungen zu übernehmen, startet es neu und wird noch nicht hinzugefügt.
  Fügen Sie es mit **Suchen** oder **Gerät hinzufügen** hinzu, sobald es online ist, und hinterlegen Sie dann sein
  Admin-Passwort. Bluetooth bleibt in diesem Fall an.
- Ist ein Gerät mit dieser IP-Adresse bereits im Register, wird nichts hinzugefügt, aber das neue Admin-Passwort wird
  für dieses Gerät hinterlegt. Bluetooth wird trotzdem ausgeschaltet, wenn Sie das gewünscht haben.
- Bricht die Bluetooth-Verbindung ab, wählen Sie **Von vorn beginnen**. Ein Gerät, das bereits Ihrem WLAN beigetreten ist, fügen Sie
  mit **Suchen** hinzu.
- Lehnt das Gerät das Ausschalten von Bluetooth ab, bleibt es eingerichtet und registriert. Schalten Sie Bluetooth in
  der Weboberfläche des Geräts aus. Bestätigt das Gerät das Ausschalten nicht, weist Attraccess darauf hin; prüfen Sie
  Bluetooth auch dann dort.

## Siehe auch

- [Shelly: Zustands-Flow-Knoten](plugins/shelly/flow-nodes.md)
- [Plugins installieren](plugins/installing-plugins.md)
- [Plugins entwickeln](plugins/developing-plugins.md)
