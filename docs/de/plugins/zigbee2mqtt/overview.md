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
> Nur verfügbar, wenn das Plugin **Zigbee2MQTT** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md). Sie brauchen die Berechtigung **Ressourcen bearbeiten** (`resources.update`). Der Abschnitt in den Einstellungen braucht zusätzlich **Systemeinstellungen verwalten** (`system.settings.manage`). Das Plugin braucht keine kostenpflichtige Lizenz.

## Was Sie brauchen

- Zigbee2MQTT 2.0 oder neuer mit einem Zigbee-Adapter.
- Einen [MQTT-Server](mqtt/server-setup.md), den Zigbee2MQTT und Attraccess beide nutzen.

Das Plugin installiert Zigbee2MQTT nicht und ändert seine Einstellungen nicht. Die Stacks für [balena](installation/balena-setup.md) und [Coolify](installation/overview.md#coolify) bringen Zigbee2MQTT und den MQTT-Server RabbitMQ mit: Legen Sie zuerst RabbitMQ als MQTT-Server in Attraccess an. Bei Coolify müssen Sie dem Dienst `zigbee2mqtt` außerdem Ihren Zigbee-Adapter geben, wie es die Kommentare am Anfang der Compose-Datei beschreiben.

In beiden Stacks tragen Sie in Zigbee2MQTT als MQTT-Server `mqtt://rabbitmq:1883` ein; in Attraccess sind es der Host `rabbitmq` und der Port `1883`. Beide melden sich mit dem RabbitMQ-Zugang an. Bei balena sind das der Benutzer `attraccess` und das [Passwort des Geräts](installation/balena-setup.md#passwörter-anzeigen). Bei Coolify sind es die Werte von `SERVICE_USER_RABBITMQ` und `SERVICE_PASSWORD_RABBITMQ`, zu finden unter **Environment Variables** der Ressource.

## Verbinden

1. Öffnen Sie **Geräte** → **Alle Geräte** → **Gerät hinzufügen** → **Zigbee-Gerät**.
2. Attraccess durchsucht Ihre MQTT-Server. Klicken Sie beim gefundenen Zigbee2MQTT auf **Verbinden**.
3. Nicht dabei? Klicken Sie auf **Manuell eingeben** und wählen Sie den **MQTT-Server** und geben Sie das **Basis-Topic** ein: das `base_topic` aus der Konfiguration von Zigbee2MQTT.

Jedes Gerät, das Zigbee2MQTT schon kennt, erscheint von selbst, und jede Gruppe erscheint ebenfalls als Gerät.

Die Verbindungen stehen unter **Einstellungen** → **Zigbee2MQTT**, mit Zustand, Version und Anzahl der Geräte. Dort bearbeiten Sie eine Verbindung, fügen eine weitere hinzu oder trennen eine. **Trennen** entfernt die Geräte aus Attraccess und nennt die Flows, die sie nutzen. Das Zigbee-Netzwerk bleibt, wie es ist. Ändern Sie den MQTT-Server oder das Basis-Topic einer Verbindung, fragt Attraccess vorher nach und nennt auch dann diese Flows: Die bisherigen Geräte verlassen Attraccess, sofern am neuen Ort nicht dieselben gefunden werden.

> [!NOTE]
> **RabbitMQ** gibt gespeicherte Nachrichten nur für ein genaues Topic heraus. Die Suche findet deshalb nur ein Zigbee2MQTT mit dem Basis-Topic `zigbee2mqtt`, der Voreinstellung; ein anderes Basis-Topic geben Sie manuell ein. Die Verbindung funktioniert in beiden Fällen sofort. Nach einem Neustart von Attraccess kann ein Gerät, das offline ist, als erreichbar erscheinen, bis Zigbee2MQTT wieder etwas darüber meldet.

## Ein Gerät koppeln

1. Halten Sie das Gerät nah an den Zigbee-Adapter.
2. Öffnen Sie **Gerät hinzufügen** → **Zigbee-Gerät** und klicken Sie auf **Kopplung starten**. Bei mehreren Verbindungen wählen Sie vorher eine aus. Das Zigbee-Netzwerk ist gut vier Minuten für neue Geräte offen; die Seite zeigt die restliche Zeit.
3. Versetzen Sie das Gerät in den Kopplungsmodus, meist indem Sie seine Taste etwa 5 Sekunden gedrückt halten.
4. Hat Zigbee2MQTT das Gerät gelesen, zeigt die Seite, was es kann. Prüfen Sie den vorgeschlagenen Namen und klicken Sie auf **Speichern und öffnen** oder **Speichern und weiteres koppeln**. Treten mehrere Geräte bei, hat jedes seine eigene Karte; solange weitere noch auf einen Namen warten, bleiben Sie mit **Speichern** auf der Seite.

**Kopplung beenden** schließt das Netzwerk sofort. Geräte, die schon in Zigbee2MQTT sind, müssen Sie nicht koppeln: Sie stehen in der Geräteliste.

## Die Geräte nutzen

Die Geräteseite zeigt Werte, **Aktionen testen** und Ereignisse wie bei jedem [Gerät](devices/overview.md). In einem Flow nutzen Sie die [Geräte-Knoten](flows/device-nodes.md): zum Beispiel eine Steckdose einschalten, wenn eine Sitzung beginnt, oder etwas starten, wenn ein Taster gedrückt wird.

- Attraccess bietet an, was laut Zigbee2MQTT das Gerät kann. **Eigene Nachricht senden** schickt eigenes JSON an das Gerät, für alles Weitere.
- Schlösser und Antriebe fragen vor einem Test nach.
- Ein Wert, der ein Passwort oder die Zugangsdaten eines Netzwerks ist, wird nie angezeigt.
- Ein Batteriegerät meldet sich oft nur selten. Es ist dann **Im Ruhezustand**. Solange der MQTT-Server nicht erreichbar ist, sind alle Geräte **Nicht erreichbar**. Dass ein einzelnes Gerät **Nicht erreichbar** ist, kann Attraccess nur sagen, wenn in Zigbee2MQTT die **Availability** eingeschaltet ist.

**Umbenennen** und **Löschen** funktionieren wie bei anderen Geräten. Der neue Name wird in Zigbee2MQTT gespeichert. **Löschen nimmt das Gerät aus dem Zigbee-Netzwerk**; um es wieder zu nutzen, koppeln Sie es neu.

Unter **Einstellungen** → **Zigbee** finden Sie Modell, Adresse, Stromversorgung und Signalqualität. **Neu einrichten** lässt Zigbee2MQTT das Gerät erneut lesen. **Entfernen erzwingen** ist für defekte oder verschwundene Geräte; es nennt vor dem Entfernen die Flows, die das Gerät nutzen.

Gruppen legen Sie in Zigbee2MQTT an und ändern sie dort.

### Abrechnen

Ein Energiezähler eines Zigbee-Geräts kann der [Messwert eines abgerechneten Zählers](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen) sein. Zigbee2MQTT meldet Energie in kWh.

> [!WARNING]
> Zigbee2MQTT sendet zusammen mit einem frischen Wert auch die zuletzt bekannten. Ein Gerät, das die Frage nach seinem Zählerstand nicht beantwortet, meldet unter Umständen einen älteren Stand, mit dem die Sitzung dann abgerechnet wird. Prüfen Sie mit einer Testsitzung, dass Ihr Gerät wie erwartet zählt.

## MQTT-Geräte ersetzen

Ein Gerät von Zigbee2MQTT, das Sie früher als [MQTT-Gerät](devices/mqtt-devices.md) angelegt haben, steht doppelt in der Liste. Ersetzen Sie es, damit Ihre Flows das Zigbee-Gerät nutzen.

Attraccess weist auf MQTT-Geräte hin, die dieselben Topics wie ein Zigbee-Gerät nutzen, unter **Geräte** und unter **Einstellungen** → **Zigbee2MQTT**. **Ansehen** listet sie auf. Das ist eine Vermutung anhand der Topics, prüfen Sie also jeden Eintrag. **Ersetzen…** startet das Ersetzen, **Beide behalten** blendet den Eintrag für alle aus. Sie können auch jedes MQTT-Gerät öffnen und auf **Durch Zigbee-Gerät ersetzen** klicken.

1. Wählen Sie das Zigbee-Gerät.
2. Prüfen Sie unter **Zuordnen, was Ihre Flows nutzen** die Werte, Ereignisse und Aktionen, die Ihre Flows nutzen. Zeilen sind ausgefüllt, wo es eindeutig ist. Eine Nachricht des MQTT-Geräts kann zu einer Art eines Ereignisses werden, etwa zu einem Doppelklick.
3. Sehen Sie sich die Flows an. Die Liste zeigt, welche geändert werden und welche bleiben, wie sie sind, mit dem Grund, und folgt jeder Ihrer Änderungen. Wählen Sie **Keine Zuordnung** für eine Zeile, für die beim Zigbee-Gerät nichts steht: Ihre Flows bleiben, wie sie sind.
4. Klicken Sie auf die Schaltfläche, die die Flows ändert, zum Beispiel **2 Flows ändern**.

Ein Flow wird ganz oder gar nicht geändert, und nur dort, wo das Zigbee-Gerät dasselbe bedeutet. Eine Zuordnung ändert daran nichts. Ein Flow bleibt, wie er ist:

- wenn ein Wert eine andere Einheit oder Art hat oder ein Zähler anders zählt. Wo nur die Einheit fehlt, setzen Sie sie beim MQTT-Gerät.
- wenn Ein und Aus das Gegenteil bedeuten. Ein Türkontakt meldet als MQTT-Gerät oft `true` für geschlossen, während `true` bei einem Zigbee-Gerät **Offen** bedeutet. Ändern Sie einen solchen Flow von Hand und kehren Sie seine Bedingung um.
- wenn die MQTT-Nachricht etwas anderes tut als die Aktion des Zigbee-Geräts oder mehr setzt.
- wenn Zahlen auf einer anderen Skala stehen. Zigbee2MQTT zählt Helligkeit von 0 bis 254, Attraccess in Prozent. Ein MQTT-Gerät, das die reine Zahl sendet oder zeigt, meint mit 80 etwas anderes. Ändern Sie einen solchen Flow von Hand.
- wenn ein Schritt einen Wert liest oder auf ihn wartet, den das MQTT-Gerät vergisst, sobald er veraltet oder das Gerät offline ist, und den das Zigbee-Gerät behält. Der Grund nennt die Einstellung des MQTT-Geräts, die Sie ändern können, wenn das für Sie in Ordnung ist.
- wenn ein Schritt bei einem Zustand startet, den das Zigbee-Gerät nie hat. Ein Gerät mit Batterie, das schweigt, ist **Im Ruhezustand**, nicht **Nicht erreichbar**.
- wenn ein späterer Schritt etwas liest, das beim Zigbee-Gerät anders lautet, etwa die Daten der Nachricht oder den Namen des Ereignisses.
- solange ihn jemand bearbeitet oder seine Ressource benutzt wird.

Ein Zigbee-Gerät bestätigt, was es getan hat. Ein Schritt, der etwas schaltet, schlägt fehl, wenn keine Bestätigung kommt. Beim MQTT-Gerät war er erledigt, sobald die Nachricht gesendet war. Schritte, die einen Wert lesen, nehmen weiter den zuletzt gemeldeten; im Schritt wählen Sie, ob stattdessen das Gerät gefragt wird.

Ein Schritt kann einen Verbindungsverlust zum MQTT-Server ignorieren, was Zigbee-Geräte nicht können. Schalten Sie die Einstellung im Flow aus, oder setzen Sie den Haken bei **Auch Schritte ändern, die einen Verbindungsverlust zum MQTT-Server ignorieren**: Diese Flows reagieren dann auf einen Verbindungsverlust.

Haben Sie für das MQTT-Gerät unter [**Nach einer Unterbrechung**](devices/overview.md#nach-einer-unterbrechung) etwas anderes als **Letzten Zustand wiederherstellen** gewählt, übernimmt das Zigbee-Gerät diese Auswahl, sobald ein Flow geändert wurde, außer Sie haben dort schon etwas anderes gewählt. Was sich Attraccess zum MQTT-Gerät gemerkt hat, wird nicht übernommen: Beim Zigbee-Gerät beginnt das Merken, sobald ein Flow es das nächste Mal schaltet.

Das MQTT-Gerät bleibt. Sobald kein Flow es mehr nutzt, können Sie es **löschen**, oder Sie klicken auf **Behalten**: Attraccess führt es dann nicht mehr als mögliches Duplikat auf.

## Firmware

Geräte, die Zigbee2MQTT aktualisieren kann, haben den Reiter **Firmware**. Klicken Sie auf **Nach Updates suchen**, dann auf **Update installieren**. Die Seite zeigt den Fortschritt, und **Update abbrechen** bricht das Update ab. Attraccess installiert nie etwas von selbst.

> [!WARNING]
> Ein Gerät kann sich während eines Updates ausschalten. Aktualisieren Sie nicht, während die Ressource benutzt wird.

## Bilder

Attraccess lädt das Bild eines Modells von `zigbee2mqtt.io`. Die Website sieht dann die IP-Adresse Ihres Servers und die Modelle Ihrer Geräte; über Attraccess wird nichts gesendet. Schalten Sie unter **Einstellungen** → **Zigbee2MQTT** die Option **Bilder von zigbee2mqtt.io laden** aus, um nur das Zigbee2MQTT-Logo zu verwenden. Ein [eigenes Bild](devices/overview.md#bilder-der-geräte) können Sie immer hochladen.

## Einen Gen4-Shelly auf Zigbee umstellen

Ein Gen4-Shelly des [Shelly-Plugins](plugins/shelly/overview.md) kann über Zigbee statt über WLAN arbeiten. Öffnen Sie den Shelly → **Einstellungen** → **Zigbee** → **Auf Zigbee umstellen**.

Bevor Sie beginnen: Der Shelly startet neu und seine Ausgänge können schalten, Matter funktioniert auf ihm nicht mehr, und die Umstellung kann Einstellungen des Shelly zurücksetzen. Stellen Sie sicher, dass nichts an ihm läuft.

Attraccess öffnet die Kopplung, schaltet Zigbee ein, wartet, bis der Shelly beigetreten ist und Zigbee2MQTT ihn gelesen hat, und verbindet beide Einträge. Lassen Sie die Seite geöffnet, bis alles fertig ist. Während des Wartens sehen Sie, wie lange die Kopplung noch offen ist, und können **Abbrechen** wählen. Kann Attraccess nicht sicher sagen, welches neue Gerät der Shelly ist, fragt es Sie.

Bleibt die Umstellung auf halbem Weg stehen, klicken Sie auf **Fortfahren** oder auf **Zurück zu WLAN**. Letzteres startet den Shelly neu und fragt deshalb vorher nach. Ein Gerät, das beigetreten ist und nicht als der Shelly erkannt wurde, bleibt in Zigbee2MQTT; löschen Sie es dort, wenn es der Shelly ist. Danach zeigt die Liste nur das Zigbee-Gerät. Die Seiten beider verlinken aufeinander; die Shelly-Seite hat weiterhin Firmware, Admin-Passwort und Verbindung.

**Ihre Flows werden auf das Zigbee-Gerät umgestellt**, wo es dasselbe kann. Ein Flow wird ganz oder gar nicht geändert. Er bleibt, wie er ist, wenn dem Zigbee-Gerät ein Wert, ein Ereignis oder eine Aktion fehlt (etwa die Temperatur des Shelly) oder es in einer anderen Einheit misst, wenn ihn jemand bearbeitet, wenn er auf eine Reparatur wartet oder die Ressource benutzt wird. Solche Flows stehen mit dem Grund auf den Seiten beider Geräte; beheben Sie ihn und klicken Sie auf **Erneut versuchen**. Auch Flows, die den Energiezähler lesen, werden umgestellt; das Zigbee-Gerät zählt selbst, sein Zählerstand kann also von dem abweichen, den der Shelly angezeigt hat. Auch Ihre Auswahl unter **Nach einer Unterbrechung** wird übernommen, wie [beim Ersetzen eines MQTT-Geräts](#mqtt-geräte-ersetzen).

> [!WARNING]
> Manche Shellys antworten im Zigbee-Modus möglicherweise nicht mehr über WLAN. Flows, die nicht umgestellt werden konnten, funktionieren dann erst, wenn sie umgestellt sind. Prüfen Sie die Liste nach der Umstellung.

**Zurück zu WLAN** finden Sie an derselben Stelle. Klicken Sie zuerst auf **Flows prüfen**, um zu sehen, was mit ihnen geschieht. **Zurück zu WLAN** stellt dann die Flows zurück, entfernt das Gerät aus dem Zigbee-Netzwerk und schaltet Zigbee aus. Flows, die der Shelly nicht übernehmen kann, bleiben, wie sie sind, und funktionieren nicht mehr. Solange an der Ressource eines der Flows eine Sitzung läuft oder jemand einen davon bearbeitet, hält der Vorgang an: Nichts wird entfernt, und der Shelly bleibt bei Zigbee. Versuchen Sie es erneut, wenn das beendet ist.

Wird das Zigbee-Gerät gelöscht, das Plugin entfernt oder die Verbindung getrennt, erscheint der Shelly von selbst wieder in der Liste. Seine **Zigbee**-Einstellungen sagen, was passiert ist, und **Zurück zu WLAN** schaltet Zigbee aus und entfernt die Verknüpfung. Flows, die das Zigbee-Gerät nutzen, können dann nicht zurückgestellt werden: Sie sind aufgeführt, ändern Sie sie von Hand. Antwortet der Shelly nicht über WLAN, können Sie nur die Verknüpfung entfernen.
