# Anmeldung

<!-- llms-description: Wie Sie sich mit Passwort, Passkey, Firmenkonto oder Authenticator-Code anmelden, ein Konto erstellen und ein vergessenes Passwort zurücksetzen. -->

Öffnen Sie die Adresse von Attraccess in Ihrem Browser; Sie erhalten sie von Ihrer Werkstatt. Welche Möglichkeiten zur Anmeldung Sie sehen, hängt davon ab, was Ihre Werkstatt anbietet. Um die Seite in einer anderen Sprache zu lesen, wählen Sie oben rechts die Schaltfläche mit der Weltkugel (sie zeigt **EN** oder **DE**) und dann **English** oder **Deutsch**.

| Die Anmeldeseite                                                                                                                                                                      | Der Code aus Ihrer Authenticator-App                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| ![Anmeldeseite mit Feldern für E-Mail oder Benutzername und Passwort, einer Passkey-Schaltfläche und einer Schaltfläche für das Firmenkonto](../../_media/app/de/end-user-login.webp) | ![Zweiter Schritt mit einem Feld für den sechsstelligen Code](../../_media/app/de/end-user-login-code.webp) |

## Anmelden

**Mit Ihrem Passwort**

1. Geben Sie Ihre E-Mail-Adresse oder Ihren Benutzernamen und Ihr Passwort ein
2. Wählen Sie **Anmelden**

**Mit Ihrem Firmen- oder Hochschulkonto**

1. Wählen Sie **Anmelden mit …**
2. Melden Sie sich auf der Seite Ihrer Organisation an. Danach sind Sie wieder in Attraccess

Meldet Attraccess, dass es schon ein Konto mit Ihrer E-Mail-Adresse gibt, geben Sie einmal dessen Passwort ein und wählen Sie **Konto verknüpfen**.

**Mit einem Passkey**

Wählen Sie **Mit Passkey anmelden** und bestätigen Sie mit Fingerabdruck, Gesicht oder dem Code Ihres Geräts. Einen Passkey richten Sie in [Ihrem Konto](end-user/account.md#passkeys) ein.

## Den Zwei-Faktor-Code eingeben

Nutzen Sie die Zwei-Faktor-Authentifizierung, fragt Attraccess nach dem Passwort noch nach einem Code. Mit **Zurück zur Anmeldung** kommen Sie wieder zum ersten Schritt.

1. Öffnen Sie die Authenticator-App auf Ihrem Smartphone
2. Geben Sie die sechs Ziffern ein, die sie anzeigt. Nach der letzten richtigen Ziffer sind Sie angemeldet

Der Code ändert sich alle 30 Sekunden. Wird er abgelehnt, warten Sie auf den nächsten.

Speichert Ihr Passwortmanager auch den Code, kann er ihn zusammen mit Benutzername und Passwort ausfüllen. Der Code erscheint dann unter dem Passwort, und **Anmelden** schickt alles auf einmal ab.

### Mit einem Wiederherstellungscode anmelden

Wenn Sie Ihr Smartphone nicht zur Hand haben:

1. Wählen Sie **Wiederherstellungscode verwenden**
2. Geben Sie einen der Wiederherstellungscodes ein, die Sie beim Einrichten der Zwei-Faktor-Authentifizierung gespeichert haben
3. Wählen Sie **Code bestätigen**

Jeder Code funktioniert einmal. Danach sagt Ihnen eine E-Mail, wie viele noch übrig sind.

**Keine Codes mehr?** Fragen Sie einen Administrator. Er gibt Ihnen persönlich einen einmaligen Code, den Sie genauso eingeben. Danach richten Sie Ihre Authenticator-App gleich neu ein. Brechen Sie dabei ab, bitten Sie um einen neuen Code. Melden Sie sich in der Zwischenzeit auf dem normalen Weg an, wird der einmalige Code ungültig, und Sie werden überall abgemeldet. Mehr dazu unter [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md#wiederherstellungscodes).

## Ein Konto erstellen

**Sie haben eine Einladung per E-Mail erhalten:** Öffnen Sie den Link, wählen Sie ein Passwort und dann **Einladung annehmen**. Sie sind angemeldet.

**Ohne Einladung:**

1. Wählen Sie **Konto erstellen** unter der Schaltfläche **Anmelden**
2. Füllen Sie die Felder aus und wählen Sie **Konto erstellen**
3. Öffnen Sie die E-Mail von Attraccess und wählen Sie den Link darin
4. Melden Sie sich an

Die Registrierung hat eine eigene Adresse: die Adresse von Attraccess, gefolgt von `/register`. Sie können sie weitergeben oder als Lesezeichen speichern. Wird dort die Anmeldung mit Ihrem Firmen- oder Hochschulkonto angeboten, erstellt auch sie Ihr Konto.

Fehlt **Konto erstellen**, legt Ihre Werkstatt die Konten selbst an. Fragen Sie das Werkstattpersonal.

**Keine E-Mail?** Sehen Sie im Spam-Ordner nach oder wählen Sie **E-Mail erneut senden**. Melden Sie sich an, bevor Sie Ihre Adresse bestätigt haben, wählen Sie **Verifizierungs-E-Mail erneut senden**. Haben Sie sich bei der Adresse vertippt, wählen Sie **E-Mail-Adresse ändern**: Sie erhalten einen neuen Link, der alte funktioniert dann nicht mehr.

## Passwort vergessen

1. Wählen Sie **Passwort vergessen?**
2. Geben Sie Ihre E-Mail-Adresse ein und wählen Sie **Passwort-Reset-Link senden**. Haben Sie die Adresse schon auf der Anmeldeseite eingegeben, steht sie bereits im Feld
3. Öffnen Sie den Link in der E-Mail. Er gilt 24 Stunden
4. Wählen Sie ein neues Passwort

Steht auf der Seite **Dieser Link funktioniert nicht mehr**, wurde der Link bereits verwendet, ist abgelaufen, wurde durch einen neueren ersetzt oder ist unvollständig. Wählen Sie **Neuen Link anfordern** und verwenden Sie die neueste E-Mail.

> [!NOTE]
> **Keine E-Mail?** Sehen Sie im Spam-Ordner nach. Nach mehreren Anfragen hintereinander werden eine Weile keine E-Mails mehr gesendet; verwenden Sie dann den neuesten Link, den Sie haben. Melden Sie sich mit Ihrem Firmenkonto an, erhalten Sie keine E-Mail: Ändern Sie das Passwort dort. Entfernt Ihre Werkstatt die Anmeldung mit dem Firmenkonto, erhalten Sie eine E-Mail mit einem Link, um ein Passwort festzulegen. Sonst fragen Sie einen Administrator.

## Siehe auch

- [Mein Konto](end-user/account.md)
- [Ressourcen nutzen](end-user/using-resources.md)
