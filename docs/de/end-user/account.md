# Mein Konto

<!-- llms-description: Wie Sie Name, E-Mail, Passwort und Datumsformat ändern, Zwei-Faktor-Authentifizierung und Passkeys einrichten, Ihre RFID-Karten verwalten und Ihr Konto löschen. -->

Hier ändern Sie alles, was zu Ihnen gehört: Name, E-Mail-Adresse, Passwort, Anmeldung und Benachrichtigungen.

**Am Computer:** Wählen Sie das Zahnrad neben Ihrem Namen unten in der Seitenleiste und dann **Konto**. **Auf dem Smartphone:** Tippen Sie auf **Mehr** und dann auf Ihren Namen.

![Kontoseite mit den Gruppen Identität, Anmeldung und Zugriff, Einstellungen und Erweitert](../../_media/app/de/end-user-account.webp)

Wählen Sie eine Zeile, um sie zu öffnen. Das Suchfeld findet eine Einstellung nach ihrem Namen. Bietet Ihre Werkstatt Reservierungen an, finden Sie hier auch Ihre [Kalender-Feeds](plugins/reservations/using-reservations.md).

## Name, Benutzername und E-Mail

Öffnen Sie **Persönliche Daten**.

- **Name:** Andere sehen Ihren Namen statt Ihres Benutzernamens, zum Beispiel in Listen und am Leser. Melden Sie sich mit einem Firmenkonto an, kommt Ihr Name von dort.
- **Benutzername:** Sie können ihn einmal am Tag ändern. Danach melden Sie sich mit dem neuen an.
- **E-Mail-Adresse:** Geben Sie die neue Adresse ein, [bestätigen Sie, dass Sie es sind](#bestätigen-dass-sie-es-sind), und wählen Sie **Speichern**. Attraccess sendet einen Link an die neue Adresse.

> [!WARNING]
> Nach dem Ändern der E-Mail-Adresse können Sie sich erst wieder anmelden, wenn Sie den Link im neuen Postfach geöffnet haben. Prüfen Sie die Adresse auf Tippfehler.

## Passwort

1. Öffnen Sie **Passwort**
2. Geben Sie Ihr aktuelles Passwort ein und zweimal das neue
3. Wählen Sie **Passwort ändern**

Ihre anderen Geräte werden abgemeldet. Nutzen Sie die Zwei-Faktor-Authentifizierung, brauchen Sie auch den Code aus Ihrer App.

Kennen Sie Ihr Passwort nicht, melden Sie sich ab und nutzen Sie [Passwort vergessen?](end-user/login.md#passwort-vergessen). Melden Sie sich mit einem Firmenkonto an, ändern Sie das Passwort dort.

## Zwei-Faktor-Authentifizierung

Mit der Zwei-Faktor-Authentifizierung reicht ein gestohlenes Passwort nicht für die Anmeldung: Es braucht zusätzlich einen Code von Ihrem Smartphone.

1. Installieren Sie eine Authenticator-App auf Ihrem Smartphone, zum Beispiel Google Authenticator, Microsoft Authenticator oder Authy
2. Öffnen Sie **Zwei-Faktor-Authentifizierung** und wählen Sie **2FA aktivieren**
3. Scannen Sie den QR-Code mit der App
4. Geben Sie die sechs Ziffern aus der App ein und wählen Sie **Bestätigen & aktivieren**
5. Sichern Sie die 10 Wiederherstellungscodes mit **Codes kopieren** oder **.txt herunterladen**
6. Wählen Sie **Ich habe diese Codes gespeichert**

> [!WARNING]
> Die Wiederherstellungscodes werden nur einmal angezeigt. Mit ihnen kommen Sie in Ihr Konto, wenn Sie Ihr Smartphone verlieren. Bewahren Sie sie nicht nur auf diesem Smartphone auf.

Später können Sie die Codes mit **Neue Wiederherstellungscodes erzeugen** ersetzen oder alles mit **2FA deaktivieren** ausschalten. Beides fragt nach einem aktuellen Code aus Ihrer App, und die alten Wiederherstellungscodes gelten danach nicht mehr.

## Passkeys

Mit einem Passkey melden Sie sich mit Fingerabdruck, Gesicht oder Passwortmanager an, ganz ohne Passwort.

![Bereich Passkeys mit Namensfeld, Bestätigung der Identität und der Schaltfläche zum Hinzufügen](../../_media/app/de/end-user-passkey.webp)

1. Öffnen Sie **Passkeys**
2. Geben Sie ihm einen Namen, zum Beispiel „Mein Smartphone“
3. [Bestätigen Sie, dass Sie es sind](#bestätigen-dass-sie-es-sind)
4. Wählen Sie **Passkey hinzufügen** und folgen Sie Ihrem Gerät

Haben Sie ein Gerät verloren? Löschen Sie hier seinen Passkey.

## Bestätigen, dass Sie es sind

Bevor Sie Ihre E-Mail-Adresse ändern oder einen Passkey hinzufügen, fragt Attraccess noch einmal nach, ob wirklich Sie es sind. Wählen Sie eine der Möglichkeiten, die Sie sehen:

- **Aktuelles Passwort**, dazu der Code aus Ihrer Authenticator-App, falls Sie eine nutzen. Wiederherstellungscodes gelten hier nicht.
- **Passkey**, wenn Sie schon einen haben
- **Firmenanmeldung**: Sie melden sich noch einmal bei Ihrer Organisation an und kommen zurück. Dann haben Sie 10 Minuten für die Änderung und füllen die Felder erneut aus.

Nach mehreren falschen Versuchen ist Ihr Konto [eine Weile gesperrt](settings/security.md#drosselung-und-kontosperre). Ein Administrator kann es früher entsperren.

## Benachrichtigungen

Wählen Sie, was Sie per E-Mail, Push oder in der App erreicht: siehe [Nachrichten und Benachrichtigungen](end-user/messages.md#wählen-was-sie-erreicht).

## Datum und Uhrzeit

Unter **Datum und Uhrzeit** wählen Sie, wie Datum und Uhrzeit geschrieben werden. **Sprache der App verwenden** folgt der Sprache der App; mit **Eigener Sprachcode** geben Sie einen Code wie `de-DE` oder `en-GB` ein. Die Vorschau zeigt das Ergebnis. Es gilt auch für E-Mails, die Sie erhalten.

## Ihre RFID-Karten

Ihre Karten finden Sie unter **RFID-Karten** in der Seitenleiste, auf dem Smartphone unter **Mehr**. Den Eintrag gibt es nur, wenn Ihre Werkstatt Kartenleser verwendet.

- **Neue Karte:** Wählen Sie **RFID-Karte registrieren**, dann einen Leser, und halten Sie die Karte daran
- **Verlorene Karte:** Wählen Sie sofort **Deaktivieren**. Danach kann niemand sie mehr benutzen
- **Wiedergefunden:** Wählen Sie **Aktivieren**. Ihre anderen Karten werden dabei ausgeschaltet, denn es gilt immer nur eine Karte

Mehr dazu unter [RFID-Karten](attractap/rfid-cards.md).

## API-Tokens und KI-Clients

Diese Zeilen sind für Personen, die Programme mit Attraccess verbinden; nicht alle sehen sie. Siehe [API-Referenz](developer/api-reference.md) und [KI-Clients (MCP)](developer/mcp.md).

## Konto löschen

1. Haben Sie eine RFID-Karte, [löschen Sie sie zuerst an einem Reader](attractap/rfid-cards.md#eine-karte-löschen), damit jemand anderes sie nutzen kann
2. Öffnen Sie **Konto löschen** und wählen Sie **Konto löschen**
3. Wählen Sie **Bestätigungs-E-Mail senden**
4. Öffnen Sie den Link in der E-Mail und wählen Sie **Konto löschen**

> [!WARNING]
> Das lässt sich nicht rückgängig machen. Ihr Name, Ihre E-Mail-Adresse, RFID-Karten, Passkeys, API-Tokens, Rollen, Projektmitgliedschaften und Benachrichtigungen werden entfernt, Sie werden abgemeldet und können sich mit diesem Konto nie wieder anmelden. Frühere Sitzungen, Abrechnungen, Formularantworten mit ihren Fotos, Einweisungen, Nachrichten und Ihre eigenen Projekte bleiben ohne Ihren Namen in den Aufzeichnungen der Werkstatt. Nur das Auditprotokoll kann Ihren Benutzernamen noch enthalten.

Das Löschen ist nicht möglich, solange eine Ihrer Sitzungen läuft oder wenn Sie der einzige Administrator sind.

## Siehe auch

- [Anmeldung](end-user/login.md)
- [Nachrichten und Benachrichtigungen](end-user/messages.md)
