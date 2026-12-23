# Dokumentation

<!-- llms-description: Wie Sie einer Ressource eine Anleitung oder den Link zu einem Handbuch hinterlegen und so schreiben, dass sie auch am Leser gut lesbar ist. -->

Gedruckte Handbücher verschwinden, und dann wird geraten. Geben Sie jeder Maschine ihre eigene Anleitung: direkt in Attraccess geschrieben oder als Link zu einem vorhandenen Handbuch. Personen finden sie auf der Seite der Maschine unter **Vor dem Start** und am Touch-Leser.

![Der Editor für die Dokumentation mit dem Typ und dem Text der Anleitung](../../_media/app/de/resources-documentation.webp)

## Dokumentation hinzufügen oder ändern

Sie benötigen die Berechtigung **Ressourcen bearbeiten**.

1. Öffnen Sie die Ressource.
2. Wählen Sie in der Kachel **Einstellungen** den Eintrag **Dokumentation**.
3. Wählen Sie den Typ:
   - **Markdown**, wenn Sie den Text hier schreiben möchten
   - **URL**, wenn Sie auf eine Seite oder ein PDF verweisen möchten
4. Geben Sie den Text oder die Adresse ein. **Vorschau** zeigt, wie Ihr Text aussehen wird.
5. Klicken Sie auf **Speichern**.

## Text schreiben

Markdown ist einfacher Text mit ein paar Zeichen für die Gestaltung:

| Sie schreiben                                   | Sie erhalten               |
| ----------------------------------------------- | -------------------------- |
| `# Sicherheit`                                  | Eine Überschrift           |
| `**niemals**`                                   | **niemals** in Fettschrift |
| `- Schutzbrille tragen`                         | Einen Punkt in einer Liste |
| `[Handbuch](https://example.com/handbuch)`      | Einen Link                 |
| `![Roter Knopf](https://example.com/knopf.jpg)` | Ein Bild mit Beschreibung  |

> [!TIP]
> Beginnen Sie mit den Sicherheitshinweisen. Personen ohne Einweisung können sie über **Zuerst die Sicherheitsregeln lesen** öffnen.

## Auf ein Handbuch verweisen

- Die Adresse muss mit `https://` oder `http://` beginnen. Wenn Sie Attraccess mit `https://` öffnen, verwenden Sie auch hier eine `https://`-Adresse. Browser zeigen `http://`-Seiten darin nicht an.
- Achten Sie darauf, dass alle, die die Seite brauchen, sie öffnen können.

## Am Touch-Leser

Personen können den Text auch [an einem Attractap-Touch-Leser lesen](attractap/using-the-reader.md#die-anleitung-lesen). So klappt es am besten:

- **Überschriften** werden zu Kapiteln.
- **Bilder** müssen als JPEG, PNG oder WebP mit höchstens 8 MB vorliegen und im öffentlichen Internet erreichbar sein. Von allen anderen zeigt der Leser nur die Beschreibung. Schreiben Sie deshalb immer eine.
- **Tabellen** sollten höchstens vier Spalten haben.
- Der Leser zeigt etwa 60 KB Text. Den Rest bietet er auf dem Smartphone an.
- Eine **URL** erscheint als QR-Code für das Smartphone. Dafür muss die **Anwendungs-URL** in den [Einstellungen](settings/overview.md) stimmen.

## Siehe auch

- [Die Seite einer Ressource](resources/resource-details.md)
- [Einweisungen](resources/introductions.md)
