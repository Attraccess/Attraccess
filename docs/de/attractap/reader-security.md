# Reader-Sicherheit

<!-- llms-description: Für wen sich das Sichern eines Attractap-Readers mit Secure Boot lohnt und für wen nicht, welche Nachteile es hat, und wie Sie Schlüssel erstellen und einen Reader sichern. -->

Ein Reader hängt offen neben der Maschine oder sogar draußen an der Tür. Wer lange genug mit ihm allein ist, kann ihn öffnen und eigene Software aufspielen. **Sichern** verhindert genau das: Ein gesicherter Reader startet nur Software von Ihrem eigenen Attraccess-Server.

**Die meisten Werkstätten brauchen das nicht.** Es ist für Türen und Maschinen gedacht, bei denen ein Einbruch großen Schaden anrichten würde. Und es hat seinen Preis: Es gilt für immer, und Sie müssen über Jahre auf die Schlüssel aufpassen.

## Brauche ich das?

Mit einem manipulierten **normalen** Reader könnte jemand:

- Ihr WLAN-Passwort und den Schlüssel auslesen, mit dem sich der Reader anmeldet
- eine Maschine starten oder eine Tür öffnen, die zu diesem Reader gehört, im Namen der Person, die gerade ihre Karte vorhält
- Karten kopieren, die an diesem Reader registriert oder gelöscht werden

Ein **gesicherter** Reader verhindert das alles.

Auch ein manipulierter Reader kann keine sichere Karte kopieren, die nur zum Anmelden benutzt wird. Und er erreicht nie Maschinen, die nicht zu ihm gehören.

```mermaid
flowchart TD
  accTitle: Soll ich diesen Reader sichern
  harm{Würde ein Einbruch an dieser Tür oder Maschine großen Schaden anrichten?} -- Nein --> normal[Normaler Reader genügt]
  harm -- Ja --> seen{Kann jemand unbemerkt am Reader arbeiten?}
  seen -- Nein --> normal
  seen -- Ja --> keys{Passt jemand über Jahre auf die Schlüssel auf?}
  keys -- Ja --> secure[Reader sichern]
  keys -- Nein --> move[Besser: Reader dorthin hängen, wo man ihn sieht]
```

| Ihre Situation                                                                           | Unser Rat                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Makerspace, Schule oder Verein, wo man sich kennt und die Reader in der Werkstatt hängen | **Nicht sichern.** Aufwand und Risiko sind größer als der Nutzen.                                                                                                                                   |
| Reader draußen oder in einem leeren Flur, an der Tür zu teurer Ausstattung               | **Überlegen.** Prüfen Sie zuerst, ob der Reader woanders hängen kann.                                                                                                                               |
| Gefahrstoffe, ein Serverraum oder Vorschriften, die Schutz gegen Manipulation verlangen  | **Sichern.** Schützen Sie auch die Tür, das Schloss und seine Kabel: Dafür bewirkt ein gesicherter Reader nichts.                                                                                   |
| Sie sorgen sich nur, dass Karten beim Registrieren kopiert werden                        | **Nicht sichern.** Erlauben Sie das [Registrieren nur an einem Reader, den Sie im Blick haben](attractap/rfid-cards.md#welche-reader-karten-registrieren-und-zurücksetzen-dürfen), etwa am Empfang. |

**Das handeln Sie sich ein:**

- **Es gibt kein Zurück.** Ein gesicherter Reader bleibt gesichert und gehört für immer zu Ihrer Installation. Sie können ihn nicht weiterverkaufen oder verleihen.
- **Sie dürfen die Schlüssel nicht verlieren.** Ohne sie bekommt der Reader nie wieder ein Update.
- **Reparieren wird schwerer.** Die Firmware lässt sich nicht mehr per USB aufspielen.
- **Es kann schiefgehen.** Fällt beim Sichern im falschen Moment der Strom aus, ist der Reader unter Umständen für immer kaputt.

**Nicht jeder Reader lässt sich sichern.** Öffnen Sie seine Einstellungen und den Tab **Kopplung**: Fehlt dort die Schaltfläche **Diesen Attractap sichern**, kann diese Version von Attraccess ihn nicht sichern.

Mehr dazu, wie viel Schutz angemessen ist: [Wie viel Sicherheit brauche ich?](best-practices/security.md)

## So funktioniert es

```mermaid
flowchart LR
  accTitle: Was Secure Boot bedeutet
  own[Update von Ihrem Server, mit Ihrem Siegel] --> check{Reader prüft das Siegel}
  foreign[Andere Software, ohne Ihr Siegel] --> check
  check -- Richtiges Siegel --> run[Reader startet]
  check -- Kein oder falsches Siegel --> stop[Reader startet sie nicht]
```

Das „Siegel“ ist eine digitale Signatur. Ihr Server erstellt sie mit dem **Signaturschlüssel**; das passende Schloss dazu ist im Reader **für immer** eingebrannt. Außerdem ist alles verschlüsselt, was auf einem gesicherten Reader gespeichert ist.

> [!WARNING]
> **Das Sichern lässt sich nicht rückgängig machen.** Verlieren Sie später alle Schlüssel, bekommt der Reader nie wieder ein Update. Lesen Sie diese Seite zu Ende, bevor Sie anfangen.

Verschlüsselt mit dem Server spricht jeder [gekoppelte](attractap/pairing.md) Reader, ob gesichert oder nicht.

## Die zwei Schlüssel

| Schlüssel                       | Wofür                                                                  | Wo er liegt                                                         |
| ------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Signaturschlüssel**           | Versiegelt die Updates für Ihre Reader                                 | Auf Ihrem Server und in dem Backup, das Sie herunterladen           |
| **Wiederherstellungsschlüssel** | Der Ersatz. Auch ihm vertraut jeder gesicherte Reader, für den Notfall | **Nur bei Ihnen.** Der Server löscht seine Kopie nach einer Prüfung |

## Einrichten

Öffnen Sie **Einstellungen** > **Attractap-Sicherheit**. Sie brauchen die Berechtigung **Systemeinstellungen verwalten**.

![Die Schlüssel mit ihrem Status und den Schaltflächen für den Wiederherstellungsschlüssel](../../_media/app/de/attractap-security-keys.webp)

1. Klicken Sie auf **Schlüssel erstellen**.
2. Klicken Sie auf **Wiederherstellungsschlüssel herunterladen**, und wählen Sie eine Passphrase mit mindestens 12 Zeichen.
3. Bewahren Sie Datei und Passphrase sicher auf, **nicht auf dem Server**: zum Beispiel auf einem USB-Stick im Tresor.
4. Klicken Sie auf **Wiederherstellungsschlüssel prüfen**, wählen Sie die Datei, und geben Sie die Passphrase ein. Der Status wird **Bereit**.
5. Klicken Sie auf **Backup des Signaturschlüssels herunterladen**, und bewahren Sie es genauso sicher auf.

Bevor Schritt 4 geklappt hat, lässt sich kein Reader sichern.

## Backup

Bewahren Sie alles hier auf. Lagern Sie die beiden Schlüsseldateien getrennt voneinander. Jede Datei ist ohne ihre Passphrase wertlos.

- den **Wiederherstellungsschlüssel** und seine Passphrase
- das **Backup des Signaturschlüssels** und seine Passphrase
- die **Datenbank** und den **Speicherordner** mit dem [Hauptgeheimnis](settings/security.md#hauptgeheimnis), immer zusammen

> [!WARNING]
> Geht die Datenbank oder das Hauptgeheimnis verloren, ist auch der Signaturschlüssel auf dem Server verloren. Haben Sie dann weder das Backup des Signaturschlüssels noch den Wiederherstellungsschlüssel, **können Ihre gesicherten Reader nie wieder aktualisiert werden**.

Sicherungen der Datenbank von **vor** der Prüfung enthalten den Wiederherstellungsschlüssel noch, verschlüsselt. Schützen Sie sie genauso gut.

## Wiederherstellen

**Wiederherstellen** holt den Signaturschlüssel zurück, aus seinem Backup oder aus dem Wiederherstellungsschlüssel. Das geht nur, wenn der Server keinen brauchbaren Signaturschlüssel hat oder kein Reader mit dem aktuellen gesichert ist.

- **Aus dem Backup des Signaturschlüssels:** Alles ist wie vorher.
- **Aus dem Wiederherstellungsschlüssel:** Er wird zum neuen Signaturschlüssel, und Sie bekommen einen **neuen** Wiederherstellungsschlüssel. Laden Sie ihn herunter, und prüfen Sie ihn wie beim Einrichten; erst dann können Sie weitere Reader sichern.

**Schlüssel neu erzeugen** ersetzt beide Schlüssel. Alte Backups sind danach wertlos. Das geht nur, solange kein Reader damit gesichert ist.

## Einen Reader sichern

Name, Kopplung und Einstellungen des Readers bleiben erhalten.

### Bevor Sie anfangen

- Die Schlüssel sind **Bereit**, und Sie haben [alles gesichert](#backup).
- Der Reader ist gekoppelt und online.
- Seine Stromversorgung ist zuverlässig, und **niemand zieht den Stecker**, bis alles fertig ist.
- Es wird gerade kein anderer Reader gesichert.

Fehlt etwas, ist die Schaltfläche grau und nennt den Grund.

### Ablauf

1. Öffnen Sie die Einstellungen des Readers und dort den Tab **Kopplung**.
2. Klicken Sie auf **Diesen Attractap sichern**, und lesen Sie die Warnung.
3. Geben Sie den Namen des Readers ein, und klicken Sie auf **Vorabprüfung starten**. Dabei wird nur geprüft und noch nichts geändert.
4. Ist alles in Ordnung, klicken Sie auf **Starten**.
5. Warten Sie auf **Gesichert**. Die Seite zeigt jeden Schritt.

```mermaid
flowchart TD
  accTitle: Bis wann Sie abbrechen können
  a[Vorabprüfung und Übertragung] --> b[Schlüssel eingebrannt]
  b -- Ab hier kein Zurück --> c[Bootloader geschrieben, Verschlüsselung, Migration]
  c --> d[Gesichert]
  a -. Abbrechen möglich .-> stop[Reader bleibt, wie er war]
```

### Nicht abstecken: die zwei kritischen Zeiträume

> [!WARNING]
> Verliert der Reader in einem dieser Momente den Strom, kann er **für immer kaputt** sein. Die Seite und der Reader zeigen **Nicht abstecken**.
>
> 1. **Während der Bootloader geschrieben wird** (der Schritt heißt dann noch **Schlüssel eingebrannt**)
> 2. **Während der Speicher verschlüsselt wird** (**Verschlüsselung** und **Migration**). Der Bildschirm kann dabei einige Minuten dunkel bleiben.

Zu allen anderen Zeiten schadet eine Unterbrechung nicht. Der Vorgang wartet und geht weiter, wenn der Reader wieder da ist.

### Wenn etwas schiefgeht

| Sie sehen                         | Das hilft                                                                                                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sie haben es sich anders überlegt | **Abbrechen** geht, bis die Schlüssel eingebrannt sind. Der Reader läuft weiter wie vorher.                                                                                           |
| **Fehlgeschlagen**                | Lesen Sie den Grund. Gibt es die Schaltfläche **Erneut versuchen**, ist das ungefährlich.                                                                                             |
| **Unterbrochen**                  | Der Reader ist in der zweiten Hälfte seit mehr als 15 Minuten weg. Schalten Sie ihn wieder ein; verbindet er sich, geht es weiter. Wenn nicht, muss er wahrscheinlich ersetzt werden. |

### Nach dem Sichern

Das ändert sich **für immer**:

- Der Reader nimmt nur noch Updates von **Ihrer** Installation an. Sie kommen weiterhin von selbst.
- Er lässt sich nicht mehr per USB flashen oder einrichten.
- Er kann nicht zu einer anderen Attraccess-Installation umziehen. Auch das Entfernen der Kopplung ändert daran nichts.

Zeigt ein Reader **Kein Signaturschlüssel für diesen Attractap**, bekommt er keine Updates mehr. [Stellen Sie den Signaturschlüssel wieder her](#wiederherstellen).

Jetzt können Sie auch nur noch gesicherte Reader Karten beschreiben lassen: [Welche Reader Karten registrieren und zurücksetzen dürfen](attractap/rfid-cards.md#welche-reader-karten-registrieren-und-zurücksetzen-dürfen).

## Identität und Sicherheitsstatus des Readers

Bei jeder Verbindung meldet ein gesicherter Reader seine Sicherheitseinstellungen. Der Server vergleicht sie und zeigt das Ergebnis in der Liste der Reader und im Tab **Kopplung**:

| Anzeige                              | Bedeutung                                                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| **Gesichert**                        | Alles passt, und der Reader hat Ihre Schlüssel.                                                                   |
| **Nicht gesichert**                  | Etwas passt nicht. Im Tab **Kopplung** steht, was.                                                                |
| **Laborschlüssel (nicht gesichert)** | Auf dem Reader läuft Software für Entwickler. Updates dafür kann jeder erstellen. Nutzen Sie ihn nicht im Alltag. |
| Nichts                               | Ein normaler Reader ohne diesen zusätzlichen Schutz.                                                              |

## Einrichtung per Bluetooth

Ein neuer Reader lässt sich [per Bluetooth einrichten](attractap/setup.md#per-bluetooth-einrichten). So ist das geschützt:

- Nur ein **nicht gekoppelter** Reader öffnet diese Einrichtung von selbst, für 10 Minuten.
- Die Verbindung ist verschlüsselt.
- Ist eine PIN gesetzt, kann ohne sie niemand etwas ändern. Nach **5 falschen PINs** lehnt der Reader auch die richtige ab, bis Sie ihn kurz ausstecken oder an ihm wieder auf **Bluetooth-Einrichtung** tippen.

Auch ein **gekoppelter** Touch oder eine gekoppelte BLE Bridge kann Bluetooth öffnen, für [Hilfe bei der Verbindung](attractap/connection-help.md#hilfe-per-bluetooth). Dafür gelten strengere Regeln:

- Nur wer am Gerät steht, kann es mit dessen Taste öffnen, und nur solange es **nicht** mit Attraccess verbunden ist. Es schließt 10 Sekunden, nachdem die Verbindung wieder steht. Ein gekoppelter Lite öffnet es nie.
- Ohne PIN lässt sich nichts lesen oder ändern. Ist keine PIN gesetzt, öffnet es sich gar nicht. Nach 5 falschen PINs hilft die Taste nicht: Stecken Sie das Gerät kurz aus, oder warten Sie, bis es wieder verbunden war.
- Es kann die Ursache zeigen und WLAN und Serveradresse ändern, sonst nichts. PIN und Kopplung lassen sich nicht ändern.
- Durch eine neue Adresse vertraut das Gerät keinem neuen Server. Es spricht weiter nur mit dem Attraccess, mit dem es gekoppelt ist.

Zwei Grenzen bleiben, weil Bluetooth nicht beweist, welches Gerät antwortet. Jemand in der Nähe könnte einen Reader nachahmen und die PIN sehen, die Sie eintippen. Prüfen Sie deshalb den Namen in der Liste des Browsers, und [setzen Sie eine neue PIN](attractap/setup.md), wenn Ihnen etwas merkwürdig vorkommt. Außerdem kann jemand in der Nähe die 5 PIN-Versuche aufbrauchen, solange das Fenster offen ist. Stecken Sie das Gerät dann kurz aus und öffnen Sie das Fenster erneut.

> [!WARNING]
> Solange **keine PIN** gesetzt ist, können alle in der Nähe den Reader in diesen 10 Minuten einrichten. Setzen Sie deshalb zuerst die PIN. Auch dann kann so ein Reader nichts, bevor Sie ihn freigeben: Geben Sie nur einen Reader frei, dessen Code oder Farben Sie selbst verglichen haben.

## Angreifermodell und Grenzen

Das Sichern schützt gegen jemanden, der einen Reader mitnimmt, ihn öffnet und mit üblichem Werkzeug daran arbeitet, etwa eine Woche lang und mit etwa 1.000 Euro. Diese Person soll keine eigene Software darauf starten, keine Schlüssel auslesen und ihn nicht als gesichert ausgeben können.

Es schützt **nicht** gegen:

- Angriffe auf den Chip selbst mit Spezialgerät, zum Beispiel gezielte Störungen seiner Stromversorgung. Dazu gehört auch der Herstellerhinweis AR2026-005.
- einen Reader, der lügt. Den Status meldet der Reader selbst. Wurde seine Software durch so einen Angriff ersetzt, kann er alles melden.
- gestohlene Schlüssel. Die Schlüssel in einem gesicherten Reader lassen sich nicht austauschen oder widerrufen.

Technische Einzelheiten: [Attractap-Interna](developer/attractap-internals.md).
