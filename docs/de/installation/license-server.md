# Lizenzserver und Telemetrie

<!-- llms-description: Wie Lizenzen von selbst vom Lizenzserver zu Attraccess kommen, welche Daten Ihre Installation genau sendet und wie Sie das abschalten. -->

Attraccess kann seine Lizenzen von unserem Lizenzserver holen, dann muss niemand Schlüssel kopieren. Über dieselbe Verbindung sendet es einmal am Tag einen Bericht mit Zahlen, nie mit Namen. Beides ist von Anfang an eingeschaltet, und beides [lässt sich abschalten](#abschalten).

```mermaid
flowchart LR
  accTitle: Was zwischen Attraccess und dem Lizenzserver fließt
  A[Ihr Attraccess] -->|Adresse, Version, tägliche Zahlen| S[Lizenzserver]
  S -->|signierte Lizenzen| A
```

Attraccess hängt nie davon ab. Ist der Server nicht erreichbar, läuft alles mit den vorhandenen Lizenzen weiter.

> [!WARNING]
> Ein Update von einer Version ohne diese Funktion startet die Verbindung von selbst. Um das zu verhindern, [schalten Sie sie ab](#abschalten), **bevor** Sie aktualisieren.

## Wie Lizenzen ankommen

1. Attraccess registriert sich selbst. Sie sehen seine **Instanz-ID** unter **Einstellungen → Allgemein → Lizenzserver**, während der [Einrichtung](setup/first-time-setup.md#schritt-3-lizenz) im Lizenz-Schritt und in dem Hinweis, den Administratoren ohne Lizenz sehen.
2. Schicken Sie diese ID der Stelle, von der Sie die Lizenz erhalten. Dort wird Ihre Installation bestätigt und die Lizenz zugewiesen.
3. Die Lizenz kommt innerhalb von Sekunden an. **Jetzt synchronisieren** holt sie sofort, wenn Sie nicht warten möchten.

Eine verlängerte Lizenz ersetzt die alte von selbst, eine entzogene verschwindet. Entscheidet die Änderung darüber, ob ein Plugin laufen darf, startet Attraccess kurz neu.

Lizenzen gehören zur **Anwendungs-URL** in Ihren Einstellungen. Ändern Sie sie, stellt der Server die Lizenzen bei der nächsten Synchronisierung für die neue Adresse aus.

## Verwaltete und manuelle Schlüssel

| Kennzeichen   | Woher er kommt                                                             | Wer ihn entfernt                                              |
| ------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Verwaltet** | Vom Lizenzserver                                                           | Nur der Lizenzserver. Es gibt keine Schaltfläche zum Löschen. |
| **Manuell**   | Von Ihnen [eingefügt](settings/overview.md#lizenzschlüssel). Höchstens 20. | Nur Sie                                                       |

Beide Arten zählen zusammen. Früher eingefügte Schlüssel bleiben, wie sie sind. Zum Umsteigen bitten Sie um eine Lizenz auf dem Server und entfernen danach den manuellen Schlüssel.

Gar kein Internet? Schalten Sie den Lizenzserver ab und fügen Sie Schlüssel weiter von Hand ein.

## Wenn ein Schlüssel abläuft

Seine Leistungen enden sofort, und Plugins, die ihn brauchen, halten an.

> [!WARNING]
> Sind Schlüssel gespeichert, aber **keiner** davon ist mehr gültig, startet Attraccess nach dem nächsten Neustart nicht mehr. Fügen Sie rechtzeitig einen gültigen Schlüssel hinzu.

## Abschalten

Setzen Sie eine dieser [Umgebungsvariablen](installation/environment-variables.md) und starten Sie Attraccess neu:

| Variable                       | Was sie bewirkt                                                      |
| ------------------------------ | -------------------------------------------------------------------- |
| `TELEMETRY_ENABLED=false`      | Kein täglicher Bericht. Lizenzen kommen weiter von selbst.           |
| `LICENSE_SERVER_ENABLED=false` | Gar kein Kontakt zum Lizenzserver. Sie fügen Schlüssel von Hand ein. |

Die Karte **Lizenzserver** in den Einstellungen zeigt, was abgeschaltet ist.

> [!NOTE]
> Ist der Lizenzserver aus, bleibt ein bereits vorhandener verwalteter Schlüssel, bis er abläuft.

## Was gesendet wird

### Registrierung

Einmal, und erneut, wenn der Server Ihre Installation nicht mehr kennt: die Anwendungs-URL, die Attraccess-Version und die Version des Protokolls.

### Synchronisierung

Stündlich, wenn der Server eine Änderung meldet und wenn Sie **Jetzt synchronisieren** oder während der Einrichtung **Erneut prüfen** drücken: die Anwendungs-URL, die Attraccess-Version und die Version Ihrer Lizenzliste. Nichts über Benutzer, Ressourcen oder Nutzung.

### Telemetrie

Höchstens einmal am Tag (UTC). Nur Zahlen, Summen und Angaben zur Installation. Keine E-Mail-Adresse, kein Name, keine Benutzer-ID, kein Freitext.

| Feld                        | Inhalt                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `protocolVersion`           | Die Version dieses Protokolls                                                                   |
| `day`                       | Der UTC-Tag, auf den sich die Aktivitätssummen beziehen: der vorige UTC-Tag (`JJJJ-MM-TT`)      |
| `install.attraccessVersion` | Die Attraccess-Version                                                                          |
| `install.method`            | Wie Attraccess installiert ist: `docker`, `balena` oder `other`                                 |
| `install.nodeVersion`       | Die Node.js-Version                                                                             |
| `install.uptimeSeconds`     | Sekunden seit dem Start der API                                                                 |
| `install.language`          | Die Standard-Systemsprache                                                                      |
| `size.users`                | Anzahl der Benutzer                                                                             |
| `size.resources`            | Anzahl der Ressourcen                                                                           |
| `size.readers`              | Anzahl der Attractap-Reader                                                                     |
| `size.groups`               | Anzahl der Gruppen                                                                              |
| `size.plugins`              | Die installierten Plugins, jeweils mit `name` und `version`                                     |
| `activity.usageSessions`    | Anzahl der an `day` begonnenen Nutzungssitzungen                                                |
| `activity.usageMinutes`     | Summe der Minuten dieser Sitzungen                                                              |
| `activity.cardSignIns`      | Anzahl der Karten, die ein Reader an `day` gesehen hat                                          |
| `activity.activeUsers`      | Anzahl der Benutzer, die an `day` eine Ressource genutzt haben                                  |
| `license.state`             | `non-profit`, `commercial` oder `none`                                                          |
| `license.modules`           | Die lizenzierten Module                                                                         |
| `license.usage.users`       | Die Anzahl der Benutzer (`count`) und die Benutzergrenze (`limit`, `null`, wenn unbegrenzt)     |
| `license.usage.resources`   | Die Anzahl der Ressourcen (`count`) und die Ressourcengrenze (`limit`, `null`, wenn unbegrenzt) |

Auch Installationen ohne Lizenz und gemeinnützige senden diesen Bericht.

Ist der Server nicht erreichbar, versucht Attraccess es mit wachsenden Pausen erneut, von 30 Sekunden bis zu einer Stunde.

## Datenschutz / DSGVO

- **Die Daten sind nicht anonym.** Der Lizenzserver speichert jeden Bericht zusammen mit der Adresse Ihrer Installation und ihrer Instanz-ID. Außerdem sieht er die IP-Adresse jeder Anfrage.
- Die Adresse benennt meist eine Organisation. **Bei Privatpersonen und Einzelunternehmern können Adresse und IP-Adresse personenbezogene Daten im Sinne der DSGVO sein.**
- Verantwortlich für diese Daten ist der Betreiber des Lizenzservers. Wenn es auf Sie zutrifft, erwähnen Sie das in Ihrer eigenen Datenschutzerklärung.
- Berichte werden nach **24 Monaten** automatisch gelöscht.
- Um die Daten Ihrer Installation löschen zu lassen, schicken Sie Ihre Instanz-ID an den Betreiber des Lizenzservers.
