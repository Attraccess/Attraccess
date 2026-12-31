# Companion für iPad

<!-- llms-description: Die Companion-App bauen, signieren und auf einem betreuten iPad installieren, damit Attraccess es mit einer Sitzung sperrt und entsperrt, und was am Sitzungsende bei geschlossener App geschieht. -->

Die **Companion-App für iPad** macht ein iPad zu einem [Gerät](devices/overview.md), wie die [Companion-App auf einem PC](devices/companion.md). Das iPad bleibt auf der Seite Ihrer Maschine gesperrt, bis jemand eine Sitzung startet. Dann öffnet es sich und lässt sich wie jedes andere iPad benutzen.

```mermaid
sequenceDiagram
  accTitle: Ein iPad wird durch eine Sitzung entsperrt und sperrt sich am Ende selbst
  actor P as Person
  participant I as iPad
  participant A as Attraccess
  P->>I: meldet sich an und startet eine Sitzung
  I->>A: starten
  A-->>I: Flow sagt: entsperren
  P->>I: benutzt andere Apps
  P->>I: öffnet die Attraccess-App wieder und beendet
  I->>A: beenden
  A-->>I: Flow sagt: sperren
  I-->>A: gesperrt
  A-->>P: Sitzung beendet
```

> [!IMPORTANT]
> Ein iPad kann sich nur sperren, solange die Attraccess-App geöffnet ist. **Um eine Sitzung zu beenden, muss man die App wieder öffnen.** Sonst läuft die Sitzung weiter und kostet möglicherweise weiter Geld.

> [!WARNING]
> Bisher wurde die App nur in Apples Simulator getestet, in dem die Sperre nachgeahmt ist. Auf einem **echten iPad ist die Sperre noch nicht getestet**: siehe [Was nicht getestet ist](#was-nicht-getestet-ist). Probieren Sie alles an einem iPad aus, bevor Sie sich darauf verlassen.

## Was Sie brauchen

- Ein iPad mit **iPadOS 17 oder neuer**.
- Das iPad muss **betreut** sein (englisch „supervised“). So heißt Apples Modus für Geräte, die einer Organisation gehören. Ihn einzuschalten **löscht das iPad** normalerweise.
- Einen Mac mit **Xcode** und einen Apple-Account, um die App zu signieren. Die App ist nicht im App Store, und es gibt keinen signierten Download.
- Einen Attraccess-Server, der iPads unterstützt. Bei einem älteren sagt die App das, und es wird nichts registriert.

## 1. Die App bauen und installieren

1. Laden Sie den [Quellcode von Attraccess](https://github.com/Attraccess/Attraccess) und gehen Sie in den Ordner `apps/companion-ipad`.
2. Kopieren Sie `Config/Signing.example.xcconfig` nach `Config/Signing.xcconfig` und tragen Sie die ID Ihres Apple-Teams ein.
3. Wählen Sie eine **Bundle-ID**, den Namen, unter dem iPadOS die App kennt. Voreingestellt ist `com.attraccess.companion.ipad`. Lässt Apple sie für Ihr Team nicht zu, tragen Sie in derselben Datei bei `APP_BUNDLE_ID` eine eigene ein.
4. Öffnen Sie `AttraccessCompanion.xcodeproj` in Xcode, wählen Sie Ihr iPad und klicken Sie auf **Run**.

Statt die App zu bauen, können Sie auch die unsignierte App-Datei (`.ipa`) mit einem Werkzeug Ihrer Wahl signieren. Jeder Lauf des Workflows **Companion iPad App** auf GitHub bewahrt eine für begrenzte Zeit auf.

> [!WARNING]
> **Signaturen laufen ab.** Mit einem kostenlosen Apple-Account geschieht das nach 7 Tagen, mit einem bezahlten, wenn sein Profil abläuft. Die App öffnet sich dann nicht mehr. Passiert das während einer Sitzung, lässt sie sich nicht beenden, bis die App neu installiert ist oder jemand [das Beenden erzwingt](#das-beenden-erzwingen). Notieren Sie das Datum und installieren Sie die App rechtzeitig neu.

## 2. Das iPad betreuen

Mit dem **Apple Configurator** auf einem Mac: Schließen Sie das iPad an, wählen Sie **Vorbereiten** und schalten Sie **Geräte betreuen** ein. Sichern Sie vorher alles, was Sie vom iPad noch brauchen. Viele Schulen und Firmen betreuen ihre iPads schon über eine Geräteverwaltung (MDM).

## 3. Der App das Sperren erlauben

iPadOS lässt eine App das iPad nur sperren, wenn ein Konfigurationsprofil sie nennt. Apple nennt das **Autonomous Single App Mode**. Speichern Sie dieses Beispiel als `attraccess.mobileconfig`, ersetzen Sie die beiden UUIDs (`uuidgen` im Terminal erzeugt eine) und installieren Sie es auf dem iPad, mit Ihrem MDM oder mit dem Apple Configurator:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
  <key>PayloadIdentifier</key>
  <string>org.example.attraccess.ipad</string>
  <key>PayloadUUID</key>
  <string>11111111-1111-4111-8111-111111111111</string>
  <key>PayloadDisplayName</key>
  <string>Attraccess darf dieses iPad sperren</string>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key>
      <string>com.apple.applicationaccess</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>org.example.attraccess.ipad.restrictions</string>
      <key>PayloadUUID</key>
      <string>22222222-2222-4222-8222-222222222222</string>
      <key>autonomousSingleAppModePermittedAppIDs</key>
      <array>
        <string>com.attraccess.companion.ipad</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
```

Die ID in der Liste muss **genau** die Bundle-ID der installierten App sein. Kann die App das iPad nicht sperren, zeigt sie ihre Bundle-ID an, damit Sie beide vergleichen können.

> [!WARNING]
> **Möglicherweise brauchen Sie ein MDM.** Wir konnten nicht prüfen, ob ein Profil reicht, das nur mit dem Apple Configurator installiert wurde. Reicht es nicht, lässt sich das iPad nur mit einem MDM sperren.

## 4. Die App einrichten

1. Öffnen Sie die App und legen Sie eine **PIN** mit mindestens 4 Zeichen fest. Sie öffnet ein gesperrtes iPad und die Einstellungen der App. Bewahren Sie sie sicher auf.
2. Tragen Sie die Adresse Ihres Attraccess-Servers ein und tippen Sie auf **Verbinden**. Fragt iPadOS, ob die App Geräte im lokalen Netzwerk suchen darf, erlauben Sie es.
3. Die App registriert das iPad und fragt: **Nach einer falschen PIN Fotos machen?** Wählen Sie Ja oder Nein, siehe [Fotos nach einer falschen PIN](#fotos-nach-einer-falschen-pin). Bei Ja fragt iPadOS, ob die App die Kamera benutzen darf: Erlauben Sie es. Die Frage erscheint nicht, solange Ihr Server Fotos verbietet.
4. Die App sperrt und entsperrt das iPad einmal zur Probe. Lehnt iPadOS das ab, sagt die App, was Sie prüfen sollten.
5. In Attraccess erscheint das iPad unter **Geräte** → **Alle Geräte**. Haben Sie vor der Einrichtung **Gerät hinzufügen** → **Companion-PC oder iPad** geöffnet, erscheint es auch dort. Öffnen Sie es und geben Sie ihm im Tab **Einstellungen** einen erkennbaren Namen. Dort stellen Sie auch seine [automatische Abmeldung](devices/companion.md#automatische-abmeldung-ändern) ein.

Die App ist auf einem iPad mit deutscher Sprache deutsch, auf allen anderen englisch. Sie aktualisiert sich nicht selbst: Installieren Sie neue Versionen auf demselben Weg.

## 5. Mit Sitzungen sperren und entsperren

Öffnen Sie die Flows der Maschine und verbinden Sie:

1. **Nutzung gestartet** → **Gerät steuern**: das iPad, **Entsperren**.
2. **Nutzung beendet** → **Gerät steuern**: das iPad, **Sperren**. Lassen Sie **Bei Fehler** auf **Flow abbrechen**.

> [!WARNING]
> Wählen Sie für ein iPad nicht **Protokollieren und weiter**, wie Sie es bei einem PC tun würden. Die Sitzung würde dann enden, obwohl das iPad noch offen ist, und die nächste Person könnte es ohne Sitzung benutzen.

Um das iPad zum ersten Mal zu sperren, wählen Sie auf seiner Seite unter **Aktionen testen** **Sperren**. Für eine Maschine für mehrere Personen siehe [Companion-PCs](devices/companion.md#einen-pc-für-eine-sitzung-entsperren).

### Die Sitzung läuft, bis das iPad gesperrt ist

Steht ein iPad in dem Flow, der am Ende läuft, beendet Attraccess eine Sitzung erst, wenn das iPad **bestätigt** hat, dass es gesperrt ist. Bestätigt es nicht:

- Die Sitzung läuft weiter, egal wie oft es jemand versucht. Web-App und Leser sagen: **Öffnen Sie die Attraccess-App auf dem iPad und versuchen Sie es dann erneut.**
- Dasselbe gilt für den automatischen Stopp, etwa wenn die Zeit abgelaufen ist oder eine Buchung endet. Attraccess versucht es jede Minute wieder. Die Sitzung **läuft weiter und kostet möglicherweise weiter Geld**, bis jemand die App öffnet.
- Die Einstellung [**Wenn ein Gerät das Beenden einer Sitzung verhindert**](resources/maintenance.md#wenn-sich-eine-sitzung-nicht-beenden-lässt) steht fest auf **Sitzung laufen lassen**. Ihre eigene Auswahl bleibt gespeichert und gilt wieder, wenn kein Flow mehr ein iPad sperrt.

> [!NOTE]
> Das gilt für die ganze Maschine: Reagiert der Stromschalter im selben Flow nicht, läuft die Sitzung ebenfalls weiter, statt beim zweiten Versuch zu enden.

### Das Beenden erzwingen

Einweiser, Wartende und Personen mit **Ressourcen bearbeiten** können **Beenden erzwingen** wählen. Die Sitzung endet sofort. Ist die App nicht geöffnet, bleibt das iPad offen, bis jemand sie öffnet; dann sperrt es sich. Ist der Flow schon vorher an einem anderen Gerät hängen geblieben, sperrt sich das iPad ebenfalls, auch hinter einer Bedingung.

## Was Personen sehen

**Solange das iPad gesperrt ist**, zeigt es die Maschine in Attraccess. Dort melden sich Personen an und starten ihre Sitzung. Steuern Flows mehrerer Maschinen das iPad, wählen sie die Maschine aus einer Liste. Nach 30 Sekunden ohne Eingabe werden sie wieder abgemeldet. Ohne Verbindung bleibt das iPad gesperrt und sagt das auch.

**Solange es entsperrt ist**, lassen sich alle Apps benutzen. Öffnet man die Attraccess-App wieder, zeigt sie die Seite der Maschine. Dort beendet man die Sitzung.

Die Anmeldung mit einem **Passkey** ist in der App nicht möglich: Die Schaltfläche erscheint nicht. Auch eine fremde Anmeldeseite (SSO) funktioniert möglicherweise nicht; probieren Sie es mit Ihrem Anbieter aus. Benutzername und Passwort funktionieren, ebenso eine Karte am Leser.

### Das iPad mit der PIN öffnen

Tippen Sie unten rechts auf das Schloss, geben Sie die PIN ein und wählen Sie **Dieses iPad öffnen**. Das geht auch ohne Verbindung. Das iPad ignoriert Attraccess dann, bis Sie **An den Server zurückgeben** wählen. Bis dahin lassen sich Sitzungen, die dieses iPad sperren, nicht beenden und kosten möglicherweise weiter Geld. Nach einer falschen PIN müssen Sie warten, bis zu 30 Sekunden.

Das [Audit-Protokoll](settings/audit-log.md#nutzung-der-pin-an-pcs-und-ipads) hält jede Nutzung der PIN fest, ob richtig oder falsch. Ohne Verbindung bewahrt das iPad die Einträge auf und sendet sie später. Es behält bis zu 500; reicht das nicht, fallen zuerst die ältesten falschen PINs weg, und der nächste Eintrag sagt, wie viele fehlen.

Wählen Sie in den Einstellungen der App **Neu einrichten**, sendet sie zuerst, was noch da ist. Klappt das nicht, sagt sie Ihnen, was verloren ginge.

## Fotos nach einer falschen PIN

Nach einer falschen PIN kann das iPad ein Foto mit der vorderen und eines mit der hinteren Kamera machen. Sie hängen am Eintrag im Audit-Protokoll, wo alle mit der Berechtigung **Read audit log** (Audit-Protokoll lesen) sie sehen. Video und Ton werden nicht aufgenommen, und sonst ist die Kamera immer aus.

> [!WARNING]
> **Die Fotos zeigen Menschen**, möglicherweise auch solche, die nur in der Nähe stehen. Dafür sind Sie verantwortlich: Prüfen Sie, ob Sie solche Fotos machen dürfen, informieren Sie die Menschen und wählen Sie eine passende Aufbewahrungsfrist. Die Fotos bleiben genau so lange wie ihr Eintrag im Audit-Protokoll, am Anfang 90 Tage.

| Wo                                                                                                  | Was Sie wählen                                                                                                            |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Bei der Einrichtung des iPads                                                                       | Ja oder Nein für dieses iPad. Solange niemand gewählt hat, macht es keine Fotos                                           |
| Seite des iPads → **Einstellungen** → **Nach falscher PIN Fotos machen**                            | Ändert diese Auswahl später                                                                                               |
| **Einstellungen → Audit-Protokoll → Protokollierung** → **Fotos nach falscher PIN erlauben**        | Aus: Kein iPad macht Fotos, egal was für das iPad gewählt wurde                                                           |
| **Einstellungen → Audit-Protokoll → Protokollierung** → **Hinweis auf dem PIN-Bildschirm anzeigen** | An: Die App sagt unter dem PIN-Feld, dass sie Fotos macht. Aus: Sie sagt nichts; informieren Sie die Menschen dann anders |

Eine Änderung erreicht eine geöffnete App sofort und eine geschlossene, sobald sie geöffnet wird. Ohne Verbindung richtet sich das iPad nach dem, was es zuletzt wusste.

- **Berechtigung:** Die App fragt nur nach der Kamera, solange das iPad nicht gesperrt ist. Fehlt die Berechtigung, sagen das die Seite des iPads und die Einstellungen der App. Erlauben Sie es, solange das iPad nicht gesperrt ist: in Apples **Einstellungen** → **Datenschutz & Sicherheit** → **Kamera** → **Attraccess**.
- **Grenzen:** bis zu 20 Versuche mit Fotos pro Stunde je iPad und bis zu 100 zusammen für iPads, die noch keine Maschine benutzt. Ohne Verbindung bewahrt das iPad die Fotos von bis zu 20 Versuchen auf, höchstens 7 Tage lang.
- **Fehlt ein Foto**, nennt der Eintrag den Grund, zum Beispiel, dass die Kamera gerade verwendet wurde. Ein fehlendes Foto hält weder den PIN-Bildschirm noch den Eintrag auf.
- **Schalten Sie Fotos aus**, löscht das iPad die, die es noch nicht gesendet hat. Bereits eingetroffene Fotos bleiben so lange wie ihr Eintrag.

> [!NOTE]
> Verlassen Sie sich nicht auf die Fotos als Beweis: Jemand kann die Kameras verdecken oder das iPad ausschalten. Je nach iPad und Region ist möglicherweise ein Auslösegeräusch zu hören.

## Was Flows nutzen können

| Zustand      | Wert                                             |
| ------------ | ------------------------------------------------ |
| **Gesperrt** | Ja oder nein: was das iPad zuletzt bestätigt hat |

| Aktion         | Was sie tut                                                                      |
| -------------- | -------------------------------------------------------------------------------- |
| **Sperren**    | Sperrt das iPad auf der Seite der Maschine. Fertig, sobald das iPad es bestätigt |
| **Entsperren** | Öffnet es. Fertig, sobald das iPad es bestätigt                                  |

Außerhalb von Beginn und Ende einer Sitzung merkt sich Attraccess eine Aktion für ein iPad, dessen App geschlossen ist, und führt sie aus, sobald die App geöffnet wird. USB-Geräte, die App im Vordergrund und Untätigkeit werden nicht gemeldet.

## Wenn etwas nicht funktioniert

| Was Sie sehen                                                                      | Grund und Hilfe                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bei dem iPad steht **App nicht geöffnet**                                          | Die Attraccess-App ist nicht im Vordergrund. Das ist normal, solange jemand das iPad benutzt                                                                                                                  |
| **Die App kann dieses iPad nicht sperren**                                         | Es ist nicht betreut, oder das Profil fehlt oder nennt eine andere Bundle-ID. Beheben Sie das und wählen Sie **Erneut prüfen**. Nach der Einrichtung heißt das **Sperre prüfen** in den Einstellungen der App |
| Die Seite des iPads warnt, dass es sich nicht sperrt                               | Dasselbe. Sitzungen können nicht von selbst enden, bis das behoben ist                                                                                                                                        |
| **Dieser Attraccess-Server unterstützt noch keine iPads**                          | Aktualisieren Sie Attraccess                                                                                                                                                                                  |
| **Das iPad wurde mit der PIN geöffnet**, und eine Sitzung lässt sich nicht beenden | Öffnen Sie mit der PIN die Einstellungen der App und wählen Sie **An den Server zurückgeben**. Beenden Sie die Sitzung dann erneut                                                                            |
| Die App öffnet sich nicht mehr                                                     | Ihre Signatur ist abgelaufen: Installieren Sie sie neu                                                                                                                                                        |
| Bei Einträgen zu falschen PINs fehlen Fotos                                        | Öffnen Sie den Eintrag: Er nennt den Grund. Nennt er keinen, waren Fotos für dieses iPad aus, siehe [oben](#fotos-nach-einer-falschen-pin)                                                                    |
| **Dieses iPad ist nicht mehr registriert**                                         | Es wurde in Attraccess gelöscht. Richten Sie es mit der PIN neu ein und wählen Sie in den Flows das neue Gerät                                                                                                |

## Was nicht getestet ist

Wir hatten kein betreutes iPad. Diese Punkte sind offen, und wir freuen uns über Berichte:

- ob das Profil ohne MDM und mit einer selbst signierten App funktioniert
- Sperren, Entsperren und die Ablehnung auf einem echten iPad
- was nach einem Neustart, einem Absturz oder einem Update der App aus der Sperre wird. Entsperren Sie das iPad, bevor Sie eine neue Version installieren
- was die Ein-/Aus-Taste und Meldungen von iPadOS tun, während das iPad gesperrt ist
- Fotos mit den echten Kameras, während die App das iPad gesperrt hat, mit beiden Kameras zugleich und nacheinander
- Fotos, während die Seite in der App selbst die Kamera benutzt, etwa für einen QR-Code, und ob diese Kamera danach wieder funktioniert
- die Frage nach der Kamera-Berechtigung auf einem betreuten iPad
