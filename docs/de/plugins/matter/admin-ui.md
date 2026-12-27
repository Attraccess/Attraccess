# Matter: Geräte und Einstellungen

<!-- llms-description: Wo Sie Matter in Attraccess finden: einmal einrichten, ein Gerät ansehen, testen, umbenennen oder entfernen, und wozu die Tabs in den Einstellungen dienen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Matter hat keinen eigenen Eintrag in der Seitenleiste. Seine Geräte stehen bei allen anderen, und alles Übrige ist ein Bereich in den Einstellungen.

| Ich möchte …                                         | Wo                                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| alle Matter-Geräte sehen                             | **Geräte → Alle Geräte**, Filter **Herkunft: Matter**                                     |
| ein Gerät hinzufügen                                 | **Gerät hinzufügen → Matter-Gerät** (siehe [Hinzufügen](plugins/matter/commissioning.md)) |
| ein Gerät ansehen, testen, umbenennen oder entfernen | Die Seite des Geräts                                                                      |
| Verbindung, Batterien und Netzwerk prüfen            | **Einstellungen → Matter**                                                                |

## Matter einrichten

Das machen Sie einmal, vor dem ersten Gerät. Dabei entsteht die **Fabric**, das Vertrauensnetz, dem alle Ihre Geräte beitreten.

1. Öffnen Sie **Einstellungen → Matter**.
2. Wählen Sie **Matter einrichten**.
3. Wählen Sie **Fabric anlegen**.

![Der Dialog Matter einrichten mit der Schaltfläche Fabric anlegen](../../../_media/app/de/matter-set-up.webp)

Sie müssen nichts notieren: Die Fabric liegt in der Datenbank von Attraccess und ist in jedem [Backup](plugins/matter/backup-restore.md) enthalten. Sie brauchen die Berechtigung **Matter-Geräte verwalten**.

Fehlt die Schaltfläche, lesen Sie den Hinweis oben auf der Seite: Meist ist der Sidecar [nicht verbunden](#wenn-der-sidecar-nicht-verbunden-ist).

## Die Seite eines Geräts

![Eine Steckdose mit Zustand, Leistung und Energie und den Tasten zum Testen](../../../_media/app/de/matter-device.webp)

| Tab                  | Was Sie dort finden                                                                  |
| -------------------- | ------------------------------------------------------------------------------------ |
| **Übersicht**        | Aktuelle Werte, **Jetzt auslesen** und Tasten zum Testen                             |
| **Einstellungen**    | Name, Teilen und Entfernen                                                           |
| **Flows**            | Welche Flows es verwenden                                                            |
| **Teile · Matter**   | Jedes Teil mit allen Werten und seiner Bedienung                                     |
| **Details · Matter** | Hersteller, Seriennummer, Software, Gerätezustand und andere Apps, die es steuern    |
| **Verlauf · Matter** | Was mit ihm passiert ist und woher es kam: Attraccess, eine andere App oder von Hand |

Ein Wert, den das Gerät nicht meldet, heißt **unbekannt**, nie 0.

| Status               | Bedeutung                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------ |
| **Erreichbar**       | Alles in Ordnung.                                                                                      |
| **Schläft**          | Es spart Batterie und meldet sich nur ab und zu. Das ist normal.                                       |
| **Veraltet**         | Es hat sich länger als erwartet nicht gemeldet. Prüfen Sie Strom und WLAN.                             |
| **Nicht erreichbar** | Es antwortet nicht. Bei Batteriegeräten kann es bis zu etwa 90 Minuten dauern, bis das angezeigt wird. |
| **Störung**          | Es meldet ein Problem, zum Beispiel ein klemmendes Schloss.                                            |

### Ein Gerät testen

> [!WARNING]
> Die Bedienung schaltet das echte Gerät sofort. Eine angeschlossene Maschine kann anlaufen.

1. Öffnen Sie **Teile · Matter**.
2. Wählen Sie **Testbedienung entsperren**, haken Sie das Kästchen an und bestätigen Sie.
3. Benutzen Sie die Bedienung. Darunter sehen Sie, ob das Gerät den Befehl bestätigt hat.
4. Wählen Sie **Testbedienung sperren**, oder verlassen Sie einfach die Seite.

Ein Türschloss fragt vor jedem Öffnen noch einmal nach. Kommt nicht rechtzeitig eine Antwort, hat das Gerät vielleicht geschaltet, vielleicht auch nicht. Attraccess wiederholt einen Befehl aus dieser Bedienung nie von selbst. Nur was Flows zuletzt eingestellt haben, wird [nach einer Unterbrechung wiederhergestellt](devices/overview.md#nach-einer-unterbrechung), und nie ein Befehl an ein Schloss. Sie brauchen die Berechtigung **Direkte Matter-Befehle senden**.

### Ein Gerät umbenennen

1. Öffnen Sie auf der Seite des Geräts **Einstellungen**.
2. Ändern Sie den **Namen** und wählen Sie **Speichern**.

Der Name wird auf dem Gerät selbst gespeichert, andere Apps sehen ihn also auch. Das Gerät muss erreichbar sein, und manche Geräte lassen es nicht zu. Ein Name kann bis zu 32 Zeichen haben, mit Umlauten weniger.

### Teilen und entfernen

Siehe [Ein Gerät teilen](plugins/matter/commissioning.md#ein-gerät-teilen) und [Ein Gerät entfernen](plugins/matter/commissioning.md#ein-gerät-entfernen).

## Einstellungen → Matter

| Tab                  | Was Sie dort finden                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Netzwerk**         | Die Fabric und ob sie eingerichtet ist                                                                     |
| **Thread-Netzwerk**  | Hinweise zu Thread. Thread-Geräte kann Attraccess noch nicht hinzufügen.                                   |
| **Infrastruktur**    | Die Verbindung zum Sidecar und ab wann vor schwachen [Batterien](plugins/matter/batteries.md) gewarnt wird |
| **Batterien**        | [Alle Batterien](plugins/matter/batteries.md), die leerste zuerst                                          |
| **Systemzustand**    | Ob alles läuft: Sidecar, Speicher, Fabric und Geräte                                                       |
| **Software-Updates** | Die Softwareversion jedes Geräts. Updates installieren Sie mit der App des Herstellers.                    |

Sie sehen nur die Tabs, für die Sie die [Berechtigung](plugins/matter/permissions.md) haben.

## Wenn der Sidecar nicht verbunden ist

Dann lassen sich Geräte weder lesen noch schalten, und ein Hinweis oben nennt den Grund. Attraccess versucht es von selbst wieder; **Jetzt erneut versuchen** versucht es sofort.

| Hinweis                                       | Was tun                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| **Matter ist nicht eingerichtet**             | Tragen Sie unter **Infrastruktur** Adresse und Token des Sidecars ein. |
| **Matter-Sidecar nicht erreichbar**           | Prüfen Sie, ob er läuft und die Firewall ihn durchlässt.               |
| **Matter-Sidecar hat das Token abgelehnt**    | Verwenden Sie für Attraccess und den Sidecar dasselbe Token.           |
| **Matter-Sidecar ist inkompatibel**           | Bringen Sie Sidecar und Plugin auf zueinander passende Versionen.      |
| **Matter-Verbindung ist falsch konfiguriert** | Prüfen Sie Adresse und Zertifikat.                                     |

Die [Betriebsanleitung](plugins/matter/operator.md#wenn-etwas-nicht-funktioniert) erklärt jeden Schritt.
