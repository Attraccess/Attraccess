# Gehäuse

<!-- llms-description: Das 3D-druckbare Wand- und Tischgehäuse des Attractap-Touch-P4-Lesers: wie es funktioniert, alle Druck- und CAD-Dateien, wie man es druckt und ändert und was noch nicht geprüft ist. -->

Ein 3D-druckbares Gehäuse für die [Attractap-Touch-P4-Platine](hardware/touch-p4/overview.md), für alle,
die es drucken, zusammenbauen oder ändern. Es hängt an der Wand oder steht auf einem Tisch; derselbe Leser
passt in beide. Die aktuellen Teile wurden noch nicht gedruckt: siehe [Noch nicht geprüft](#noch-nicht-geprüft).

| An der Wand                                                                     | Auf dem Tischständer                                                                    |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Leser an einer Wand](../../../_media/hardware/touch-p4/case/01-wall-hero.png) | ![Leser auf dem Tischständer](../../../_media/hardware/touch-p4/case/04-desk-front.png) |

## So funktioniert es

- **Zwei Teile, Kern und Schale.** Das Gehäuse des Lesers ist ein funktionaler Kern in einer gestalteten
  Schale. Keines ist ohne das andere fertig, und zusammen sind sie nicht breiter oder tiefer als die
  einteilige Kappe, die sie ersetzen.
  - **Kern**: das Innenteil, immer gedruckt. Er trägt Display, Platine und Tap-Kachel, den Haken und die
    Verriegelungsleiste, die den Leser am Dock halten, und die Kammer des Buzzers. Seine Front ist eine
    schlichte, 1,4 mm dicke Wand mit Rippen dahinter, seine Seiten sind dünne Wände. Er bleibt ringsum 0,2 mm
    innerhalb der Schale (`shell_gap`); nur sechs kleine Rippen an seinen Seiten berühren die Schale und
    verhindern, dass sie klappert (`crush`). Am geschlossenen Leser ist er nicht zu sehen und druckt sich
    deshalb in jeder Farbe.
  - **Schale**: die 1 mm dicke Front und alle vier Außenwände (2,4 mm) in einem Stück. Sie wird von vorn
    über den Kern geschoben und ist das einzige Teil, das ein Kunde sieht. Eine Konstruktion gilt für Druck,
    Holz und gefrästes Aluminium; Logos sind ihre Sache (siehe [Schalen-Schnittstelle](#schalen-schnittstelle)).
  - **Von vier Schrauben gehalten.** Vier Schrauben M3 × 8 gehen von der Rückseite des Kerns in
    Einschmelzmuttern in vier massiven Blöcken der Schale, zwei oben und zwei neben dem unteren Ende der
    Tap-Kachel. An der Wand verdeckt sie das Dock, und die Köpfe der beiden Verriegelungsschrauben stehen
    zusätzlich in Löchern im Boden der Schale. Die Schale kommt deshalb erst ab, wenn der Leser vom Dock
    genommen ist. Die erste Fassung (Dezember 2026) hatte nur oben zwei Schrauben: Unten hielt nichts die
    Schale, weil die Senkköpfe der Verriegelungsschrauben vor ihr endeten.
  - **Warum keine Magnete.** Bis Dezember 2026 hielten fünf Magnete eine 1 mm dicke Frontplatte an der
    Kappe. Sie ließ sich an der Wand von Hand abnehmen und war deshalb leicht zu stehlen.
- **Displayrahmen**: eine gedruckte Wanne, 2,9 mm tief, zwischen der Platine und der Frontwand des Kerns. Das
  Display ist über die ganze Metallrückseite des LCD in sie geklebt, nicht am Glasrand.
  - **Boden.** 1,5 mm dick, auf der Platine. 0,2 mm doppelseitiges Klebeband darauf (`back_tape_t`) hält die
    Metallrückseite, sodass das Display auf dem Boden aufliegt, wenn auf den Bildschirm gedrückt wird. Die
    Vorderseite des Glases liegt bei Boden + Klebeband + `disp_t`, 0,1 mm unter der Vorderseite der Schale.
  - **Öffnungen im Boden.** Eine breite für das gefaltete Flexkabel des Displays, am unteren Rand des Displays
    offen, damit die Faltung hineingleitet (die Fläche des Flexkabels plus 1 mm, Schlitz eingeschlossen); ein
    7 mm großes quadratisches Loch über jedem der vier Masse-Pads der Platine, damit die leitfähigen Dichtungen
    die Metallrückseite erreichen; Aussparungen über den Pins der Ethernet-Buchse und den Schirmlaschen der
    USB-C-Buchse, jeweils 1 mm größer als die Pads.
  - **Tasche.** Wände um das LCD-Modul, 0,4 mm pro Seite (wie beim alten Rahmen, der passte), richten es beim Einkleben aus. Die Tasche ist unten
    offen, wo sich das Flexkabel um die Kante faltet.
  - **Rand.** Er sitzt mit 0,1 mm pro Seite im Bildschirmfenster des Kerns und richtet den Rahmen seitlich aus.
    Er trägt kein Klebeband und bleibt 1,1 mm unter dem Glas (`rim_gap`); seine Öffnung von 77,3 mm lässt die
    Kanten des Touch-Sensors frei.
  - **Kein Spiel in der Tiefe.** Der Rahmen ist so tief wie der Raum zwischen Platine und Frontwand des Kerns:
    Die auf ihre Schraubdome geschraubte Platine klemmt ihn gegen die Wand.
  - **Kerben.** Vier in seinen Seitenkanten, für die Anschläge im Kern, die die Kanten der Platine stützen.
- **Tap-Kachel**: das Kartenziel über der NFC-Antenne. Ihre weiße Fläche, 44,8 mm breit und 48,5 mm hoch, liegt
  bündig mit der Schale; eine schwarze Mitte von 29 x 32,7 mm mit weißem Schlüsselloch steht 1,8 mm darüber.
  Ihr Flansch sitzt hinter der Frontwand des Kerns, so lässt sie sich von außen nicht abhebeln.
  - **Form.** Die Kachel folgt dem LED-Ring der Platine um die vom roten PN532-Modul kopierte NFC-Schleife
    (Dezember 2026): ein Rechteck, oben und unten 1,87 mm weiter von der Mitte als an den Seiten. Jeder Umriss
    der Kachel, ihre Öffnung in Kern und Schale, ihre Lichtlinien, Lichtsaum und Kanal sind um so viel höher
    als breit (`tile_dy`, 3,74 mm); die Oberkanten blieben, wo sie waren, die Mitte rückte 1,87 mm nach unten auf
    Y -69,72 (`tile_cy`, Platinenpunkt (43; 118,87)). Die Maße unten gelten an den Seiten; oben und unten kommen
    1,87 mm dazu.
  - **Licht.** Die 16 LEDs der Platine bilden einen rechteckigen Ring, an den Seiten 21,42 mm und oben und
    unten 23,27 mm von der Mitte der Kachel, vier je Seite, oben und unten 10,7 mm und an den Seiten 11,6 mm
    voneinander entfernt. Der weiße Ring um die schwarze Mitte, 7,9 mm breit (14,5 bis
    22,4 mm von der Mitte), trägt zwei Lichtlinien: Ringe aus transparentem ABS, 1,4 mm breit
    (`tile_line_w`), 16,5 und 19,5 mm von der Mitte, ihre Ecken mit 3,0 und 4,2 mm gerundet. Ein Lichtsaum aus
    transparentem ABS, 1,6 mm breit (`tile_halo_w`), lässt den Rand der schwarzen Mitte leuchten: Er läuft um
    den weißen Kern von der Rückseite der Kachel bis zur schwarzen Oberseite.
  - **Lichtkanal.** Die LEDs leuchten in einen offenen Kanal in der Rückseite der Kachel, der um den ganzen
    Ring läuft, 15 bis 21,8 mm von der Mitte, unter einer Decke von 1,2 mm (`tile_roof_t`). Die Linien gehen
    durch die Decke bis zur Fläche, der Lichtsaum bildet die innere Wand des Kanals. Die Fläche bleibt
    geschlossen: Die Linien sind massiver Kunststoff, bündig mit ihr, also ohne Öffnung für Schmutz und
    Feuchtigkeit oder zu den LEDs hin (elektrostatische Entladung). Eine schwarze Schicht von 0,2 mm liegt in
    der Decke, 0,8 mm unter der Fläche (`Tile mask`), damit Licht nur in den Linien erscheint und nicht durch
    das Weiß dazwischen.
  - **Warum diese Linien.** In weißem ABS+ (28. und 29. November 2026) kam Licht nur dort durch, wo die Decke
    offen war, und eine gedruckte Haut über Öffnungen hing entweder durch (0,2 mm) oder war dunkel (0,4 mm).
    Transparentes ABS füllt die Öffnungen, statt sie leer zu lassen, und die ganze Kachel druckt sich in einem
    Stück in drei Farben. Am 1. Dezember 2026 wurden so elf Entwürfe gedruckt: Linien, Fenster, eine
    Leuchtfläche und ein Raster. Zwei Linien, die klar bis zur Fläche durchgehen, waren am hellsten und
    gefielen am besten. Ein mit transparentem ABS gefüllter Kanal machte sie dunkler, weil transparentes ABS
    nicht ganz klar ist. Der Lichtsaum als dünne Wand, mit offenem Kanal, behielt ihre Helligkeit (gedruckt am 2. Dezember 2026, als Design gewählt).
  - **Kern der Kachel.** Innerhalb des Rings bleibt die Kachel weiß. In weißem Kunststoff wird Licht gestreut, nicht
    geführt: Ein weißer Kern wirft, was nach innen streut, zum Rand zurück, ein schwarzer würde es schlucken
    und den Rand dunkler machen. Die schwarze Oberseite verdeckt den Kern.
  - **Von der Platine gehalten.** Die Kachel ist zwischen der Frontwand des Kerns und der Platine
    eingeklemmt, ihre Rückseite liegt rund um die NFC-Schleife flach auf der Platine. Die beiden unteren
    Platinenschrauben stehen unter der Kachel, auf jeder Seite eine, bei X 27,5 und -28, Y -92,85
    (Platinenlöcher (15,5; 142) und (71; 142)); beide Schraubdome halten 4,8 mm oder mehr Abstand zu den
    gerundeten Ecken des Flansches, daher hat der Flansch keine Kerbe. Bis zum 28. November 2026 stand die
    vierte Schraube neben der Kachel, und die Rückseite der Kachel sollte stattdessen die untere linke Ecke der
    Platine (von vorn gesehen) halten. Beim ersten Druck tat sie das nicht: Diese Ecke hatte keinen Halt.
- **Dock**: die Rückplatte, 13,9 mm von der Bestückungsseite der Platine entfernt. Sie wird an die Wand
  geschraubt (fünf Löcher; das untere Paar entspricht dem 60-mm-Abstand einer Unterputzdose) oder auf den
  Ständer. Unter der Ethernet-Buchse und dem PoE-Modul hat die Platte 0,8 mm tiefe Aussparungen und unter
  den beiden Schirmfedern der Buchse ein durchgehendes Fenster.
  - **Stützen.** Sechs Stützen mit je einem weichen, 1 mm dicken Polster (`pad_t`) enden an der
    Bestückungsseite der Platine. Ein Druck auf Bildschirm oder Kachel geht durch die Platine und diese
    Stützen in die Wand, statt den Leser zu biegen. Unter ihnen liegt kein Bauteil der Platine.
  - **Schienen.** Eine an jeder Seite, 0,15 mm von den Wänden der Schale. Sie verhindern, dass die Wände
    nachgeben, wenn jemand den Leser greift.
  - **Löcher für den Ständer.** Vier eigene, 3,4 mm, innerhalb der vier äußeren Wandlöcher: Linsenköpfe in
    den gesenkten Wandlöchern würden die DC-Klemme erreichen.
- **Dock-Erkennung**: Die Platine weiß, wann sie abgenommen wird. Ein Näherungssensor misst das
  Infrarotlicht, das die glatte Innenseite des Docks reflektiert, und ein Hall-Schalter erfasst einen
  Magneten von 10 x 3 mm, der in einem Ring auf dieser Fläche sitzt.
- **Ständer**: ein hohler Keil für den Tisch. Der Leser lehnt sich um 35° zurück.
- **Buzzer-Öffnung**: Der Buzzer klingt durch ein Labyrinth in der rechten Seitenwand (von vorn gesehen),
  nicht durch gerade Löcher. Vier Schlitze, 1,2 x 8,8 mm, führen durch die Wand der Schale in eine Kammer im Kern
  (2,9 mm tief, 15,2 mm hoch, 8,8 mm von hinten nach vorn) hinter einer Trennwand von 0,8 mm; die Trennwand ist nur
  oben in der Kammer offen, ein Fenster von 4 mm, 2,5 mm über dem obersten Schlitz.
  - **Kein Durchstechen.** Ein Draht durch einen Schlitz trifft die Trennwand: So schräg, wie der Schlitz es
    zulässt, endet er noch 1 mm unter dem Fenster. Nichts erreicht Buzzer oder Platine auf geradem Weg.
  - **Wasser läuft ab.** Die Unterkante des untersten Schlitzes liegt auf Höhe des Kammerbodens, und die Schlitze
    reichen über die ganze Tiefe der Kammer. Wasser, das in die Schlitze gegossen oder gesprüht wird, läuft die
    Kammer hinunter und wieder hinaus; zum Fenster müsste es 2,5 mm über den obersten Schlitz steigen. Auf dem
    Tischständer (zurückgelehnt) liegt das Fenster weiterhin über den Schlitzen. In einen Schlitz gedrückter Kleber
    muss die Kammer bis zum Fenster füllen, etwa 0,4 ml, während er aus den unteren Schlitzen ablaufen kann.
  - **Lautstärke.** Nach einer Abschätzung mit konzentrierten Elementen (Kammer und Schlitze sind viel kleiner als
    die Wellenlänge von 127 mm des 2,7-kHz-Tons und wirken als akustische Masse in Reihe mit der Luft im Gehäuse)
    lässt die Öffnung 3 bis 7 dB weniger hinaus als die neun geraden Löcher von 1,8 mm. Die Eigenresonanz der
    Kammer liegt bei etwa 10 kHz, weit über dem Ton. Die übrigen Öffnungen des Gehäuses (Kabelaussparungen, Fugen)
    lassen Schall wie bisher hinaus. Nicht gemessen: Die Inbetriebnahme vergleicht mit geöffnetem Gehäuse.
  - **Kern und Schale.** Trennwand, Dach und Boden der Kammer gehören zum Kern und enden 0,2 mm vor der Wand
    der Schale; die rechte Seitenwand des Kerns (X 43,5 bis 44,8) trägt sie. Wasser in der Kammer
    kann deshalb auch in dieser Fuge innen an der Wand der Schale bis zu ihrem Boden laufen, fern der Platine.
  - **Drucken.** Schlitze und Fenster stehen im Druck senkrecht (Kern und Schale drucken mit der Front nach
    unten), das Dach der Kammer ist eine 45°-Schräge, ihr Boden eine kurze Brücke. Die rechte Schiene des
    Docks setzt unter der Kammer, die bis zur Hinterkante des Kerns reicht, auf 20 mm aus.
- **Verriegelungsleiste**: eine gerade, 6 mm dicke Leiste quer durch den Boden des Kerns. Sie nimmt die beiden
  Verriegelungsschrauben auf. Die Platine geht beim Einlegen an ihr vorbei, und ein Lötkolben mit bis zu 4 mm
  Radius erreicht daneben die Einschmelzmuttern der beiden unteren Platinen-Schraubdome. Die Zunge des Docks
  endet 0,2 mm vor der Leiste: Die Verriegelungsschrauben ziehen den Leser deshalb zuerst nach unten und
  seinen Haken in die 45°-Leiste und klemmen erst dann die Zunge. Das nimmt an beiden Enden das Spiel heraus.
- Der Leser hakt an einer 45°-Leiste am oberen Rand des Docks ein, schwenkt zu und wird von unten mit
  zwei M3-Schrauben gesichert. Stecker und Kabel sind danach zwischen Kern und Dock eingeschlossen.
- **Haken**: eine Leiste am Kern, die hinter die Leiste des Docks fällt. Früher trug sie die obere Wand der
  Kappe; diese Wand gehört jetzt zur Schale. Deshalb halten den Haken an seinen Enden die oberen Eckblöcke
  des Kerns und dazwischen drei Rippen zum oberen Steg des Kerns, bei X -15,5, 0 und 15,5. Die Rippen
  gehen durch 5 mm breite Kerben in der Leiste des Docks, die jetzt aus vier Stücken besteht.
- Ein Kabel verschwindet entweder in der Wand hinter dem Dock oder verlässt das Gerät durch eine Aussparung
  unten, wo ein Kabelbinder auf einem Sattel im Kern den Zug von der Buchse nimmt.
- **Zwei Arten Schrauben.** M3 × 8 mit Linsenkopf für alles, was wieder geöffnet wird (vier in der Schale,
  zwei Verriegelungsschrauben, vier im Tischständer), und M3 × 4 mit Linsenkopf für die Platine. Alle gehen in
  M3-Einschmelzmuttern, und ein Schraubendreher passt für alle. Nur die Wandschrauben sind andere.

## Steifigkeit und Haptik

Ein Leser wirkt billig, wenn er unter der Hand nachgibt, knarzt oder klappert. Dies sind die Stellen, an denen
er angefasst wird, und wie weit sich die Oberfläche dort bewegt. Die Werte sind gerechnet (finite Elemente mit
Kontakt zwischen den Teilen, Leser am Dock verriegelt, Dock an einer ebenen Wand), nicht gemessen.

| Berührung                                                 | Kraft | Gedruckte Schale (ABS) | Schale aus Holz   | Schale aus Aluminium |
| --------------------------------------------------------- | ----- | ---------------------- | ----------------- | -------------------- |
| Finger auf die Mitte des Bildschirms                      | 10 N  | 0,01 mm                | 0,01 mm           | 0,01 mm              |
| Finger auf eine Ecke oder den oberen Rand des Bildschirms | 10 N  | 0,03 mm                | 0,03 mm           | 0,03 mm              |
| Karte oder Faust auf die Tap-Kachel                       | 20 N  | 0,05 mm                | 0,05 mm           | 0,05 mm              |
| Daumen auf die Front neben der Kachel                     | 20 N  | 0,09 mm                | 0,06 mm           | 0,03 mm              |
| Daumen auf den Steg zwischen Bildschirm und Kachel        | 20 N  | 0,11 mm                | 0,10 mm           | 0,05 mm              |
| Daumen auf eine untere Ecke                               | 20 N  | 0,06 mm                | 0,04 mm           | 0,02 mm              |
| Beide Seiten zusammengedrückt                             | 30 N  | 0,21 mm pro Seite      | 0,16 mm pro Seite | 0,06 mm pro Seite    |
| Zug an der Unterkante der Schale von der Wand weg         | 50 N  | 0,5 mm                 | 0,3 mm            | 0,2 mm               |
| Zug an einer Seite von der Wand weg                       | 50 N  | 1,0 mm                 | 0,5 mm            | 0,3 mm               |

- **Zum Vergleich.** Vor den vier Schrauben der Schale, den Rippen und den Stützen des Docks ergab dieselbe Rechnung
  für einen gedruckten Leser 0,5 mm an einer Ecke des Bildschirms, 0,9 mm am Steg und 9,9 mm an der Unterkante.
- **Wohin die Kraft geht.** Bildschirm und Kachel liegen auf der Platine, die Platine auf den Stützen des Docks,
  die Stützen an der Wand. Die Front der Schale liegt auf den Rippen des Kerns, ihre Seiten an den Seitenwänden
  des Kerns und den Schienen des Docks.
- **Wovon es abhängt.** Die Polster auf den Stützen müssen aufgeklebt sein, und das Dock muss eben aufliegen: An
  einer unebenen Wand biegt sich zuerst die Platte.
- **Metall oder Holz unter der Hand.** Eine Schale aus Aluminium ist am steifsten und fühlt sich kühl und massiv
  an. Eine gedruckte gewinnt am meisten, wenn sie mit dem Kern verklebt ist (siehe unten), weil sich ihre dünne
  Front dann nicht abheben kann.

## Schalen-Schnittstelle

Was jede Schale braucht, damit sie passt (gedruckt, Aluminium, Holz oder anderes). Positionen in mm von
der Mitte des Displays, von vorn gesehen: X nach rechts, Y nach oben; Tiefen von der Wand aus. Logo und
Motiv sind Sache der Schale. Die STEP-Datei der gedruckten Schale enthält jedes Merkmal.

| Merkmal                               | Maß und Lage                                                                                                                                                                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Umriss                                | 94,8 x 166,3 mm, Eckradius 6 mm, Mitte bei X 0, Y -26,1. 20,8 mm tief: Die Hinterkante liegt 3 mm vor der Wand, die Front bei 23,8 mm. Eine Fase von 0,4 mm an der vorderen Kante ist freigestellt                                                                             |
| Wände                                 | 2,4 mm ringsum; innen 90 x 161,5 mm, innerer Eckradius 3,6 mm. Der Kern hält 0,2 mm Abstand zu ihnen. Außer den vier Schraubblöcken darf nichts in diesen Raum ragen. Innenecken an den Blöcken haben einen Radius von 1,5 mm                                                  |
| Front                                 | 1,0 mm. Das Displayglas liegt 0,1 mm unter der Vorderseite; bei einer dickeren Front versinkt es                                                                                                                                                                               |
| Displayfenster                        | 84,8 mm im Quadrat, Eckradius 1 mm, Mitte bei X 0, Y 0                                                                                                                                                                                                                         |
| Öffnung für die Kachel                | 45,2 mm breit, 48,94 mm hoch, Eckradius 6,2 mm, Mitte bei X 0, Y -69,72. Die Tap-Kachel steht durch sie 1,8 mm über der Front                                                                                                                                                  |
| Schlitz für den Streifen              | 2 mm breit (X -1 bis 1), von der Öffnung für die Kachel nach unten bis zur Unterkante. Bei einer Schale aus Metall nötig (siehe unten); eine gedruckte Schale füllt ihn mit ihrem weißen Streifen                                                                              |
| Obere Schraubblöcke                   | Zwei, X ±34,7 bis ±41,7, von Y 49,5 bis in die obere Wand, von der Front bis 8,6 mm vor der Wand. Loch bei X ±38,2, Y 52,9, 4,0 mm Durchmesser, 6,6 mm tief. Hinter jedem Loch hat die obere Wand eine runde Aussparung mit 3 mm Radius für den Schraubenkopf                  |
| Untere Schraubblöcke                  | Zwei, von X ±37,5 bis in die Seitenwände, Y -96,8 bis -89,2, von der Front bis 15,2 mm vor der Wand. Loch bei X ±41, Y -93, 4,0 mm Durchmesser, 6,2 mm tief                                                                                                                    |
| Löcher für die Verriegelungsschrauben | Im Boden, 6,5 mm Durchmesser, bei X ±20, 12 mm vor der Wand. Die Köpfe der Verriegelungsschrauben stehen darin                                                                                                                                                                 |
| Kabelaussparungen                     | Im Boden, 8 mm breit (X -37,8 bis -29,8 und 32,8 bis 40,8), von der Hinterkante bis 11 mm vor der Wand offen                                                                                                                                                                   |
| Buzzer-Schlitze                       | In der rechten Wand (von vorn gesehen): vier, 1,2 mm hoch mit gerundeten Enden (Radius 0,55 mm), Unterkanten bei Y -11,7, -9,2, -6,7 und -4,2, von 4 bis 12,8 mm vor der Wand                                                                                                  |
| Antennenfenster                       | Nur Schalen aus Metall: eine Öffnung in der oberen Wand von X 1 bis 29 und von 5 bis 20,8 mm vor der Wand, Eckradius 1 mm, gefüllt mit dem gedruckten Einsatz `attractap-antenna-window.3mf` (28 x 15,8 x 2,4 mm). Eine gedruckte oder hölzerne Schale bleibt dort geschlossen |

- **Schrauben.** Vier Linsenkopfschrauben M3 × 8, von der Rückseite des Kerns. Die 4,0-mm-Löcher nehmen eine
  Standard-Einschmelzmutter M3 auf (5,7 mm lang). Dasselbe Modell gilt für alle drei Arten, eine Schale zu fertigen:
  - **Gedruckt**: Drücken Sie die Einschmelzmuttern mit dem Lötkolben ein. Die Schale druckt mit der Front nach
    unten.
  - **Holz**: Kleben Sie die Muttern mit Epoxid ein. Die 1 mm dicke Front ist die Schwachstelle: Nehmen Sie ein
    dichtes, feinporiges Holz oder Sperrholz und kleben Sie die Front mit dünnem doppelseitigem Klebeband (bis
    0,1 mm) auf den Kern.
  - **Aluminium, gefräst**: Lassen Sie M3-Gewinde in die vier Blöcke schneiden (Kernloch 2,5 mm statt 4,0 mm) oder
    kleben Sie die Muttern ein. Innen ist alles von hinten mit einem 3-mm-Fräser erreichbar, etwa 20 mm tief; die
    Buzzer-Schlitze brauchen einen 1-mm-Fräser von der Seite. Keine Hinterschnitte.
- **Steifigkeit.** Der Kern trägt die Schale ringsum, und ihre vier Schrauben halten sie. Kein Haken und keine
  Rastnase muss federn. Wie weit jedes Material nachgibt, steht unter [Steifigkeit und Haptik](#steifigkeit-und-haptik).
- **Schalen aus Metall.** Um die Öffnung für die Kachel ist eine Front aus Metall ein geschlossener Ring
  direkt über der NFC-Schleife. Er wirkte als Kurzschlusswindung und nähme dem Leser sein Feld; deshalb ist
  auch das Kupfer der Platine um die Schleife an einer Stelle offen ([Designnotizen](hardware/touch-p4/design-notes.md#nfc)).
  Der Schlitz für den Streifen öffnet diesen Ring; bei einer Schale aus Metall muss er weiter durch den
  Boden bis zu dessen Hinterkante laufen, sonst schließen die Wände den Ring um den ganzen Leser. Lassen Sie
  ihn offen oder füllen Sie ihn mit etwas, das nicht leitet.
- **WLAN durch eine Schale aus Metall.** Im Vollwellenmodell (27. November 2026, Ersatzantenne) kostete eine
  1 mm dicke Aluminiumplatte nur über der Front bei 2,4 GHz nichts und bei 5 GHz 0,1 bis 1,1 dB. Eine Schale
  aus Metall schließt auch die Wände um die Antenne (hinter der rechten oberen Ecke der Front, von vorn
  gesehen); deshalb bekommt sie das Antennenfenster in ihrer oberen Wand, direkt über der Antenne. Schneiden
  Sie keine Kerbe vom Displayfenster zur Oberkante: Sie verdarb im Modell die Anpassung bei 2,4 GHz. Eine
  Schale aus Metall mit Wänden ist nicht simuliert; prüfen Sie sie mit einem Reichweitentest an der echten
  Platine.

Die [Installationsanleitung](hardware/touch-p4/installation-manual.md) ([PDF](_media/hardware/touch-p4/attractap-installation-manual-de.pdf ':ignore'))
zeigt jeden Schritt mit Abbildungen: Teile- und Hardwareliste, Einschmelzmuttern, Montage, Bohrschablone,
Kabelwege, Tischständer und Wartung.

## Dateien

Alle Dateien liegen in [`apps/attractap/hardware/touch-p4/case/`](https://github.com/Attraccess/Attraccess/tree/main/apps/attractap/hardware/touch-p4/case). Sie stehen unter der
[nichtkommerziellen Hardware-Lizenz](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/LICENSE.md): Das Design und gedruckte Gehäuse dürfen nicht verkauft werden (siehe [Lizenz](hardware/touch-p4/overview.md#lizenz)).

### Druckdateien

Jede 3MF-Datei liegt bereits auf ihrer Druckfläche. Drucken Sie sie in ABS+ (siehe [Drucken](#drucken)).

| Teil                                     | Druckdatei                                                                                                                                                                                                                                                                                                    | CAD                                                                                                                                                                                                                                                       | Anz. | Farbe                                                                                                                                                                                                                                                                                            | Liegt auf            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| Kern                                     | [`attractap-core.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-core.3mf)                                                                                                                                                                       | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-core.step)                                                                                                                                  | 1    | Beliebig                                                                                                                                                                                                                                                                                         | seiner Vorderseite   |
| Schale                                   | [`attractap-shell.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-shell.3mf), mit Schriftzug [`attractap-shell-logo.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-shell-logo.3mf) | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-shell.step), [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-shell-logo.step) | 1    | RAL 5021, Streifen und Schriftzug weiß                                                                                                                                                                                                                                                           | ihrer Vorderseite    |
| Antennenfenster (nur Schalen aus Metall) | [`attractap-antenna-window.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-antenna-window.3mf)                                                                                                                                                   | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-antenna-window.step)                                                                                                                        | 1    | Passend zur Schale                                                                                                                                                                                                                                                                               | seiner Außenseite    |
| Tap-Kachel                               | [`attractap-tile.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-tile.3mf)                                                                                                                                                                       | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-tile.step)                                                                                                                                  | 1    | Drei Farben: Linien und Lichtsaum transparentes ABS, Oberseite und die Schicht in der Decke schwarz, Schlüsselloch, Umrissring und Körper weiß. Stützen im Lichtkanal, nur von der Druckplatte, in Weiß; keine über 4,35 mm. Schichten von 0,1 mm ab 3,8 mm, für die schwarze Schicht von 0,2 mm | ihrer Rückseite      |
| Dock                                     | [`attractap-dock.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-dock.3mf)                                                                                                                                                                       | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-dock.step)                                                                                                                                  | 1    | Marmorweiß                                                                                                                                                                                                                                                                                       | seiner Rückseite     |
| Displayrahmen                            | [`attractap-display-frame.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-display-frame.3mf)                                                                                                                                                     | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-display-frame.step)                                                                                                                         | 1    | Beliebig                                                                                                                                                                                                                                                                                         | seiner Platinenseite |
| Ständer (nur Tisch)                      | [`attractap-stand.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-stand.3mf)                                                                                                                                                                     | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-stand.step)                                                                                                                                 | 1    | Marmorweiß                                                                                                                                                                                                                                                                                       | seiner Tischseite    |

Die Hardware (Einschmelzmuttern, Schrauben, Klebeband, Kabelbinder, der Magnet des Docks) ist in der
[Installationsanleitung](hardware/touch-p4/installation-manual.md) aufgelistet.

### Konstruktions- und Referenzdateien

| Datei                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Was sie ist                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`cad/attractap-touch-case.sc`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-touch-case.sc)                                                                                                                                                                                                                                                                                                           | Die Konstruktion, ein SolidCraft-Dokument (gespeichert mit Version 0.66.0; Version 0.70.0 lässt Teile der Tap-Kachel weg, exportieren Sie also nicht damit). Jede Druckdatei wird daraus exportiert.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| [`cad/attractap-assembly.step`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-assembly.step)                                                                                                                                                                                                                                                                                                           | Der ganze Leser zusammengebaut, für andere CAD-Programme.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Platinen-Attrappe: [3MF](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-pcb.3mf), [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-pcb.step), [STL](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-pcb.stl)                                                         | Druckbarer Platzhalter für die Platine, mit den Körpern aller Bauteile, um die Passung mit Auge und Hand zu prüfen, bevor die echte Platine vorliegt. Es ist die Ethernet- und PoE-Ausführung (`lan`), in der jedes Bauteil bestückt ist; die WLAN-Ausführung lässt nur Bauteile weg. Drucken Sie sie in voller Größe auf der Rückseite (der Displayseite), Bauteile oben, mit Stützen von der Druckplatte: das Ende des WLAN-Moduls über dem Antennenausschnitt und die USB-C-Buchse in ihrer Aussparung ragen über die Platine. Die Öffnungen der RJ45-Buchse und der Hohlstecker-Buchse werden als Brücken gedruckt. Die 3MF- und STL-Dateien haben die Formen der Bauteilmodelle, mit an der Rückseite abgeschnittenen Pins und ausgefülltem Raum unter dem PoE-Modul; die STEP-Datei hat stattdessen um jedes Bauteil einen Quader, damit sie klein bleibt. Erzeugt aus der KiCad-Platine von `cad/tools/mock_board.py`. |
| Display-Attrappe: [3MF](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-display.3mf), [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-display.step), [STL](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-display.stl)                                              | Platzhalter für das Display, mit den angenommenen Displaymaßen (siehe [Noch nicht geprüft](#noch-nicht-geprüft)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| [`board/attractap-touch-p4.step`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/board/attractap-touch-p4.step)                                                                                                                                                                                                                                                                                                       | Die Platine allein (ohne Bauteile), aus dem aktuellen Layout exportiert. Die Konstruktion enthält diese Datei, am 3. Dezember 2026 für die unten 2 mm längere Platinenkontur neu importiert; importieren Sie sie nach einer Änderung der Platinenkontur oder der Löcher erneut.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| [`logo/attraccess-wordmark.svg`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/logo/attraccess-wordmark.svg), [`attraccess-keyhole.svg`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/logo/attraccess-keyhole.svg), [`attraccess-logo-mono.svg`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/logo/attraccess-logo-mono.svg) | Logo-Umrisse für die Einlagen der Schale und der Tap-Kachel; das Logo im Bestückungsdruck der Platine wird aus demselben Ordner gezeichnet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| [`manual/`](https://github.com/Attraccess/Attraccess/tree/main/apps/attractap/hardware/touch-p4/case/manual)                                                                                                                                                                                                                                                                                                                                                    | Die Szenendatei, aus der die Abbildungen der Anleitung gerendert werden, und die Skripte, die Abbildungen und PDF erzeugen (siehe [Das Design ändern](#das-design-ändern)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Drucken

- Material: ABS+ auf einem Filamentdrucker. Für einen Leser, der verkauft wird, braucht das Filament ein
  Datenblatt, das seine Brennbarkeitsklasse nennt; ob einfaches ABS+ genügt, steht in der
  [Konformitäts-Checkliste](hardware/touch-p4/compliance.md).
- Die Tap-Kachel druckt sich in drei Farben auf einem Drucker mit Filamentwechsler: weißes und schwarzes ABS+
  und transparentes ABS (getestet mit Bambu Lab ABS transparent). Dieselbe Frage nach dem Datenblatt gilt
  für das transparente Filament.
- Jedes Teil hat eine ebene Fläche zum Aufliegen und soll ohne Stützstrukturen druckbar sein: Im CAD beginnt
  keine Fläche in der Luft, und Brücken sind höchstens 8 mm lang (Ausnahme ist der Lichtkanal der Tap-Kachel,
  siehe oben). Die erste Fassung des Kerns brauchte Stützen unter ihrer rechten Schiene; an ihrer Stelle steht
  jetzt eine Wand, die von der Front aus wächst. Die aktuellen Teile wurden noch nicht gedruckt.

## Das Design ändern

- **Koordinaten**: Der Ursprung ist die Mitte des Displays von vorn gesehen; Z ist 0 an der Wand, und die
  Vorderseite liegt bei Z = `D`. Ein Platinenpunkt (x, y) in den eigenen Koordinaten der Platine liegt im
  Gehäuse bei X = 43 − x, Y = 49,15 − y; in KiCad-Koordinaten (Platinenecke bei (60, 30)) bei X = 103 − x,
  Y = 79,15 − y.
- **Parameter**: Der Tiefenaufbau ist parametrisch (`plate_t`, `cav`, `pcb_t`, `disp_gap`, `disp_t`,
  `back_tape_t`, `lens_t`, `rim_gap`, `lens_recess`, `wall`, `pcb_ins_depth`). Positionen in X und Y sind einfache Zahlen,
  die der Platine entnommen sind. Was jeder Parameter ist, sagt sein Kommentar im Design. Für das Display:
  - `disp_gap`: Platine bis zur Metallrückseite des LCD, gefüllt vom Boden des Displayrahmens (`disp_gap` −
    `back_tape_t`) und dem Klebeband darauf.
  - `disp_t`: das Display von der Vorderseite des Glases bis zur Metallrückseite, gemessen.
  - `back_tape_t`: das Klebeband zwischen dem Boden des Rahmens und der Metallrückseite.
  - `lens_t`: die Deckscheibe allein. Sie legt nur die Referenzkörper und den Rand des Rahmens fest.
  - `pad_t`: die weichen Polster auf den Stützen des Docks. Je dicker sie sind, desto kürzer werden die Stützen.
  - `crush`: wie weit die sechs Seitenrippen des Kerns in die Schale drücken. Setzen Sie es auf 0, wenn die Schale
    zu stramm sitzt.
  - `rim_gap`: wie weit der Rand des Rahmens unter der Rückseite des Glases bleibt; mindestens 0,3 mm.
- **Export**: Führen Sie nach einer Änderung `cad/tools/export_parts.py` aus. Es schreibt Kern,
  Schale (schlicht und mit Schriftzug), Antennenfenster, Tap-Kachel, Dock, Displayrahmen, Tischständer, Display-Attrappe und die Baugruppe; die
  Platinen-Attrappe exportiert es nicht. Die Platinen-Attrappe entsteht aus der KiCad-Platine:
  `bash tools/pcb.sh export-3d <Ordner>` dort, wo KiCad 10 ist (oder im Container `kicad10-np`), dann
  `uv run case/cad/tools/mock_board.py <Ordner>`, beides aus `apps/attractap/hardware/touch-p4`. In SolidCraft 0.45.0 bleibt die Option, die Teile auf ihre
  Druckfläche legt, ohne Wirkung; deshalb dreht das Skript jedes Teil vor dem Export mit einer
  vorübergehenden Verschiebung.
- **Szenen der Anleitung**: `manual/attractap-manual-scenes.sc` ist eine Kopie des Designs mit zusätzlichen
  Körpern zur Illustration; Druckdateien kommen nie daraus. Bauen Sie sie nach einer Änderung am Design mit
  `manual/tools/scene_file.py` neu, rendern Sie dann die Abbildungen der Anleitung mit `manual/tools/scenes.py render all`
  und die Renderings auf dieser Seite mit `manual/tools/case_renders.py`. Die Bohrschablone (`manual/tools/drill.py`)
  wird aus Zahlen im Skript gezeichnet: Ändern Sie sie von Hand, wenn sich das Dock ändert.

Die Skripte sind reines Python ohne Abhängigkeiten; führen Sie sie mit `python3 -I` aus. Die Ausnahme ist
`cad/tools/mock_board.py`, das numpy, scipy und manifold3d braucht; `uv run` holt sie. Sie steuern
SolidCraft über sein Kommandozeilenwerkzeug (der Pfad am Anfang jedes Skripts ist der für macOS) oder
schreiben Step-Dateien dafür und nutzen `rsvg-convert` für Beschriftungen.

| Skript                                                                      | Was es erzeugt                                                                                                                                                                                                 |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cad/tools/export_parts.py`                                                 | STEP-, 3MF- und STL-Dateien von Kern, Schale, Antennenfenster, Tap-Kachel, Dock, Displayrahmen, Tischständer, Display-Attrappe und Baugruppe                                                                   |
| `cad/tools/mock_board.py`                                                   | STEP-, 3MF- und STL-Dateien der Platinen-Attrappe, aus der Platine mit ihren Bauteilmodellen                                                                                                                   |
| `manual/tools/scene_file.py`                                                | Die Szenendatei der Anleitung, aus dem Design mit den Farben der Teile und den Körpern zur Illustration                                                                                                        |
| `manual/tools/gen_hardware.py`, `gen_strain_relief.py`, `gen_wall_route.py` | Step-Dateien, die der Szenendatei der Anleitung Schrauben, Einschmelzmuttern, Kabel und Kabelbinder hinzufügen; `scene_file.py` führt sie aus                                                                  |
| `manual/tools/scenes.py`, `scenelib.py`                                     | Die Abbildungen der Anleitung: Szenen, Kameras, Renderings und Beschriftungen (`scenes.py render all`)                                                                                                         |
| `manual/tools/case_renders.py`                                              | Die Renderings auf dieser Seite (`docs/_media/hardware/touch-p4/case/`) und Abbildung 10 der Anleitung, aus den im Design gespeicherten Render-Setups                                                          |
| `manual/tools/drill.py`                                                     | Die Bohrschablone                                                                                                                                                                                              |
| `manual/tools/build_pdf.py`                                                 | Die PDFs der Anleitung (`docs/_media/hardware/touch-p4/attractap-installation-manual-en.pdf` und `-de.pdf`) aus der englischen und der deutschen Seite der Anleitung; braucht einen Chromium-basierten Browser |

## Noch nicht geprüft

- **Die aktuellen Teile wurden nicht gedruckt.** Eine erste Fassung von Kern und Schale wurde im Dezember 2026 für
  eine Anprobe gedruckt. Sie zeigte, dass unten nichts die Schale hielt und dass ein Lötkolben die
  Verriegelungsleiste berührte. Die Änderungen seither, Passungen, die Schwenkbewegung beim Einhängen und die
  Zugentlastung sind nur in CAD geprüft.
- **Kern und Schale.** Im CAD geprüft: keine Überschneidung zwischen Kern, Schale, Dock, Platine, Display, Rahmen
  und Kachel, außer an den sechs Seitenrippen, die drücken sollen.
  - Wie sich die Schale mit 0,2 mm pro Seite und den um 0,1 mm überstehenden Rippen über den Kern schieben lässt.
  - Ob sich die Einschmelzmuttern in den oberen Blöcken einsetzen lassen, ohne dass sich die obere Wand abzeichnet;
    neben der Aussparung ist sie etwa 1,15 mm dick.
  - Wie eine Schale aus Holz oder gefrästem Aluminium gerät. Noch keine wurde gefertigt.
  - Die Werte zur Steifigkeit. Sie sind gerechnet; drücken und ziehen Sie am ersten vollständigen Leser.
  - Der Haken: eine Leiste, die die Eckblöcke und drei Rippen halten. Ihre Oberkante druckt als kurze Brücke
    zwischen den Rippen (der Kern druckt mit der Front nach unten). Ziehen Sie am eingehängten Leser.
  - Alle Teile außer der Tap-Kachel haben sich seit dem ersten Druck geändert. Mischen Sie keine alten und neuen Teile.
  - Die Kammer des Buzzers, jetzt an der Seitenwand des Kerns, und die Fuge zwischen ihr und der Wand der
    Schale (siehe Buzzer-Öffnung oben).
  - Eine Schale aus Metall: das NFC-Feld mit dem durch den Boden geführten Schlitz und das WLAN mit dem
    Antennenfenster. Beides ist weder simuliert noch ausprobiert.
- **Displaymaße.** Gemessen an einem Muster-Panel (26. November 2026): Glas 84,23 x 84,25 mm, 3,5 mm von der
  Vorderseite des Glases bis zur Metallrückseite (`disp_t`; die Zeichnung auf der Produktseite des Displays,
  AliExpress-Artikel 1005005675144653, sagt 3,14 mm). Der nach dem LCD-Umriss der Zeichnung gedruckte Displayrahmen
  passt auf das Muster. Nicht gemessen: die Deckscheibe allein (`lens_t`, 0,55 mm laut Zeichnung) und der Eckenradius
  (angenommen mindestens 1 mm). Vermessen Sie das Panel, das Sie kaufen; weicht es ab, setzen Sie `disp_t`
  und exportieren Sie die Teile erneut.
  - Die Höhe des Glases ergibt sich aus `disp_t` und dem Klebeband unter der Metallrückseite (`back_tape_t`,
    0,2 mm), nicht mehr aus `lens_t` oder einem Klebeband unter dem Glasrand. Ein Band anderer Dicke hebt
    oder senkt das Glas um den Unterschied: Setzen Sie `back_tape_t` darauf.
  - Der Touch-Sensor hinter der Deckscheibe misst 76,5 x 76,7 mm. Die Öffnung des Rands, 77,3 mm, lässt
    ihn auf jeder Seite frei, wenn der Sensor mittig auf der Deckscheibe sitzt (angenommen, nicht gemessen).
  - Der Rand der Deckscheibe des Musters trägt ein eigenes Klebeband (3M, mit Schutzfolie; laut Zeichnung
    3M 9495 mit 0,175 mm, nicht gemessen). Der Rahmen nutzt es nicht; sein Rand bleibt 1,1 mm unter dem
    Glas, geschätzt frei von diesem Band samt Schutzfolie.
  - Bis zum 28. November 2026 hielt der Rahmen das Display nur mit 0,3-mm-Klebeband unter dem Glasrand. Beim
    ersten Druck (27. November 2026) stand das Glas etwa 0,7 mm vor, wahrscheinlich weil der Rand auf den
    Sensor drückte, der breiter ist als die alte Öffnung von 75,6 mm. Außerdem gab das Display beim Drücken
    auf den Bildschirm in den Spalt dahinter nach, und der Rahmen hatte Spiel in der Kappe. Daher der Boden,
    die weitere Öffnung im Rand und der in der Tiefe geklemmte Rahmen.
  - Der neue Rahmen ist nur im CAD geprüft: keine Überschneidung mit Kern, Display, Kachel oder Platine,
    die Oberseite des Bodens 0,2 mm unter der Metallrückseite. Wie gut das Klebeband hält und ob die
    0,4 mm der Tasche zu einem echten Druck passen, ist offen.
- **Abstand des Displays zur Platine.** Das Gehäuse hält das Display 1,7 mm von der Platine entfernt
  (`disp_gap`): der 1,5 mm dicke Boden des Displayrahmens und 0,2 mm Klebeband. Einzelheiten in den [Designnotizen](hardware/touch-p4/design-notes.md#displaymontage-und-flexkabel).
  - Das Flexkabel des Displays faltet sich flach auf die Metallrückseite des LCD und geht durch einen Schlitz
    hinter dem Display. Der Touch-Controller darauf zeigt zur Platine, 1,3 mm hoch; die Platine erlaubt 1,5 bis
    2,0 mm, und 1,7 mm lassen Raum für Drucktoleranzen. Der Boden des Rahmens ist über dem ganzen Flexkabel und am
    unteren Rand des Displays offen, wo die Faltung liegt.
  - Bei der LAN-Version hat die Ethernet-Buchse J401 ihre Lötpins hinter dem Display: 16 Pins, zwei
    Schirmlaschen und zwei Kunststoffzapfen, 11 davon hinter der Metallrückseite des LCD, die mindestens
    1,45 mm aus der Platine herausstehen. Sie werden auf 1 mm gekürzt, und diese Ecke des LCD bekommt
    Polyimidband (die Anleitung enthält beide Schritte). Die USB-C-Buchse hat ihre Schirmlaschen unter dem
    Rand des Glases.
  - Die beiden 48-V-Pins der Buchse treten 0,5 mm neben der Metallkante des LCD aus, innerhalb der Aussparung
    des Rahmens für die Pins. Der Rahmen kann dort keine Wand setzen (das Pad des näheren Pins endet 0,1 mm
    von der Kante des LCD); das Band auf dem LCD ist die Isolierung.
  - Die Buchse andersherum zu drehen geht nicht ohne ein längeres Gehäuse: Unter dem Display schrumpft ihr
    Steckerraum von 51 auf 32 mm, und ein Kabel aus der Wand bräuchte einen Stecker, der 12 mm unter der
    Buchse endet.
- **Tap-Kachel und LED-Ring.** Am 27. November 2026 für den Ring aus 16 LEDs der Platine geändert, am 2. Dezember
  auf zwei Linien und einen Lichtsaum aus transparentem ABS und am 3. Dezember auf den rechteckigen Ring um die
  kopierte NFC-Schleife (nur im CAD geprüft: keine Überschneidung mit Kern, Schale, Platine oder Schraubdomen,
  ringsum 0,2 mm Fuge).
  - Das Lichtdesign wurde an Testdrucken gewählt, die ein Handy anstelle der LEDs beleuchtete. Wie gleichmäßig
    und wie hell die Linien über den echten LEDs leuchten, ist noch nicht gesehen, die innere Linie (5 mm von
    den LEDs) gegenüber der äußeren.
  - Ob die Platine mit der darunter eingeklemmten Kachel auf allen vier Schraubdomen sitzt. Die Rückseite der
    Kachel liegt im CAD ohne Spalt auf der Platine. Steht dann eine Ecke der Platine von ihrem Schraubdom ab,
    schleifen Sie die Rückseite der Kachel ab.
  - Die untere linke Ecke der Platine (von vorn gesehen) ist seit dem 28. November 2026 verschraubt: Die vierte
    Platinenschraube rückte von neben der Kachel unter sie, in eine Zunge der Platine im unteren Ende des
    Ethernet-Ausschnitts. Nur im CAD geprüft. Prüfen Sie beim nächsten Druck, dass die Platine dort nicht mehr
    nachgibt und der Schraubenkopf Stecker und Kabel frei lässt. Im CAD (Dezember 2026, Loch bei (71; 142)): Der
    M3-Flachkopf (5,5 mm Durchmesser) steht 14,5 bis 16,9 mm von der Wand, sein Rand bei X -30,75. Ein
    5,5-mm-Kabel, das in der Achse des Steckers (X -33,8, 10,15 mm von der Wand) gerade nach unten läuft, hält
    2,6 mm Abstand zu ihm (3,2 mm mit dem alten Loch): Seitlich kommen sie sich bis auf 0,3 mm nahe, aber das Kabel
    bleibt 1,6 mm näher an der Wand als der Kopf, und der Sattel darunter hält es bei 11,2 mm oder weniger. Die
    Tülle des Steckers endet etwa 15 mm über dem Kopf.
- **Einschmelzmuttern nahe der Frontfläche.** Nur 2,9 mm liegen zwischen Platine und Frontwand. Die Löcher
  für die Einschmelzmuttern der vier Platinen-Schraubdome sind 3,2 mm tief (`pcb_ins_depth`), reichen also
  0,3 mm in die 1,4 mm dicke Frontwand des Kerns (2,4 mm, bevor die Front abgetrennt wurde) und lassen 1,1 mm stehen. Prüfen Sie beim ersten Druck, dass das Einpressen der Einschmelzmuttern
  die Front des Kerns nicht gegen die Schale wölbt.
- **Dock-Magnet.** Der Ring liegt bei X 30,5, Y 10,95 (Platinenpunkt 12,5, 38,2); die Fläche des Magneten
  ist 10,3 mm vom Hall-Schalter entfernt, was rechnerisch 22 mT ergibt, das Vierfache dessen, was der
  Schalter braucht. Prüfen Sie an der ersten Platine, dass der Schalter bei eingehängtem Leser „am Dock“ und
  nach dem Abheben „ab“ meldet. Die Tasche ist 10,2 mm breit für einen Tropfen Kleber; passen Sie sie an die
  Magnete an, die Sie kaufen.
- **Dock-Platte vor dem Näherungssensor.** Der Sensor beleuchtet eine Stelle der Dock-Innenseite um
  X 21,4, Y -2,1 (Platinenpunkt 21,6, 51,25), von vorn gesehen 9 mm links und 13 mm unter dem Ring des
  Magneten. Halten Sie die Platte dort auf 9 mm ringsum eben und frei von Rippen, Löchern, Kabelclips und
  Etiketten; ein Test prüft, dass die Öffnungen des Docks diese Stelle freilassen. Der Messwert hängt von der
  Farbe der Platte ab: Ein Leser muss seine Referenz auf einem Dock anderer Farbe erneut speichern, und ein
  schwarzes Dock reflektiert womöglich zu wenig (nicht gemessen).
- **Ethernet-Buchse und PoE-Modul gegen das Dock.** Nur gegen die 3D-Modelle der Platine geprüft, bei den
  Maximalhöhen der Hersteller: Der Körper der Buchse behält 0,70 mm zu seiner Aussparung, ihre Schirmfedern
  (15,21 ± 0,5 mm hoch) 1,14 mm zur Wand hinter dem Fenster und 1,0 mm zu den Seiten des Fensters, das
  PoE-Modul (13,35 ± 0,5 mm, Zeichnung von SDAPO) 0,80 mm, die DC-Klemme J103 0,70 mm zur Platte.
  Prüfen Sie beim ersten Druck.
- **Buzzer-Labyrinth.** Wie laut der Leser durch es ist und dass an die Schlitze gegossenes Wasser wieder
  abläuft, ist geschätzt, nicht erprobt: beides am ersten Druck prüfen (die Inbetriebnahme hat die Schritte).
- **Schirmdeckel.** Der Deckel über dem MCU steht 3,0 mm über der Bestückungsseite; bis zur Dockplatte bleiben
  10,9 mm, bis zum Halter des Dock-Magneten 10,4 mm. Am 3. Dezember 2026 mit der Mock-Platine (das Modell jedes
  Bauteils, der Deckel eingeschlossen) im Entwurf geprüft; sie berührt nur die Dome, Absätze und den Rahmen, auf
  denen sie aufliegt. Der Quader der Mock-Platine um die Buchse RJ45 reicht über ihre ganze Fläche bis zur Höhe
  ihrer Schirmfedern (15,2 mm) und taucht neben dem Fenster für die Federn 1,3 mm in die Dockplatte ein; der
  Körper der Buchse selbst hält 0,85 mm ([Gehäusepassung](hardware/touch-p4/design-notes.md#gehäusepassung)).
- **Betrieb im Freien.** Es gibt keine Dichtungen, das Labyrinth des Buzzers und die Kabelaussparungen sind offen, und
  ABS+ altert im Sonnenlicht: ein Gehäuse für Innenräume. Auch das 5-GHz-WLAN der Platine ist auf den
  Betrieb in Innenräumen beschränkt ([Konformitäts-Checkliste](hardware/touch-p4/compliance.md)).

Die Installationsanleitung endet mit der [vollständigen Liste](hardware/touch-p4/installation-manual.md)
dessen, was noch nicht geprüft ist.
