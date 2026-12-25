# Shelly

<!-- llms-description: Shelly-Steckdosen, Schalter, Lichter, Rollläden und Zähler über Netzwerk oder Bluetooth hinzufügen, in Flows verwenden, danach abrechnen und Passwörter, Firmware und MQTT pflegen. -->

Mit dem Plugin **Shelly** spricht Attraccess direkt mit den Shelly-Geräten in Ihrem Netzwerk: eine Maschine mit einer Sitzung einschalten, die verbrauchte Energie abrechnen, auf einen Taster reagieren. Eine Cloud oder einen MQTT-Server brauchen Sie dafür nicht.

```mermaid
flowchart LR
  accTitle: Attraccess schaltet eine Maschine über einen Shelly und liest dessen Energiezähler
  attraccess[Attraccess] -->|"einschalten,<br/>ausschalten"| shelly[Shelly-Steckdose]
  shelly -->|"Zustand, Leistung,<br/>Energiezähler"| attraccess
  shelly --> machine[Maschine]
```

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Shelly** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md). Sie brauchen die Berechtigung **Ressourcen bearbeiten** (`resources.update`).

## Einen Shelly hinzufügen

```mermaid
flowchart LR
  accTitle: Welcher Weg zum Hinzufügen eines Shelly passt
  wifi{{Ist er schon<br/>in Ihrem WLAN?}} -->|ja| found{{Steht er in der Liste?}}
  wifi -->|"nein, er ist neu"| ble[Über Bluetooth<br/>einrichten]
  found -->|ja| done[Auf Öffnen klicken]
  found -->|nein| ip[Adresse eingeben]
```

![Die Seite zum Hinzufügen eines Shelly mit zwei gefundenen Geräten und den Schaltflächen „Adresse eingeben“ und „Neues Shelly über Bluetooth einrichten“](../../../_media/app/de/devices-shelly-add.webp)

1. Öffnen Sie **Geräte** → **Alle Geräte** → **Gerät hinzufügen** → **Shelly**. Die Suche startet sofort und fügt **jeden** gefundenen Shelly hinzu.
2. Klicken Sie bei Ihrem Gerät auf **Öffnen**. Probieren Sie auf seiner Seite unter **Aktionen testen** das **Einschalten** aus.
3. Hat das Gerät ein Admin-Passwort, tragen Sie es unter **Einstellungen** → **Shelly-Admin-Passwort** ein.

**Nichts gefunden?** Läuft Attraccess in einem Container (Docker), sieht es Ihr Netzwerk nicht. Tragen Sie das **Subnetz** Ihrer Shellys ein, zum Beispiel `192.168.1.0/24`, und klicken Sie auf **Suche starten**. Erlaubt sind nur private Netze bis höchstens `/22`.

**Adresse eingeben** fügt einen Shelly hinzu, dessen IP-Adresse Sie kennen. Ist er geschützt, tragen Sie dort auch sein Passwort ein; mit einem falschen Passwort wird er nicht hinzugefügt. Ein Gerät, das noch nie geantwortet hat, erscheint erst in der Liste, sobald es antwortet.

Der Name, den Sie beim Hinzufügen vergeben, bleibt: Später lässt sich ein Shelly in Attraccess nicht umbenennen.

Shelly-Geräte zeigen als [Bild](devices/overview.md#bilder-der-geräte) das Shelly-Logo. Produktfotos von Shelly-Geräten liefert Attraccess nicht mit; Sie können für jedes Gerät ein eigenes hochladen. Das Logo gehört seinem Inhaber.

## Neues Gerät über Bluetooth einrichten

So nehmen Sie einen fabrikneuen Shelly aus Ihrem Browser heraus in Ihr WLAN auf.

Sie brauchen:

- Chrome oder Edge auf einem Computer oder Android-Telefon, und Attraccess über **HTTPS** geöffnet
- einen Shelly Gen2, Gen3 oder Gen4 in der Nähe; Gen1 funktioniert nicht
- ein WLAN mit **2,4 GHz**

1. Wählen Sie **Gerät hinzufügen** → **Shelly** → **Neues Shelly über Bluetooth einrichten**, klicken Sie auf **Gerät auswählen** und wählen Sie den Shelly in der Liste des Browsers.
2. Wählen Sie Ihr WLAN und geben Sie sein Passwort ein. Bei einem versteckten WLAN wählen Sie **Anderes Netzwerk (Name eingeben)**.
3. Geben Sie zweimal ein **Neues Admin-Passwort** ein. Es schützt den Shelly vor anderen in Ihrem Netzwerk. Der Benutzername ist immer `admin`.
4. Ändern Sie bei Bedarf den Namen.
5. Lassen Sie **Bluetooth am Gerät nach der Einrichtung ausschalten** angekreuzt, außer der Shelly leitet Signale von BLU- oder BTHome-Geräten weiter.
6. Klicken Sie auf **Einrichtung starten** und lassen Sie die Seite offen, bis alles fertig ist. Der Shelly ist danach hinzugefügt.

Das WLAN-Passwort geht aus Ihrem Browser direkt an den Shelly. Attraccess bekommt es nie zu sehen.

| Problem                                           | Hilfe                                                                                                                                                                         |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Der Shelly bietet seine Einstellungen nicht an    | Schalten Sie bei manchen Gen2-Geräten zuerst **RPC über Bluetooth** in der Weboberfläche des Shelly ein, oder verbinden Sie ihn über seinen eigenen Access Point mit dem WLAN |
| Die Bluetooth-Verbindung bricht ab                | Klicken Sie auf **Von vorn beginnen**. Ist der Shelly schon im WLAN, finden Sie ihn mit der Suche                                                                             |
| Der Shelly startet neu und wird nicht hinzugefügt | Warten Sie, bis er online ist, finden Sie ihn mit der Suche und hinterlegen Sie sein Admin-Passwort                                                                           |
| Bluetooth ließ sich nicht ausschalten             | Schalten Sie es in der Weboberfläche des Shelly aus                                                                                                                           |

## Shelly-Geräte in Flows

Verwenden Sie einen Shelly wie jedes [Gerät](devices/overview.md) mit den [Geräteknoten](flows/device-nodes.md). Er hat für alles, was er kann, einen Teil, ab 0 nummeriert wie am Shelly:

| Teil                                                         | Das lesen Sie                                                                     | Das können Sie tun                                                         | Das meldet er                                                              |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Schalter**                                                 | Ein oder aus; wenn er misst: Leistung, Spannung, Strom, Energiezähler, Temperatur | Einschalten, ausschalten, umschalten                                       |                                                                            |
| **Licht** (auch RGB, RGBW, CCT)                              | Ein oder aus, Helligkeit, Messwerte                                               | Einschalten, ausschalten, umschalten, Helligkeit einstellen (keine Farben) |                                                                            |
| **Rollladen**                                                | Offen, geschlossen, in Bewegung; Position, wenn er am Shelly kalibriert ist       | Öffnen, schließen, anhalten, auf Position fahren                           |                                                                            |
| **Eingang**                                                  | Ein oder aus, wenn er als Schalter eingestellt ist                                |                                                                            | Kurz, doppelt, dreifach, lang gedrückt, wenn er als Taster eingestellt ist |
| **Leistungsmesser**, **Energiemesser**, **Dreiphasenzähler** | Leistung, Spannung, Strom, Energiezähler in kWh                                   |                                                                            |                                                                            |
| **Temperatursensor**                                         | Temperatur                                                                        |                                                                            |                                                                            |

- Eine Aktion gilt als erledigt, wenn der Shelly sie innerhalb von 20 Sekunden bestätigt. Sie wird nie zweimal gesendet.
- **Helligkeit einstellen** schaltet ein Licht nicht ein.
- Ändern Sie am Shelly selbst den Modus eines Eingangs oder des Geräts, ändern sich auch seine Teile. Prüfen Sie die Flows, die sie verwenden.

### Ältere Geräte (Gen1)

Neuere Shellys melden Änderungen sofort. Gen1-Geräte können das nicht: Attraccess fragt sie **alle 5 Sekunden**.

- Änderungen kommen bis zu 5 Sekunden später an, und **kurze Tastendrücke können verloren gehen**. Verwenden Sie einen Gen1-Taster für nichts Wichtiges.
- Das Admin-Passwort eines Gen1-Geräts wird unverschlüsselt übertragen. Betreiben Sie solche Geräte in einem eigenen Netz.

### Wenn sich die Adresse oder das Gerät ändert

- **Neue IP-Adresse:** Öffnen Sie einmal **Gerät hinzufügen** → **Shelly**. Die Suche findet das Gerät wieder, und die Flows funktionieren weiter. Eine feste Adresse in Ihrem Router erspart Ihnen das.
- **Ausgetauschter Shelly:** Er ist ein neues Gerät. Wählen Sie ihn in den Flow-Knoten aus.

## Nach dem Energiezähler abrechnen

Nehmen Sie den **Energiezähler** als [Stand eines abgerechneten Zählers](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen). Attraccess fragt ihn zu Beginn und am Ende der Sitzung ab.

> [!WARNING]
> **Manche Shellys verlieren ihren Zählerstand.** Gen1-Relais, -Steckdosen und -Lichter fangen nach einem Stromausfall oder Neustart bei 0 an. Eine Sitzung dazwischen wird zu niedrig abgerechnet oder bleibt offen. Gen1-Energiezähler (EM, 3EM) behalten ihre Summen.
>
> - Der Shelly soll die Maschine schalten; schalten Sie nicht den Strom des Shelly selbst ab.
> - Setzen Sie einen Zähler, nach dem Sie abrechnen, nie zurück.
> - Manche Gen1-Geräte ohne Messung melden eine feste Leistung, die jemand eingetragen hat. Rechnen Sie nicht danach ab.

## Geräte pflegen

Alles steht auf der Seite des Shelly (**Geräte** → **Alle Geräte**):

| Was Sie wollen                          | Wo                                                               |
| --------------------------------------- | ---------------------------------------------------------------- |
| Adresse, Modell, erneut prüfen          | **Einstellungen** → **Shelly-Verbindung**                        |
| Admin-Passwort                          | **Einstellungen** → **Shelly-Admin-Passwort**                    |
| MQTT-Einstellungen des Shelly           | **Einstellungen** → **Shelly-MQTT**                              |
| Firmware installieren, stabil oder Beta | Tab **Firmware**. Der Shelly startet neu und ist kurz offline    |
| Betriebszeit, WLAN-Signal, Ausgänge     | Tab **Diagnose**                                                 |
| Firmware aller Shellys auf einmal       | **Einstellungen** in der Seitenleiste → Bereich **Shelly**       |
| Löschen                                 | ⋮ in der Kopfzeile der Seite. Am Shelly selbst ändert das nichts |

### Admin-Passwörter

Ein Passwort schützt die Weboberfläche des Shelly. Attraccess speichert es verschlüsselt, zeigt es nie wieder an und verwendet es für alles, was es mit dem Gerät tut. Die Karte **Shelly-Verbindung** sagt, wie es steht:

| Anzeige                 | Was zu tun ist                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| **Passwort hinterlegt** | Nichts                                                                                           |
| **Passwort fehlt**      | Tragen Sie es unter **Shelly-Admin-Passwort** ein und klicken Sie auf **Prüfen und hinterlegen** |
| **Passwort abgelehnt**  | Es wurde am Shelly geändert. Tragen Sie das neue ein.                                            |

Nach dem Zurücksetzen auf Werkseinstellungen hat der Shelly kein Passwort mehr, und Attraccess vergisst das alte.

### MQTT

Attraccess braucht kein MQTT, um einen Shelly zu nutzen. **Shelly-MQTT** ist für andere Software: Es verbindet den Shelly mit Ihrem MQTT-Server.

1. Schalten Sie MQTT ein und wählen Sie einen **Attraccess-MQTT-Server**. Das kopiert Host, Port und TLS, nicht die Zugangsdaten.
2. Prüfen Sie den Host: Der Shelly braucht eine Adresse, die er selbst erreicht, zum Beispiel `192.168.1.20`. `localhost` oder `mosquitto` funktioniert nicht.
3. Tragen Sie Benutzername und Passwort ein, oder wählen Sie **Broker-Benutzer automatisch anlegen**. Das geht mit einem RabbitMQ-Server und dem [RabbitMQ-Plugin](plugins/rabbitmq/overview.md); der Benutzer darf nur die Topics dieses Shelly nutzen.
4. Speichern Sie. Der Shelly startet neu, und **seine Ausgänge schalten kurz ab**.

- Schalten Sie MQTT auf einem Gen1-Gerät ein, schaltet es dort Shelly Cloud ab. Gen1-Geräte haben kein MQTT über TLS.
- Ein automatisch angelegter Benutzer wird entfernt, wenn Sie das Gerät löschen, MQTT ausschalten oder andere Zugangsdaten wählen. Schlägt das fehl, zeigt Attraccess seinen Namen, damit Sie ihn von Hand entfernen können; beim Löschen des Geräts steht das nur im Log des Servers.
- Ein Gen4-Gerät im Zigbee-Modus erreichen Sie stattdessen über [Zigbee2MQTT](plugins/zigbee2mqtt/overview.md).

### Zigbee

Ein Gen4-Shelly mit Zigbee-Funkmodul kann stattdessen über Zigbee arbeiten: **Einstellungen** → **Zigbee** → **Auf Zigbee umstellen**. Siehe [Einen Gen4-Shelly auf Zigbee umstellen](plugins/zigbee2mqtt/overview.md#einen-gen4-shelly-auf-zigbee-umstellen).
