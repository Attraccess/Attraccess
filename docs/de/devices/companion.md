# Companion-PCs

<!-- llms-description: PCs mit Windows, macOS und Linux über die Companion-App verbinden und als Geräte in Flows verwenden: sperren und entsperren, Untätigkeit, App im Vordergrund, USB-Geräte und die Grenzen. -->

Die Companion-App läuft auf einem PC und verbindet ihn mit Attraccess. Der PC ist dann ein [Gerät](devices/overview.md): Flows können ihn sperren und entsperren und reagieren, wenn ihn niemand mehr benutzt, ein anderes Programm geöffnet oder ein USB-Gerät eingesteckt wird. Typisch ist der PC an einem Lasercutter oder ein CAD-Arbeitsplatz, der nur während einer Sitzung entsperrt ist.

## Einen PC verbinden

1. Öffnen Sie **Geräte** → **Companion** (`/devices/companion`). Sie brauchen **Ressourcen verwalten**.
2. Laden Sie die App für Windows, macOS oder Linux herunter, installieren Sie sie auf dem PC und starten Sie sie. Unter macOS:
   1. Laden Sie die Datei herunter, die zu Ihrem Mac passt: **macOS (Apple Silicon)** für Macs mit M-Chip, **macOS (Intel)** für ältere Macs.
   2. Entpacken Sie sie und verschieben Sie **Attraccess Companion.app** in den Ordner **Programme**.
   3. Die App ist nicht von Apple notariell beglaubigt, deshalb blockiert macOS sie beim ersten Start. Versuchen Sie einmal, sie zu öffnen, und wählen Sie dann unter **Systemeinstellungen** → **Datenschutz & Sicherheit** die Option **Dennoch öffnen**.
3. Geben Sie im Einrichtungsassistenten die Adresse Ihres Attraccess-Servers ein. Der PC registriert sich selbst und erscheint in der Tabelle **Registrierte Geräte**.
4. Öffnen Sie das Menü in seiner Zeile und wählen Sie **Bearbeiten**, um ihm einen erkennbaren Namen zu geben.

Wenn Sie viele PCs auf einmal einrichten, registrieren sich höchstens 20 PCs mit derselben IP-Adresse innerhalb von 10 Minuten und insgesamt höchstens 60 pro Stunde. Die übrigen warten und versuchen es von selbst erneut. Lassen Sie die App dort laufen, bis die Einrichtung abgeschlossen ist.

Ein Mac mit einer Companion-App aus dem früheren DMG aktualisiert sich nicht selbst auf die ZIP-Version. Installieren Sie das ZIP einmal wie in Schritt 2 und ersetzen Sie die App in **Programme**; spätere Updates installieren sich von selbst.

Der PC steht nun unter **Geräte** → **Alle Geräte** und in der Geräteliste jedes Flow-Knotens. Beim Umbenennen behält er seinen Platz in Flows.

**Löschen** beendet die Verbindung, und der PC kann sich nicht mehr verbinden. Flow-Knoten, die ihn verwenden, zeigen einen Fehler und schlagen fehl.

## Automatische Abmeldung am Sperrbildschirm

Am Sperrbildschirm des PCs melden sich Personen an, um eine Sitzung zu starten. Bedient ihn 30 Sekunden lang niemand, meldet er sie wieder ab. Die Zeit ändern Sie für jeden PC mit **Bearbeiten** in seiner Zeile: 10 bis 3600 Sekunden. Ausschalten lässt sie sich nicht. Die neue Zeit gilt, sobald der Sperrbildschirm das nächste Mal geladen wird; die App muss dafür nicht neu starten.

## Sprache

Auf einem PC mit deutscher Sprache ist die App deutsch, auf allen anderen englisch.

## Was Flows nutzen können

### Zustände

| Zustand                | Werte                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| **Gesperrt**           | Ja oder Nein. Das ist, was Attraccess dem PC zuletzt gesagt hat, kein Blick auf seinen Bildschirm |
| **In Benutzung**       | Ja oder Nein: ob jemand innerhalb der eingestellten Zeit Maus oder Tastatur benutzt hat           |
| **App im Vordergrund** | Der Name des Programms, das vorne ist                                                             |

Der PC meldet diese Werte von selbst. Fragen lässt er sich nicht, deshalb liefert **Gerätezustand lesen** immer den zuletzt gemeldeten Wert. Nach dem Verbinden sind **In Benutzung** und **App im Vordergrund** nicht verfügbar, bis der PC sie zum ersten Mal meldet. „Nicht verfügbar“ heißt nicht „nicht in Benutzung“.

### Ereignisse

| Ereignis                                             | `data` enthält                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Nicht mehr in Benutzung**, **Wieder in Benutzung** | `idleSeconds`, meist auch `platform`                                                 |
| **App im Vordergrund gewechselt**                    | `appName`, `pid`, unter macOS auch `bundleId`                                        |
| **USB-Gerät angeschlossen**, **USB-Gerät getrennt**  | `vendorId`, `productId` und, wenn bekannt, `manufacturer`, `product`, `serialNumber` |

Im Flow lesen Sie sie zum Beispiel als `{{device.data.appName}}`. Die USB-Ereignisse haben die Filter **Hersteller-ID (dezimal)** und **Produkt-ID (dezimal)**. Programme zeigen diese IDs oft hexadezimal: Rechnen Sie sie vorher um (`0x0403` ist `1027`).

Nach 15 Minuten ohne Eingabe gilt der PC als nicht mehr in Benutzung. Das ändern Sie in den Einstellungen der App (**Einstellungen**), in ihrem Menü im Infobereich der Taskleiste. Dort schalten Sie auch ab, was der PC nicht melden soll.

> [!NOTE]
> Der Name des Programms im Vordergrund und angeschlossene USB-Geräte können personenbezogene Daten sein. Informieren Sie die Personen, die den PC benutzen, und schalten Sie ab, was Sie nicht brauchen.

### Aktionen

| Aktion         | Was sie tut                                           |
| -------------- | ----------------------------------------------------- |
| **Sperren**    | Legt den Sperrbildschirm der Companion-App über alles |
| **Entsperren** | Entfernt ihn wieder                                   |

Der PC bestätigt nicht. **Erledigt** heißt, dass der Befehl an einen verbundenen PC gesendet wurde. Ist der PC nicht verbunden, schlägt der Knoten fehl (siehe [Wenn ein Knoten fehlschlägt](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt)), **aber Attraccess merkt sich den Befehl**: Der PC wird gesperrt oder entsperrt, sobald er sich wieder verbindet. `device.data.delivered` ist entsprechend `true` oder `false`.

> [!WARNING]
> Ein gesperrter PC verhindert, dass ihn jemand aus Versehen benutzt. Er hält keine Maschine an, die schon läuft, und schützt nicht vor jemandem, der weiß, wie man die Sperre umgeht.

## Beispiel: einen PC für eine Sitzung entsperren

1. **Nutzung gestartet** → **Gerät steuern**: der PC, **Entsperren**.
2. **Nutzung beendet** → **Gerät steuern**: der PC, **Sperren**, mit **Bei Fehler** auf **Protokollieren und weiter**. Ein ausgeschalteter PC verhindert dann nicht das Ende einer Sitzung und wird gesperrt, wenn er wieder da ist.

An einer Maschine für mehrere Personen sperren Sie den PC erst nach der letzten Sitzung: Ergänzen Sie ein [Wenn auf `activeSessions.after`](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen).

Um eine vergessene Sitzung zu beenden, verbinden Sie **Geräteereignis** „Nicht mehr in Benutzung“ mit [**Aktive Sitzung beenden**](flows/node-types.md#nutzungssitzung-beenden).

## Status eines PCs

| Status               | Bedeutung                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------- |
| **Erreichbar**       | Die App ist verbunden                                                                     |
| **Nicht erreichbar** | Der PC ist aus, im Ruhezustand oder ohne Netz, oder die App läuft nicht                   |
| **Unbekannt**        | Attraccess wurde vor weniger als einer Minute gestartet, und der PC ist noch nicht zurück |

## Mehrere API-Instanzen

Ein PC ist mit genau **einer** API-Instanz von Attraccess verbunden. Bei mehreren Instanzen kann ein Flow, der auf einer anderen läuft, den PC nicht erreichen. Betreiben Sie eine einzige API-Instanz, wenn Sie Companion-PCs nutzen.

## Siehe auch

- [Geräte](devices/overview.md) -- Was ein Gerät ist
- [Geräteknoten](flows/device-nodes.md) -- PCs in Flows verwenden
- [Erscheinungsbild](setup/branding.md) -- Farben der Companion-App
