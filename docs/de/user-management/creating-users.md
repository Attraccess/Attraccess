# Benutzer anlegen

<!-- llms-description: Die vier Wege zu einem Konto (Einladung, CSV-Import, Selbstregistrierung, Single Sign-on) und was ein Konto kann, bevor seine E-Mail-Adresse bestätigt ist. -->

Es gibt vier Wege zu einem Konto. Wenige Personen laden Sie einzeln ein. Für einen ganzen Kurs importieren Sie eine Liste. In einer offenen Werkstatt lassen Sie die Leute sich selbst registrieren. Hat Ihre Organisation einen eigenen Anmeldedienst, nutzen Sie den. Sie können alle Wege nebeneinander nutzen.

```mermaid
flowchart TD
  accTitle: Vier Wege zu einem Konto
  A["Sie laden eine Person ein"] --> K["Konto mit der Rolle Benutzer"]
  B["Sie importieren eine CSV-Liste"] --> K
  C["Person registriert sich auf der Registrierungsseite"] --> K
  D["Person meldet sich per SSO an"] --> K
  K --> R["Sie geben bei Bedarf weitere Rollen"]
```

Jedes neue Konto erhält die Rolle **Benutzer**: Damit kann man sich anmelden und Maschinen sehen, aber nichts verwalten. Für mehr [geben Sie der Person eine Rolle](user-management/permissions.md#einem-benutzer-eine-rolle-geben).

## Eine Person einladen

Sie brauchen die Berechtigung **Benutzer erstellen**, und der [E-Mail-Versand](setup/smtp-email.md) muss eingerichtet sein.

![Einladungsdialog mit ausgefülltem Benutzernamen, Namen und E-Mail](../../_media/app/de/users-invite.webp)

1. Öffnen Sie **Benutzer** in der Seitenleiste.
2. Klicken Sie auf **Benutzer einladen**.
3. Geben Sie Benutzername und E-Mail-Adresse ein. Vor- und Nachname sind freiwillig.
4. Klicken Sie auf **Einladen**.

Die Person erhält eine E-Mail mit einem Link und wählt dort ein Passwort. Damit ist auch die E-Mail-Adresse bestätigt.

## Viele Personen aus einer CSV-Datei einladen

![CSV-Import, die Spalten der Datei sind den Feldern zugeordnet](../../_media/app/de/users-invite-csv.webp)

1. Klicken Sie auf **Benutzer einladen** und öffnen Sie den Reiter **CSV-Import**.
2. Klicken Sie auf **Datei auswählen**. Die erste Zeile der Datei muss die Spaltennamen enthalten.
3. Wählen Sie, in welcher Spalte die E-Mail-Adresse und in welcher der Benutzername steht. Beide sind Pflicht.
4. Freiwillig: Wählen Sie die Spalten für Vorname, Nachname und Rolle.
5. Prüfen Sie die Vorschau und klicken Sie auf **Einladen**.

Hat eine Zeile einen Fehler, etwa einen vergebenen Benutzernamen, wird niemand eingeladen, und eine Tabelle zeigt Zeilen und Gründe. Korrigieren Sie die Datei, oder klicken Sie auf **Fehlgeschlagene Zeilen überspringen und einladen**.

In der **Rollenspalte** steht der Schlüssel einer Rolle, zum Beispiel `resource-manager` (siehe [Rollen](user-management/permissions.md#mitgelieferte-rollen)). Dafür brauchen Sie die Berechtigung **Benutzerrollen verwalten**, und Sie können nur Rollen vergeben, deren Berechtigungen Sie selbst haben.

## Personen registrieren sich selbst

![Registrierungsformular auf der Registrierungsseite](../../_media/app/de/users-register.webp)

1. Die Person öffnet die Anmeldeseite und klickt auf **Konto erstellen**. Sie können ihr auch direkt die Seite zur Registrierung schicken: die Adresse von Attraccess, gefolgt von `/register`.
2. Sie füllt das Formular aus und klickt auf **Konto erstellen**.
3. Sie klickt auf den Link in der Bestätigungs-E-Mail. Vorher ist keine Anmeldung möglich.

Wer sich registrieren darf, legen Sie unter **Einstellungen** > **Sicherheit** > **Erlaubte Registrierungs-Domains** fest:

![Einstellung für die erlaubten Registrierungs-Domains](../../_media/app/de/users-signup-domains.webp)

| Liste                     | Wer sich registrieren kann                                    |
| ------------------------- | ------------------------------------------------------------- |
| `*` (Standard)            | Alle, mit jeder E-Mail-Adresse                                |
| Eine oder mehrere Domains | Nur Personen mit einer E-Mail-Adresse dieser Domains          |
| Leer                      | Niemand. Einladungen und Single Sign-on funktionieren weiter. |

## Konten durch Single Sign-on

Mit [Single Sign-on](user-management/sso-overview.md) entsteht das Konto bei der ersten Anmeldung. Der Name kommt vom Anmeldedienst Ihrer Organisation und wird bei jeder Anmeldung aktualisiert.

## Benutzernamen, Namen und Passwörter

- **Benutzername:** 3 bis 32 Buchstaben, Ziffern, Unterstriche, Bindestriche und Punkte.
- **Vor- und Nachname:** freiwillig, je höchstens 100 Zeichen. Wo es einen Namen gibt, zeigt Attraccess ihn anstelle des Benutzernamens.
- **Passwort:** mindestens 12 Zeichen, nicht leicht zu erraten, nicht aus einem Datenleck bekannt und dem Benutzernamen oder der E-Mail-Adresse nicht ähnlich. Diese Regeln ändern Sie unter **Einstellungen** > **Sicherheit**.

Begrenzt Ihre Lizenz die Zahl der Benutzer, können Sie niemanden mehr einladen, sobald die Grenze erreicht ist.

## Was ein Konto vor der Bestätigung der E-Mail-Adresse erreicht

- **Mit Passwort registriert:** nichts. Die Person kann nur die Adresse bestätigen, eine neue E-Mail anfordern, die Adresse korrigieren oder das Passwort zurücksetzen.
- **Durch Single Sign-on entstanden:** Das Konto funktioniert sofort, auch wenn der Anmeldedienst die Adresse als unbestätigt meldet.
- **Adresse später geändert:** Die Anmeldung mit Passwort oder Passkey ist gesperrt, bis die neue Adresse bestätigt ist. Offene Sitzungen, API-Tokens und Single Sign-on funktionieren weiter.

## Siehe auch

- [Benutzerverwaltung](user-management/overview.md)
- [Rollen und Berechtigungen](user-management/permissions.md)
- [Standardrichtlinie für Registrierung und Sichtbarkeit](setup/first-time-setup.md#standardrichtlinie-für-registrierung-und-sichtbarkeit)
