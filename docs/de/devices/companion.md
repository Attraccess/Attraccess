# Companion-PCs

<!-- llms-description: Die Companion-App auf PCs mit Windows, macOS oder Linux installieren, damit Attraccess sie mit einer Sitzung sperrt und entsperrt, und Untätigkeit, Programme und USB-Geräte in Flows nutzen. -->

Die **Companion-App** macht einen PC zu einem [Gerät](devices/overview.md). Der PC neben dem Lasercutter bleibt zum Beispiel gesperrt, bis jemand an der Maschine eine Sitzung startet. So kann niemand ohne Einweisung die Software der Maschine benutzen, und Sie müssen dem PC nicht den Strom abschalten, was seine Dateien beschädigen könnte. Für ein iPad gibt es [eine eigene App](devices/companion-ipad.md).

```mermaid
sequenceDiagram
  accTitle: Ein gesperrter PC wird durch eine Sitzung entsperrt
  actor P as Person
  participant C as Gesperrter PC
  participant A as Attraccess
  P->>C: meldet sich am Sperrbildschirm an
  C->>A: Sitzung starten
  A-->>C: Flow sagt: entsperren
  P->>C: arbeitet
  P->>A: beendet die Sitzung
  A-->>C: Flow sagt: sperren
```

## Einen PC einrichten

![Die Seite zum Hinzufügen eines Companion-PCs oder -iPads mit den Download-Schaltflächen, der Einrichtungsanleitung und einem PC und einem iPad, die sich gerade registriert haben](../../_media/app/de/devices-companion.webp)

1. Öffnen Sie am PC Attraccess → **Geräte** → **Alle Geräte**, klicken Sie auf **Gerät hinzufügen** und wählen Sie **Companion-PC oder iPad**. Laden Sie die App herunter, installieren und starten Sie sie. Für einen Mac siehe [unten](#auf-einem-mac-installieren).
2. Legen Sie eine **PIN** mit mindestens 4 Zeichen fest. Alle, die den PC betreuen, brauchen sie: Die App fragt danach, bevor sie ihre Einstellungen öffnet oder sich beendet. Bewahren Sie die PIN sicher auf.
3. Tragen Sie die Adresse Ihres Attraccess-Servers ein und klicken Sie auf **Verbinden**. Ist die Seite aus Schritt 1 noch offen, erscheint der PC dort unter **Neue PCs und iPads**. Er steht auch in der Liste aller Geräte.
4. Wählen Sie den PC aus, um seine Seite zu öffnen, und geben Sie ihm im Tab **Einstellungen** einen erkennbaren Namen. Zwei PCs können nicht gleich heißen.
5. Sagen Sie Attraccess mit einem [Flow](#einen-pc-für-eine-sitzung-entsperren), wann es ihn sperren und entsperren soll.

Die App ist auf einem PC mit deutscher Sprache deutsch, auf allen anderen englisch. Sie startet, wenn sich jemand am PC anmeldet, und installiert [Updates](#updates-der-app) von selbst von Ihrem Attraccess-Server.

Um die PCs zu sehen, umzubenennen und ihre automatische Abmeldung zu ändern, brauchen Sie **Ressourcen bearbeiten** (`resources.update`). Um einen PC mit den Downloads hinzuzufügen und den Hinweis **Update verfügbar** zu sehen, brauchen Sie außerdem **Systemeinstellungen verwalten** (`system.settings.manage`), um einen PC zu löschen **Ressourcen löschen** (`resources.delete`).

### Auf einem Mac installieren

1. Laden Sie **macOS (Apple Silicon)** für Macs mit M-Chip herunter, **macOS (Intel)** für ältere.
2. Entpacken Sie die Datei und verschieben Sie **Attraccess Companion.app** in den Ordner **Programme**.
3. Öffnen Sie die App. macOS blockiert sie beim ersten Mal: Wählen Sie unter **Systemeinstellungen** → **Datenschutz & Sicherheit** die Option **Dennoch öffnen**.
4. Die App bittet um die Berechtigung **Bedienungshilfen**. Klicken Sie auf **Erteilen** und erlauben Sie sie. Ohne diese Berechtigung kann die App Maus und Tastatur nicht blockieren, während der PC gesperrt ist.

Auf einem Mac meldet die App das Programm im Vordergrund nur, wenn Apples **Command Line Tools** installiert sind (`xcode-select --install` im Terminal). Alles andere funktioniert auch ohne sie.

## Einen PC für eine Sitzung entsperren

Öffnen Sie die Flows der Maschine und verbinden Sie:

1. **Nutzung gestartet** → **Gerät steuern**: der PC, **Entsperren**.
2. **Nutzung beendet** → **Gerät steuern**: der PC, **Sperren**, mit **Bei Fehler** auf **Protokollieren und weiter**. Ein ausgeschalteter PC verhindert dann nicht das Ende einer Sitzung.

An einer Maschine für mehrere Personen sperren Sie den PC erst nach der letzten Sitzung: Ergänzen Sie ein [Wenn auf `activeSessions.after`](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen).

Um eine vergessene Sitzung zu beenden, verbinden Sie **Geräteereignis** „Nicht mehr in Benutzung“ mit [**Aktive Sitzung beenden**](flows/node-types.md#nutzungssitzung-beenden).

## Was Personen am PC sehen

**Solange der PC gesperrt ist**, deckt der Sperrbildschirm alle Bildschirme ab und zeigt die Maschine in Attraccess. Dort melden sich Personen an und starten ihre Sitzung. Steuern Flows mehrerer Maschinen den PC, wählen sie die Maschine aus einer Liste. Nach 30 Sekunden ohne Eingabe werden sie wieder abgemeldet. Diese Zeit [ändern Sie](#automatische-abmeldung-ändern) für jeden PC.

**Solange er entsperrt ist**, bleibt nur ein kleines Symbol in der Taskleiste oder Menüleiste:

| Symbol | Bedeutung                      |
| ------ | ------------------------------ |
| Grün   | Entsperrt                      |
| Rot    | Gesperrt                       |
| Grau   | Keine Verbindung zu Attraccess |

Sein Menü hat **Ressourcenansicht öffnen** (die Seite der Maschine), **Einstellungen** und **Beenden**. **Einstellungen** und **Beenden** fragen nach der PIN, und solange der PC gesperrt ist, lässt sich die App nicht beenden. Auch nach einem Neustart bleibt der PC gesperrt.

### Automatische Abmeldung ändern

1. Öffnen Sie in Attraccess **Geräte** → **Alle Geräte** und wählen Sie im ⋮-Menü des PCs **Bearbeiten**. Um nur PCs zu sehen, stellen Sie **Herkunft** auf **Companion**.
2. Tragen Sie unter **Companion** bei **Automatische Abmeldung (Sekunden)** 10 bis 3600 ein und speichern Sie.

Die neue Zeit gilt, sobald der Sperrbildschirm das nächste Mal geladen wird; niemand wird deshalb hinausgeworfen. Ausschalten lässt sich die Abmeldung nicht: Sonst würde die nächste Person unter dem Namen der vorigen arbeiten.

### Ohne Sitzung entsperren

Klicken Sie für Wartungsarbeiten mit der rechten Maustaste auf den Sperrbildschirm, wählen Sie **Admin-Übersteuerung…** und geben Sie die PIN ein. Der PC ist entsperrt und hört nicht mehr auf Attraccess, bis Sie im Menü des Symbols **Admin-Übersteuerung beenden** wählen.

### Wer die PIN benutzt hat

Das [Audit-Protokoll](settings/audit-log.md#nutzung-der-pin-an-pcs-und-ipads) hält fest, wenn jemand die PIN eingibt, ob richtig oder falsch, den PC damit öffnet, das wieder beendet, die PIN ändert, den PC vom Server trennt oder die App beendet. Wer es war, kann es nicht sagen. Ohne Verbindung bewahrt der PC bis zu 500 Einträge auf und sendet sie später, und das Beenden der App wartet nicht auf den Server. PCs machen keine Fotos.

Dafür brauchen Sie **Version 1.9.1** der App oder neuer und einen Server, der diese Einträge kennt. Ältere Apps funktionieren weiter, hinterlassen aber keine Einträge.

> [!WARNING]
> Ein gesperrter PC verhindert, dass ihn jemand aus Versehen benutzt. Er hält keine Maschine an, die schon läuft, und schützt nicht vor jemandem, der weiß, wie man die Sperre umgeht.

### Einstellungen der App

| Einstellung                                                 | Bedeutung                                                                                                                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Inaktivitätszeit**                                        | Minuten ohne Maus oder Tastatur, bis der PC als nicht mehr in Benutzung gilt. Standard 15, 0 schaltet es ab                                                                                             |
| **App im Vordergrund an Flows melden**                      | Meldet Attraccess, welches Programm vorne ist                                                                                                                                                           |
| **Anschließen und Trennen von USB-Geräten an Flows melden** | Meldet Attraccess, wenn ein USB-Gerät angeschlossen oder getrennt wird                                                                                                                                  |
| **PIN ändern**                                              | Legt eine neue PIN fest                                                                                                                                                                                 |
| **Verbindung trennen**                                      | Vergisst den Server. Warten noch Einträge für das Audit-Protokoll, sagt die App das vorher. Beim nächsten Verbinden registriert sich der PC als **neues** Gerät, das Sie in den Flows neu wählen müssen |

> [!NOTE]
> Das Programm im Vordergrund und angeschlossene USB-Geräte können personenbezogene Daten sein. Informieren Sie die Personen, die den PC benutzen, und schalten Sie ab, was Sie nicht brauchen.

## Updates der App

Die App installiert eine neuere Version von Ihrem Attraccess-Server von selbst und startet danach neu. Ein Update trägt die Signatur des Attraccess-Projekts, und die App installiert nur Updates mit dieser Signatur.

- **Solange der PC gesperrt ist**, wird nichts installiert. Das Update wird installiert, nachdem der PC entsperrt wurde.
- **Updates von einem Server, den Sie selbst bauen**, werden nicht automatisch installiert: Sie tragen diese Signatur nicht, und die App zeigt den unten beschriebenen Hinweis. Installieren Sie eine neue Version der App von Hand.
- **Auf einem Mac, der mit einer DMG-Datei eingerichtet wurde**, installieren Sie die App einmal von Hand [aus der ZIP-Datei](#auf-einem-mac-installieren). Danach aktualisiert sie sich selbst.
- **Unter Linux kann die App nach dem Update von 1.8 auf 1.9** geschlossen bleiben. Starten Sie sie einmal von Hand; bis dahin kann Attraccess diesen PC nicht sperren.

Der Hinweis **Update nicht installiert: stammt nicht nachweislich von Attraccess** im Menü des Symbols bedeutet, dass der Server ein Update angeboten hat, bei dem die App nicht bestätigen konnte, dass es vom Attraccess-Projekt stammt. Die installierte App läuft weiter und bleibt verbunden. Fragen Sie die Person, die den Server betreibt, nach der neuen Version. Bestätigt sie diese, installieren Sie sie von Hand. Der Hinweis bleibt, bis sich ein späteres Update bestätigen lässt oder bis Sie die neue Version von Hand installieren. Ein Neustart der App entfernt ihn nur, bis der Server dasselbe Update erneut anbietet.

## Was Flows nutzen können

| Zustand                | Wert                                                                         |
| ---------------------- | ---------------------------------------------------------------------------- |
| **Gesperrt**           | Ja oder Nein: was Attraccess dem PC zuletzt gesagt hat                       |
| **In Benutzung**       | Ja oder Nein: ob Maus oder Tastatur in der eingestellten Zeit benutzt wurden |
| **App im Vordergrund** | Der Name des Programms, das vorne ist                                        |

| Aktion         | Was sie tut               |
| -------------- | ------------------------- |
| **Sperren**    | Zeigt den Sperrbildschirm |
| **Entsperren** | Entfernt ihn wieder       |

Ist der PC nicht verbunden, [schlägt die Aktion fehl](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt), **aber Attraccess merkt sie sich**: Der PC wird gesperrt oder entsperrt, sobald er sich wieder verbindet. „Erledigt“ heißt, dass der Befehl gesendet wurde; der PC bestätigt ihn nicht.

### Ereignisse

| Ereignis                                             | `data` enthält                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Nicht mehr in Benutzung**, **Wieder in Benutzung** | `idleSeconds`, meist auch `platform`                                                 |
| **App im Vordergrund gewechselt**                    | `appName`, `pid`, unter macOS auch `bundleId`                                        |
| **USB-Gerät angeschlossen**, **USB-Gerät getrennt**  | `vendorId`, `productId` und, wenn bekannt, `manufacturer`, `product`, `serialNumber` |

Ein Flow liest sie zum Beispiel als `{{device.data.appName}}`. Die Filter **Hersteller-ID** und **Produkt-ID** der USB-Ereignisse erwarten Dezimalzahlen. Viele Programme zeigen Hexadezimalzahlen: `0x0403` ist `1027`.

## Wenn etwas nicht funktioniert

| Was Sie sehen                                             | Grund und Hilfe                                                                                                                           |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Der PC ist **Nicht erreichbar**                           | Er ist aus, im Ruhezustand oder ohne Netz, oder die App läuft nicht. Auf einem Mac fehlt vielleicht die Berechtigung **Bedienungshilfen** |
| Der PC ist **Unbekannt**                                  | Attraccess wurde gerade gestartet. Warten Sie eine Minute                                                                                 |
| **Kein Download verfügbar**                               | Ihr Server enthält keine App-Dateien                                                                                                      |
| **Update verfügbar** in den Einstellungen eines PCs       | Die App ist älter als die auf dem Server und aktualisiert sich, sobald der PC entsperrt ist. Sonst: [Updates](#updates-der-app)           |
| Viele PCs, einige registrieren sich nicht                 | Je Netzwerkadresse registrieren sich 20 PCs in 10 Minuten, insgesamt 60 pro Stunde. Die übrigen folgen von selbst                         |
| Bei mehreren API-Instanzen erreicht ein Flow den PC nicht | Betreiben Sie [eine einzige Instanz](devices/overview.md#mehrere-api-instanzen)                                                           |

**Löschen** im ⋮-Menü eines PCs, in der Liste oder auf seiner Seite, beendet seine Verbindung endgültig. Attraccess nennt vorher die Flows, die ihn verwenden; deren Knoten zeigen danach einen Fehler.
