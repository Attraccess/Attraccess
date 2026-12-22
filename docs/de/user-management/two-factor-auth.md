# Zwei-Faktor-Authentifizierung

<!-- llms-description: Wie TOTP-Zwei-Faktor-Authentifizierung in Attraccess funktioniert, inklusive Wiederherstellungscodes und Wiederherstellung durch Administratoren. -->

Attraccess unterstützt Zwei-Faktor-Authentifizierung (2FA) über TOTP (Time-based One-Time Password). Damit wird ein zusätzlicher Sicherheitscode beim Anmelden verlangt.

## Wie funktioniert TOTP?

TOTP generiert alle 30 Sekunden einen neuen sechsstelligen Code. Sie benötigen eine Authenticator-App auf Ihrem Smartphone:

- **Google Authenticator** (Android, iOS)
- **Microsoft Authenticator** (Android, iOS)
- **Authy** (Android, iOS, Desktop)
- Andere TOTP-kompatible Apps

## 2FA aktivieren

1. Melden Sie sich bei Attraccess an
2. Navigieren Sie zu **Mein Konto**
3. Im Bereich **Sicherheit** finden Sie die Option **Zwei-Faktor-Authentifizierung**
4. Scannen Sie den angezeigten QR-Code mit Ihrer Authenticator-App
5. Geben Sie den aktuellen Code aus der App zur Bestätigung ein
6. 2FA ist nun aktiv
7. Speichern Sie Ihre [Wiederherstellungscodes](#wiederherstellungscodes), die nur einmal angezeigt werden

Nach der Einrichtung schlägt Attraccess außerdem vor, einen Passkey als zweites Anmeldemittel hinzuzufügen. Das ist nur ein Hinweis.

Mit aktivierter 2FA fragt Attraccess auch dann nach einem Code, wenn Sie Ihr Passwort ändern oder [mit Ihrem Passwort bestätigen](end-user/account.md#bestätigen-dass-sie-es-sind), dass Sie es sind. Dort funktionieren nur Codes aus der App, keine Wiederherstellungscodes.

## Wer 2FA verwenden muss

Ob 2FA freiwillig, für privilegierte Benutzer oder für alle vorgeschrieben ist, legt die Zwei-Faktor-Richtlinie fest. Lesen und Ändern erfordern die Berechtigung `system.settings.manage`. Jede Änderung steht im [Audit-Protokoll](settings/audit-log.md#kontoänderungen-und-zwei-faktor-richtlinie).

## Anmeldung mit 2FA

Nach Eingabe von Benutzername und Passwort werden Sie nach dem TOTP-Code gefragt. Geben Sie den aktuellen sechsstelligen Code aus Ihrer Authenticator-App ein. Können Sie die App nicht verwenden, wählen Sie **Wiederherstellungscode verwenden**.

## 2FA deaktivieren

1. Navigieren Sie zu **Mein Konto**
2. Im Bereich **Sicherheit** deaktivieren Sie die **Zwei-Faktor-Authentifizierung**
3. Bestätigen Sie mit Ihrem aktuellen TOTP-Code

Beim Deaktivieren der Zwei-Faktor-Authentifizierung werden auch Ihre Wiederherstellungscodes gelöscht.

## Wiederherstellungscodes

Wenn Sie TOTP aktivieren, erzeugt der Server **10 Wiederherstellungscodes zur einmaligen Verwendung**. Jeder Code sieht aus wie `XXXXX-XXXXX` und nutzt ein eindeutiges Alphabet ohne verwechselbare Zeichen. Bei der Eingabe werden Groß- und Kleinschreibung, Leerzeichen und Bindestriche ignoriert. Attraccess speichert nur Hashes der Codes, daher werden sie **nur einmal** angezeigt.

- Der Dialog bietet **Codes kopieren** und **.txt herunterladen**. Sie müssen **Ich habe diese Codes gespeichert** bestätigen, bevor Sie ihn schließen können.
- **Mein Konto → Zwei-Faktor-Authentifizierung** zeigt, wie viele Codes noch übrig sind.
- **Neue Wiederherstellungscodes erzeugen** braucht einen aktuellen Authenticator-Code und ersetzt alle alten Codes.
- Haben Sie TOTP vor der Einführung der Wiederherstellungscodes aktiviert, haben Sie keine, bis Sie sie erzeugen. Die Kontoseite zeigt dazu einen Hinweis.
- Zum Anmelden mit einem Code wählen Sie im Zwei-Faktor-Schritt **Wiederherstellungscode verwenden**. Ein benutzter Code ist verbraucht.
- Jede Verwendung löst eine Sicherheits-E-Mail aus („Ein Wiederherstellungscode wurde zur Anmeldung verwendet. Noch N Codes übrig"), unabhängig von Ihren Benachrichtigungseinstellungen.

> [!WARNING]
> Bewahren Sie Ihre Wiederherstellungscodes sicher und getrennt von Ihrem Smartphone auf, zum Beispiel in einem Passwortmanager. Verlieren Sie Authenticator-App und Codes, muss ein Administrator Ihre Anmeldung wiederherstellen (siehe unten).

## Wiederherstellung durch Administratoren

Hat ein Benutzer seine Authenticator-App verloren und keine Wiederherstellungscodes mehr, kann ein Administrator einen einmaligen **Admin-Wiederherstellungscode** ausstellen. Dafür ist die Berechtigung `users.two-factor.reset` (**Zwei-Faktor-Anmeldung wiederherstellen**) nötig, die die eingebaute Rolle **Administrator** besitzt. Siehe [Berechtigungen](user-management/permissions.md).

> [!WARNING]
> **Handeln Sie nie allein auf eine E-Mail- oder Chat-Anfrage hin. Prüfen Sie die Identität der Person persönlich oder per Karte.** Eine E-Mail oder Chat-Nachricht ist nie ein Identitätsnachweis (siehe [Prüfung per Karte](#prüfung-per-karte)). Attraccess selbst verschickt zur Wiederherstellung nichts per E-Mail: Der Code wird persönlich übergeben.

### Wiederherstellungscode ausstellen

1. Öffnen Sie den Benutzer unter **Benutzer**. Der Abschnitt **Zwei-Faktor-Anmeldung** zeigt, ob TOTP aktiv ist, wie viele Wiederherstellungscodes übrig sind und ob eine Anfrage offen oder ein Code aktiv ist (mit Ablaufzeit).
2. Klicken Sie auf **Zwei-Faktor-Anmeldung wiederherstellen**.
3. Wählen Sie die **Prüfmethode**:
   - **Persönlich** (Standard): „Ich habe den Ausweis der Person geprüft, oder ich kenne sie persönlich."
   - **Karte an einem Attractap**: siehe [Prüfung per Karte](#prüfung-per-karte)
4. Geben Sie einen **Grund** an (Pflicht, 10-500 Zeichen; Zeilenumbrüche und mehrere Leerzeichen zählen als ein Leerzeichen) und klicken Sie auf **Wiederherstellungscode ausstellen**.
5. Der Dialog zeigt den einmaligen Code **einmal** mit seiner Ablaufzeit. Er ist **30 Minuten** gültig. Übergeben Sie diesen Code persönlich. Er wird nirgendwohin gesendet.

Eine neue Wiederherstellung ersetzt eine offene Anfrage und einen früheren, unbenutzten Code; der Dialog weist darauf hin und nennt die Ablaufzeit dessen, was ersetzt wird. Beim Ausstellen passiert Folgendes:

- Alle Sitzungen des Benutzers werden beendet.
- Ein offener Link zum Zurücksetzen des Passworts wird ungültig.
- Der Benutzer wird benachrichtigt (E-Mail unabhängig von den Einstellungen, plus Push). Die Nachricht nennt den Administrator und enthält nie den Code.
- Die anderen Inhaber der Berechtigung werden benachrichtigt (Benachrichtigungskategorie **Kontosicherheit**, standardmäßig an für E-Mail, Push und Toast; in den Benachrichtigungseinstellungen anpassbar).
- Das Audit-Ereignis `two_factor_admin_reset` wird mit Methode, Grund und Genehmiger geschrieben.

API-Tokens und MCP-Freigaben werden **nicht** widerrufen.

### Was der Benutzer tut

1. Mit Benutzername und Passwort anmelden.
2. Im Zwei-Faktor-Schritt **Wiederherstellungscode verwenden** wählen und den Admin-Code eingeben. Er wird bei der Anmeldung verbraucht. Ein falscher oder abgelaufener Code schlägt fehl wie ein falscher Authenticator-Code und zählt auf die Brute-Force-Grenzen der Anmeldung.
3. Damit beginnt eine **Wiederherstellungssitzung**, und die App zeigt die Einrichtungssperre: „Richten Sie eine neue Authenticator-App ein. Ihre alte App funktioniert nicht mehr, sobald Sie fertig sind." In dieser Sitzung funktionieren nur Status, Einrichtung und Bestätigung der Zwei-Faktor-Authentifizierung, die Sitzungs-Endpunkte und das Lesen des eigenen Profils (dazu das Ändern von Sprache und Datums-/Zeitformat). Alles andere, etwa API-Tokens, das Ändern von E-Mail-Adresse oder Name oder das Löschen des Kontos, antwortet mit `403 TwoFactorSetupRequired`.
4. Der Benutzer klickt auf **Neue Authenticator-App einrichten**, scannt den QR-Code mit der neuen App, gibt einen Code daraus ein und klickt auf **Bestätigen & ersetzen**.

Bestätigt der Benutzer einen Code aus der neuen App:

- wird das alte TOTP ersetzt und die alten Wiederherstellungscodes werden gelöscht,
- werden **10 neue Wiederherstellungscodes** einmalig angezeigt,
- enden **alle** Sitzungen des Benutzers, auch die aktuelle; er meldet sich also mit der neuen App neu an,
- wird das Audit-Ereignis `two_factor_recovery_completed` geschrieben und eine Sicherheits-E-Mail gesendet.

Nur die mit dem Admin-Code geöffnete Sitzung (oder eine Sitzung, die der Benutzer mit einem Passkey öffnet) kann die neue App einrichten. Endet sie vor Abschluss der Einrichtung, muss ein Administrator einen neuen Code ausstellen, oder der Benutzer meldet sich mit der alten App an, falls er sie wiederfindet. Nur eine neue Authenticator-App schließt die Wiederherstellung ab; ein Passkey allein genügt nicht. Danach schlägt die App vor, zusätzlich einen Passkey hinzuzufügen.

Solange die Wiederherstellung offen ist, **bricht** eine Anmeldung mit der **alten** Authenticator-App oder mit einem eigenen Wiederherstellungscode sie ab: Alle Sitzungen des Benutzers enden, auch die Wiederherstellungssitzung, und die alte App bleibt gültig. Der Benutzer hat sein bisheriges Anmeldemittel wiedergefunden, also muss nichts ersetzt werden.

### Wann die Wiederherstellung abgelehnt wird

Jede Ablehnung lässt das Konto unverändert, der Dialog zeigt einen übersetzten Grund, und das Audit-Protokoll hält den Versuch als fehlgeschlagen mit dem Grund fest.

| Fall                                                                                          | Ergebnis                                                                                                                                                |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eigenes Konto                                                                                 | Abgelehnt (`TwoFactorRecoverySelfNotAllowed`). Bitten Sie einen anderen Administrator.                                                                  |
| SSO-Benutzer                                                                                  | Abgelehnt. Der Identity Provider kümmert sich um die Zwei-Faktor-Anmeldung.                                                                             |
| Zwei-Faktor nicht aktiviert                                                                   | Abgelehnt. Es gibt nichts wiederherzustellen.                                                                                                           |
| Deaktiviertes Konto                                                                           | Abgelehnt. Aktivieren Sie das Konto zuerst.                                                                                                             |
| Privilegierter Benutzer ohne berechtigten zweiten Administrator                               | Abgelehnt (`TwoFactorRecoveryNoApprover`). Nutzen Sie die [Server-Kommandozeile](#server-kommandozeile).                                                |
| Passwort per E-Mail zurückgesetzt in den letzten 7 Tagen                                      | Immer abgelehnt, auch mit einem zweiten Administrator. Die Meldung nennt das Datum, an dem die Sperre endet. Früher hilft nur die Server-Kommandozeile. |
| Passwort von einem Administrator gesetzt in den letzten 7 Tagen, Methode nicht **Persönlich** | Abgelehnt. In diesem Zeitraum ist nur **Persönlich** erlaubt.                                                                                           |
| Fehlende Berechtigung                                                                         | `403`                                                                                                                                                   |

### Freigabe durch einen zweiten Administrator

Ist der Zielbenutzer **privilegiert**, muss ein zweiter Administrator zustimmen. Privilegiert ist, wer eine wirksame Berechtigung außerhalb von `resources.*` besitzt; das gilt für jeden Administrator.

1. Der Dialog weist darauf hin, dass ein zweiter Administrator zustimmen muss. Das Bestätigen erstellt eine **offene Anfrage** (24 Stunden gültig). Es wird kein Code erzeugt und am Konto ändert sich nichts. Die anderen Inhaber der Berechtigung erhalten eine Benachrichtigung „Freigabe nötig".
2. Die Benutzerdetails zeigen die Anfrage mit **Genehmigen** und **Ablehnen**. Beides braucht eine kurze Notiz. Berechtigt sind Administratoren, die die Berechtigung besitzen, aktiviert sind und weder die anfragende Person noch der Zielbenutzer sind.
3. Nach der Genehmigung (24 Stunden gültig) klickt der anfragende Administrator auf **Wiederherstellungscode ausstellen** und bestätigt. Die Bestätigung nennt, was passiert: Alle Sitzungen des Benutzers enden, das Zurücksetzen des Passworts per E-Mail pausiert 7 Tage, und der Benutzer sowie die anderen Administratoren werden benachrichtigt. Alles oben Beschriebene gilt, und alle Prüfungen laufen erneut.

Gibt es keinen zweiten berechtigten Administrator, sagt der Dialog das und verweist auf die [Server-Kommandozeile](#server-kommandozeile).

Das Audit-Protokoll enthält `two_factor_admin_reset_requested`, `two_factor_admin_reset_approved` und `two_factor_admin_reset_rejected`, jede Entscheidung mit ihrer Notiz. Das Ereignis `two_factor_admin_reset` enthält den Genehmiger. Eine abgelehnte Genehmigung oder Ablehnung (etwa durch die anfragende Person oder für eine nicht mehr offene Anfrage) und eine Anfrage ohne berechtigten zweiten Administrator werden als fehlgeschlagen festgehalten.

### Prüfung per Karte

Statt einer persönlichen Prüfung weist sich der Benutzer mit seiner Karte an einem [Attractap](attractap/overview.md)-Leser aus.

1. Wählen Sie **Karte an einem Attractap** und einen gekoppelten Leser, der online ist. Die Methode wird nur angeboten, wenn der Benutzer mindestens eine **aktive AES-Karte** hat. Karten, die nur eine UID liefern, werden nicht akzeptiert, weil eine UID kopiert werden kann.
2. Klicken Sie auf **Kartenprüfung starten**. Der Leser ist **120 Sekunden** lang bereit. Ein Leser, der mit Registrierung, Zurücksetzen oder einer anderen Prüfung beschäftigt ist, antwortet mit `READER_BUSY`.
3. Der Benutzer hält seine Karte wie bei einer normalen Anmeldung an den Leser. Es ist keine Firmware-Änderung nötig. Nur eine authentifizierte Prüfung **der Karte dieses Benutzers** besteht.
4. Eine bestandene Prüfung ist einmalig verwendbar und **10 Minuten** gültig; der Dialog zeigt, bis wann. Ist die Prüfung beim Bestätigen schon verwendet oder abgelaufen, setzt der Dialog sie zurück, damit Sie eine neue starten können. Das Audit-Ereignis hält die Methode `card_tap` mit Leser- und Karten-ID fest.

### Passwort-Reset und Wiederherstellung

Beide Abläufe sind verknüpft, damit der eine nicht den anderen umgeht:

- **7 Tage nach dem Ausstellen eines Admin-Wiederherstellungscodes** ist das Zurücksetzen des Passworts per E-Mail gesperrt. `POST /users/reset-password` antwortet weiterhin gleich, sendet aber keinen Link. Der Benutzer erhält eine E-Mail, dass das Zurücksetzen bis zu einem Datum nicht verfügbar ist und er sich an einen Administrator wenden soll; Reset-Tokens werden abgelehnt. Administratoren können weiterhin ein Passwort setzen, und Benutzer können es angemeldet weiterhin ändern.
- Nach einem Passwort-Reset per E-Mail ist die Zwei-Faktor-Wiederherstellung **7 Tage** lang gesperrt.
- Hat ein Administrator das Passwort in den letzten 7 Tagen gesetzt, funktioniert nur die Methode **Persönlich**.

### Server-Kommandozeile

Für den letzten Administrator oder innerhalb einer 7-Tage-Sperre kann jemand mit Shell-Zugriff auf den Server einen Code ausstellen. Im Docker-Image:

```bash
node /app/dist/apps/api/scripts/recover-two-factor.mjs --user <username|id> --reason "<text>"
```

Aus einem Quellcode-Checkout:

```bash
pnpm nx run api:recover-two-factor -- --user <username|id> --reason "<text>"
```

Der Befehl braucht dieselbe `DATABASE_URL` wie die API (oder `--db`) und dasselbe Speicherverzeichnis, in dem das [Hauptgeheimnis](settings/security.md#hauptgeheimnis) liegt. Im Container von Attraccess ist beides vorhanden. Er:

- lehnt SSO-Benutzer und Benutzer ohne aktivierte Zwei-Faktor-Authentifizierung ab,
- ignoriert die Regeln zu privilegierten Benutzern, dem eigenen Konto und den 7 Tagen, weil nur jemand mit Shell-Zugriff auf den Server ihn ausführen kann,
- gibt den Code **einmal** aus (30 Minuten gültig) und beendet die Sitzungen des Benutzers,
- schreibt das Audit-Ereignis `two_factor_admin_reset` mit der Methode `server_cli` (ohne Akteur) und setzt dieselbe 7-Tage-Sperre für das Zurücksetzen des Passworts per E-Mail,
- benachrichtigt den Benutzer, wenn der Code eingelöst wird.

## Siehe auch

- [Anmeldung](end-user/login.md)
- [Mein Konto](end-user/account.md)
- [Berechtigungen](user-management/permissions.md)
