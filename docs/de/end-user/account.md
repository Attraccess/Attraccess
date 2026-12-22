# Mein Konto

<!-- llms-description: So verwalten Sie Ihr eigenes Konto: Profil, Datums- und Zeitformat, Sicherheit, RFID-Karten und Konto löschen. -->

Verwalten Sie Ihre persönlichen Kontoeinstellungen in Attraccess. Sie erreichen Ihre Kontoeinstellungen, indem Sie auf Ihr Profilsymbol in der oberen rechten Ecke klicken.
Suchen Sie eine Einstellung über das Suchfeld und öffnen Sie dann den zugehörigen Eintrag. Die Einstellungen sind nach Identität, Anmeldung und Zugriff, Einstellungen sowie erweiterten Aktionen gruppiert.

<!-- TODO: Screenshot der Kontoeinstellungen -->

## Profileinstellungen

### Namen ändern

1. Navigieren Sie zu **Mein Konto**
2. Öffnen Sie **Persönliche Daten** und finden Sie die Felder **Vorname** und **Nachname**
3. Geben Sie Vor- und Nachname ein (beide optional, höchstens 100 Zeichen)
4. Speichern Sie die Änderungen

Attraccess zeigt dann Ihren Namen statt Ihres Benutzernamens an (z. B. in Listen, E-Mails und am Leser); der Benutzername bleibt Ihre Anmeldung und erscheint als Zusatztext. Leeren Sie beide Felder, um wieder mit dem Benutzernamen angezeigt zu werden.

> [!NOTE]
> Melden Sie sich per SSO an, kommt Ihr Name bei jeder Anmeldung vom Identity Provider und ist hier schreibgeschützt.

### E-Mail-Adresse ändern

1. Navigieren Sie zu **Mein Konto**
2. Öffnen Sie **Persönliche Daten** und finden Sie das Feld **E-Mail**
3. Geben Sie Ihre neue E-Mail-Adresse ein
4. [Bestätigen Sie, dass Sie es sind](#bestätigen-dass-sie-es-sind)
5. Speichern Sie die Änderungen
6. Möglicherweise müssen Sie die neue E-Mail-Adresse bestätigen

### Passwort ändern

1. Navigieren Sie zu **Mein Konto**
2. Öffnen Sie **Passwort** unter **Anmeldung und Zugriff**
3. Geben Sie Ihr aktuelles Passwort ein. Nutzen Sie die Zwei-Faktor-Authentifizierung, geben Sie auch den aktuellen Code aus Ihrer Authenticator-App ein
4. Geben Sie Ihr neues Passwort ein
5. Bestätigen Sie das neue Passwort
6. Klicken Sie auf **Passwort ändern**

Ihre anderen Geräte werden abgemeldet; das Gerät, das Sie gerade nutzen, bleibt angemeldet. API-Tokens und verbundene KI-Apps (MCP) funktionieren weiterhin. Widerrufen Sie sie auf dieser Seite, wenn Sie ihnen nicht mehr vertrauen.

Kennen Sie Ihr aktuelles Passwort nicht oder hat Ihr Konto noch keines, melden Sie sich ab und nutzen Sie **Passwort vergessen?** auf der Anmeldeseite, oder bitten Sie einen Administrator, eines festzulegen.

> [!NOTE]
> Wenn Sie sich über SSO anmelden, können Sie Ihr Passwort nicht in Attraccess ändern. Ändern Sie es stattdessen bei Ihrem SSO-Anbieter.

### Bestätigen, dass Sie es sind

Bevor Sie Ihre E-Mail-Adresse ändern oder einen Passkey hinzufügen, fragt Attraccess nach, ob Sie es wirklich sind, auch wenn Sie angemeldet sind. Sie sehen nur die Möglichkeiten, die Ihr Konto nutzen kann:

- **Aktuelles Passwort**, dazu der Code aus Ihrer Authenticator-App, wenn Sie die Zwei-Faktor-Authentifizierung nutzen. Wiederherstellungscodes werden hier nicht akzeptiert.
- **Passkey**, wenn Sie bereits einen haben.
- **Firmenanmeldung**, wenn Sie sich über SSO anmelden: Sie melden sich erneut bei Ihrem Anbieter an, kehren auf Ihre Kontoseite zurück und nehmen die Änderung innerhalb von 10 Minuten vor. Vorher Eingegebenes bleibt nicht erhalten. Verwenden Sie dasselbe Firmenkonto; ein anderes wird abgelehnt und ändert nichts.

Jede Bestätigung gilt für eine Änderung. Falsche Passwörter und Codes zählen zur [Kontosperre](settings/security.md#drosselung-und-kontosperre). Hat Ihr Konto weder Passwort noch Passkey noch SSO, legen Sie zuerst über **Passwort vergessen?** auf der Anmeldeseite ein Passwort fest, oder bitten Sie einen Administrator darum.

### Datum und Uhrzeit

Unter **Datum und Uhrzeit** legen Sie unabhängig von der App-Sprache fest, wie Datum und Uhrzeit für Sie geschrieben werden: Sie folgen entweder der App-Sprache oder geben einen Formatierungs-Sprachcode wie `en-GB`, `en-US` oder `de-DE` ein. Die Vorschau zeigt das Ergebnis.

Attraccess verwendet dieses Format auch in den E-Mails, die es Ihnen sendet, zum Beispiel in der Nutzungsquittung, in den E-Mails „Sitzung beendet“ und „Sitzung endet bald“ und in den Hinweisen zu Ihrer Zwei-Faktor-Anmeldung. Ohne Formatierungs-Sprachcode verwenden E-Mails das Format Ihrer E-Mail-Sprache. Die Webseiten zeigen Zeiten in der Zeitzone Ihres Browsers; E-Mails, Reader und Reservierungen verwenden die Zeitzone der Attraccess-Instanz, die in E-Mails hinter der Uhrzeit steht (zum Beispiel `MEZ`).

## Sicherheit

### Zwei-Faktor-Authentifizierung (2FA) aktivieren

Die Zwei-Faktor-Authentifizierung fügt Ihrem Konto eine zusätzliche Sicherheitsebene hinzu.

1. Navigieren Sie zu **Mein Konto**
2. Öffnen Sie **Zwei-Faktor-Authentifizierung** unter **Anmeldung und Zugriff**
3. Klicken Sie auf **2FA aktivieren**
4. Scannen Sie den angezeigten **QR-Code** mit Ihrer Authenticator-App (z. B. Google Authenticator, Microsoft Authenticator, Authy)
5. Geben Sie den **sechsstelligen Code** aus der App zur Bestätigung ein
6. 2FA ist jetzt auf Ihrem Konto aktiv

### Wiederherstellungscodes

Wenn Sie 2FA aktivieren, zeigt Attraccess 10 Wiederherstellungscodes zur einmaligen Verwendung **einmal** an. Nutzen Sie **Codes kopieren** oder **.txt herunterladen** und bestätigen Sie dann **Ich habe diese Codes gespeichert**. Anschließend wird vorgeschlagen, einen Passkey als zweites Anmeldemittel hinzuzufügen.

- **Zwei-Faktor-Authentifizierung** zeigt, wie viele Wiederherstellungscodes noch übrig sind
- Klicken Sie auf **Neue Wiederherstellungscodes erzeugen** und geben Sie einen aktuellen Authenticator-Code ein, um alle alten Codes durch 10 neue zu ersetzen
- Haben Sie 2FA vor der Einführung der Wiederherstellungscodes aktiviert, haben Sie noch keine. Ein Hinweis auf dieser Seite fordert Sie auf, sie zu erzeugen

Einen Code verwenden Sie bei der Anmeldung über **Wiederherstellungscode verwenden**, siehe [Anmeldung](end-user/login.md#mit-einem-wiederherstellungscode-anmelden).

### Zwei-Faktor-Authentifizierung deaktivieren

1. Navigieren Sie zu **Mein Konto**
2. Öffnen Sie **Zwei-Faktor-Authentifizierung** unter **Anmeldung und Zugriff**
3. Geben Sie Ihren aktuellen TOTP-Code ein
4. Klicken Sie auf **2FA deaktivieren**

> [!WARNING]
> Wenn Sie den Zugang zu Ihrer Authenticator-App verlieren, melden Sie sich mit einem Wiederherstellungscode an. Haben Sie keine Codes mehr, wenden Sie sich an Ihren Administrator, der Ihre Zwei-Faktor-Anmeldung wiederherstellen kann. Beim Deaktivieren von 2FA werden auch Ihre Wiederherstellungscodes gelöscht.

## RFID-Karten

Wenn Ihre Organisation Attractap-RFID-Leser verwendet, können Sie die mit Ihrem Konto verknüpften RFID-Karten einsehen.

1. Navigieren Sie zu **Mein Konto**
2. Finden Sie den Abschnitt **RFID-Karten**
3. Sehen Sie Ihre registrierten Karten ein

<!-- TODO: Screenshot des RFID-Karten-Abschnitts -->

> [!NOTE]
> RFID-Karten werden in der Regel von einem Administrator oder über einen Attractap-Leser registriert. Wenden Sie sich an Ihren Administrator, wenn Sie eine neue Karte registrieren müssen.

## Konto löschen

Wenn Sie Ihr Konto dauerhaft löschen möchten:

1. Navigieren Sie zu **Mein Konto**
2. Öffnen Sie **Konto löschen** unter **Erweitert**
3. Klicken Sie auf **Konto löschen**
4. Bestätigen Sie die Anfrage. Attraccess sendet einen Bestätigungslink an Ihre E-Mail-Adresse
5. Öffnen Sie den Link und klicken Sie auf **Konto löschen**. Das Öffnen des Links allein löscht nichts; mit **Abbrechen** behalten Sie Ihr Konto

> [!WARNING]
> Das Löschen Ihres Kontos ist dauerhaft und kann nicht rückgängig gemacht werden. Ihre persönlichen Daten werden anonymisiert, Sie werden abgemeldet und können sich nicht mehr anmelden.

## Benachrichtigungen

Die Glocke in der Seitenleiste (auf Smartphones in der oberen Leiste) öffnet Ihre Benachrichtigungszentrale. Sie bewahrt jede Benachrichtigung, die Attraccess Ihnen gesendet hat, 90 Tage lang auf, unabhängig von den eingeschalteten Kanälen; der Zähler zeigt, wie viele ungelesen sind. Unter **Mein Konto → Benachrichtigungen** wählen Sie, welche Benachrichtigungen Sie per E-Mail, Push oder in der App erhalten. Wenn Sie SSO-, E-Mail- oder MQTT-Probleme beheben können, erhalten Sie außerdem [Systemwarnungen](settings/system-alerts.md).

## Siehe auch

- [Anmeldung](end-user/login.md) – So melden Sie sich an
- [Ressourcen nutzen](end-user/using-resources.md) – So nutzen Sie Maschinen und Werkzeuge
- [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md) – Mehr über 2FA
- [Systemwarnungen und Benachrichtigungszentrale](settings/system-alerts.md) – So funktionieren Warnungen und die Benachrichtigungszentrale
