# Ersteinrichtung

<!-- llms-description: Die fünf Schritte beim ersten Start (Anwendung, E-Mail, Lizenz, Administrator, Bestätigung) und was Sie vor den ersten Mitgliedern zu Registrierung und Sichtbarkeit entscheiden. -->

Wenn Sie ein neues Attraccess zum ersten Mal öffnen, startet der Einrichtungsassistent von selbst. Er dauert etwa zehn Minuten.

![Erster Schritt der Ersteinrichtung](../../_media/app/de/setup-wizard-start.webp)

Legen Sie bereit:

- die Adresse, unter der Personen Attraccess öffnen werden
- die Zugangsdaten eines E-Mail-Kontos, von dem Attraccess senden darf
- sofern Sie Attraccess nicht [kostenlos](getting-started/overview.md#lizenzierung) nutzen dürfen: Ihren Lizenzschlüssel, falls Sie schon einen haben. Sie können eine Lizenz auch während der Einrichtung anfordern.

## Schritt 1: Anwendungseinstellungen

| Feld                            | Was Sie eintragen                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Anwendungs-URL**              | Die Adresse, die Personen eingeben, zum Beispiel `https://attraccess.example.com`. Links in E-Mails verwenden sie. |
| **Öffentliche Internet-URL**    | Nur, wenn Dienste von außen wie SumUp Attraccess unter einer anderen Adresse erreichen müssen                      |
| **Standardsprache des Systems** | Deutsch oder Englisch                                                                                              |

Die Adresse ist schon eingetragen: die gespeicherte, zum Beispiel auf einem balena-Gerät, sonst die aus Ihrem Browser. Meldet der Assistent, dass die Seite unter einer anderen Adresse geöffnet ist, ist das während der Einrichtung in Ordnung. Melden Sie sich danach unter der Anwendungs-URL an.

> [!WARNING]
> Passkeys gehören zu dieser Adresse. Ändert sie sich später, müssen sie neu registriert werden.

Klicken Sie auf **Weiter**.

## Schritt 2: E-Mail

Attraccess verschickt Bestätigungen, Einladungen und Links zum Zurücksetzen des Passworts per E-Mail.

![E-Mail-Schritt der Ersteinrichtung](../../_media/app/de/setup-wizard-email.webp)

Tragen Sie die Daten Ihres Mailservers ein und klicken Sie auf **Weiter**. Welche Werte Ihr Anbieter braucht, steht auf der Seite [E-Mail](setup/smtp-email.md). Attraccess schickt eine Testnachricht an die Absenderadresse; scheitert das, sehen Sie den Grund.

## Schritt 3: Lizenz

![Lizenz-Schritt der Ersteinrichtung](../../_media/app/de/setup-wizard-license.webp)

Der Assistent fragt, wie Sie Attraccess nutzen:

- **Private Hobbynutzung oder [kleine](getting-started/overview.md#größengrenze-für-gemeinnützige-organisationen) gemeinnützige Organisation mit rechtlichem Nachweis:** Klicken Sie auf **Ja, privat oder klein und gemeinnützig**, lesen Sie die kurze Zusammenfassung der Bedingungen (die vollständige Lizenz ist verlinkt) und bestätigen Sie mit **Ja, ich erfülle die Bedingungen**. Die kostenlose Community-Lizenz ist sofort aktiv.
- **Jede andere Nutzung, auch durch größere gemeinnützige Organisationen, mit Schlüssel:** Klicken Sie auf **Nein, andere Nutzung** und **Ja, Schlüssel eingeben**, fügen Sie Ihren **Lizenzschlüssel** ein und klicken Sie auf **Lizenz speichern**.
- **Jede andere Nutzung, ohne Schlüssel:** Klicken Sie auf **Nein, andere Nutzung** und **Nein**. Fordern Sie dann eine Lizenz an:
  1. Klicken Sie auf **E-Mail schreiben**. Die E-Mail enthält schon Ihre **Instanz-ID**; ergänzen Sie Ihre Organisation, was Sie brauchen und ob Sie kaufen oder 30 Tage testen möchten.
  2. Lassen Sie die Seite offen oder machen Sie weiter. Sobald wir Ihre Lizenz zugewiesen haben, kommt sie von selbst an.

  Ist der Lizenzserver ausgeschaltet oder nicht erreichbar, steht das in diesem Schritt. Sie erhalten dann einen Schlüssel per E-Mail und geben ihn hier ein.

Der Server startet eventuell kurz neu. Mehr zu den Bedingungen: [Lizenzierung](getting-started/overview.md#lizenzierung). Wie eine Lizenz zu Ihnen kommt: [Lizenzserver](installation/license-server.md#wie-lizenzen-ankommen).

### Ohne Lizenz

Klicken Sie auf **Ohne Lizenz fortfahren**, um die Einrichtung erst einmal abzuschließen. Sie können Ihren Administrator anlegen und sich anmelden. Bis eine Lizenz da ist, können Sie keine Maschinen, weiteren Benutzer oder Reader hinzufügen; ein Hinweis oben auf jeder Seite weist darauf hin. Administratoren können von dort eine Lizenz anfordern oder einen Schlüssel eingeben. Der Hinweis verschwindet von selbst, sobald die Lizenz aktiv ist.

## Schritt 4: Admin-Benutzer anlegen

Das ist Ihr eigenes Konto. Es darf alles.

![Administrator-Schritt der Ersteinrichtung](../../_media/app/de/setup-wizard-admin.webp)

1. Geben Sie Benutzername, E-Mail-Adresse und Passwort ein. Das Passwort braucht mindestens 12 Zeichen und darf nicht leicht zu erraten sein.
2. Klicken Sie auf **Admin-Konto anlegen**.

## Schritt 5: Fertig

1. Öffnen Sie die E-Mail von Attraccess und klicken Sie auf den Link darin.
2. Melden Sie sich an.

Keine E-Mail da? Klicken Sie auf **Etwas Falsches eingegeben? Admin-Daten korrigieren.** und prüfen Sie die Adresse. Bis die Adresse bestätigt ist, können Sie hier den Administrator korrigieren. Alles andere ändern Sie später unter **Einstellungen**.

> [!TIP]
> Läuft Attraccess hinter einem Reverse Proxy, stellen Sie jetzt unter **Einstellungen → Sicherheit** die [vertrauenswürdigen Proxys](settings/security.md#reverse-proxies-und-die-echte-client-ip) ein. Dann sieht es die Adressen Ihrer Besucher.

## Standardrichtlinie für Registrierung und Sichtbarkeit

Entscheiden Sie diese beiden Punkte, bevor Sie anderen von Ihrem Attraccess erzählen:

| Frage                                  | Am Anfang                                                                                              | Wo Sie es ändern                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Wer darf ein Konto erstellen?          | **Alle**, mit jeder E-Mail-Adresse                                                                     | **Einstellungen** > **Sicherheit** > **Erlaubte Registrierungs-Domains**  |
| Wer sieht, welche Maschinen Sie haben? | Man sieht nur Maschinen, in die man eingewiesen ist, und Maschinen, die man unter Aufsicht nutzen darf | **Einstellungen** > **Allgemein** > **Wer die Maschinenliste sehen darf** |

> [!WARNING]
> Wenn sich alle registrieren dürfen **und** alle jede Maschine sehen, können Fremde Ihre komplette Geräteliste lesen.

Mehr dazu: [Personen registrieren sich selbst](user-management/creating-users.md#personen-registrieren-sich-selbst) und [Sichtbarkeit der Maschinenliste](settings/overview.md#sichtbarkeit-der-maschinenliste).

## Nächste Schritte

Nicht sicher, was Sie brauchen? Die [Empfehlungen](best-practices/overview.md) zeigen, wie Sie klein anfangen und was jede Werkstatt tun sollte.

1. [Ihre erste Maschine anlegen](resources/creating-resources.md)
2. [Personen einladen](user-management/creating-users.md)
3. [Eine zweite Person zum Administrator machen](user-management/permissions.md#die-rolle-administrator)
4. [Single Sign-on einrichten](user-management/sso-overview.md), falls Ihre Organisation es anbietet
