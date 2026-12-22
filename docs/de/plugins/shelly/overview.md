# Shelly

<!-- llms-description: Das Plugin Shelly verwaltet Shelly-Geräte im Netzwerk (Suche, Einrichtung, Passwörter, Firmware, MQTT) und stellt sie Flows bereit: Ausgänge, Lichter, Rollläden, Eingänge und Messwerte. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Shelly** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Das Plugin **Shelly** führt ein Register der Shelly-Geräte in Ihrem Netzwerk; Sie verwalten die Geräte direkt in Attraccess.
Das Hinzufügen oder Entfernen eines Eintrags im Register verändert die Geräte selbst nicht.

## Voraussetzungen

- Attraccess 2.1.0-beta.0 oder neuer und das Plugin `shelly`, installiert wie unter
  [Plugins installieren](plugins/installing-plugins.md) beschrieben. Es benötigt `PLUGIN_STORAGE` für seine eigenen
  Tabellen, `MANAGE_SECRETS`, um Admin-Passwörter der Geräte verschlüsselt zu speichern, und `ACCESS_MQTT_SERVERS` für
  die [MQTT](#mqtt)-Einstellungen (Broker-Benutzer anlegen und entfernen). Automatische Updates installieren nie eine
  Version, die mehr Berechtigungen verlangt als bestätigt: Eine Administratorin oder ein Administrator muss sie erst
  bestätigen.
- Das Upgrade einer 1.x-Installation (SQLite) übernimmt die Daten des Plugins nicht: Das Plugin startet auf
  PostgreSQL leer und muss neu eingerichtet werden (siehe
  [Umzug von SQLite auf PostgreSQL](installation/updating.md#umzug-von-sqlite-auf-postgresql)).
- Shelly-Geräte, die der Attraccess-Server über das Netzwerk per IP-Adresse erreicht. Ein neues Gerät, das noch nicht im
  Netzwerk ist, lässt sich über Bluetooth einrichten (siehe unten); es muss danach aber per IP-Adresse erreichbar sein.
- Nutzer benötigen die Berechtigung **Ressourcen verwalten** (`resources.update`), um Shelly-Geräte hinzuzufügen und zu verwalten.
- Läuft Attraccess in einem Container, ist dessen Netzwerk nicht Ihr LAN. Geben Sie beim Suchen das Subnetz Ihrer Geräte
  an.

## Wo es erscheint

Shelly hat keinen Eintrag in der Seitenleiste und keine eigene Seite. Shelly-Geräte stehen in der Liste aller Geräte (**Geräte** → **Alle Geräte**, Filter **Herkunft** = **Shelly**), werden mit **Gerät hinzufügen** → **Shelly** hinzugefügt und haben die übliche [Geräteseite](devices/overview.md#die-seite-eines-geräts). Die alte Adresse `/shelly` öffnet die Liste mit diesem Filter.

| Was Sie wollen                              | Wo                                                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Ein Gerät hinzufügen                        | **Gerät hinzufügen** → **Shelly**: gefundene Geräte, **Adresse eingeben** oder Bluetooth-Einrichtung          |
| Adresse, Modell, Auth-Status, erneut prüfen | Geräteseite, **Einstellungen** → Karte **Shelly-Verbindung**                                                  |
| Admin-Passwort                              | **Einstellungen** → Karte **Shelly-Admin-Passwort**                                                           |
| MQTT des Geräts                             | **Einstellungen** → Karte **Shelly-MQTT**                                                                     |
| Firmware eines Geräts                       | Tab **Firmware · Shelly**                                                                                     |
| Geräteinformationen                         | Tab **Diagnose · Shelly**                                                                                     |
| Firmware aller Geräte                       | **Einstellungen** → Bereich **Shelly** (eine Tabelle mit einer Schaltfläche, die den Tab **Firmware** öffnet) |
| Löschen                                     | **Löschen** in der Kopfzeile der Geräteseite                                                                  |

Die Karte **Shelly-Verbindung** zeigt bei einem Gerät mit Authentifizierung, ob Attraccess sein Admin-Passwort hat:
**Passwort hinterlegt**, **Passwort fehlt** oder **Passwort abgelehnt**.

Shelly-Geräte zeigen als [Bild](devices/overview.md#bilder-der-geräte) das Shelly-Logo. Attraccess liefert keine Produktfotos von Shelly-Geräten mit; Sie können für jedes Gerät ein eigenes hochladen. Das Logo gehört seinem Inhaber.

## Admin-Passwörter

Attraccess speichert das Admin-Passwort eines geschützten Geräts einmal und verwendet es für jeden Aufruf, der es
braucht: Geräteinformationen, Firmware-Prüfung und -Update sowie das Ändern des Passworts. Sie werden nicht erneut
danach gefragt.

- Das Passwort wird vor dem Speichern am Gerät geprüft. Ein falsches Passwort wird abgelehnt; ein nicht erreichbares
  Gerät lässt sich erst freischalten, wenn es wieder antwortet.
- Es wird verschlüsselt auf dem Server gespeichert (mit einem Schlüssel, der aus `AUTH_SESSION_SECRET` des Servers
  abgeleitet wird), und es wird nie angezeigt, zurückgegeben oder exportiert. Es gibt ein Passwort pro Gerät für alle,
  die Ressourcen verwalten dürfen. Der Benutzername ist immer `admin`.
- Ein geschütztes Gerät ohne hinterlegtes Passwort zeigt auf seinen Tabs **Firmware** und **Diagnose** und in
  **Shelly-MQTT** den Hinweis **Admin-Passwort nötig**. Hinterlegen Sie das Passwort unter **Einstellungen** →
  **Shelly-Admin-Passwort**: Das Formular **Prüfen und hinterlegen** prüft das Gerät erneut, prüft das Passwort und
  speichert es. Hat das Gerät keine Authentifizierung mehr (zum Beispiel nach einem Zurücksetzen), wird nichts
  gespeichert und das Gerät ist freigeschaltet.
- Lehnt das Gerät das hinterlegte Passwort ab (es wurde außerhalb von Attraccess geändert oder das Gerät
  zurückgesetzt), schlägt der Aufruf fehl, die Verbindungskarte zeigt **Passwort abgelehnt**, und dasselbe Formular erscheint wieder. Dasselbe passiert, wenn sich das Passwort nicht mehr
  entschlüsseln lässt, zum Beispiel nachdem sich `AUTH_SESSION_SECRET` geändert hat.
- Findet Attraccess ein Gerät ohne Authentifizierung (zum Beispiel nach einem Zurücksetzen), verwirft es das
  hinterlegte Passwort. Bekommt das Gerät wieder ein Passwort, zeigt es **Passwort fehlt**, bis Sie das neue hinterlegen.
- Das hinterlegte Passwort wird nur so gesendet, wie es die Generation des Geräts erwartet (Gen1 Basic, ab Gen2
  Digest). Findet eine Prüfung unter der Adresse ein Gerät einer anderen Generation, verwirft Attraccess das
  hinterlegte Passwort ebenfalls.
- Unter **Shellys in Ihrem Netzwerk** gefundene Geräte werden ohne Passwort hinzugefügt. Hinterlegen Sie es in den **Einstellungen** des Geräts.

## Was Sie tun können

- **Ein Gerät per IP-Adresse hinzufügen:** **Gerät hinzufügen** → **Shelly** → **Adresse eingeben**. Geben Sie die
  IP-Adresse des Geräts ein. Attraccess prüft `GET /shelly`, um Generation und Modell zu erkennen. Der Name ist optional.
  Bei einem Gerät mit Authentifizierung können Sie zusätzlich sein **Admin-Passwort** angeben: Attraccess prüft es am
  Gerät und speichert es. Ist das Passwort falsch (oder antwortet das Gerät nicht), wird nichts hinzugefügt, damit Sie es
  korrigieren können. Ohne Passwort wird das Gerät mit **Passwort fehlt** hinzugefügt. Ein Gerät, das noch nicht
  geantwortet hat, ist registriert, erscheint aber erst in der Geräteliste, sobald es antwortet.
- **Das Netzwerk durchsuchen:** **Gerät hinzufügen** → **Shelly** zeigt zuerst **Shellys in Ihrem Netzwerk**. Die Suche startet, sobald die Seite sich öffnet; sie lauscht auf Geräte,
  die sich per mDNS melden, und prüft danach jede Adresse eines Subnetzes. Lassen Sie das Subnetz leer, um die eigenen
  Netze des Servers zu durchsuchen. Erlaubt sind nur private Bereiche bis höchstens /22. Alles Gefundene wird
  übernommen, und jedes Gerät mit Hardware-ID hat **Öffnen**, das seine Geräteseite öffnet.
- **Über Bluetooth einrichten:** **Gerät hinzufügen** → **Shelly** → **Neues Shelly über Bluetooth einrichten** nimmt ein zurückgesetztes Gerät aus
  Ihrem Browser heraus in Ihr WLAN auf, siehe [Neues Gerät über Bluetooth einrichten](#neues-gerät-über-bluetooth-einrichten).
- **Geräteinformationen anzeigen:** der Tab **Diagnose**: Name, Generation, Zeitzone, Betriebszeit, Netzwerk und
  WLAN-Signal sowie der Ausgangszustand mit Leistung, Spannung und Stromstärke.
- **Admin-Passwort festlegen:** **Einstellungen** → **Shelly-Admin-Passwort**. Legen Sie das Admin-Passwort fest oder
  ändern Sie es; es schützt die lokale Weboberfläche und API des Geräts. Nur das neue Passwort wird abgefragt: Attraccess
  meldet sich mit dem hinterlegten an und speichert danach das neue.
- **Firmware verwalten:** der Tab **Firmware**: Prüfen Sie, ob im stabilen oder im Beta-Kanal Firmware-Aktualisierungen
  verfügbar sind, und installieren Sie sie. Das Gerät startet beim Update neu und ist kurz offline. **Einstellungen** →
  Bereich **Shelly** listet die Firmware aller Geräte und verlinkt auf diesen Tab.
- **MQTT konfigurieren:** **Einstellungen** → **Shelly-MQTT** richtet den eigenen MQTT-Client des Geräts auf einen Broker
  aus, siehe [MQTT](#mqtt).
- **Erneut prüfen:** Die Schaltfläche in **Einstellungen** → **Shelly-Verbindung** aktualisiert Generation, Modell und
  Authentifizierungsstatus.
- **Löschen:** **Löschen** in der Kopfzeile der Geräteseite entfernt das Gerät aus dem Register. Vor dem Löschen nennt
  Attraccess die Flows, die das Gerät verwenden. Hat Attraccess für das Gerät einen Broker-Benutzer angelegt, wird dieser
  beim Löschen ebenfalls entfernt; schlägt das fehl, wird das Gerät trotzdem gelöscht, und der Fehler steht nur im Log.
- Ein Shelly lässt sich in Attraccess nicht umbenennen; sein Name bleibt, wie er beim Hinzufügen war.

## Shelly-Geräte in Flows

Ein registrierter Shelly ist ein [Gerät](devices/overview.md). Sie finden ihn auf der Seite **Alle Geräte** (**Herkunft** = **Shelly**) und verwenden ihn in [Flows](flows/device-nodes.md), zum Beispiel um beim Start einer Nutzung die Absaugung einzuschalten, auf einen Taster zu reagieren oder die verbrauchte Energie abzurechnen.

Das Gerät hat für alles, was es meldet, einen Teil: Ausgänge, Eingänge, Zähler. Attraccess liest die Teile vom Gerät selbst. Sie sind ab 0 nummeriert, wie am Gerät.

| Teil                                                         | Zustände                                                                                                                           | Aktionen                                                                    | Ereignisse                                                                                                            |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Schalter**                                                 | **Zustand**; mit Messung auch Leistung, Spannung, Strom, Energiezähler und Temperatur, soweit das Gerät sie misst                  | **Einschalten**, **Ausschalten**, **Umschalten**                            |                                                                                                                       |
| **Licht** (auch RGB, RGBW, CCT)                              | **Zustand**, **Helligkeit**, Messwerte                                                                                             | **Einschalten**, **Ausschalten**, **Umschalten**, **Helligkeit einstellen** |                                                                                                                       |
| **Rollladen**                                                | **Zustand** (offen, geschlossen, öffnet, schließt, angehalten, kalibriert), **Position** (0 % geschlossen, 100 % offen), Messwerte | **Öffnen**, **Schließen**, **Anhalten**, **Auf Position fahren**            |                                                                                                                       |
| **Eingang**                                                  | **Zustand** (ein oder aus), wenn er als Schalter eingestellt ist                                                                   |                                                                             | **Kurz gedrückt**, **Doppelt gedrückt**, **Dreifach gedrückt**, **Lang gedrückt**, wenn er als Taster eingestellt ist |
| **Leistungsmesser**, **Energiemesser**, **Dreiphasenzähler** | Leistung, Spannung, Strom, **Energiezähler** in kWh; ein Dreiphasenzähler hat die Summe und die Phasen A, B und C                  |                                                                             |                                                                                                                       |
| **Temperatursensor**                                         | **Temperatur**                                                                                                                     |                                                                             |                                                                                                                       |

Gut zu wissen:

- **Position** und **Auf Position fahren** gibt es nur, wenn der Rollladen am Gerät kalibriert ist. Attraccess kalibriert ihn nicht.
- **Helligkeit einstellen** ändert nur die Helligkeit. Ein ausgeschaltetes Licht bleibt aus und nutzt sie beim Einschalten.
- Farbe und Farbtemperatur lassen sich aus einem Flow nicht einstellen.
- Wenn Sie den Modus eines Eingangs oder das Profil eines Geräts ändern (zum Beispiel zwei Ausgänge zu einem Rollladen), ändern sich auch seine Teile. Flow-Knoten mit einem Teil, den es nicht mehr gibt, zeigen einen Fehler.
- Eine Aktion gilt als erledigt, wenn das Gerät sie bestätigt hat. Sie wartet bis zu 20 Sekunden und wird **nie zweimal gesendet**: Ein zweimal gesendetes Umschalten hebt sich auf.
- Ein Wert, den das Gerät nicht meldet, ist **nicht verfügbar**. Er ist nie 0.

### Gen1-Geräte werden alle 5 Sekunden gefragt

Shelly ab Gen2 melden Änderungen sofort über eine Verbindung, die Attraccess aufbaut. Gen1-Geräte können das nicht. Attraccess fragt sie **alle 5 Sekunden**, solange ein Flow sie verwendet oder jemand sie ansieht. Deshalb:

- Änderungen kommen bis zu 5 Sekunden später an. Geht ein Ausgang dazwischen an und wieder aus, fällt das nicht auf.
- **Kurze Tastendrücke können verloren gehen.** Verwenden Sie einen Gen1-Taster für nichts, was nicht verloren gehen darf. Die meisten Gen1-Geräte kennen nur kurz und lang.
- Attraccess sendet das Admin-Passwort eines geschützten Gen1-Geräts bei jeder Abfrage per HTTP Basic. Das kann jeder im selben Netz mitlesen. Betreiben Sie solche Geräte in einem eigenen Netz.

### Das Gerät wird an seiner Hardware-ID erkannt

Flows merken sich einen Shelly über seine Hardware-ID (die MAC-Adresse), nicht über seine IP-Adresse.

- Ändert sich die IP-Adresse, funktionieren die Flows weiter, sobald Attraccess die neue Adresse kennt: die Suche unter **Shellys in Ihrem Netzwerk** findet das Gerät wieder und aktualisiert seinen Eintrag. Feste Adressen (DHCP-Reservierungen) ersparen Ihnen das.
- Antwortet unter der gespeicherten Adresse ein anderer Shelly, schaltet Attraccess ihn nicht. Das Gerät gilt als nicht erreichbar.
- Ein Ersatzgerät ist ein neues Gerät. Wählen Sie es in den Flow-Knoten aus.
- Ein Gerät, das noch nie geantwortet hat, steht nicht in der Geräteliste und lässt sich noch nicht in Flows verwenden. Attraccess fragt weiter nach.

## Nach dem Energiezähler abrechnen

Nehmen Sie den **Energiezähler** des Teils als [Stand eines abgerechneten Zählers](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen). Attraccess fragt das Gerät zu Beginn und am Ende der Sitzung nach dem Wert.

> [!WARNING]
> **Viele Shelly-Geräte können ihren Zählerstand verlieren.** Gen1-Relais, -Steckdosen und -Lichter fangen nach einem Neustart oder Stromausfall wieder bei 0 an. Jeder Zähler lässt sich am Gerät oder durch Zurücksetzen auf Werkseinstellungen löschen. Passiert das während einer Sitzung, bleibt die Abrechnung offen oder fällt zu niedrig aus (siehe [Eine Sitzung nach dem Zähler eines Geräts abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen)).
>
> - Schalten Sie während einer Sitzung nicht den Strom des Shelly selbst ab. Er soll die Maschine dahinter schalten.
> - Gen1-Energiezähler (EM, 3EM) behalten ihre Summen.
> - Setzen Sie einen Zähler, nach dem abgerechnet wird, nie zurück.

Manche Gen1-Geräte ohne Messung melden eine feste Leistung, die jemand in ihren Einstellungen eingetragen hat. Rechnen Sie nicht danach ab.

## Auf der Ressourcenseite

Personen mit **Ressourcen verwalten** sehen die Shelly-Geräte, die die Flows einer Ressource verwenden, in der Kachel [Geräte](devices/overview.md#geräte-auf-der-ressourcenseite) ihrer Detailseite. Unter **Handlungsbedarf** steht ein Gerät, das nicht erreichbar ist, dessen Admin-Passwort fehlt oder abgelehnt wurde oder das nicht mehr existiert.

## MQTT

Die Karte **Shelly-MQTT** unter **Einstellungen** eines Geräts zeigt dessen eigene MQTT-Einstellungen (an oder aus, Broker-Host und -Port, TLS,
Benutzername, Client-ID, Topic-Präfix) und ob das Gerät mit dem Broker **Verbunden** ist. Sie können sie ändern und
speichern: Attraccess sendet sie an das Gerät (Gen1 `/settings/mqtt`, ab Gen2 `MQTT.SetConfig`). Attraccess selbst
nutzt diese Verbindung noch nicht.

- Die Wahl eines **Attraccess-MQTT-Servers** kopiert nur Host, Port und TLS-Einstellung eines in Attraccess
  eingerichteten MQTT-Servers, nie dessen Benutzernamen oder Passwort. Alle Felder bleiben bearbeitbar: Das Gerät
  braucht oft eine andere Adresse als Attraccess, zum Beispiel die LAN-IP des Hosts statt eines Docker-Hostnamens wie
  `mosquitto`. Bei `localhost`, `127.*`, `::1` und einteiligen Namen erinnert die Karte daran, dass das Gerät die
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
  Karte bis zu einer Minute, bis sich das Gerät verbindet. Klappt das nicht, prüfen Sie, ob das Gerät die
  Broker-Adresse erreicht, ob die Zugangsdaten stimmen und ob die TLS-Einstellung passt, und wählen Sie dann
  **Erneut prüfen**.
- Ein Gen4-Gerät im Zigbee-Modus wird stattdessen über Zigbee2MQTT erreicht. Die Karte erklärt das, und seine
  MQTT-Einstellungen lassen sich nicht ändern.

## Neues Gerät über Bluetooth einrichten

Ein zurückgesetzter Shelly ist nicht in Ihrem Netzwerk, daher erreicht Attraccess ihn nicht per IP-Adresse.
**Neues Shelly über Bluetooth einrichten** verbindet sich aus Ihrem Browser mit dem Gerät, vergibt ein Admin-Passwort, trägt Ihr
WLAN ein, fügt das Gerät dem Register hinzu und hinterlegt sein Admin-Passwort, sodass das Gerät ohne weitere Abfrage
einsatzbereit ist.

**Voraussetzungen**

- Chrome oder Edge auf einem Desktop- oder Android-Gerät. Firefox und Safari unterstützen Web Bluetooth nicht.
- Attraccess wird über HTTPS oder auf `localhost` geöffnet. Browser erlauben Bluetooth nur auf sicheren Seiten.
- Ein Shelly der Generation Gen2, Gen3 oder Gen4 in Bluetooth-Reichweite. Gen1-Geräte lassen sich nicht über
  Bluetooth einrichten. Bei manchen Gen2-Firmwares muss zuerst **RPC über Bluetooth** in der Weboberfläche des Geräts
  aktiviert werden. Ohne diese Option verbinden Sie das Gerät über seinen eigenen Access Point mit dem WLAN und
  nutzen **Adresse eingeben** oder die Suche unter **Shellys in Ihrem Netzwerk**.
- Ein 2,4-GHz-WLAN. Shelly-Geräte können keinem 5-GHz-Netzwerk beitreten.

**Ablauf**

1. Wählen Sie **Gerät hinzufügen** → **Shelly** → **Neues Shelly über Bluetooth einrichten** und dann **Gerät auswählen**.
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
   auf Wunsch Bluetooth aus. Lassen Sie die Seite geöffnet, bis alles abgeschlossen ist.

**Gut zu wissen**

- Das WLAN-Passwort geht aus Ihrem Browser direkt über Bluetooth an das Gerät. Es wird nicht an den
  Attraccess-Server gesendet, nicht gespeichert und nicht protokolliert.
- Das Admin-Passwort geht ebenfalls über Bluetooth an das Gerät. Sobald das Gerät hinzugefügt ist, sendet Ihr Browser
  es zusätzlich an den Attraccess-Server, der es am Gerät prüft und verschlüsselt speichert (siehe
  [Admin-Passwörter](#admin-passwörter)). Schlägt das fehl, wird die Einrichtung trotzdem abgeschlossen; hinterlegen
  Sie das Passwort später in den **Einstellungen** des Geräts unter **Shelly-Admin-Passwort**.
- Muss das Gerät neu starten, um die WLAN-Einstellungen zu übernehmen, startet es neu und wird noch nicht hinzugefügt.
  Fügen Sie es über die Suche unter **Shellys in Ihrem Netzwerk** oder mit **Adresse eingeben** hinzu, sobald es online ist, und hinterlegen Sie dann sein
  Admin-Passwort. Bluetooth bleibt in diesem Fall an.
- Ist ein Gerät mit dieser IP-Adresse bereits im Register, wird nichts hinzugefügt, aber das neue Admin-Passwort wird
  für dieses Gerät hinterlegt. Bluetooth wird trotzdem ausgeschaltet, wenn Sie das gewünscht haben.
- Bricht die Bluetooth-Verbindung ab, wählen Sie **Von vorn beginnen**. Ein Gerät, das bereits Ihrem WLAN beigetreten ist, fügen Sie
  über die Suche unter **Shellys in Ihrem Netzwerk** hinzu.
- Lehnt das Gerät das Ausschalten von Bluetooth ab, bleibt es eingerichtet und registriert. Schalten Sie Bluetooth in
  der Weboberfläche des Geräts aus. Bestätigt das Gerät das Ausschalten nicht, weist Attraccess darauf hin; prüfen Sie
  Bluetooth auch dann dort.

## Siehe auch

- [Plugins installieren](plugins/installing-plugins.md)
- [Plugins entwickeln](plugins/developing-plugins.md)
