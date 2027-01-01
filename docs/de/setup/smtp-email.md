# E-Mail

<!-- llms-description: Attraccess mit Ihrem Mailserver verbinden, mit Werten für Gmail, Outlook 365, Mailgun und SendGrid, einem Testserver und Hilfe, wenn der Versand scheitert. -->

Attraccess verschickt Bestätigungen, Einladungen, Links zum Zurücksetzen des Passworts und Benachrichtigungen per E-Mail. Dafür braucht es ein E-Mail-Konto, von dem es senden darf.

![E-Mail-Einstellungen mit Mailserver, Port, Benutzername und Absender](../../_media/app/de/email-settings.webp)

## Ihren Mailserver verbinden

Sie brauchen die Berechtigung **Systemeinstellungen verwalten**.

1. Öffnen Sie **Einstellungen** > **E-Mail**.
2. Wählen Sie unter **Dienst** den Eintrag **SMTP**, oder **Outlook 365**, wenn Ihre E-Mail bei Microsoft liegt.
3. Tragen Sie **Host** und **Port** aus der Tabelle unten oder von Ihrem Anbieter ein.
4. Schalten Sie **TLS verwenden** nur bei Port 465 ein.
5. Geben Sie **Benutzername** und **Passwort** ein, wenn Ihr Server sie verlangt.
6. Geben Sie die **Absenderadresse** ein: Sie steht in den E-Mails als Absender.
7. Speichern Sie. Attraccess schickt eine Testnachricht an die Absenderadresse und speichert nur, wenn das klappt.

| Anbieter    | Host                                             | Port | TLS verwenden |
| ----------- | ------------------------------------------------ | ---- | ------------- |
| Gmail       | `smtp.gmail.com`                                 | 587  | Aus           |
| Outlook 365 | wird ausgefüllt, wenn Sie **Outlook 365** wählen |      |               |
| Mailgun     | `smtp.mailgun.org`                               | 587  | Aus           |
| SendGrid    | `smtp.sendgrid.net`                              | 587  | Aus           |

Auch auf Port 587 ist die Verbindung verschlüsselt: Sie beginnt unverschlüsselt und schaltet dann um.

> [!TIP]
> Gmail verlangt statt Ihres normalen Passworts ein **App-Passwort**, wenn Sie dort die Bestätigung in zwei Schritten nutzen.

Das Passwort wird nie wieder angezeigt. Lassen Sie das Feld leer, um das gespeicherte zu behalten.

## Wenn der Versand scheitert

Scheitern E-Mails mehrfach, erhalten alle mit **Systemeinstellungen verwalten** eine [Systemwarnung](settings/system-alerts.md) in der App. Sie verschwindet nach der nächsten erfolgreichen E-Mail oder wenn Sie die Einstellungen neu speichern.

Scheitert das Speichern unter **Einstellungen** > **E-Mail**, nennt die Meldung den Grund. Sie ist auf Englisch. Die [Ersteinrichtung](setup/first-time-setup.md) erklärt dieselben Probleme selbst auf Deutsch und kann vorher eine Test-E-Mail senden.

| Meldung                              | Was Sie prüfen                                                |
| ------------------------------------ | ------------------------------------------------------------- |
| „Could not connect“ oder „timed out“ | Host, Port und die Firewall Ihres Servers                     |
| „DNS lookup failed“                  | Die Schreibweise des Hosts                                    |
| „TLS/SSL error“                      | **TLS verwenden**: ein bei Port 465, aus bei Port 587         |
| „authentication failed“              | Benutzername und Passwort, oder ob ein App-Passwort nötig ist |

## Ausprobieren ohne echte E-Mails

[Mailpit](https://github.com/axllent/mailpit) fängt alle E-Mails ab und zeigt sie im Browser. Fügen Sie es Ihrer `docker-compose.yml` hinzu:

```yaml
services:
  mailpit:
    image: axllent/mailpit
    ports:
      - '8025:8025'
```

Tragen Sie Host `mailpit` und Port `1025` ein, mit **TLS verwenden** aus und ohne Benutzername und Passwort. Die E-Mails finden Sie unter `http://ihr-server:8025`.

## Siehe auch

- [E-Mail-Vorlagen](setup/email-templates.md): Texte ändern
- [Ersteinrichtung](setup/first-time-setup.md)
