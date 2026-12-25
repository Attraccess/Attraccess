# Zigbee2MQTT

<!-- llms-description: Zigbee2MQTT mit Attraccess verbinden: Zigbee-Geräte koppeln, umbenennen, schalten und entfernen, in Flows nutzen, ihre Firmware aktualisieren und einen Gen4-Shelly auf Zigbee umstellen. -->

Mit dem Plugin **Zigbee2MQTT** sind die Zigbee-Geräte einer [Zigbee2MQTT](https://www.zigbee2mqtt.io)-Installation Geräte in Attraccess. Sie koppeln, benennen, testen und entfernen sie hier, ohne Topics zu schreiben oder Zigbee2MQTT zu öffnen.

```mermaid
flowchart LR
  accTitle: Attraccess erreicht Zigbee-Geräte über einen MQTT-Server und Zigbee2MQTT
  attraccess[Attraccess] <--> broker[MQTT-Server]
  broker <--> z2m[Zigbee2MQTT]
  z2m <-->|Zigbee| device[Steckdosen, Sensoren,<br/>Taster, Schlösser]
```

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Zigbee2MQTT** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md). Sie brauchen die Berechtigung **Ressourcen bearbeiten** (`resources.update`). Das Plugin braucht keine kostenpflichtige Lizenz.

## Was Sie brauchen

- Zigbee2MQTT 2.0 oder neuer mit einem Zigbee-Adapter.
- Einen [MQTT-Server](mqtt/server-setup.md), den Zigbee2MQTT und Attraccess beide nutzen.

Das Plugin installiert Zigbee2MQTT nicht und ändert seine Einstellungen nicht. Die Stacks für [balena](installation/balena-setup.md) und [Coolify](installation/overview.md#coolify) bringen Zigbee2MQTT und den MQTT-Server RabbitMQ mit: Legen Sie zuerst RabbitMQ als MQTT-Server in Attraccess an. Bei Coolify müssen Sie dem Dienst `zigbee2mqtt` außerdem Ihren Zigbee-Adapter geben, wie es die Kommentare am Anfang der Compose-Datei beschreiben.

In beiden Stacks tragen Sie in Zigbee2MQTT als MQTT-Server `mqtt://rabbitmq:1883` ein; in Attraccess sind es der Host `rabbitmq` und der Port `1883`. Beide melden sich mit dem RabbitMQ-Zugang an. Bei balena sind das der Benutzer `attraccess` und das [Passwort des Geräts](installation/balena-setup.md#passwörter-anzeigen). Bei Coolify sind es die Werte von `SERVICE_USER_RABBITMQ` und `SERVICE_PASSWORD_RABBITMQ`, zu finden unter **Environment Variables** der Ressource.

## Verbinden

1. Öffnen Sie **Geräte** → **Alle Geräte** → **Gerät hinzufügen** → **Zigbee-Gerät**.
2. Attraccess durchsucht Ihre MQTT-Server. Klicken Sie bei der gefundenen Installation auf **Verbinden**.
3. Nicht dabei? Klicken Sie auf **Manuell eingeben** und wählen Sie den **MQTT-Server** und geben Sie das **Basis-Topic** ein: das `base_topic` aus der Konfiguration von Zigbee2MQTT.

Jedes Gerät, das Zigbee2MQTT schon kennt, erscheint von selbst, und jede Gruppe erscheint ebenfalls als Gerät.

Die Verbindungen stehen unter **Einstellungen** → **Zigbee2MQTT**, mit Zustand, Version und Anzahl der Geräte. Dort bearbeiten Sie sie, verbinden eine weitere Installation oder trennen eine. **Trennen** entfernt die Geräte aus Attraccess und nennt die Flows, die sie nutzen. Das Zigbee-Netzwerk bleibt, wie es ist.

> [!NOTE]
> RabbitMQ gibt gespeicherte Nachrichten nicht an eine Suche heraus. Wird nichts gefunden, starten Sie Zigbee2MQTT neu, während die Suche läuft, oder geben Sie die Installation manuell ein.

## Ein Gerät koppeln

1. Versetzen Sie das Gerät in den Kopplungsmodus, meist durch Gedrückthalten seiner Taste.
2. Öffnen Sie **Gerät hinzufügen** → **Zigbee-Gerät** und klicken Sie auf **Kopplung starten**. Das Zigbee-Netzwerk ist gut vier Minuten für neue Geräte offen; die Seite zeigt die restliche Zeit.
3. Hat Zigbee2MQTT das Gerät gelesen, prüfen Sie den vorgeschlagenen Namen und klicken Sie auf **Speichern und öffnen** oder **Weiteres koppeln**. Treten mehrere Geräte bei, hat jedes seine eigene Karte; solange weitere noch auf einen Namen warten, bleiben Sie mit **Speichern** auf der Seite.

**Kopplung beenden** schließt das Netzwerk sofort.

## Die Geräte nutzen

Die Geräteseite zeigt Werte, **Aktionen testen** und Ereignisse wie bei jedem [Gerät](devices/overview.md). In einem Flow nutzen Sie die [Geräte-Knoten](flows/device-nodes.md): zum Beispiel eine Steckdose einschalten, wenn eine Sitzung beginnt, oder etwas starten, wenn ein Taster gedrückt wird.

- Attraccess bietet an, was laut Zigbee2MQTT das Gerät kann. **Eigene Nachricht senden** schickt eigenes JSON an das Gerät, für alles Weitere.
- Schlösser und Antriebe fragen vor einem Test nach.
- Ein Wert, der ein Passwort oder die Zugangsdaten eines Netzwerks ist, wird nie angezeigt.
- Ein Batteriegerät meldet sich oft nur selten. Es ist dann **Im Ruhezustand**. Dass ein einzelnes Gerät **Nicht erreichbar** ist, kann Attraccess nur sagen, wenn in Zigbee2MQTT die **Availability** eingeschaltet ist.

**Umbenennen** und **Löschen** funktionieren wie bei anderen Geräten. Der neue Name wird in Zigbee2MQTT gespeichert. **Löschen nimmt das Gerät aus dem Zigbee-Netzwerk**; um es wieder zu nutzen, koppeln Sie es neu.

Unter **Einstellungen** → **Zigbee** finden Sie Modell, Adresse, Stromversorgung und Signal. **Neu einrichten** lässt Zigbee2MQTT das Gerät erneut lesen. **Entfernen erzwingen** ist für defekte oder verschwundene Geräte.

Gruppen legen Sie in Zigbee2MQTT an und ändern sie dort.

### Abrechnen

Ein Energiezähler eines Zigbee-Geräts kann der [Messwert eines abgerechneten Zählers](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen) sein. Zigbee2MQTT meldet Energie in kWh.

> [!WARNING]
> Zigbee2MQTT sendet zusammen mit einem frischen Wert auch die zuletzt bekannten. Ein Gerät, das die Frage nach seinem Zählerstand nicht beantwortet, meldet unter Umständen einen älteren Stand, mit dem die Sitzung dann abgerechnet wird. Prüfen Sie mit einer Testsitzung, dass Ihr Gerät wie erwartet zählt.

## Firmware

Geräte, die Zigbee2MQTT aktualisieren kann, haben den Reiter **Firmware**. Klicken Sie auf **Nach Updates suchen**, dann auf **Update installieren**. Die Seite zeigt den Fortschritt. Attraccess installiert nie etwas von selbst.

> [!WARNING]
> Ein Gerät kann sich während eines Updates ausschalten. Aktualisieren Sie nicht, während die Maschine benutzt wird.

## Bilder

Attraccess lädt das Bild eines Modells von `zigbee2mqtt.io`. Diese Seite sieht dann die IP-Adresse Ihres Servers und die Modelle Ihrer Geräte; über Ihre Benutzer oder Ihr Attraccess wird nichts gesendet. Schalten Sie unter **Einstellungen** → **Zigbee2MQTT** die Option **Bilder von zigbee2mqtt.io laden** aus, um nur das Zigbee2MQTT-Logo zu verwenden. Ein [eigenes Bild](devices/overview.md#bilder-der-geräte) können Sie immer hochladen.

## Einen Gen4-Shelly auf Zigbee umstellen

Ein Gen4-Shelly des [Shelly-Plugins](plugins/shelly/overview.md) kann über Zigbee statt über WLAN arbeiten. Öffnen Sie den Shelly → **Einstellungen** → **Zigbee** → **Auf Zigbee umstellen**.

Bevor Sie beginnen: Der Shelly startet neu und seine Ausgänge können schalten, Matter funktioniert auf ihm nicht mehr, und die Umstellung kann Einstellungen des Shelly zurücksetzen. Stellen Sie sicher, dass nichts an ihm läuft.

Attraccess öffnet die Kopplung, schaltet Zigbee ein, wartet, bis der Shelly beigetreten ist und Zigbee2MQTT ihn gelesen hat, und verbindet beide Einträge. Während des Wartens sehen Sie, wie lange die Kopplung noch offen ist, und können **Abbrechen** wählen. Kann Attraccess nicht sicher sagen, welches neue Gerät der Shelly ist, fragt es Sie.

Bleibt die Umstellung auf halbem Weg stehen, klicken Sie auf **Fortfahren** oder auf **Zurück zu WLAN**. Letzteres startet den Shelly neu und fragt deshalb vorher nach. Ein Gerät, das beigetreten ist und nicht als der Shelly erkannt wurde, bleibt in Zigbee2MQTT; löschen Sie es dort, wenn es der Shelly ist. Danach zeigt die Liste nur das Zigbee-Gerät. Die Seiten beider verlinken aufeinander; die Shelly-Seite hat weiterhin Firmware, Admin-Passwort und Verbindung.

**Ihre Flows werden auf das Zigbee-Gerät umgestellt**, wo es dasselbe kann. Ein Flow wird ganz oder gar nicht geändert. Er bleibt, wie er ist, wenn dem Zigbee-Gerät ein Wert, ein Ereignis oder eine Aktion fehlt (etwa die Temperatur des Shelly) oder es in einer anderen Einheit misst, wenn ihn jemand bearbeitet, wenn er auf eine Reparatur wartet oder die Ressource benutzt wird. Solche Flows stehen mit dem Grund auf den Seiten beider Geräte; beheben Sie ihn und klicken Sie auf **Erneut versuchen**. Auch Flows, die den Energiezähler lesen, werden umgestellt; das Zigbee-Gerät zählt selbst, sein Zählerstand kann also von dem abweichen, den der Shelly angezeigt hat.

> [!WARNING]
> Manche Shellys antworten im Zigbee-Modus möglicherweise nicht mehr über WLAN. Flows, die nicht umgestellt werden konnten, funktionieren dann erst, wenn sie umgestellt sind. Prüfen Sie die Liste nach der Umstellung.

**Zurück zu WLAN** finden Sie an derselben Stelle: Die Flows werden zurückgestellt, Zigbee wird ausgeschaltet und das Gerät aus dem Zigbee-Netzwerk entfernt. Wird das Zigbee-Gerät gelöscht, das Plugin entfernt oder die Installation getrennt, erscheint der Shelly von selbst wieder in der Liste. Seine **Zigbee**-Einstellungen sagen, was passiert ist, und **Zurück zu WLAN** schaltet Zigbee aus und entfernt die Verknüpfung. Flows, die das Zigbee-Gerät nutzen, können dann nicht zurückgestellt werden: Sie sind aufgeführt, ändern Sie sie von Hand. Antwortet der Shelly nicht über WLAN, können Sie nur die Verknüpfung entfernen.
