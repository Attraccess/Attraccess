# Matter: Geräte hinzufügen, teilen und entfernen

<!-- llms-description: Schritt für Schritt: ein Matter-Gerät mit seinem Code über Netzwerk oder Bluetooth hinzufügen, mit Apps wie Apple Home teilen oder entfernen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Sie fügen ein Gerät mit dem Code hinzu, der auf ihm oder seiner Verpackung steht. Wie es zu erreichen ist, findet Attraccess selbst heraus.

## Ein Gerät hinzufügen

Bevor Sie anfangen:

- Matter ist [eingerichtet](plugins/matter/admin-ui.md#matter-einrichten), und Sie haben die Berechtigung **Matter-Geräte in Betrieb nehmen**.
- Das Gerät ist eingeschaltet. Ein neues oder zurückgesetztes Gerät ist sofort bereit.
- Eine andere App steuert es schon? Dann brauchen Sie einen [Freigabecode](#das-gerät-gehört-schon-zu-einer-anderen-app) aus dieser App.

1. Öffnen Sie **Geräte → Alle Geräte** und wählen Sie **Gerät hinzufügen → Matter-Gerät**.
2. Halten Sie den QR-Code vor die Kamera. Oder wählen Sie **Foto hochladen**, oder tippen Sie unter **Eingeben** die 11- oder 21-stellige Nummer ein und wählen **Gerät hinzufügen**.
3. Warten Sie. Die Seite zeigt jeden Schritt; das kann einige Minuten dauern. Neue WLAN-Geräte fragen zwischendurch nach [Bluetooth und Ihrem WLAN](#inbetriebnahme-über-bluetooth).
4. Geben Sie dem Gerät einen Namen und wählen Sie **Speichern**. **Überspringen** geht auch.

![Der Schritt für den Einrichtungscode mit eingetippter Nummer](../../../_media/app/de/matter-add-code.webp)

```mermaid
flowchart TD
  accTitle: Wie Attraccess den Weg zu einem Gerät findet
  code[Sie scannen oder tippen den Code] --> net{Ist das Gerät im Netzwerk?}
  net -- Ja --> check[Prüfen, ob es echt ist]
  net -- Nein --> ble[Bluetooth: Ihr WLAN eingeben]
  ble --> check
  check --> name[Namen geben]
  name --> ready[Bereit für Flows]
```

Haben Sie die Nummer eingetippt, sucht Attraccess zuerst etwa eine Minute im Netzwerk. **Jetzt Bluetooth nutzen** überspringt das.

Die Kamera funktioniert nur, wenn Attraccess über eine sichere Adresse (`https://`) geöffnet ist. Foto und Code werden nie gespeichert.

## Inbetriebnahme über Bluetooth

Ein neues WLAN-Gerät kennt Ihr WLAN noch nicht. Attraccess teilt es ihm über Bluetooth mit, über Ihren Browser oder einen Attractap-Reader in der Nähe des Geräts. Die Seite wählt einen Weg; ist beides möglich, können Sie wechseln.

**Mit diesem Browser:**

1. Öffnen Sie Attraccess in Chrome oder Edge, auf einem Computer oder Android-Handy in der Nähe des Geräts.
2. Geben Sie **WLAN-Name** und **WLAN-Passwort** ein.
3. Wählen Sie **Gerät wählen und hinzufügen** und dann das Gerät.
4. Lassen Sie die Seite offen, bis alles fertig ist.

**Mit einem Reader** oder einer [BLE-Bridge](attractap/ble-bridge.md):

1. Wählen Sie den Reader, wenn es mehrere gibt. Er sucht einige Sekunden nach Geräten.
2. Wählen Sie Ihr Gerät. Beim richtigen steht **Passt zum Code**.
3. Geben Sie **WLAN-Name** und **WLAN-Passwort** ein und wählen Sie **Gerät hinzufügen**.

- Die meisten Geräte brauchen ein WLAN mit **2,4 GHz**. Bei einem offenen WLAN lassen Sie das Passwort leer.
- Der Reader muss Plugins in seinen Einstellungen Bluetooth erlauben. Bei einer BLE-Bridge ist das schon eingeschaltet.
- Ist das Gerät schon in Ihrem Netzwerk, wählen Sie **Es ist schon in meinem Netzwerk**.
- Das WLAN-Passwort wird verschlüsselt übertragen und nie gespeichert.

## Wenn es nicht klappt

Jede Meldung sagt, was als Nächstes zu tun ist. Die häufigsten:

| Meldung                                                                              | Was hilft                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Das Gerät wurde nicht gefunden**                                                   | Schalten Sie es ein und versetzen Sie es in den Kopplungsmodus (siehe seine Anleitung). Es muss im selben Netzwerk sein wie der Sidecar. Bei einem neuen WLAN-Gerät: **Bluetooth versuchen**. |
| **Der Code wurde nicht akzeptiert**                                                  | Prüfen Sie ihn auf Tippfehler. Ein Freigabecode ist vielleicht abgelaufen: Holen Sie einen neuen.                                                                                             |
| **Das Gerät konnte sich nicht mit dem WLAN verbinden**                               | Prüfen Sie Name und Passwort, und verwenden Sie ein Netz mit 2,4 GHz.                                                                                                                         |
| **Bluetooth-Verbindung nicht möglich**, **Die Bluetooth-Verbindung ist abgebrochen** | Gehen Sie mit Browser oder Reader näher heran, lassen Sie die Seite offen, und versetzen Sie das Gerät wieder in den Kopplungsmodus.                                                          |
| **Das war ein anderes Gerät**                                                        | Wählen Sie das Gerät, zu dem der Code gehört.                                                                                                                                                 |
| **Dieses Gerät kann kein WLAN**                                                      | Es spricht nur Thread. Solche Geräte kann Attraccess noch nicht hinzufügen.                                                                                                                   |
| **Das Gerät hat keinen Platz für eine weitere App**                                  | Entfernen Sie es aus einer seiner anderen Apps, oder setzen Sie es zurück.                                                                                                                    |
| **Dieses Gerät ist schon hinzugefügt**                                               | Öffnen Sie es von dort. Steht es nicht in der Liste, setzen Sie es zurück und fügen es neu hinzu.                                                                                             |
| **Das Gerät konnte nicht verifiziert werden**                                        | Siehe [unten](#das-gerät-ist-nicht-echt).                                                                                                                                                     |
| **Das Hinzufügen wurde unterbrochen**, **Das hat zu lange gedauert**                 | Sehen Sie zuerst in der Geräteliste nach: Vielleicht ist es schon da. Wenn nicht, fangen Sie neu an.                                                                                          |

Es lässt sich immer nur ein Gerät auf einmal hinzufügen.

### Das Gerät ist nicht echt

Attraccess nimmt nur Geräte auf, die beweisen, dass sie zertifizierte Matter-Produkte sind. Schlägt die Prüfung fehl, wird das Gerät nicht hinzugefügt. Haben Sie es neu gekauft, geben Sie es zurück.

Für Geräte, die Sie selbst entwickeln, lassen sich beim Betrieb des Sidecars Ausnahmen erlauben (siehe [Betriebsanleitung](plugins/matter/operator.md#vertrauensspeicher-für-die-attestierung)). Tun Sie das nie im normalen Betrieb.

## Ein Gerät teilen

Ein Gerät kann zu mehreren Apps gleichzeitig gehören, zum Beispiel zu Attraccess und Apple Home.

### Das Gerät gehört schon zu einer anderen App

1. Wählen Sie in der anderen App (Apple Home, Google Home, SmartThings, Home Assistant) die Funktion, mit der Sie das Gerät teilen oder einer weiteren App hinzufügen. Sie zeigt einen Code.
2. Geben Sie diesen Code innerhalb weniger Minuten in Attraccess ein, wie jeden anderen Code.

### Ein Gerät aus Attraccess in einer anderen App nutzen

1. Öffnen Sie die andere App an der Stelle, an der sie nach einem Code fragt.
2. Öffnen Sie in Attraccess das Gerät, dann **Einstellungen**, und wählen Sie **Mit anderem Controller teilen**.
3. Bestätigen Sie, und geben Sie den angezeigten Code in der anderen App ein.

![Die Einstellungen eines Geräts mit Name, Teilen und Entfernen](../../../_media/app/de/matter-device-share.webp)

Der Code gilt 3 Minuten und wird nur einmal angezeigt. **Fenster schließen** beendet ihn früher. Wer das Gerät hinzufügt, kann es genauso steuern wie Sie: Attraccess kann das nicht einschränken. Welche anderen Apps ein Gerät steuern, steht unter **Details · Matter** bei **Außerhalb von Attraccess verwaltet**. Eine App kann dort mehrmals stehen.

## Ein Gerät entfernen

1. Öffnen Sie das Gerät und dann **Einstellungen**.
2. Wählen Sie **Aus der Fabric entfernen** und bestätigen Sie.

Andere Apps behalten das Gerät. Sein Verlauf bleibt im Audit-Log. Fügen Sie es später wieder hinzu, wählen Sie es in Ihren Flows neu aus.

**Das Gerät ist defekt oder weg?** Ist es nicht erreichbar, ändert sich nichts, aber **Entfernen aus der Fabric erzwingen** erscheint. Damit vergisst Attraccess das Gerät, ohne es zu fragen.

> [!WARNING]
> Ein auf diese Weise entferntes Gerät vertraut Attraccess weiterhin. Setzen Sie es zurück, bevor Sie es weitergeben oder anderswo nutzen.

Antwortet das Gerät nicht rechtzeitig, sehen Sie zuerst in der Liste nach: Vielleicht ist es trotzdem entfernt.
