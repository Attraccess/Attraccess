# QR-Codes und Kiosk-Bildschirme

<!-- llms-description: Einen QR-Code für eine Maschine drucken, um sie per Smartphone zu öffnen, zu starten oder zu stoppen, oder ihre Seite auf einem Bildschirm zeigen. -->

Niemand muss eine Maschine in der App suchen. Ein QR-Code an der Maschine öffnet sie auf dem Smartphone, und ein Kiosk-Bildschirm daneben zeigt nur diese Maschine.

## Einen QR-Code drucken

Sie benötigen die Berechtigung **Ressourcen bearbeiten**.

1. Öffnen Sie die Ressource.
2. Öffnen Sie das Menü **⋮** und wählen Sie **QR-Code**.
3. Wählen Sie die **Aktion beim Scannen**.
4. Klicken Sie auf **Download**, drucken Sie das Bild und kleben Sie es an die Maschine.

![Der Dialog QR-Code mit der Wahl der Aktion und dem fertigen Code](../../_media/app/de/resources-qr-code.webp)

| Aktion                   | Was nach dem Scannen geschieht                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Nur anzeigen**         | Die Seite der Maschine öffnet sich                                                                                                                           |
| **Start**                | Eine Sitzung beginnt                                                                                                                                         |
| **Start und Übernehmen** | Eine Sitzung beginnt, auch wenn gerade jemand anderes die Maschine nutzt und die [Übernahme](resources/creating-resources.md#Übernahme-erlauben) erlaubt ist |
| **Stop**                 | Die eigene Sitzung der Person endet                                                                                                                          |

- Personen scannen den Code mit der Kamera ihres Smartphones oder mit dem Scanner auf der Seite **Ressourcen**.
- Sie müssen angemeldet sein. Es gelten dieselben Regeln wie in der App, zum Beispiel [Einweisungen](resources/introductions.md) und [Dauerschätzungen](resources/creating-resources.md#maximale-sitzungsdauer-und-dauerschätzung).
- Beim Start per QR-Code werden die Pflichtformulare der Ressource abgefragt, wie in der App.
- **Stop** fragt nicht: [„Ist die Maschine in Ordnung?“](resources/maintenance.md#ist-die-maschine-in-ordnung-beim-sitzungsende).

> [!NOTE]
> Der Code enthält die Adresse Ihres Attraccess. Wenn sich die Adresse ändert, drucken Sie die Codes neu.

## Eine Maschine auf einem Bildschirm zeigen

Eine Kiosk-Seite zeigt nur eine Maschine und sonst nichts von Attraccess. Sie passt gut auf ein Tablet oder einen Computer neben der Maschine.

![Die Kiosk-Seite einer Maschine mit der Schaltfläche zum Starten und Abmelden](../../_media/app/de/resources-kiosk.webp)

1. Öffnen Sie die Ressource und sehen Sie sich die Adresse der Seite an. Sie endet mit einer Nummer, zum Beispiel `/resources/1`.
2. Öffnen Sie auf dem gemeinsamen Bildschirm dieselbe Adresse mit `/kiosk` davor: `https://attraccess.example.com/kiosk/resources/1`.
3. Wenn Personen automatisch abgemeldet werden sollen, hängen Sie die Sekunden an: `https://attraccess.example.com/kiosk/resources/1?autoLogoff=60`.

Das sehen Personen:

- Zuerst die Anmeldung. Nach 30 Sekunden ohne Eingabe wird sie zu einem weißen Bildschirm mit dem Logo. Eine Berührung weckt ihn auf.
- Nach der Anmeldung die Seite der Maschine.
- Mit `autoLogoff` läuft oben ein Balken ab. Jede Berührung und jede Taste füllt ihn wieder auf. Ist er leer, wird die Person abgemeldet. Eine laufende Sitzung geht weiter.

> [!WARNING]
> Eine Kiosk-Seite sperrt nicht das Gerät selbst. Verwenden Sie zusätzlich den Kiosk-Modus des Browsers oder Tablets, damit niemand die Seite verlassen kann.

[Attraccess Companion](devices/companion.md) zeigt diese Seite von selbst auf Computern, die es sperrt.

## Siehe auch

- [Attractap-Leser](attractap/overview.md): Maschinen mit einer Karte starten
- [Nutzungsverfolgung](resources/usage-tracking.md): wie Sitzungen funktionieren
