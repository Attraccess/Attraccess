# Anmeldung

<!-- llms-description: Die Anmeldemöglichkeiten bei Attraccess: Passwort, SSO, Zwei-Faktor-Authentifizierung, Registrierung und Passwort zurücksetzen. -->

Diese Seite erklärt die verschiedenen Möglichkeiten, sich bei Attraccess anzumelden.

## Anmeldung mit E-Mail oder Benutzername und Passwort

1. Öffnen Sie Attraccess in Ihrem Browser
2. Geben Sie Ihren **Benutzernamen oder Ihre E-Mail-Adresse** ein
3. Geben Sie Ihr **Passwort** ein
4. Klicken Sie auf **Anmelden**

<!-- TODO: Screenshot der Anmeldeseite -->

## Anmeldung mit SSO

Wenn Ihre Organisation einen Single-Sign-On-(SSO-)Anbieter konfiguriert hat, sehen Sie zusätzliche Schaltflächen auf der Anmeldeseite für den Identitätsanbieter Ihres Unternehmens oder Ihrer Hochschule (z. B. Microsoft Entra ID oder Keycloak).

1. Klicken Sie auf die **SSO-Schaltfläche** Ihres Anbieters
2. Sie werden zur Anmeldeseite Ihres Anbieters weitergeleitet
3. Melden Sie sich mit Ihren Anbieter-Zugangsdaten an
4. Sie werden zurück zu Attraccess weitergeleitet

<!-- TODO: Screenshot der SSO-Schaltflächen auf der Anmeldeseite -->

## Zwei-Faktor-Authentifizierung (2FA)

Wenn die Zwei-Faktor-Authentifizierung für Ihr Konto aktiviert ist, werden Sie nach dem Absenden Ihrer Zugangsdaten nach einem zusätzlichen Code gefragt.

1. Geben Sie Ihre E-Mail-Adresse oder Ihren Benutzernamen und Ihr Passwort ein und klicken Sie auf **Anmelden**
2. Öffnen Sie Ihre **Authenticator-App** (z. B. Google Authenticator, Microsoft Authenticator, Authy)
3. Geben Sie den **sechsstelligen Code** ein, der in der App angezeigt wird
4. Klicken Sie auf **Bestätigen**

> [!NOTE]
> Der Code ändert sich alle 30 Sekunden. Stellen Sie sicher, dass Sie den aktuellen Code eingeben. Wenn der Code abgelehnt wird, warten Sie auf den nächsten und versuchen Sie es erneut.

### Mit einem Wiederherstellungscode anmelden

Wenn Sie Ihre Authenticator-App nicht verwenden können, nutzen Sie stattdessen einen Ihrer Wiederherstellungscodes.

1. Klicken Sie im Zwei-Faktor-Schritt auf **Wiederherstellungscode verwenden**
2. Geben Sie einen Ihrer Wiederherstellungscodes ein (`XXXXX-XXXXX`; Groß- und Kleinschreibung, Leerzeichen und Bindestriche werden ignoriert)
3. Klicken Sie auf **Code bestätigen**

Jeder Code funktioniert nur einmal. Sie erhalten eine Sicherheits-E-Mail, die zeigt, wie viele Codes noch übrig sind. Haben Sie keine Codes mehr, bitten Sie einen Administrator, Ihre Zwei-Faktor-Anmeldung wiederherzustellen. Sie erhalten persönlich einen einmaligen Code, den Sie genauso eingeben. Danach werden Sie aufgefordert, eine neue Authenticator-App einzurichten, bevor Sie fortfahren können. Schließen Sie das in derselben Sitzung ab: Endet sie vorher, bitten Sie um einen neuen Code. Melden Sie sich in der Zwischenzeit mit Ihrer alten Authenticator-App oder einem Ihrer eigenen Wiederherstellungscodes an, wird die Wiederherstellung abgebrochen, alle Ihre Sitzungen enden und die alte App bleibt gültig. Siehe [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md#wiederherstellungscodes).

## Neues Konto registrieren

Wenn die Selbstregistrierung aktiviert ist, können Sie ein neues Konto erstellen:

1. Klicken Sie auf der Anmeldeseite auf **Konto erstellen**
2. Füllen Sie Ihre Daten aus (Benutzername, E-Mail, Passwort und dessen Bestätigung)
3. Klicken Sie auf **Konto erstellen**
4. Sie landen auf dem Bildschirm **Prüfen Sie Ihre E-Mails**, der die verwendete Adresse anzeigt. Öffnen Sie den Aktivierungslink in dieser E-Mail und melden Sie sich danach an
   - Keine E-Mail erhalten? Klicken Sie auf **E-Mail erneut senden** oder prüfen Sie Ihren Spam-Ordner
   - Falsche Adresse? Klicken Sie auf **E-Mail-Adresse ändern** und geben Sie die richtige ein. Ein neuer Link wird gesendet, der alte Link funktioniert nicht mehr
   - Vor der Aktivierung versucht, sich anzumelden? Nach Eingabe des Passworts bietet die Fehlermeldung auf der Anmeldeseite **Verifizierungs-E-Mail erneut senden** und **E-Mail-Adresse ändern** an

> [!NOTE]
> Manche Organisationen deaktivieren die Selbstregistrierung. Fragen Sie in diesem Fall Ihren Administrator, wie Sie Zugang erhalten.

## Passwort vergessen

Wenn Sie Ihr Passwort vergessen haben:

1. Klicken Sie auf **Passwort vergessen** auf der Anmeldeseite
2. Geben Sie Ihre **E-Mail-Adresse** ein
3. Klicken Sie auf **Link senden**
4. Prüfen Sie Ihre E-Mails auf einen Link zum Zurücksetzen des Passworts
5. Klicken Sie auf den Link und legen Sie ein neues Passwort fest

Attraccess zeigt immer dieselbe Meldung, egal ob zu der Adresse ein Konto existiert. Nach mehreren Anfragen in kurzer Zeit werden eine Weile keine weiteren E-Mails gesendet. Der neueste Link, den Sie erhalten haben, bleibt 24 Stunden gültig. Verwenden Sie diesen.

Wenn Sie sich über Ihre Organisation anmelden (SSO), erhalten Sie keine E-Mail zum Zurücksetzen. Ändern Sie Ihr Passwort stattdessen dort.

> [!WARNING]
> Wenn Sie die E-Mail nicht erhalten, prüfen Sie Ihren Spam-Ordner. Wenn das Problem weiterhin besteht, wenden Sie sich an Ihren Administrator.

## Siehe auch

- [Mein Konto](end-user/account.md) – Kontoeinstellungen verwalten
- [Ressourcen nutzen](end-user/using-resources.md) – Maschinen und Werkzeuge nutzen
- [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md) – 2FA einrichten
