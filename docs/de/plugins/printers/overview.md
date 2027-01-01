# 3D-Drucker

<!-- llms-description: Bambu-Lab-, Prusa-, OctoPrint- und Klipper-Drucker anbinden: Fortschritt, Pausieren und Abbrechen, Filament und Heizen, eigene Dateien, Druckverlauf, Materialabrechnung, Flows und Lesegerät. -->

Mit dem Plugin **3D-Drucker** sehen Mitglieder ihren Druck auf der Seite der Ressource und am Lesegerät, pausieren ihn, brechen ihn ab, wechseln das Filament, bewegen und heizen den Drucker und starten eigene geslicte Dateien. Verwalter bekommen den Verlauf aller Drucke, den Materialverbrauch und Meldungen, wenn etwas schiefgeht. Alles bleibt in Ihrem Netzwerk: eine Cloud eines Herstellers wird nicht benutzt.

```mermaid
flowchart LR
  accTitle: Attraccess liest den Drucker und gibt Befehle berechtigter Personen an ihn weiter
  member[Mitglied<br/>Web oder Lesegerät] --> attraccess[Attraccess]
  attraccess -->|"starten, pausieren, abbrechen,<br/>Filament, bewegen, heizen"| printer[3D-Drucker]
  printer -->|"Zustand, Fortschritt,<br/>Temperaturen"| attraccess
```

> [!NOTE]
> Nur verfügbar, wenn das Plugin **3D-Drucker** installiert ist, siehe [Plugins installieren](plugins/installing-plugins.md). Zum Hinzufügen und Einrichten von Druckern brauchen Sie die Berechtigung **3D-Drucker verwalten** (`printers.manage`); Ressourcenverwalter und Administratoren haben sie.

> [!WARNING]
> Ein Start aus der Ferne bewegt eine echte Maschine, ebenso die Schaltflächen für Filament, Bewegen und Heizen. Jemand muss am Drucker sein und prüfen, dass nichts im Weg ist und das Druckbett leer und sauber ist. **Attraccess schaltet Heizungen nicht von selbst aus**, auch nicht am Ende der Sitzung. Attraccess ist **keine Sicherheitsfunktion**: Es ersetzt weder Aufsicht noch Brandschutz.

## Einen Drucker hinzufügen

1. Öffnen Sie **Geräte** → **Alle Geräte** → **Gerät hinzufügen** → **3D-Drucker**.
2. Wählen Sie Ihren Drucker unter **In Ihrem Netzwerk gefunden**. Fehlt er, klicken Sie auf **Mein Drucker ist nicht dabei**, wählen die Marke und geben die Adresse ein.
3. Geben Sie ein, was die Marke verlangt (siehe unten), und klicken Sie auf **Verbindung testen**.
4. Klicken Sie auf **Drucker hinzufügen**.

Wenn Attraccess in einem Container läuft oder der Drucker in einem anderen Netzwerk steht, wird nichts gefunden. Das ist normal: Geben Sie die Adresse selbst ein.

![Die Seite „3D-Drucker hinzufügen“ mit den wählbaren Marken](../../../_media/app/de/printers-add.webp)

| Testergebnis                                  | Was zu tun ist                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------- |
| **Verbunden**                                 | Status und Steuerung funktionieren                                           |
| **Verbunden, aber Steuern ist nicht möglich** | Der Drucker meldet nur. Der Text sagt, was Sie am Drucker einschalten müssen |
| **Zugangsdaten abgelehnt**                    | Prüfen Sie Schlüssel, Passwort oder Zugangscode am Drucker                   |
| **Nicht erreichbar**                          | Prüfen Sie die Adresse, ob der Drucker an ist, und das Netzwerk              |
| **Falsche Art von Gerät**                     | Unter dieser Adresse antwortet etwas anderes                                 |

Derselbe Drucker lässt sich nicht zweimal hinzufügen. Eine neue IP-Adresse tragen Sie unter **Einstellungen** → **Verbindung** des Druckers ein; er bleibt dasselbe Gerät.

### Bambu Lab (Serien X1, P1, P2, A1 und H2)

1. Schalten Sie am Drucker **LAN Only** und den **Developer Mode** ein. Ohne sie meldet der Drucker eventuell nur seinen Status.
2. Geben Sie IP-Adresse, Seriennummer (am Drucker unter **Device**) und Zugangscode ein.

Attraccess merkt sich das Zertifikat des Druckers. Ändert es sich, zum Beispiel nach einem Firmware-Update, verbindet Attraccess erst wieder, wenn ein Verwalter in den Einstellungen des Druckers auf **Neues Zertifikat anzeigen** klickt, die beiden Fingerabdrücke vergleicht und das neue annimmt.

Ein Bambu-Drucker meldet Fehler als Nummern. Um zu zeigen, was sie bedeuten, lädt Attraccess einmal pro Woche Bambus öffentliche Liste der Fehlertexte auf Englisch und Deutsch von `e.bambulab.com`, sobald ein Bambu-Drucker hinzugefügt ist. Die Anfrage nennt weder Drucker noch Seriennummer noch Fehler. Ohne Internetzugang zeigt Attraccess stattdessen die Nummer und einen Link zu Bambus Hilfe.

### Prusa (PrusaLink)

Schalten Sie PrusaLink am Drucker ein. Geben Sie Adresse, Benutzername (in der Regel `maker`) und das Passwort aus den Netzwerkeinstellungen des Druckers ein. Ältere Firmware verwendet stattdessen einen API-Schlüssel.

### OctoPrint

Geben Sie die Adresse von OctoPrint ein. Klicken Sie auf **Schlüssel bei OctoPrint anfordern** und bestätigen Sie die Anfrage in OctoPrint, oder fügen Sie einen API-Schlüssel aus dessen Einstellungen ein. Zum Bewegen, Extrudieren und Heizen braucht der Benutzer des Schlüssels in OctoPrint die Berechtigung **Control**.

### Klipper (Moonraker)

Geben Sie die Adresse des Klipper-Rechners ein. Der Port ist 7125, sofern Sie ihn nicht geändert haben. Ein Schlüssel ist nur nötig, wenn Moonraker danach fragt; stattdessen können Sie den Attraccess-Server bei Moonraker als vertrauenswürdigen Client eintragen.

## Was welche Marke kann

| Funktion                                | Bambu Lab                                             | PrusaLink           | OctoPrint            | Klipper                                                                             |
| --------------------------------------- | ----------------------------------------------------- | ------------------- | -------------------- | ----------------------------------------------------------------------------------- |
| Pausieren, fortsetzen, abbrechen        | Ja, im Developer Mode                                 | Ja                  | Ja                   | Ja                                                                                  |
| Dateien hochladen und starten           | `.gcode.3mf`, `.3mf`, `.gcode`                        | `.bgcode`, `.gcode` | `.gcode`, `.gco`     | `.gcode`                                                                            |
| Kamera (Standbilder)                    | Serien A1 und P1                                      | Wenn vorhanden      | Wenn eingerichtet    | Wenn eingerichtet                                                                   |
| Licht                                   | Ja                                                    | Nein                | Nein                 | Ein Power-Gerät oder Ausgangs-Pin namens „light“                                    |
| Material wählen (Plätze)                | Mit AMS                                               | Nein                | Nein                 | Mit Happy Hare oder AFC                                                             |
| Geladene Plätze anzeigen                | AMS, AMS lite, AMS 2 Pro, AMS HT, externe Spule       | Nein                | Nein                 | Gates von Happy Hare, Lanes von AFC                                                 |
| Filament laden und entladen             | Ja, nicht bei zwei Düsen                              | Nein                | Nein                 | Mit Happy Hare oder AFC, sonst mit den Makros `LOAD_FILAMENT` und `UNLOAD_FILAMENT` |
| Material und Farbe eines Platzes ändern | Ja, nicht bei Spulen, die der Drucker am Chip erkennt | Nein                | Nein                 | Mit Happy Hare oder AFC                                                             |
| Spule neu einlesen                      | Plätze eines AMS                                      | Nein                | Nein                 | Nein                                                                                |
| Filament trocknen                       | AMS 2 Pro und AMS HT                                  | Nein                | Nein                 | Nein                                                                                |
| Extrudieren und zurückziehen            | Ja, nicht bei zwei Düsen                              | Nein                | Ja                   | Ja                                                                                  |
| Grundstellung und Achsen bewegen        | Ja                                                    | Nein                | Ja                   | Ja                                                                                  |
| Temperatur der Düse                     | Ja, nicht bei zwei Düsen                              | Nein                | Ja, aktives Werkzeug | Ja                                                                                  |
| Temperatur des Betts                    | Ja                                                    | Nein                | Ja                   | Ja                                                                                  |
| Schichten                               | Ja                                                    | Nein                | Nein                 | Wenn der Slicer sie schreibt                                                        |

Schaltflächen für etwas, das ein Drucker nicht kann, werden nicht angezeigt. Bambu-Drucker mit zwei Düsen sind H2D, H2D Pro, H2C und X2D: Was die Tabelle dort ausnimmt, geht am Bildschirm des Druckers.

## Einen Drucker einer Ressource zuordnen

Jeder Drucker gehört zu höchstens einer [Ressource](resources/creating-resources.md). Klicken Sie unter **Einstellungen** → **Druckereinstellungen** des Druckers auf **Ressource wählen**, oder wählen Sie den Drucker in den Einstellungen der Ressource unter **3D-Drucker**.

| Einstellung                                                          | Bedeutung                                                                                             | Vorgabe    |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------- |
| **Mitglieder dürfen den Drucker steuern**                            | Pausieren, Fortsetzen, Abbrechen, Licht, Filament, Bewegung und Temperaturen, mit laufender Sitzung   | An         |
| **Mitglieder dürfen Dateien hochladen und starten**                  | Starten braucht eine laufende Sitzung                                                                 | An         |
| **Mitglieder sehen die Kamera**                                      | Mit laufender Sitzung                                                                                 | An         |
| **Ein Druck ohne Sitzung**                                           | **Nichts tun**, **Die Verantwortlichen benachrichtigen** oder **Den Druck pausieren**, nach 5 Minuten | Nichts tun |
| **Ressource sperren, solange der Drucker einen schweren Fehler hat** | Die Ressource braucht Aufmerksamkeit, bis der Drucker sich erholt                                     | An         |
| **Ressource auch sperren, solange der Drucker nicht erreichbar ist** | Dasselbe, wenn der Drucker nicht antwortet                                                            | Aus        |

> [!NOTE]
> **Mitglieder dürfen den Drucker steuern** hieß bisher **Mitglieder dürfen pausieren, fortsetzen und abbrechen**. Wo die Einstellung an ist, können Mitglieder jetzt auch das Filament wechseln und den Drucker bewegen und heizen. Schalten Sie sie aus, wenn Sie das nicht möchten; dann können sie auch nicht mehr pausieren oder abbrechen.

**Lassen Sie die letzte Einstellung aus, wenn eine Sitzung an der Ressource den Strom des Druckers schaltet.** Mitglieder können eine gesperrte Ressource nicht starten, der Drucker bliebe also ausgeschaltet. Das Häkchen **Ressource als ungesund markieren, solange ein Gerät nicht erreichbar oder gestört ist** im [einfachen Modus](flows/simple-mode.md#den-zustand-der-geräte-überwachen) wirkt genauso, wenn der Drucker dort eines der Geräte ist.

Die Sperre wegen eines schweren Fehlers wird aufgehoben, wenn niemand eine Sitzung an der Ressource hat und der Drucker seit einer Minute nicht erreichbar ist, etwa weil sein Strom abgeschaltet wurde. Besteht der Fehler noch, wenn der Drucker zurückkommt, wird die Ressource wieder gesperrt. Wer Meldungen über den Zustand der Ressource bekommt, erfährt beim Aufheben, dass sie wiederhergestellt ist.

Ein abgebrochener oder einfach fehlgeschlagener Druck sperrt die Ressource nicht, ebenso wenig ein Filamentwechsel, der auf eine Antwort wartet. OctoPrint und Klipper laufen auf einem eigenen Computer: Antwortet dieser, aber der Drucker ist ausgeschaltet, gilt der Drucker als nicht erreichbar, nicht als fehlerhaft.

## Den Drucker benutzen

Öffnen Sie die Ressource. Die Karte **3D-Drucker** liegt unter der für Ihre Sitzung. Oben nennt sie den Drucker, seinen Zustand und die Temperaturen und schaltet das Licht. Darunter gibt es bis zu vier Ansichten: **Drucken**, **Filament**, **Heizen** und **Bewegen**. Sie sehen nur, was Ihr Drucker kann und Sie dürfen. **Drucken** zeigt Fortschritt, Restzeit, das bisher verbrauchte Material und die Kamera.

![Die Karte „3D-Drucker“ auf der Seite einer Ressource während eines laufenden Drucks](../../../_media/app/de/printers-machine.webp)

- Ohne laufende Sitzung sehen Sie nur Zustand, Fortschritt und Restzeit.
- Mit einer Sitzung können Sie pausieren, fortsetzen und abbrechen, das Filament wechseln, bewegen und heizen, wenn die Druckereinstellungen es erlauben.
- Verwalter, also Personen mit **3D-Drucker verwalten** oder Wartungsrecht für die Ressource, dürfen ohne Sitzung alles außer einen Druck starten: Zum **Starten** brauchen auch sie, wie alle anderen, eine laufende Sitzung.

### Eine eigene Datei drucken

Ein Drucker druckt geslicte Dateien: aus Ihrem eigenen Slicer oder in Attraccess aus einem 3D-Modell erzeugt, siehe [Ein Modell slicen](#ein-modell-slicen).

1. Klicken Sie auf **Datei drucken**. Unter **Bereit für** den Drucker stehen Ihre Dateien, die zu ihm passen, mit Druckzeit und Material, soweit die Datei sie nennt.
2. Wählen Sie eine aus oder klicken Sie auf **Datei hochladen**.
3. Bei mehreren Materialplätzen wählen Sie den Platz für jede Farbe der Datei. Bei einem Klipper-Drucker teilt Attraccess Ihre Wahl vor dem Start Happy Hare oder AFC mit; sie wirkt, wenn der G-Code der Datei seine Werkzeuge anwählt (`T0`, `T1`), wie es Dateien für einen Materialwechsler tun.
4. Prüfen Sie das Druckbett und setzen Sie den Haken bei **Das Druckbett ist leer und sauber**. Bei einer in Attraccess geslicten Datei nennt der Text auch die Druckplatte, die darauf liegen muss. Meldet der Drucker eine andere Düse als die, für die die Datei geslict wurde, erscheint eine Warnung.
5. Klicken Sie auf **Druck starten**.

Lehnt der Drucker ab, sagt der Dialog warum, mit der Fehlernummer des Druckers, wenn es eine gibt.

Bestätigt der Drucker den Start nicht, sehen Sie am Drucker nach, bevor Sie es erneut versuchen: Vielleicht druckt er schon. Bis er einen Druck meldet, höchstens drei Minuten lang, startet Attraccess dort nichts anderes.

Eine große Datei braucht Minuten bis zum Drucker. Sie können die Seite inzwischen verlassen: Der Druck startet von selbst, außer Ihre Sitzung ist bis dahin zu Ende. Sie bekommen eine Meldung, wenn er nicht gestartet werden konnte.

Dauert der Druck länger, als Ihre Sitzung läuft, bevor sie [automatisch endet](resources/creating-resources.md), erscheint eine Warnung.

Wer die Ressource starten darf, kann Dateien auch **ohne** Sitzung hochladen und ansehen, unter **Meine Dateien**, zum Beispiel von zu Hause, und dafür [Modelle slicen](#ein-modell-slicen). Das gilt auch für Personen, die nur mit einer Aufsicht starten dürfen. Um einen Druck zu starten, braucht es eine Sitzung. Mitglieder sehen nur ihre eigenen Dateien. Wer die Ressource betreut, sieht auch, was andere für ihren Drucker behalten; dort gelöscht, bleibt eine solche Datei auf den anderen Druckern.

Eine geslicte Datei ist für ein Druckermodell gemacht und lässt sich nicht für ein anderes umwandeln; angeboten wird sie nur auf den Druckern, für die sie geslict wurde. Von der Seite einer Ressource aus hochgeladen, gehört sie zu diesem Drucker. Auf der Seite **3D-Druck** hochgeladen, bekommt sie der einzige Drucker, der sie drucken kann; können es mehrere, fragt Attraccess, für welche Drucker sie geslict wurde. Der in der Datei genannte Drucker ist dort vorgewählt, Drucker, die sie nicht drucken können, sind mit Begründung ausgegraut. Die Drucker lassen sich später auf der Seite **3D-Druck** ändern, mit **Drucker** im Menü der Datei. Um auf einem anderen Drucker zu drucken, laden Sie das 3D-Modell hoch und slicen es.

### Das Filament wechseln

Öffnen Sie **Filament**. Jede Spule ist dort gezeichnet, wo sie im Drucker steckt, mit Material, Farbe und, wenn der Drucker es meldet, der restlichen Menge. Die Plätze heißen wie am Drucker: **A1** bis **A4** beim ersten AMS, **B1** bis **B4** beim zweiten, **Ext** für die externe Spule. Von jedem belegten Platz führt eine Linie zur Leiste darunter; die benutzte hat die Farbe ihres Filaments. Die Leiste handelt immer von dem Filament, das gerade geladen ist.

![Die Ansicht „Filament“ mit vier Spulen, Linien von den Spulen und dem geladenen Filament in der Leiste darunter](../../../_media/app/de/printers-filament.webp)

- **Laden** unter einer Spule und **Entladen** in der Leiste heizen die Düse, bewegen das Filament und spülen die Düse. Das dauert Minuten. Die Leiste zeigt die Schritte; Sie können die Seite inzwischen verlassen.
- Der **Stift** an einer Spule setzt ihr Material und ihre Farbe, damit Attraccess zu einer Datei den richtigen Platz vorschlägt. Erkennt ein Bambu-Drucker eine Spule an ihrem Chip, setzt er beides selbst, und es lässt sich nicht ändern. **Chip neu lesen** lässt ein AMS den Chip noch einmal lesen.
- Bei mehreren Materialwechslern wählen Sie oben einen aus. Ein Punkt markiert den, der benutzt wird.
- **Trocknen** gibt es für AMS 2 Pro und AMS HT. Temperatur und Stunden sind passend zum Material vorgeschlagen. Während des Trocknens lässt sich kein Filament laden oder schieben, und die Achsen bewegen sich nicht; **Trocknen beenden** geht immer.
- Hält der Drucker wegen eines Problems mit dem Filament an, sagt die Leiste, was zu tun ist, zum Beispiel das Filament in den Druckkopf zu schieben. Ein Bambu-Drucker ohne AMS bittet immer so um Ihre Mithilfe. Klicken Sie danach auf **Erneut versuchen**, oder auf **Erledigt, weiter**, wenn gefragt wird, ob Filament ausgetreten ist. **Abbrechen** beendet den Wechsel und schaltet die Düse aus. Steht es so in der Leiste, antworten Sie stattdessen am Bildschirm des Druckers. Klipper- und OctoPrint-Drucker machen mit **Fortsetzen** weiter.

Drucker, die nicht selbst laden können, zeigen, wie es mit **Heizen** von Hand geht. Drucker mit zwei Düsen zeigen ihre Spulen, geladen und entladen wird aber an ihrem eigenen Bildschirm.

Filament, das außerhalb eines Drucks geladen, gespült oder extrudiert wird, wird nicht gezählt und nicht abgerechnet.

### Heizen und Filament bewegen

![Die Ansicht „Heizen“ mit den Temperaturen von Düse und Bett und den Schaltflächen zum Bewegen des Filaments](../../../_media/app/de/printers-heat.webp)

> [!WARNING]
> Heizen und bewegen Sie nur einen Drucker, neben dem Sie stehen. Die Heizungen **bleiben an, bis jemand sie ausschaltet**, auch wenn Ihre Sitzung endet. Klicken Sie auf **Aus**, bevor Sie gehen.

- **Temperaturen:** Wählen Sie ein Material, ändern Sie die Grad mit **-** und **+** oder tippen Sie sie ein. Während eines Filamentwechsels stellt der Drucker sie selbst ein. Die Düse nimmt 150 bis 300 °C an, das Bett 30 bis 110 °C, oder weniger, wenn der Drucker weniger erlaubt. Eine Zahl außerhalb davon wird nicht gesendet.
- **Filament bewegen:** 10 oder 50 mm Filament vorschieben oder zurückziehen. Die Düse muss mindestens 170 °C heiß sein.

### Die Achsen bewegen

![Die Ansicht „Bewegen“ mit dem runden Feld für den Druckkopf und den Schaltflächen für das Bett](../../../_media/app/de/printers-move.webp)

1. Sehen Sie nach, ob der Bauraum frei ist, und klicken Sie auf **Ja, Bewegung freigeben**.
2. Klicken Sie auf das Haus in der Mitte, um die Grundstellung anzufahren.
3. Klicken Sie auf einen Teil des runden Feldes: Der innere Ring bewegt um 1 mm, der äußere um 10 mm. Die Schaltflächen daneben ändern den Abstand zwischen Düse und Bett. Sie nennen, was sich wohin bewegt, wie Sie es von vorn am Drucker sehen. Weiß Attraccess nicht, ob sich Bett oder Kopf bewegt, heißt hoch: weiter auseinander.

Die Bewegung sperrt sich wieder, wenn der Drucker etwas anderes beginnt oder Sie die Ansicht verlassen. **Sperren** tut es sofort.

Filament, Bewegen und Heizen gehen, solange der Drucker bereit ist oder nachdem ein Druck fertig, fehlgeschlagen oder abgebrochen ist. Ist ein Druck **pausiert**, geht alles außer Achsen bewegen und Trocknen. Ein pausierter Druck kann weitergehen, sobald der Filamentwechsel fertig ist. Während der Drucker druckt, geht nur **Trocknen beenden**.

### Ein Modell slicen

Wo ein [Slicer eingerichtet](plugins/printers/slicer.md) ist, hat die Seitenleiste die Seite **3D-Druck**. Sie listet Ihre Dateien und nennt zu jeder die Drucker, für die es etwas gibt: bereit, neu zu slicen, wartend, wird geslict oder fehlgeschlagen. Drucker, um die Sie sich kümmern müssen, stehen vorn; nach dreien ist der Rest eine Zahl wie **+2**. Eine nie geslicte Datei zeigt **Noch nicht geslict**. Der Filter **Geslict für** lässt nur die Dateien übrig, für die es bei einem Drucker etwas gibt. Eine Datei gehört Ihnen und gilt für alle Drucker, Sie laden sie also einmal hoch.

Der Eintrag erscheint, wenn Sie für mindestens einen Drucker slicen dürfen oder eigene Dateien haben; Personen mit **3D-Drucker verwalten** sehen ihn auch, solange noch kein Drucker zum Slicen eingerichtet ist. Auf der Seite einer Ressource öffnet **Modell slicen** ihn mit diesem Drucker.

![Die Seite „3D-Druck“ mit Modellen und geslicten Dateien](../../../_media/app/de/printers-slicer-page.webp)

1. **Hochladen:** ein Modell als `.stl`, `.obj` oder `.3mf` mit **Datei hochladen**, oder öffnen Sie eine eigene Datei. Eine Datei, die schon G-Code enthält (`.gcode.3mf`), bleibt als geslicte Datei erhalten.
2. **Drucker:** Das Feld **Drucker** nennt den Drucker, für den Sie slicen. **Ändern** wählt einen anderen; jede Karte zeigt den Bauraum und ob die Datei dort bereit ist. Ein Drucker, auf den das Modell nicht passt, ist nicht wählbar, außer es passt auf keinen: Dann öffnen Sie die Datei auf einem beliebigen und verkleinern es.
3. **Vorbereiten:** Die Platte hat die Größe des Druckers. Die Werkzeuge daneben fügen ein Modell hinzu und können das gewählte **Verschieben**, **Drehen**, in der **Größe** ändern, **Flach hinlegen**, anordnen, kopieren oder löschen. Ziehen Sie die Griffe am Objekt oder tippen Sie genaue Werte ein. Ein Objekt, das nicht passt, ist rot. **Rückgängig** und **Wiederholen** (Strg+Z und Umschalt+Strg+Z, am Mac mit Cmd) nehmen jede Änderung zurück, seit Sie die Datei auf diesem Drucker geöffnet haben.
4. **Wählen** Sie in den Einstellungen: Druckplatte, Düse, Qualität (**Fein**, **Standard**, **Schnell**), Stabilität (**Leicht**, **Normal**, **Stabil**), Stützen und Filament. Bei mehreren Materialplätzen sind die Farben und das Filamentprofil jedes Platzes nach dem vorgewählt, was eingelegt ist. **Druckprofil** und **Alle Einstellungen** enthalten jedes passende Profil sowie Schichthöhe, Wände, Füllung, Temperaturen, Geschwindigkeiten und mehr, mit einer Suche; Verantwortliche können diese beiden ausschalten. **Alle Einstellungen** gelten für die Datei auf jedem Drucker. Wählen Sie ein Druckprofil, werden dort geänderte Wände und Füllung zurückgesetzt.
5. Klicken Sie auf **Slicen**. Sie können die Seite verlassen; das Slicen läuft weiter.
6. **Prüfen** Sie das Ergebnis unter **Vorschau**: Mit dem Schieber sehen Sie in die Schichten hinein. Unter **Farbe nach** färben Sie die Linien nach **Linientyp** oder **Filament**, mit dem Auge blenden Sie Linientypen aus. Druckzeit und Material stehen daneben.
7. Klicken Sie auf **Drucken**. Haben Sie keine eigene Sitzung, startet der Dialog zuerst eine, mit denselben Fragen wie auf der Seite der Ressource. Prüfen Sie dann Materialplätze und Bett und klicken Sie auf **Druck starten**. Hören Sie nach dem Start der Sitzung auf, läuft die Sitzung weiter. Das Ergebnis steht außerdem unter **Meine Dateien** dieses Druckers.

Am Telefon sind die Einstellungen ein Blatt am unteren Rand: Tippen Sie ein Objekt an, um es zu wählen, ziehen Sie es, um es zu verschieben, und öffnen Sie das Blatt für die Einstellungen.

![Den Drucker zum Slicen wählen](../../../_media/app/de/printers-slicer-chooser.webp)

![Der Slicer mit den Werkzeugen auf der Platte und den Einstellungen daneben](../../../_media/app/de/printers-slicer-prepare.webp)

![Die Vorschau der geslicten Schichten mit Druckzeit, Material und „Drucken“](../../../_media/app/de/printers-slicer-check.webp)

![Materialplätze und Druckbett direkt vor dem Start prüfen](../../../_media/app/de/printers-slicer-print.webp)

Ist die gewählte Düse nicht die, die der Drucker meldet, warnt die Seite: Wechseln Sie vor dem Drucken die Düse am Drucker. Ein Düsenwechsel setzt nur zurück, was nicht mehr passt, und die Seite sagt es.

Was das Modell beschreibt (Objekte, ihre Größe und Drehung, Qualität, Stabilität, Stützen und die weiteren Formeinstellungen), gilt für alle Drucker gleich. Was zu einem Drucker gehört (wo die Objekte stehen, Materialplätze, Düse, Platte, Filament- und Druckprofil, Einstellungen zu Material und Geschwindigkeit), wird für jeden Drucker für sich gespeichert. Ändert sich das Modell, muss für jeden Drucker neu geslict werden; eine Änderung für einen Drucker betrifft nur diesen. Zwei Drucker mit derselben Einrichtung teilen sich ein Slice-Ergebnis, solange an der Datei für den zweiten nichts geändert wurde. Kann ein Drucker eine Einstellung der Datei nicht nutzen, nennt die Seite sie, und sie wird dort nicht angewendet.

In Bambu Studio oder OrcaSlicer auf eine 3MF gemalte Farben bleiben erhalten, und jedes Objekt kann einen eigenen Materialplatz bekommen. Ohne Materialwechsler wird ein farbiges Modell einfarbig gedruckt. Lassen sich Farben einer Datei nicht übernehmen oder werden mehrere davon in derselben Farbe gedruckt, sagt die Seite das.

Was nicht zusammen gedruckt werden kann, lehnt die Seite schon vor dem Slicen ab: Materialien, die nicht zusammenpassen, etwa PLA und ABS, und bei einem Bambu-Drucker die externe Spule zusammen mit dem AMS. Dasselbe gilt für ein eingelegtes Material, das die Verwaltung nicht anbietet; legen Sie ein anderes ein oder wählen Sie das Filament selbst.

Sie sehen nur Ihre eigenen Dateien. Personen mit **3D-Drucker verwalten** können mit dem Filter **Person** auch die aller anderen ansehen.

### Dateien und Grenzen

Sie können bis zu 100 Dateien behalten: Modelle und hochgeladene geslicte Dateien, Ergebnisse zählen bei dieser Zahl nicht mit. Alle Ihre Dateien zusammen, Ergebnisse eingeschlossen, dürfen höchstens zehnmal so groß sein wie die bei den Druckern eingestellte **Größte hochladbare Datei** (200 MB, wenn nichts anderes eingestellt ist, also 2 GB). Modelle, die eine Weile niemand geöffnet, geslict oder gedruckt hat, werden mit ihren Ergebnissen gelöscht (90 Tage, wenn der Verwalter nichts anderes eingestellt hat). Hochgeladene geslicte Dateien bleiben, bis Sie sie löschen. Wird eine Person gelöscht, werden auch ihre Dateien gelöscht.

### Am Lesegerät

Lesegeräte zeigen Fortschritt und Restzeit eines Drucks an der Ressource. Läuft eine Sitzung, zeigt das Lesegerät stattdessen, wer die Ressource benutzt. Ohne Anmeldung nennt das Plugin weder eine Datei noch eine Person.

Touch-Lesegeräte mit [Plugin-Bildschirmen](plugins/plugin-readers.md) haben die Kachel **3D-Drucker**. Ab Firmware 2.33.0 öffnet sie dieselben vier Ansichten wie die Web-App, die sich von selbst aktualisieren:

| **Drucken**                                                                                                              | **Filament**                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| ![Ein laufender Druck mit Fortschritt, Restzeit und zwei Schaltflächen](../../../_media/attractap/de/printer-print.webp) | ![Vier Spulen mit Linien zum geladenen Filament darunter](../../../_media/attractap/de/printer-filament.webp) |

- **Drucken:** Fortschritt, **Pausieren**, **Fortsetzen** und **Druck abbrechen** mit Rückfrage sowie **Datei auswählen** für Ihre Dateien, die für diesen Drucker bereit sind. Kann Attraccess nicht erkennen, welcher Materialplatz passt, fragt das Lesegerät für jede Farbe nach dem Platz. Hat die Datei mehrere Platten, starten Sie sie in der Web-App.
- **Filament:** **Laden**, **Entladen**, Trocknen und die Antworten, wenn der Drucker Hilfe braucht. Tippen Sie auf eine Spule, um Material und Farbe zu ändern.
- **Heizen** und **Bewegen** gehen wie in der Web-App; die Lampe oben schaltet das Licht.

Ein Kamerabild zeigt das Lesegerät nicht. Auch Verwalter brauchen hier eine laufende Sitzung. Ältere Touch-Lesegeräte zeigen dieselben Funktionen als einfache Listen von Schaltflächen, so wie sie beim Öffnen waren; **Aktualisieren** zeigt, wie weit der Drucker ist, und getrocknet wird mit der vorgeschlagenen Temperatur und Zeit. Attractap Lite zeigt nichts Zusätzliches.

## Verlauf und Meldungen

Der Reiter **Drucke** eines Druckers listet jeden Druck, den Attraccess gesehen hat, mit Person, Ergebnis, Dauer (die Druckzeit ohne Pausen) und Material.

Ein Druck gehört der Person, die ihn in Attraccess gestartet hat. Ein am Drucker gestarteter Druck gehört der einzigen laufenden Sitzung der Ressource; läuft keine, übernimmt ihn die erste Sitzung, die innerhalb von 5 Minuten beginnt. Sonst steht er **Ohne Sitzung**.

Die Person bekommt eine Meldung, wenn der Druck fertig ist, nach dem Verlassen der Seite nicht gestartet werden konnte, fehlgeschlagen ist oder vom Drucker pausiert wurde; hat jemand den Druck pausiert, gibt es keine Meldung. Wenn Sie das einstellen, werden Personen mit **3D-Drucker verwalten** und die Einweiser der Ressource über Drucke ohne Sitzung informiert. Sie erfahren es auch, wenn ein solcher Druck pausiert werden sollte, der Drucker das aber nicht getan hat. Die Kanäle wählt jede Person in ihren [Benachrichtigungseinstellungen](end-user/messages.md#wählen-was-sie-erreicht); Administratoren können die [E-Mail-Texte](settings/overview.md) anpassen.

Das [Dashboard](end-user/dashboard.md) hat ein Widget **3D-Drucker**.

## Material

Das Material ist ein Wert in Gramm, der nur steigt. Je nach Drucker und Datei ist er **gemessen** (Klipper) oder aus dem Gewicht in der Datei und dem Fortschritt **geschätzt**. Die Prozentzahl eines Bambu-Druckers zählt auch Aufheizen und Kalibrieren mit, deshalb beginnt die Schätzung bei ihm erst, wenn der Drucker zu drucken beginnt. Behandeln Sie ihn nicht wie eine geeichte Waage.

Lässt sich das Material eines Drucks nicht bestimmen, ist der Wert nicht verfügbar, solange der Druck zu einer laufenden Sitzung gehört. Er wird nie als 0 gezählt und hält die nächste Person nicht davon ab, eine Sitzung zu starten.

Wird ein Drucker gelöscht, werden auch sein Druckverlauf, die für ihn geslicten Ergebnisse und die geslicten Dateien gelöscht, die nur für diesen Drucker sind. Modelle und geslicte Dateien, die auch für einen anderen Drucker sind, bleiben.

Ein Verlauf, der älter als 365 Tage ist, wird gelöscht. Dies und die größte Datei, die hochgeladen werden darf (200 MB), ändern Sie am Ende der Seite **Einstellungen** in der Karte **3D-Drucker**, siehe [Systemeinstellungen](settings/overview.md).

## Flows

Ein Drucker ist ein [Gerät](devices/overview.md), also arbeiten die [Geräteknoten](flows/device-nodes.md) mit ihm. Er bietet:

- **Zustände:** Druckstatus, Fortschritt, Restzeit, Endzeit, Schicht, Dateiname, Temperaturen, Licht, verbrauchtes Material, Druckstunden, Fehler
- **Ereignisse:** Druck gestartet, fertig, fehlgeschlagen, abgebrochen, pausiert, fortgesetzt, Fehler gemeldet
- **Aktionen:** pausieren, fortsetzen, abbrechen, Licht ein oder aus, eine auf dem Drucker gespeicherte Datei starten

Die Aktion, die eine Datei startet, funktioniert ohne laufende Sitzung, denn hier entscheidet ein Flow und keine Person. Sorgen Sie dafür, dass das Druckbett leer ist, bevor ein solcher Flow läuft.

Der Druckstatus ist einer der Werte `idle`, `preparing`, `printing`, `paused`, `finished`, `cancelled`, `failed`, `error`.

Bauen Sie diese Rezepte an der Ressource des Druckers, unter deren Flows.

### Sitzung beenden, wenn der Druck fertig ist

Viele vergessen, ihre Sitzung zu beenden. Das erledigt dieser Flow.

**Geräteereignis** (Druck fertig) → **Aktive Sitzung beenden** (alle Sitzungen)

### Sitzung halten, solange gedruckt wird

**Nutzung beendet** → **Gerätezustand lesen** (Druckstatus, Ergebnisname `printer`) → **Wenn** → **Fehler**

1. Vergleichen Sie im ersten **Wenn** `printer.value` mit `printing`. Verbinden Sie **wahr** mit **Fehler** und einer Meldung wie „Der Drucker druckt noch.“
2. Verbinden Sie **falsch** mit einem zweiten **Wenn**, das `printer.value` mit `paused` vergleicht, und dessen **wahr** mit demselben **Fehler**. Ein drittes für `preparing` deckt auch das Aufheizen ab.

> [!WARNING]
> Ein Knoten **Fehler** an **Nutzung beendet** stoppt auch **Beenden erzwingen** und das automatische Ende von Sitzungen. Solange der Flow eingeschaltet ist und der Drucker druckt, kann niemand die Sitzung beenden, auch kein Administrator. Nur übernehmen kann man sie noch, wenn die Ressource das erlaubt. Um sie trotzdem zu beenden, schalten Sie den Flow aus.

#### Drucker an einer geschalteten Steckdose

Schaltet die Sitzung die Steckdose des Druckers, schützt das Rezept oben den Druck allein nicht. Alle Auslöser **Nutzung beendet** laufen nebeneinander. Steht das Ausschalten der Steckdose in einem anderen Flow oder Zweig, wie ihn der [einfache Modus](flows/simple-mode.md) baut, wird das Ende der Sitzung abgelehnt, die Steckdose aber trotzdem ausgeschaltet, und der Druck ist verloren.

Bauen Sie stattdessen einen Flow mit einer einzigen Kette ab **Nutzung beendet**. Richten Sie **Gerätezustand lesen** und jedes **Wenn** wie im Rezept oben ein: Ergebnisname `printer`, verglichen wird `printer.value`.

```mermaid
flowchart TD
  accTitle: Der Beginn der Sitzung schaltet die Steckdose ein. Das Ende liest den Druckstatus und schaltet die Steckdose nur aus, wenn der Drucker nicht vorbereitet, druckt oder pausiert, oder wenn er nicht verfügbar ist
  A["Nutzung gestartet"] --> B["Gerät steuern<br/>Steckdose: ein"]
  C["Nutzung beendet"] --> D["Gerätezustand lesen<br/>Druckstatus"]
  D -- Ausgabe --> E{"Wenn<br/>druckt?"} -- Falsch --> F{"Wenn<br/>pausiert?"} -- Falsch --> G{"Wenn<br/>bereitet vor?"} -- Falsch --> H["Gerät steuern<br/>Steckdose: aus"]
  E -- Wahr --> X["Fehler"]
  F -- Wahr --> X
  G -- Wahr --> X
  D -- Nicht verfügbar --> H
```

Der Ausgang **Nicht verfügbar** ist für einen Drucker, der schon ausgeschaltet ist. Ohne ihn bliebe die Steckdose an.

> [!WARNING]
> Kein anderer Flow darf diese Steckdose am Ende der Nutzung ausschalten, auch nicht der einfache Modus.

Nutzen mehrere Personen die Ressource gleichzeitig, geht die Steckdose aus, sobald die erste geht und nichts gedruckt wird. [Prüfen Sie dann zuerst, wer noch da ist](flows/recipes.md#für-eine-maschine-die-mehrere-gleichzeitig-nutzen).

Attraccess kann einen ausgeschalteten Drucker nicht von einem unterscheiden, den es nicht erreicht. Geht die Verbindung zu einem Drucker verloren, während er druckt, schaltet das Beenden der Sitzung seine Steckdose aus.

#### Erst die Düse abkühlen lassen

Wird die Steckdose direkt nach einem Druck ausgeschaltet, steht auch der Kühllüfter still. Damit auf die Düse gewartet wird, ohne dass die Person warten muss, ändern Sie den Flow so:

1. Fügen Sie zwischen **Nutzung gestartet** und **Gerät steuern** den Knoten **Variablen setzen** ein: Schlüssel `printer_in_use`, Geltungsbereich **Ressource**, Wert `true`.
2. Ersetzen Sie hinter dem Ausgang **Falsch** des letzten **Wenn** das **Gerät steuern** durch **Variablen setzen**: gleicher Schlüssel und Geltungsbereich, Wert `false`. Der Ausgang **Nicht verfügbar** führt weiter zu **Gerät steuern** (Steckdose: aus).
3. Ergänzen Sie im selben Flow eine zweite Kette: **Variable geändert** (`printer_in_use`, **Ressource**) → **Wenn** `change.newValue` ist gleich `false` → **Auf Gerät warten** (Düsentemperatur des Druckers **Unter** 50, **Zeitlimit** 30 Minuten) → **Variablen lesen** (`printer_in_use`, Name in den Daten `in_use_now`) → **Wenn** `in_use_now` ist gleich `false` → **Gerät steuern** (Steckdose: aus).

Verbinden Sie **Ausgabe** und **Zeit ist um** von **Auf Gerät warten** mit **Variablen lesen**, damit die Steckdose auch ausgeht, wenn keine Temperatur ankommt. Die Sitzung endet sofort, und eine neue Sitzung während des Wartens lässt die Steckdose an. Startet Attraccess während des Wartens neu, bleibt die Steckdose an, bis die nächste Sitzung endet.

> [!WARNING]
> Ein Druck, den jemand ohne Sitzung am Drucker startet, während die Düse abkühlt, ist nicht geschützt: Die Steckdose geht aus, wenn die Zeit um ist.

### Material nach Gramm abrechnen

Legen Sie einen [Zähler](flows/energy-metering.md) namens „Filament (g)“ an, geben Sie ihm einen Preis pro Gramm und bauen Sie beide Zweige:

- **Messung starten** → **Gerätezustand lesen** (verbrauchtes Material) → **Messung bereit** mit dem Startwert `{{device.value}}`
- **Messwert abfragen** → **Gerätezustand lesen** (verbrauchtes Material) → **Zähler melden**, **Kumulativer Zählerstand**, Wert `{{device.value}}`

Ein abgebrochener Druck kostet seinen Anteil. Läuft ein Druck nach dem Ende seiner Sitzung weiter, wird das Material ab dann niemandem berechnet oder der nächsten Sitzung, sobald sie begonnen hat. Das Rezept oben verhindert das. Solange das Material unbekannt ist, bleiben die Kosten des Zählers ausstehend, statt 0 zu sein; Sie können darauf verzichten. Lassen Sie den Ausgang **Nicht verfügbar** beider Knoten **Gerätezustand lesen** unverbunden. Solange der Zähler einen Preis hat, kann niemand eine Sitzung übernehmen, deren Druck unbekanntes Material hat. Der abgelehnte Versuch beendet auch die Messung der laufenden Sitzung, ihre Kosten für diesen Zähler können dann nur noch erlassen werden.

### Betriebszeit erfassen

**Gerätezustand geändert** (Druckstatus, jede Änderung) → **Wenn** `device.value` = `printing` → **wahr:** [**Betriebsbeginn aufzeichnen**](flows/node-types.md), **falsch:** **Betriebsende aufzeichnen**

Damit zählt die [Abrechnung pro Betriebsminute](billing/configuration.md) nur die Zeit, in der der Drucker wirklich druckt.

## Grenzen

- Zum Slicen braucht es den [Slicer](plugins/printers/slicer.md), und er ersetzt keinen Desktop-Slicer: kein Malen von Farben oder Stützen, keine STEP-Dateien, eine Platte pro Modell.
- Keine Druckwarteschlange, keine Spulenverwaltung, keine Firmware-Updates, keine Lüfter, Druckgeschwindigkeit oder Kalibrierung, kein eigener G-Code.
- Während der Drucker druckt, lassen sich die Temperaturen nicht ändern.
- In Attraccess für einen Klipper-Drucker geslicte Dateien sind einfarbig, auch mit Happy Hare oder AFC. Mehrfarbige Dateien slicen Sie in Ihrem eigenen Slicer.
- Kein Live-Video. Drucker, deren Kamera nur Video liefert (Bambu X1, P2 und H2), zeigen kein Bild.
- Keine Bambu Cloud und kein Prusa Connect.
- PrusaLink wird alle paar Sekunden gefragt. Ein Druck, der zwischen zwei Abfragen endet, gilt ab 99 % als fertig, sonst als abgebrochen. War die Verbindung dazwischen unterbrochen, etwa nach einem Stromausfall, ist das Ende unbekannt.
- Druckstunden zählen nur die Zeit, in der Attraccess mit dem Drucker verbunden war.
- Ein Upload zu Attraccess, der länger als 5 Minuten dauert, wird abgebrochen.
- Bei mehreren API-Instanzen verbindet sich jede Instanz mit jedem Drucker. Eine geänderte Einstellung kommt bei den anderen Instanzen innerhalb einer halben Minute an. Bambu-Drucker erlauben nur wenige Verbindungen gleichzeitig. Hochgeladene Dateien brauchen einen Speicher, den alle Instanzen teilen.
