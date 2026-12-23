# E-Mail-Vorlagen

<!-- llms-description: Texte, Übersetzungen und Aussehen der E-Mails von Attraccess ändern, mit visuellem Editor, Variablen und globalem Layout. -->

Attraccess bringt fertige E-Mails mit, und Sie müssen nichts daran ändern. Sollen sie nach Ihrer Werkstatt klingen oder Ihre eigenen Regeln und Ansprechpartner nennen, können Sie bei jeder Text und Aussehen anpassen. Sie brauchen dafür die Berechtigung **Systemeinstellungen verwalten**.

![Liste der E-Mail-Vorlagen](../../_media/app/de/email-templates.webp)

## Eine E-Mail ändern

![Editor für die Einladungs-E-Mail](../../_media/app/de/email-template-editor.webp)

1. Öffnen Sie **Einstellungen** > **E-Mail** > **Vorlagen**.
2. Wählen Sie die E-Mail.
3. Ändern Sie **Betreff** und Text.
4. Klicken Sie auf **Speichern**.

**Standard wiederherstellen** holt den ursprünglichen Text und seine Übersetzungen zurück. Ihre eigenen Änderungen gehen dabei verloren.

## Namen und Links einfügen

Eine Variable ist ein Platzhalter, den Attraccess beim Senden ausfüllt. Klicken Sie auf **Variablen**, um zu sehen, welche es in einer E-Mail gibt, und auf eine davon, um sie zu kopieren.

| Variable                                  | Wird zu                                          |
| ----------------------------------------- | ------------------------------------------------ |
| `{{user.displayName}}`                    | Name des Empfängers, ohne Namen der Benutzername |
| `{{user.firstName}}`, `{{user.lastName}}` | Vor- und Nachname, können leer sein              |
| `{{user.username}}`, `{{user.email}}`     | Benutzername und E-Mail-Adresse                  |

Datum und Uhrzeit kommen fertig lesbar an, in dem Format, das der Empfänger in seinem Konto gewählt hat.

> [!WARNING]
> Lassen Sie in E-Mails wie **E-Mail Verifizierung**, **Passwort Zurücksetzen** und **Benutzereinladung** die Schaltfläche oder den Link stehen. Sonst kann niemand bestätigen, zurücksetzen oder annehmen.

## Eine E-Mail übersetzen

1. Öffnen Sie die E-Mail und klicken Sie auf **Übersetzungen**.
2. Fehlt Ihre Sprache, klicken Sie auf **Sprache hinzufügen**.
3. Füllen Sie die Texte aus und klicken Sie auf **Übersetzungen speichern**.

Alle erhalten die E-Mail in der Sprache ihres Kontos. Fehlt eine Übersetzung, wird der ursprüngliche Text verwendet.

## Das Aussehen aller E-Mails ändern

![Editor für das globale Layout](../../_media/app/de/email-layout.webp)

Der Rahmen mit Kopf, Fuß und Farben ist für alle E-Mails gleich. Sie ändern ihn unter **Einstellungen** > **E-Mail** > **Globales Layout**. **Standard wiederherstellen** ersetzt Ihr Layout. Bewahren Sie deshalb vorher eine Kopie auf.

## E-Mails von Plugins

Plugins wie [Reservierungen](plugins/reservations/overview.md) und [Matter](plugins/matter/overview.md) bringen eigene E-Mails mit. Sie sind in der Liste mit **Plugin** gekennzeichnet und funktionieren genauso. Ein Update des Plugins ändert E-Mails nicht, die schon in Ihrer Liste stehen. Mit **Standard wiederherstellen** holen Sie seine neuesten Texte.

## Siehe auch

- [E-Mail](setup/smtp-email.md): Ihren Mailserver verbinden
- [Branding](setup/branding.md)
