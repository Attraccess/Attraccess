# Zwei-Faktor-Authentifizierung

<!-- llms-description: Zwei-Faktor-Anmeldung einschalten, Wiederherstellungscodes aufbewahren, sie für Mitglieder vorschreiben und helfen, wenn jemand die Authenticator-App verloren hat. -->

Mit der Zwei-Faktor-Authentifizierung (2FA) melden Sie sich mit Ihrem Passwort **und** einem sechsstelligen Code aus einer App auf Ihrem Handy an. Ein gestohlenes Passwort allein nützt dann nichts mehr.

Sie brauchen eine Authenticator-App, zum Beispiel Google Authenticator, Microsoft Authenticator oder die Ihres Passwortmanagers.

## Einschalten

![Einrichtung der Zwei-Faktor-Authentifizierung mit dem Code zum Scannen](../../_media/app/de/two-factor-setup.webp)

1. Öffnen Sie Ihre [Kontoseite](end-user/account.md) und wählen Sie **Zwei-Faktor-Authentifizierung**.
2. Klicken Sie auf **2FA aktivieren**.
3. Scannen Sie den Code auf dem Bildschirm mit Ihrer App. Klappt das nicht, tippen Sie den **Manuellen Schlüssel** ein.
4. Geben Sie die sechs Ziffern aus der App ein und klicken Sie auf **Bestätigen & aktivieren**.
5. Speichern Sie Ihre [Wiederherstellungscodes](#wiederherstellungscodes). Sie sehen sie nur jetzt.

Ab jetzt fragt Attraccess bei der Anmeldung nach einem Code, ebenso wenn Sie Ihr Passwort oder Ihre E-Mail-Adresse ändern.

Zum Ausschalten geben Sie an derselben Stelle einen aktuellen Code ein und klicken auf **2FA deaktivieren**. Dabei werden auch Ihre Wiederherstellungscodes gelöscht.

## Wiederherstellungscodes

Sie erhalten **10 Wiederherstellungscodes** für den Tag, an dem Sie Ihr Handy nicht dabeihaben. Mit jedem können Sie sich einmal anmelden.

- Klicken Sie auf **Codes kopieren** oder **.txt herunterladen** und bewahren Sie die Codes getrennt vom Handy auf, zum Beispiel in einem Passwortmanager.
- Zum Einlösen klicken Sie auf **Wiederherstellungscode verwenden**, wenn Attraccess nach den sechs Ziffern fragt. Bei jedem eingelösten Code erhalten Sie eine E-Mail.
- Ihre Kontoseite zeigt, wie viele übrig sind. **Neue Wiederherstellungscodes erzeugen** ersetzt alle alten und braucht einen Code aus der App.

> [!NOTE]
> Ein Wiederherstellungscode ersetzt die App nicht. Ist Ihr Handy endgültig weg, bitten Sie einen Administrator, [Ihre Anmeldung wiederherzustellen](#wiederherstellung-durch-administratoren). Vor einem Handywechsel schalten Sie 2FA mit dem alten Gerät aus und mit dem neuen wieder ein.

## Wer 2FA verwenden muss

Das legen Sie unter **Einstellungen** > **Sicherheit** > **Zwei-Faktor-Anforderung** fest. Sie brauchen die Berechtigung **Systemeinstellungen verwalten**.

| Auswahl                          | Wer 2FA nutzen muss                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Optional**                     | Niemand. Alle können sie einschalten.                                                                        |
| **Erforderlich für Admins**      | Alle mit einer [Berechtigung](user-management/permissions.md#alle-berechtigungen) außerhalb von „Ressourcen“ |
| **Erforderlich für alle Nutzer** | Alle                                                                                                         |

Wer noch keine 2FA hat, richtet sie bei der nächsten Anmeldung ein.

## Jemand hat die App verloren

```mermaid
flowchart TD
  accTitle: Was zu tun ist, wenn die Authenticator-App fehlt
  A["App nicht zur Hand"] --> B{"Ist das Handy endgültig weg?"}
  B -->|Nein| C["Mit einem Wiederherstellungscode anmelden"]
  B -->|Ja| D["Administrator prüft, wer es ist"]
  D --> E{"Mitglied oder Administrator?"}
  E -->|Mitglied| G["Einmaliger Code, 30 Minuten gültig"]
  E -->|Administrator| F["Zweiter Administrator genehmigt"]
  F --> G
  G --> H["Person meldet sich an und richtet die neue App ein"]
```

## Wiederherstellung durch Administratoren

Ist das Handy endgültig weg oder kein Wiederherstellungscode mehr übrig, gibt ein Administrator einen einmaligen Code aus. Damit kann die Person eine neue App einrichten. Sie brauchen dafür die Berechtigung **Zwei-Faktor-Anmeldung wiederherstellen**, die der **Administrator** hat.

> [!WARNING]
> **Handeln Sie nie allein auf eine E-Mail oder Chat-Nachricht hin.** Prüfen Sie persönlich, wer die Person ist, oder mit ihrer Karte an einem Reader.

![Dialog zum Wiederherstellen der Zwei-Faktor-Anmeldung](../../_media/app/de/two-factor-recover.webp)

1. Öffnen Sie die Person unter **Benutzer**.
2. Klicken Sie bei **Zwei-Faktor-Anmeldung** auf **Öffnen** (auf einem schmalen Bildschirm auf die Kachel **Zwei-Faktor**), dann auf **Zwei-Faktor-Anmeldung wiederherstellen**.
3. Wählen Sie, wie Sie die Identität geprüft haben: **Persönlich** oder **Karte an einem Attractap**.
4. Geben Sie einen **Grund** ein (mindestens 10 Zeichen).
5. Klicken Sie auf **Wiederherstellungscode ausstellen** und geben Sie der Person den Code persönlich. Er wird einmal angezeigt und gilt 30 Minuten.

Die Person wird überall abgemeldet und erhält eine E-Mail. Auch die anderen Administratoren werden informiert.

### Was die Person tut

1. Mit Benutzername und Passwort anmelden.
2. Auf **Wiederherstellungscode verwenden** klicken und den Code eingeben.
3. Auf **Neue Authenticator-App einrichten** klicken, den Code scannen und die sechs Ziffern eingeben.
4. Auf **Bestätigen & ersetzen** klicken und die 10 neuen Wiederherstellungscodes speichern.
5. Mit der neuen App neu anmelden.

Bis dahin funktioniert nichts anderes. Taucht die alte App inzwischen wieder auf, bricht eine Anmeldung damit (oder mit einem alten Wiederherstellungscode) die Wiederherstellung ab.

### Die Karte prüfen

Statt eines Ausweises kann die Person ihre Karte an einen [Attractap](attractap/overview.md)-Reader halten.

1. Wählen Sie **Karte an einem Attractap** und ein Lesegerät, das online ist.
2. Klicken Sie auf **Kartenprüfung starten**.
3. Die Person hält ihre Karte innerhalb von zwei Minuten an den Reader. Danach haben Sie zehn Minuten Zeit, den Code auszustellen.

Dafür ist eine aktive verschlüsselte Karte nötig. Einfache Karten, die nur ihre Nummer senden, werden nicht akzeptiert, weil sie sich kopieren lassen.

### Genehmigung durch einen zweiten Administrator

Zählt die Person als Admin (siehe [oben](#wer-2fa-verwenden-muss)), muss ein zweiter Administrator zustimmen:

1. Sie klicken auf **Genehmigung anfragen**, statt den Code auszustellen.
2. Ein anderer Administrator öffnet innerhalb von 24 Stunden die Seite der Person, klickt neben **Zwei-Faktor-Anmeldung** auf **Öffnen** (auf einem schmalen Bildschirm auf die Kachel **Zwei-Faktor**), dann auf **Genehmigen** oder **Ablehnen**, und schreibt eine kurze Notiz.
3. Sie öffnen innerhalb von weiteren 24 Stunden dieselbe Stelle und klicken auf **Wiederherstellungscode ausstellen**.

### Wann es abgelehnt wird

| Situation                                                                   | Was Sie tun                                                                                                          |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Es ist Ihr eigenes Konto                                                    | Bitten Sie einen anderen Administrator                                                                               |
| Die Person nutzt Single Sign-on                                             | Ihr Anmeldedienst muss helfen                                                                                        |
| Das Konto ist deaktiviert                                                   | Aktivieren Sie es zuerst                                                                                             |
| Es gibt keinen zweiten Administrator                                        | Nutzen Sie den [Befehl auf dem Server](#wiederherstellung-auf-dem-server)                                            |
| Die Person hat in den letzten 7 Tagen ihr Passwort per E-Mail zurückgesetzt | Warten Sie bis zum angezeigten Datum, oder nutzen Sie den [Befehl auf dem Server](#wiederherstellung-auf-dem-server) |
| Ein Administrator hat in den letzten 7 Tagen das Passwort festgelegt        | Nur **Persönlich** ist möglich, nicht die Karte                                                                      |

Nach einem ausgestellten Code kann die Person ihr Passwort 7 Tage lang nicht per E-Mail zurücksetzen. So genügt ein gestohlenes Postfach nicht, um ein Konto zu übernehmen.

### Wiederherstellung auf dem Server

Für den letzten Administrator kann jemand mit Zugang zum Server den Code erzeugen. Mit Docker Compose:

```bash
docker compose exec attraccess node /app/dist/apps/api/scripts/recover-two-factor.mjs --user <Benutzername> --reason "<Grund>"
```

Der Code erscheint einmal und gilt 30 Minuten. Der Befehl überspringt die Genehmigung und die 7-Tage-Fristen, funktioniert aber nicht für Personen mit Single Sign-on.

## Siehe auch

- [Anmeldung](end-user/login.md)
- [Mein Konto](end-user/account.md)
- [Audit-Protokoll](settings/audit-log.md): dort steht jede Wiederherstellung
