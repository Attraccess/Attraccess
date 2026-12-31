# Systemeinstellungen

<!-- llms-description: Übersicht der Einstellungen für Administratoren: wo welche Einstellung steht, Anwendungseinstellungen, Lizenzschlüssel und wer Maschinen und ihre Nutzung sieht. -->

Unter **Einstellungen** in der Seitenleiste legen Administratoren fest, wie Attraccess für alle arbeitet. Die Seite ist ein Verzeichnis: Wählen Sie einen Bereich, oder tippen Sie den gesuchten Begriff in **Einstellung suchen…**.

![Die Einstellungsseite mit ihren Bereichen in den Gruppen Instanz, Zugang und Betrieb](../../_media/app/de/settings-directory.webp)

Sie sehen nur die Bereiche, die Sie öffnen dürfen. Die meisten brauchen die Berechtigung **Systemeinstellungen verwalten**. Siehe [Berechtigungen](user-management/permissions.md).

## Was in welchem Bereich steht

| Bereich                      | Was Sie dort tun                                                                                                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Allgemein**                | Adressen, Sprache, [Upload-Größe](#adresse-uploads-und-bild-cache), [Lizenzschlüssel](#lizenzschlüssel), [wer Maschinen sieht](#sichtbarkeit-der-maschinenliste) und deren Nutzung |
| **E-Mail**                   | Einen [Mailserver](setup/smtp-email.md) verbinden und die [E-Mail-Vorlagen](setup/email-templates.md) bearbeiten                                                                   |
| **Nachrichten**              | [Grenzen für Nachrichten](#grenzen-für-nachrichten-und-push-schlüssel) und die Schlüssel für Push-Benachrichtigungen                                                               |
| **Über**                     | Version, verfügbares Update und Kennzahlen dieser Instanz                                                                                                                          |
| **Sicherheit**               | Zwei-Faktor-Pflicht, Registrierung, Passwortregeln, [Verbindungen](settings/security.md#zugelassene-websites), [Netzwerkbeschränkung](settings/security.md#netzwerkbeschränkung)   |
| **Attractap-Sicherheit**     | [Sicherheit der Kartenleser](attractap/reader-security.md)                                                                                                                         |
| **Rollen**                   | [Rollen und ihre Berechtigungen](user-management/permissions.md)                                                                                                                   |
| **Single Sign-on**           | [Anmeldung mit einem Konto von anderswo](user-management/sso-overview.md) (braucht **SSO verwalten**)                                                                              |
| **Überwachung**              | Schlüssel und Schalter für die [technische Überwachung](monitoring/setup.md)                                                                                                       |
| **RFID-Kartenregistrierung** | Wie [Karten eingerichtet werden](attractap/rfid-cards.md)                                                                                                                          |
| **Auditprotokoll**           | [Wer was wann geändert hat](settings/audit-log.md)                                                                                                                                 |
| **Plugins**                  | [Plugins installieren und aktualisieren](plugins/installing-plugins.md) (braucht **Plugins verwalten**)                                                                            |

Plugins können eigene Bereiche mit ihrem Namen ergänzen, zum Beispiel **Matter**, **Shelly** oder **WAGO**. Dort steht, was das ganze Plugin betrifft. Seine Geräte finden Sie auf den [Geräteseiten](devices/overview.md#die-seite-eines-geräts).

> [!TIP]
> Eine Änderung gilt erst, wenn Sie in der Leiste unten auf der Seite auf **Speichern** klicken. Einiges, zum Beispiel Lizenzschlüssel, gilt sofort.

## Anwendungseinstellungen

Öffnen Sie **Einstellungen → Allgemein**.

![Der Bereich Allgemein mit den Adressen und der Standardsprache](../../_media/app/de/settings-general.webp)

| Einstellung                     | Wofür sie da ist                                                                                                                                                     |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Anwendungs-URL**              | Die Adresse, unter der Attraccess geöffnet wird. Links in E-Mails werden daraus gebildet.                                                                            |
| **Öffentliche Internet-URL**    | Nur nötig, wenn Zahlungsdienste wie SumUp Attraccess unter einer anderen Adresse erreichen.                                                                          |
| **Standardsprache des Systems** | Deutsch oder Englisch für alle ohne eigene Sprache. Die Sprache, die eine Person gewählt hat, oder die ihres Browsers geht vor. Auch die Reader richten sich danach. |

> [!WARNING]
> **Eine neue Anwendungs-URL hat Folgen.** Passkeys müssen neu registriert werden, SSO-Anbieter brauchen die neuen Callback-Adressen, und Lizenzen sind an die Adresse gebunden. Richten Sie zuerst die neue Adresse ein und ändern Sie sie dann hier.

### Adresse, Uploads und Bild-Cache

| Einstellung                            | Am Anfang | Wofür sie da ist                                                                                                                                                                                                                                         |
| -------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Separate Adresse der Weboberfläche** | leer      | Nur, wenn die Webseiten unter einer anderen Adresse als der Anwendungs-URL laufen. Sie ist eine [zugelassene Website](settings/security.md#zugelassene-websites) und das Ziel nach dem Abmelden mit SSO und für die Zustimmungsseite von KI-Assistenten. |
| **Maximale Upload-Größe (MB)**         | 10        | Das größte Bild, das hochgeladen werden kann, höchstens 100 MB                                                                                                                                                                                           |
| **Bild-Cache (Tage)**                  | 7         | Wie lange Browser hochgeladene Bilder behalten dürfen, höchstens 365 Tage                                                                                                                                                                                |

### Zahlungen und Abrechnung ausblenden

Kostet die Nutzung bei Ihnen nichts, schalten Sie **Zahlungen und Abrechnung ausblenden** ein. Der Menüpunkt **Zahlungen**, Guthaben, Preise, Kosten in Projekten und die Kosten-E-Mail nach einer Sitzung verschwinden dann für alle, auch auf den Readern. Reader zeigen es nach der nächsten Anmeldung, bereits geöffnete Seiten nach dem Neuladen.

> [!WARNING]
> Ausblenden schaltet die Abrechnung nicht ab. Hinterlegte Preise werden weiter berechnet, und wer zu wenig Guthaben hat, kann keine Sitzung starten. Setzen Sie die Preise vorher auf 0.

Nur was Attraccess braucht, bevor es seine Datenbank öffnen kann, und einige technische Optionen sind [Umgebungsvariablen](installation/environment-variables.md).

## Lizenzschlüssel

Unter **Allgemein** zeigt **Lizenzschlüssel** jeden Schlüssel, was er freischaltet und wie lange er gilt. Der [Lizenzserver](installation/license-server.md) kann Schlüssel von selbst liefern.

![Lizenzschlüssel und die Karte Lizenzserver](../../_media/app/de/settings-licenses.webp)

So fügen Sie einen Schlüssel hinzu:

1. Öffnen Sie **Einstellungen → Allgemein** und gehen Sie zu **Lizenzschlüssel**.
2. Klicken Sie auf **Lizenzschlüssel hinzufügen** und fügen Sie den Schlüssel ein. Wenn Sie [Attraccess kostenlos nutzen dürfen](getting-started/overview.md#lizenzierung), klicken Sie stattdessen auf **Community-/Non-Profit-Lizenz verwenden**.
3. Attraccess prüft den Schlüssel. Ist er ungültig oder abgelaufen, sehen Sie den Grund, und es wird nichts gespeichert.

Bewahren Sie eine eigene Kopie auf: Ein gespeicherter Schlüssel wird nie wieder angezeigt. Die Liste zeigt nur einen kurzen Fingerabdruck.

| Abzeichen     | Woher der Schlüssel kommt                               | Entfernen                       |
| ------------- | ------------------------------------------------------- | ------------------------------- |
| **Manuell**   | Sie haben ihn hier hinzugefügt. Bis zu 20 sind möglich. | **Entfernen** im Menü der Zeile |
| **Verwaltet** | Vom Lizenzserver. Zählt nicht zu den 20.                | Verschwindet von selbst         |

**Mehrere Schlüssel ergänzen sich:**

- Sie können jedes Modul nutzen, das einer der Schlüssel freischaltet.
- Bei der Zahl der Benutzer und Ressourcen zählt der großzügigste Schlüssel. Die Grenze 0 bedeutet unbegrenzt, ebenso eine Grenze, die kein Schlüssel setzt.
- Ein abgelaufener oder ungültiger Schlüssel ist in der Liste markiert und gewährt nichts. Die anderen gelten weiter.

> [!WARNING]
> Sind Schlüssel gespeichert, aber keiner davon ist gültig, startet Attraccess nicht.

Entscheidet eine Änderung darüber, ob ein Plugin laufen darf, startet Attraccess von selbst neu. Siehe [Lizenz fehlt](plugins/installing-plugins.md#lizenz-fehlt).

### Lizenzserver

Die Karte **Lizenzserver** zeigt, ob die Verbindung steht, wann sie zuletzt genutzt wurde und den letzten Fehler. **Jetzt synchronisieren** fragt sofort nach neuen Schlüsseln. Die Karte sagt auch, ob täglich ein Nutzungsbericht gesendet wird; [diese Seite](installation/license-server.md) erklärt, was darin steht und wie Sie ihn abschalten. Attraccess arbeitet weiter, solange der Server nicht erreichbar ist.

## Sichtbarkeit der Maschinenliste

Unter **Allgemein** legt **Wer die Maschinenliste sehen darf** fest, wer erfährt, welche Maschinen Sie haben. Sehen alle sie, entdecken neue Mitglieder, was es zu lernen gibt. Sonst erfahren Fremde nicht, was es zu stehlen gibt. [Unser Rat](best-practices/security.md#wer-was-sieht)

```mermaid
flowchart TD
  accTitle: Wer eine Maschine sieht
  open[Jemand öffnet die Maschinenliste] --> manager{Verwaltet Maschinen?}
  manager -- Ja --> sees[Sieht die Maschine]
  manager -- Nein --> mode{Wer die Maschinenliste sehen darf}
  mode -- Alle mit Ressourcen lesen --> sees
  mode -- Nur eingewiesene Personen --> intro{Eingewiesen, oder beaufsichtigte Nutzung möglich?}
  intro -- Ja --> sees
  intro -- Nein --> hidden[Sieht sie nicht]
```

| Option                                         | Wer eine Maschine sieht                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Alle mit „Ressourcen lesen“**                | Alle mit der Berechtigung **Ressourcen lesen** sehen alle Maschinen.                                                                                                                                                                                               |
| **Nur in eine Maschine eingewiesene Personen** | Personen sehen Maschinen, in die sie eingewiesen sind, in die sie einweisen, die sie warten oder gerade nutzen, direkt oder über eine Gruppe. Maschinen mit [beaufsichtigter Nutzung](resources/introductions.md#beaufsichtigungsmodus) bleiben für alle sichtbar. |

Neue Installationen starten mit **Nur in eine Maschine eingewiesene Personen**. Wer **Ressourcen bearbeiten** oder **Ressourcen-Zugriff verwalten** hat, sieht immer alle Maschinen. Ohne Anmeldung sieht niemand Maschinen.

Eine verborgene Maschine fehlt in allen Listen, in Gruppen, auf dem Dashboard und in Nachrichten. Wer ihre Adresse öffnet oder ihr QR-Etikett scannt, sieht „nicht gefunden“.

> [!NOTE]
>
> - Ist eine Einweisung bis zur Nachschulung blockiert, sieht die Person die Maschine weiter. Wird die Einweisung widerrufen, verschwindet sie.
> - Eine Rolle, die Ressourcen erstellen oder löschen darf, braucht auch **Ressourcen bearbeiten**. Sonst sehen ihre Mitglieder die gerade angelegte Maschine nicht.
> - Konten ohne **Ressourcen lesen** haben immer die eingeschränkte Ansicht.
> - Kiosk-Konten sind normale Konten: Weisen Sie sie ein, oder geben Sie ihnen **Ressourcen bearbeiten**.

Diese Stellen zeigen Maschinen unabhängig von dieser Einstellung:

- **[Statuswände](plugins/status-wall/overview.md):** Alle mit dem Link sehen, was für die Wand eingerichtet wurde.
- **[Reservierungen](plugins/reservations/using-reservations.md):** Eigene Buchungen auf einer später verborgenen Maschine bleiben für Sie sichtbar.
- **Projekte:** Mitglieder sehen die Maschinen, die im Projekt genutzt wurden.
- **Berichte:** Exporte umfassen alle Maschinen.
- **Reader-Anzeigen und Benachrichtigungen von Plugins** werden nicht eingeschränkt.

> [!WARNING]
> Plugins aus anderen Quellen befolgen diese Einstellung nur, wenn ihre Entwickler das [eingebaut haben](plugins/developing-plugins.md#sichtbarkeit-von-maschinen). Prüfen Sie sie, bevor Sie sich darauf verlassen.

## Sichtbarkeit der Ressourcennutzung

Unter **Allgemein** legt **Wer die Ressourcennutzung sehen darf** fest, wer sieht, welche Maschinen in Benutzung sind und von wem. Das hilft, eine freie Maschine zu finden oder sich abzusprechen, zeigt aber auch, wann jemand arbeitet.

| Option                                         | Wer die Nutzung sieht                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Alle mit „Ressourcen lesen“** (Standard)     | Alle mit der Berechtigung **Ressourcen lesen**                                                                                                                            |
| **Nur in die Ressource eingewiesene Personen** | Eingewiesene Personen (direkt oder über eine Gruppe), Einweiser und Wartende der Ressource sowie alle mit **Ressourcen bearbeiten** oder **Ressourcen-Zugriff verwalten** |

Bei der zweiten Option finden alle anderen die Maschine weiter in der Liste, sehen aber nicht, ob sie benutzt wird. Auch der Gesamtwert ihrer [Zähler](flows/energy-metering.md) bleibt ihnen verborgen, denn eine steigende Zahl würde es verraten. Erlaubt die Maschine [beaufsichtigte Nutzung](resources/introductions.md#beaufsichtigungsmodus), sehen sie **Verfügbar** oder **In Benutzung**, ohne Namen.

Die eigene Sitzung sehen Sie immer. Die Namen der Einweiser und Wartenden bleiben sichtbar, damit man weiß, wen man fragen kann. E-Mail-Adressen werden nie angezeigt.

## Grenzen für Nachrichten und Push-Schlüssel

**Einstellungen → Nachrichten** verhindert, dass jemand andere mit [Nachrichten](end-user/messages.md) überschüttet: Standardmäßig kann eine Person pro Minute 30 Nachrichten senden und 10 neue Unterhaltungen beginnen.

> [!WARNING]
> **Schlüssel neu erzeugen** und **Eigene Schlüssel verwenden** auf dieser Seite schalten die Push-Benachrichtigungen für alle aus. Jede Person muss sie dann auf jedem Gerät wieder einschalten. Normalerweise brauchen Sie das nie.

## Version und Updates

**Einstellungen → Über** zeigt Ihre Version und ob es eine neuere gibt. So installieren Sie sie: [Aktualisierung](installation/updating.md).

![Der Bereich Über mit Version, Update-Status und Systemübersicht](../../_media/app/de/settings-about.webp)

## Siehe auch

- [Sicherheit](settings/security.md)
- [Audit-Protokoll](settings/audit-log.md)
- [Systemwarnungen](settings/system-alerts.md)
- [Erscheinungsbild](setup/branding.md)
- [Umgebungsvariablen](installation/environment-variables.md): Einstellungen, die auf dem Server gemacht werden
