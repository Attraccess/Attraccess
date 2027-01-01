# Systemeinstellungen

<!-- llms-description: Übersicht der Einstellungen für Administratoren: wo welche Einstellung steht, Anwendungseinstellungen, Lizenz und wer Maschinen und ihre Nutzung sieht. -->

Unter **Einstellungen** in der Seitenleiste legen Administratoren fest, wie Attraccess für alle arbeitet. Die Seite ist ein Verzeichnis: Wählen Sie einen Bereich, oder tippen Sie den gesuchten Begriff in **Einstellung suchen…**.

![Die Einstellungsseite mit ihren Bereichen in den Gruppen Instanz, Zugang und Betrieb](../../_media/app/de/settings-directory.webp)

Sie sehen nur die Bereiche, die Sie öffnen dürfen. Die meisten brauchen die Berechtigung **Systemeinstellungen verwalten**. Siehe [Berechtigungen](user-management/permissions.md).

## Was in welchem Bereich steht

| Bereich                      | Was Sie dort tun                                                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Allgemein**                | Adressen, Sprache, [Upload-Größe](#adresse-uploads-und-bild-cache), [wer Maschinen sieht](#sichtbarkeit-der-maschinenliste) und deren Nutzung                                    |
| **Lizenz**                   | [Lizenzschlüssel, Module und der Lizenzserver](#lizenz)                                                                                                                          |
| **E-Mail**                   | Einen [Mailserver](setup/smtp-email.md) verbinden und die [E-Mail-Vorlagen](setup/email-templates.md) bearbeiten                                                                 |
| **Nachrichten**              | [Grenzen für Nachrichten](#grenzen-für-nachrichten-und-push-schlüssel) und die Schlüssel für Push-Benachrichtigungen                                                             |
| **Über**                     | Version, verfügbares Update und Kennzahlen dieser Instanz                                                                                                                        |
| **Sicherheit**               | Zwei-Faktor-Pflicht, Registrierung, Passwortregeln, [Verbindungen](settings/security.md#zugelassene-websites), [Netzwerkbeschränkung](settings/security.md#netzwerkbeschränkung) |
| **Attractap-Sicherheit**     | [Sicherheit der Kartenleser](attractap/reader-security.md)                                                                                                                       |
| **Rollen**                   | [Rollen und ihre Berechtigungen](user-management/permissions.md)                                                                                                                 |
| **Single Sign-on**           | [Anmeldung mit einem Konto von anderswo](user-management/sso-overview.md) (braucht **SSO verwalten**)                                                                            |
| **Überwachung**              | Schlüssel und Schalter für die [technische Überwachung](monitoring/setup.md)                                                                                                     |
| **RFID-Kartenregistrierung** | Wie [Karten eingerichtet werden](attractap/rfid-cards.md)                                                                                                                        |
| **Audit-Protokoll**          | [Wer was wann geändert hat](settings/audit-log.md)                                                                                                                               |
| **Plugins**                  | [Plugins installieren und aktualisieren](plugins/installing-plugins.md) (braucht **Plugins verwalten**)                                                                          |

Plugins können eigene Bereiche mit ihrem Namen ergänzen, zum Beispiel **Matter**, **Shelly** oder **WAGO**. Dort steht, was das ganze Plugin betrifft. Seine Geräte finden Sie auf den [Geräteseiten](devices/overview.md#die-seite-eines-geräts).

> [!TIP]
> Eine Änderung gilt erst, wenn Sie in der Leiste unten auf der Seite auf **Speichern** klicken. Einiges, zum Beispiel Lizenzschlüssel und Module, gilt sofort.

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

Nur was Attraccess braucht, bevor es seine Datenbank öffnen kann, und einige technische Optionen sind [Umgebungsvariablen](installation/environment-variables.md).

## Lizenz

Öffnen Sie **Einstellungen → Lizenz** für die Lizenzschlüssel, die genutzten Module und den Lizenzserver.

Privatpersonen nutzen für ihr Hobby die kostenlose Lizenz, ebenso kleine gemeinnützige Organisationen, wenn sie die [Bedingungen](getting-started/overview.md#lizenzierung) erfüllen. Alle anderen wenden sich bitte an uns: [contact@attraccess.com](mailto:contact@attraccess.com).

### Module

Die Liste **Module** hat einen Schalter für jedes Modul, das Ihre Lizenz enthält. Schalten Sie aus, was Sie nicht nutzen. Eine Änderung gilt sofort und für alle. Nur ein Plugin-Modul braucht einen Neustart des Servers, der von selbst geschieht. Bevor ein Modul ausgeschaltet wird, sagt Attraccess, was dann endet.

Ein fehlendes Modul verhält sich so, als hätte es nie existiert. Das ist gleich, ob Sie es ausgeschaltet haben, Ihre Lizenz es nicht enthält, die Lizenz abgelaufen oder ungültig ist oder kein Schlüssel vorhanden ist:

- Seine Menüeinträge, Seiten, Reiter, Spalten, Berechtigungen und E-Mail-Vorlagen verschwinden, in der Weboberfläche und auf den Readern.
- Es blockiert nichts und tut nichts Neues.
- Seine Daten bleiben in der Datenbank und gelten wieder, wenn das Modul zurückkommt.

| Modul         | Solange es fehlt                                                                                                                                                                                                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zahlungen** | Nichts wird berechnet und kein Guthaben geprüft. Eine Nutzung wird nur berechnet, wenn das Modul bei ihrem Beginn und bei ihrem Ende vorhanden war; nichts wird nachberechnet. Eine bei SumUp begonnene [Aufladung](billing/overview.md) wird trotzdem gutgeschrieben.                              |
| **Wartung**   | Ressourcen in Wartung sind nutzbar, **auch solche, die gesperrt sind, weil sie unsicher sind**. Kein Wartungsplan startet eine Wartung. Der [Zustand der Maschine](resources/overview.md) ist davon unabhängig und wirkt weiter; die Berechtigung dafür heißt dann **Ressourcenzustand verwalten**. |
| **SSO**       | Niemand kann sich mit SSO anmelden. Verknüpfte Personen können **Passwort vergessen?** nutzen und sich mit Passwort anmelden. Deaktivieren Sie Konten, die keinen Zugang haben dürfen. Kommt SSO zurück, gilt die Verknüpfung wieder und die Anmeldung mit Passwort wird abgelehnt.                 |
| **Attractap** | Die Reader werden getrennt. Kopplung und Karten bleiben erhalten; die Reader arbeiten später ohne neues Koppeln.                                                                                                                                                                                    |
| **SCADA**     | Der Live-Feed wird beendet.                                                                                                                                                                                                                                                                         |
| **Balena**    | Die Balena-Seite mit Neustart und Herunterfahren verschwindet. Das Modul gibt es nur auf balena-Geräten.                                                                                                                                                                                            |
| **Plugins**   | Das Plugin des Moduls (zum Beispiel WAGO oder Reservierungen) wird mit einem Neustart des Servers entladen. Seine Daten bleiben erhalten.                                                                                                                                                           |

> [!WARNING]
> Eine abgelaufene Lizenz wirkt wie ein ausgeschaltetes Modul. Ressourcen in Wartung werden nutzbar, und SSO-verknüpfte Personen können ein Passwort setzen.

### Lizenzserver

Die Karte **Lizenzserver** zeigt, ob die Verbindung steht, wann sie zuletzt genutzt wurde und den letzten Fehler. Die Karte sagt auch, ob täglich ein Nutzungsbericht gesendet wird; [diese Seite](installation/license-server.md) erklärt, was darin steht und wie Sie ihn abschalten. Attraccess arbeitet weiter, solange der Server nicht erreichbar ist.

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
