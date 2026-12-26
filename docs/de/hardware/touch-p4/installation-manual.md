# Installationsanleitung Attractap Touch P4

<!-- llms-description: Wie Sie den Attractap-Touch-P4-Leser in seinem gedruckten Gehäuse zusammenbauen und an einer Wand oder auf einem Tischständer montieren. -->

## Auf einen Blick

Der Leser ist ein gedruckter **Kern** in einer **Schale**. Der Kern trägt das Display und die Platine; am geschlossenen Leser sieht ihn niemand. Die Schale ist die blaue Front mit allen vier Seitenwänden: Sie wird von vorn über den Kern geschoben und von vier Schrauben von hinten gehalten. Das **Dock** ist die weiße Rückplatte, die an die Wand oder auf den Tischständer geschraubt wird.

Der Leser hakt an einer 45°-Leiste am oberen Rand des Docks ein, schwenkt zu und wird von unten mit zwei M3-Schrauben gesichert. Stecker und Kabel sind danach zwischen Leser und Dock eingeschlossen. Das Dock verdeckt dann die vier Schrauben der Schale, und die Köpfe der Sicherungsschrauben stehen als zweiter Halt in Löchern im Boden der Schale: Die Schale kommt erst ab, wenn der Leser von der Wand genommen ist.

![Explosionsansicht: Wand, Dock mit Wandschrauben, Leser und zwei Sicherungsschrauben](../../../_media/hardware/touch-p4/manual/01-overview.png)

Von hinten nach vorn: die Wand, das Dock mit seinen Wandschrauben, der Leser und die beiden Sicherungsschrauben, die von unten eingedreht werden.

Diese Anleitung beschreibt die CAD-Konstruktion, Revision 3 (Kern und Schale, Dezember 2026). Eine erste Fassung davon wurde für eine Anprobe gedruckt; seitdem haben sich die Teile geändert, und die aktuellen wurden noch nicht gedruckt. Passungen und Schraubenlängen sind ungetestet, bis die Liste am Ende abgearbeitet ist.

## Teile, Hardware und Werkzeuge

Ein Leser braucht fünf gedruckte Teile für die Wand und sechs für den Tisch. Die Druckdateien liegen in [`case/cad/`](https://github.com/Attraccess/Attraccess/tree/main/apps/attractap/hardware/touch-p4/case/cad); jede 3MF-Datei liegt bereits auf ihrer Druckfläche.

| Gedrucktes Teil                | Datei                                                                 | Anz. | Farbe                                                                                                                                                                                                                                         | Wird liegend gedruckt auf |
| ------------------------------ | --------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Kern (Innenteil)               | `attractap-core.3mf`                                                  | 1    | Beliebig                                                                                                                                                                                                                                      | seiner Vorderseite        |
| Schale (Front und Seitenwände) | `attractap-shell.3mf`, oder `attractap-shell-logo.3mf` mit Schriftzug | 1    | RAL 5021, Streifen und Schriftzug weiß                                                                                                                                                                                                        | ihrer Vorderseite         |
| Tap-Kachel                     | `attractap-tile.3mf`                                                  | 1    | Drei Farben: Lichtlinien und Lichtsaum transparentes ABS, Oberseite und eine Schicht in der Decke schwarz, Schlüsselloch, Umrissring und Körper weiß. Stützen im Lichtkanal, nur von der Druckplatte, in Weiß; Schichten von 0,1 mm ab 3,8 mm | ihrer Rückseite           |
| Dock (Rückplatte)              | `attractap-dock.3mf`                                                  | 1    | Marmorweiß                                                                                                                                                                                                                                    | ihrer Rückseite           |
| Displayrahmen                  | `attractap-display-frame.3mf`                                         | 1    | Beliebig                                                                                                                                                                                                                                      | seiner Platinenseite      |
| Ständer (nur Tisch)            | `attractap-stand.3mf`                                                 | 1    | Marmorweiß                                                                                                                                                                                                                                    | seiner Tischseite         |

Eine Schale aus Aluminium oder einem anderen Metall braucht außerdem das Antennenfenster, `attractap-antenna-window.3mf`, eingeklebt in die Öffnung in ihrer oberen Wand. Alle Schalen nehmen dieselben Schrauben. Eine Schale aus Aluminium kann M3-Gewinde statt Einschmelzmuttern haben, und in eine aus Holz werden die Muttern mit Epoxid eingeklebt; siehe die [Schalen-Schnittstelle](hardware/touch-p4/case.md#schalen-schnittstelle).

| Hardware                                                                                                       | Anz.                           | Wohin sie gehört                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M3-Einschmelzmutter, kurz (3 mm lang)                                                                          | 4                              | Platinen-Schraubdome im Kern                                                                                                                                                                                                             |
| M3-Einschmelzmutter, Standard (5,7 mm lang)                                                                    | 6, plus 4 für den Tischständer | Zwei in der Sicherungsleiste des Kerns, vier in der Schale, vier im Ständer (nur Tisch)                                                                                                                                                  |
| M3 × 4 Linsenkopfschraube (ISO 14583), Torx                                                                    | 4                              | Platine an Kern                                                                                                                                                                                                                          |
| M3 × 8 Linsenkopfschraube (ISO 14583), idealerweise Torx mit Stift                                             | 6, plus 4 für den Tischständer | Vier halten die Schale am Kern, zwei sichern den Leser von unten, vier halten das Dock am Ständer (nur Tisch)                                                                                                                            |
| Doppelseitiges Klebeband, dünn und fest, etwa 0,2 mm dick (zum Beispiel tesa 4965 oder 3M 9495LE), 25 mm breit | etwa 250 mm                    | Boden des Displayrahmens an die Metallrückseite des Displays                                                                                                                                                                             |
| Polyimidband (Kapton), 25 mm breit                                                                             | 30 mm, plus 80 mm              | Rückseite des Displays, über den Lötpins der Ethernet-Buchse (Ethernet-Version); über dem Flexkabel des Displays dort, wo es das Display verlässt                                                                                        |
| Leitfähige Dichtung, Gewebe über Schaumstoff, 5 × 5 mm, etwa 2 mm dick, selbstklebend                          | 2 bis 4                        | Auf den blanken quadratischen Masse-Pads auf der Displayseite der Platine, gegen die Metallrückseite des Displays. Sie legt die Metallrückseite auf Masse, was der Leser braucht, um den Test auf elektrostatische Entladung zu bestehen |
| Neodym-Scheibenmagnet, 10 mm Durchmesser, 3 mm dick (N42 oder stärker)                                         | 1                              | Im Ring auf der Innenseite des Docks: Der Leser erfasst ihn und weiß so, wann er vom Dock genommen wird                                                                                                                                  |
| Selbstklebendes Polster aus Silikon oder Gummi, 6 mm Durchmesser, 1 mm dick                                    | 6                              | Auf den sechs Stützen des Docks, wo sie die Platine tragen                                                                                                                                                                               |
| Sekundenkleber-Gel oder Zweikomponenten-Epoxid                                                                 | ein Tropfen                    | Magnet ins Dock                                                                                                                                                                                                                          |
| Senkkopf-Wandschraube, 4 mm Schaft, Kopf bis 8,6 mm, mit Dübeln                                                | 3 bis 5                        | Dock an Wand                                                                                                                                                                                                                             |
| Kabelbinder, 2,5 mm breit, etwa 100 mm lang                                                                    | 1 pro Kabel                    | Zugentlastung, nur für ein Kabel, das durch die untere Aussparung oder am Tischständer austritt                                                                                                                                          |

Werkzeuge: Lötkolben mit einer Spitze, die schmaler als 6 mm und mindestens 10 mm lang ist, ein Schraubendreher für alle M3-Schrauben (T10; mit Loch für den Stift, falls Sie solche Schrauben nehmen), Seitenschneider, Elektronik-Seitenschneider (Flush Cutter) für die Pins der Buchse (Ethernet-Version) und eine Bohrmaschine für die Wand.

Außer den Wandschrauben gibt es nur zwei Arten Schrauben. Nehmen Sie keine Senkkopfschrauben als Sicherungsschrauben: Ihre Köpfe enden, bevor sie die Schale erreichen. Die Platinenschrauben sind M3 × 4. Frühere Stücklisten nannten M3 × 6, aber seit das Display bündig sitzt, sind die Löcher für die Einschmelzmuttern in den Schraubdomen nur 3,2 mm tief, und eine 6-mm-Schraube stößt auf, bevor sie die Platine klemmt.

## Die gedruckten Teile vorbereiten

Sechs Einschmelzmuttern kommen in den Kern, vier in die Schale, ein Magnet und sechs Polster an das Dock, dann die Tap-Kachel in den Kern. Erledigen Sie alle Arbeiten mit Hitze, bevor Elektronik auf dem Tisch liegt, und halten Sie den Magneten vom Lötkolben und den losen Einschmelzmuttern fern.

![Kern mit der Vorderseite nach unten, vier kurze Einschmelzmuttern über den Platinen-Schraubdomen, die Tap-Kachel über ihrer Öffnung, zwei Standard-Einschmelzmuttern vor der Sicherungsleiste und die beiden Sättel für Kabelbinder markiert](../../../_media/hardware/touch-p4/manual/02-inserts.png)

Die kurzen Einschmelzmuttern gehen direkt von oben in die Schraubdome. Die beiden Standard-Einschmelzmuttern gehen in die Außenseite der Sicherungsleiste. Die beiden Sättel unten nehmen keine Einschmelzmutter auf; sie halten später einen Kabelbinder. Die Tap-Kachel kommt nach den Einschmelzmuttern.

1. Legen Sie den Kern mit der Vorderseite nach unten auf ein weiches Tuch, die Innenseite zeigt nach oben.
2. Heizen Sie den Lötkolben auf etwa 250 °C auf.
3. Drücken Sie in jeden der vier Platinen-Schraubdome eine kurze Einschmelzmutter, bündig mit der Oberseite des Schraubdoms oder 0,2 mm darunter. Eine überstehende Einschmelzmutter hebt die Platine an und lockert das Display dahinter. Diese Löcher enden 1,1 mm hinter der Front des Kerns: Nehmen Sie den Kolben weg, sobald die Einschmelzmutter bündig sitzt, sonst kann sich die Front wölben, und die Schale sitzt nicht mehr flach darauf.
4. Stellen Sie den Kern auf seine Oberkante, die Sicherungsleiste zeigt nach oben. Drücken Sie in jedes der beiden runden Löcher in der Außenseite der Sicherungsleiste eine Standard-Einschmelzmutter, bis sie bündig sitzt.
5. Prüfen Sie, dass nichts aus der Außenseite der Sicherungsleiste hervorsteht. Bei aufgesetzter Schale gleitet die Zunge des Docks zwischen ihr und dem Boden der Schale hinein.
6. Legen Sie die Schale mit der Vorderseite nach unten auf das Tuch. Drücken Sie in jeden der vier Blöcke an ihren Ecken eine Standard-Einschmelzmutter, bis sie bündig mit dem Block sitzt. An den beiden oberen Blöcken geht der Kolben an der Aussparung in der oberen Wand vorbei: Halten Sie ihn senkrecht und von der Wand weg.
7. Lassen Sie alles abkühlen und drehen Sie dann einmal eine M3-Schraube durch jede Einschmelzmutter.
8. Geben Sie einen Tropfen Sekundenkleber in den Ring auf der Innenseite des Docks und drücken Sie den Magneten hinein, mit beliebiger Seite nach oben. Er darf nicht über den Ring hinausstehen.
9. Kleben Sie auf das Ende jeder der sechs Stützen des Docks ein weiches Polster. Die Polster tragen die Platine, wenn jemand auf den Bildschirm drückt; ohne sie gibt der Leser unter dem Finger nach.
10. Schieben Sie die Tap-Kachel von hinten in den Kern, die schwarze Oberseite voran, durch die quadratische Öffnung unter dem Displayfenster. Drehen Sie sie so, dass das Schlüsselloch auf ihrer schwarzen Oberseite von vorn gesehen aufrecht steht, das runde Ende oben; der Kanal in ihrer Rückseite zeigt dann zu Ihnen. Ihr Flansch schlägt innen an der Frontwand an. Die Kachel bleibt lose, bis die Platine sie hält.

## Den Leser zusammenbauen

Alles wird von hinten in den Kern mit der Vorderseite nach unten gelegt, in dieser Reihenfolge: Display auf seinem Rahmen, Platine, vier Schrauben. Bei der Ethernet-Version brauchen Platine und Display vorher je einen Vorbereitungsschritt.

![Explosionsansicht des Stapels: Kern mit der Tap-Kachel darin, Display, Klebeband, Displayrahmen, Platine und vier Schrauben](../../../_media/hardware/touch-p4/manual/03-reader-stack.png)

Alles ist in der Reihenfolge, in der es eingesetzt wird, aus dem Kern herausgehoben dargestellt, das unterste zuerst. Das Klebeband ist getrennt vom Rahmen gezeichnet; es klebt auf dem Boden des Rahmens.

1. Nur Ethernet-Version: Drehen Sie die Platine so, dass die Seite ohne Bauteile zu Ihnen zeigt. Die Lötpins der Ethernet-Buchse stehen in einer Ecke heraus: 16 Pins, zwei breitere Schirmlaschen und zwei Kunststoffzapfen. Kürzen Sie jeden davon mit Elektronik-Seitenschneidern auf 1 mm. Schneiden Sie oberhalb des Lötkegels, nicht durch ihn hindurch.
2. Nur Ethernet-Version: Legen Sie das Display mit dem Glas nach unten hin, das Flexkabel zeigt zu Ihnen. Kleben Sie ein Stück Polyimidband von 25 × 30 mm auf die Metallrückseite in die Ecke unten rechts, bündig mit der Unterkante, und falten Sie 2 mm davon um die rechte Seitenkante des Metalls. Das ist die Ecke, die über den gekürzten Pins liegen wird; zwei davon führen 48 V.
3. Bekleben Sie den Boden des Displayrahmens mit dem doppelseitigen Klebeband, auf der Seite mit dem erhöhten Rand: drei Streifen quer über den Boden, dann kurze Stücke neben der breiten Öffnung an der offenen Seite. Lassen Sie die Streifen nicht überlappen. Schneiden Sie das Klebeband über den vier quadratischen Löchern und den Öffnungen mit einem scharfen Messer weg.
4. Legen Sie das Display mit dem Glas nach unten auf ein sauberes Tuch, das Flexkabel zeigt zu Ihnen. Ziehen Sie die Schutzfolie vom Klebeband ab. Halten Sie den Rahmen mit dem Rand nach unten über das Display, die offene Seite über dem Flexkabel, und senken Sie ihn so ab, dass die Metallrückseite des Displays in die Tasche des Rahmens fällt. Mitteln Sie es in der Tasche aus, bevor es das Klebeband berührt, und drücken Sie dann den Boden überall fest auf die Metallrückseite.
5. Falten Sie das Flexkabel über den unteren Rand des Displays in die breite Öffnung im Boden des Rahmens, sodass es flach auf der Metallrückseite liegt und der kleine Chip vom Display weg zeigt. Falten Sie um die Kante, ohne zu knicken. Legen Sie dann einen Streifen Polyimidband quer über die Faltung, über die offene Seite des Rahmens, und falten Sie seine Enden auf den Rahmen. Es deckt die Leiterbahnen des Flexkabels hinter dem Spalt um das Glas ab, auf die sonst eine elektrostatische Entladung an der Glaskante treffen würde.
6. Setzen Sie Display und Rahmen schräg in den Kern ein: zuerst die Kante auf der Seite der Buzzer-Kammer, des kleinen Kastens an der Seitenwand des Kerns, unter diese Kammer, dann senken Sie die andere Kante ab. Das Glas fällt in das Fenster, und der Rand des Rahmens sitzt darin. Lassen Sie den Kern ab jetzt mit der Front nach unten liegen: Der Rahmen ist lose, bis die Platine ihn klemmt.
7. Kleben Sie eine leitfähige Dichtung auf mindestens zwei der vier blanken quadratischen Pads auf der Seite der Platine ohne Bauteile (die goldenen Quadrate hinter der Stelle, an der das Display liegen wird), zwei weit voneinander entfernt. Wenn die Platine eingesetzt wird, erreichen die Dichtungen die Metallrückseite des Displays durch die vier quadratischen Löcher im Boden des Rahmens.
8. Heben Sie das Ende des Flexkabels, den schmalen Streifen mit den Kontakten, von der Metallrückseite ab. Halten Sie die Platine mit den Bauteilen zu Ihnen und der Ethernet-Buchse zum unteren Ende des Kerns. Fädeln Sie das Ende des Flexkabels von der Seite ohne Bauteile durch den Schlitz in der Mitte der Platine und setzen Sie die Platine dann schräg ein wie das Display, zuerst die Kante unter der Buzzer-Kammer, und senken Sie sie auf die vier Schraubdome. Der Teil mit dem Chip bleibt flach auf der Rückseite des Displays; nur der schmale Streifen biegt sich durch den Schlitz.
9. Stecken Sie das Flexkabel in seinen Anschluss auf der Platine und schließen Sie den Verriegelungsbügel.
10. Befestigen Sie die Platine mit den vier M3 × 4 Schrauben. Handfest genügt; die Einschmelzmuttern sitzen in Kunststoff. Die Platine liegt jetzt flach auf der Rückseite der Tap-Kachel und klemmt sie ein. Steht eine Ecke der Platine von ihrem Schraubdom ab, ist die Rückseite der Kachel zu dick: Schleifen Sie sie plan und versuchen Sie es erneut.
11. Versorgen Sie die Platine über USB-C und prüfen Sie Display, Touch, LEDs und Buzzer, bevor der Leser an die Wand kommt. USB-C, Reset und Boot sind nur erreichbar, solange der Leser nicht am Dock hängt.

## Die Schale aufsetzen

Die Schale wird von vorn über den Kern geschoben. Vier Schrauben von hinten halten sie; hängt der Leser an seinem Dock, liegen sie hinter der Dockplatte.

![Schale mit der Vorderseite nach unten, darüber der fertige Kern mit der Vorderseite nach unten, und vier Schrauben über den Löchern an den Ecken des Kerns](../../../_media/hardware/touch-p4/manual/15-shell.png)

Der Kern mit Display und Platine ist aus der Schale herausgehoben gezeichnet; die Schrauben gehen von der Rückseite des Kerns hinein, zwei an seinen oberen Ecken und zwei neben dem unteren Ende der Tap-Kachel.

1. Legen Sie die Schale mit der Vorderseite nach unten auf ein weiches Tuch.
2. Halten Sie den Kern mit der Vorderseite nach unten darüber, oben über oben, und senken Sie ihn hinein. Tap-Kachel und Glas fallen in ihre Öffnungen, und der Kern gleitet zwischen die Wände der Schale. Drücken Sie ihn hinunter, bis seine Front überall auf der Front der Schale liegt. Das letzte Stück geht mit leichtem Druck, weil sechs kleine Rippen an den Seiten des Kerns gegen die Schale drücken und verhindern, dass sie klappert; nicht mit Gewalt. Bei einer Schale aus Holz, und für das massivste Gefühl bei einer gedruckten, kleben Sie vorher dünnes doppelseitiges Klebeband (bis 0,1 mm) auf die Front des Kerns. Die Schale lässt sich dann nicht mehr ohne Schaden abnehmen.
3. Drehen Sie die vier M3 × 8 Schrauben durch die Löcher im Kern in die Einschmelzmuttern der Schale. Setzen Sie alle vier an, bevor Sie eine festziehen, und ziehen Sie sie dann handfest an, bis die Köpfe auf dem Kern aufliegen.
4. Drehen Sie den Leser um und prüfen Sie von vorn, dass das Glas bündig mit der Schale und mit einem gleichmäßigen Spalt ringsum sitzt und die Tap-Kachel gleichmäßig in ihrer Öffnung steht.

## Das Dock an einer Wand montieren

Das Dock nimmt drei bis fünf Senkkopfschrauben auf, und der Leser verdeckt später jeden Schraubenkopf. Legen Sie den Kabelweg fest, bevor Sie bohren.

Nur für Innenräume. Das Gehäuse ist nicht abgedichtet, und in der EU darf das WLAN des Lesers seine 5-GHz-Kanäle 36 bis 64 nur innerhalb von Gebäuden nutzen. Die WLAN-Antenne sitzt hinter der oberen linken Ecke des Lesers: Halten Sie Metallgegenstände davon fern. Eine Metallwand hinter dem Leser schwächt das WLAN etwas (geschätzt 1 bis 2 dB bei 2,4 GHz).

- **Kabel durch die Wand:** Bohren Sie ein Loch von 20 mm 32 mm links von der Mittellinie des Docks, auf Höhe des einzelnen unteren Schraubenlochs. Das ist die untere linke Ecke der Öffnung des Docks, direkt unter dem Ethernet-Stecker, und das Dock verdeckt sie. Lassen Sie beide Abbrechlaschen stehen. Der Weg ist unten unter „Wo die Kabel hinter dem Leser verlaufen“ dargestellt.
- **Kabel von unten an der Wand entlang:** Knipsen Sie mit dem Seitenschneider eine Lasche von der Unterkante des Docks ab. Die linke Lasche ist für Ethernet, die rechte für ein Stromkabel. Jede gibt eine 8 mm breite Aussparung frei. Dieses Kabel wird im Leser festgebunden, bevor der Leser eingehängt wird; siehe den nächsten Abschnitt.

![Dock von vorn gesehen mit Lage der Schraubenlöcher, der Kabelöffnung, dem Loch für ein Kabel aus der Wand, den Abbrechlaschen und Maßen in Millimetern](../../../_media/hardware/touch-p4/manual/04-drilling-template.png)

Die Zeichnung ist am Bildschirm nicht maßstabsgetreu. Verwenden Sie das gedruckte Dock selbst als Bohrschablone. Der gestrichelte Kreis ist das Loch für ein Kabel, das aus der Wand kommt.

1. Halten Sie das Dock mit der abgewinkelten Leiste oben an die Wand und richten Sie es waagerecht aus. Die Mitte des Displays liegt später 36 mm unter dem oberen Lochpaar.
2. Markieren Sie die Löcher. Nutzen Sie beide oberen Löcher und mindestens ein unteres Loch.
3. Bohren Sie und setzen Sie die Dübel. Bei einer Unterputzdose passt das untere Paar zum Schraubenabstand der Dose von 60 mm; lesen Sie vorher den Hinweis zu Dosen unter „Wo die Kabel hinter dem Leser verlaufen“.
4. Schrauben Sie das Dock an. Jeder Schraubenkopf muss bündig mit der Platte oder darunter sitzen. Halten Sie die beiden flachen Aussparungen links auf der Platte frei, ebenso das kleine Fenster in der unteren: Die Ethernet-Buchse und das PoE-Modul stehen darüber, und die beiden Schirmfedern der Buchse reichen in das Fenster.

## Den Leser anschließen, einhängen und sichern

Der Leser wird in einer Bewegung angebracht: einstecken, oben über die Leiste haken, unten zuschwenken. Zwei Schrauben von unten sichern ihn dann.

![Seitenansicht: Leser unten vom Dock weggekippt, Kabel läuft von der Wand in den Leser, Pfeile für Einhaken und Zuschwenken](../../../_media/hardware/touch-p4/manual/05-plug-and-hook.png)

Von links gesehen. Der Leser ist weiter herausgekippt gezeichnet, als es nötig ist.

1. Halten Sie den Leser vor das Dock, mit seiner Unterkante zu Ihnen gekippt. Drücken Sie den Ethernet-Stecker von unten in die Buchse, bis die Verriegelung einrastet. Schließen Sie die Stromversorgung auf dieselbe Weise an, wenn Sie sie nutzen.
2. Nur wenn das Kabel durch die untere Aussparung austritt: Binden Sie es jetzt auf seinem Sattel fest, wie unten unter „Das Kabel am unteren Austritt festbinden“ beschrieben. Ein Kabel, das hinter dem Dock aus der Wand kommt, braucht keinen Kabelbinder.
3. Setzen Sie die Oberkante des Lesers etwa 6 mm über seiner Endposition an das Dock und lassen Sie ihn nach unten gleiten. Sein Haken fällt hinter die 45°-Leiste des Docks.
4. Schwenken Sie die Unterseite zur Wand. Schieben Sie die Kabelreserve zurück in die Wand oder legen Sie das Kabel in die untere Aussparung. Die Zunge des Docks gleitet in den Schlitz zwischen der unteren Wand des Lesers und seiner Sicherungsleiste.
5. Drehen Sie von unten die beiden M3 × 8 Sicherungsschrauben durch die runden Löcher in der unteren Wand, bis sie fest sitzen. Sie ziehen den Leser zuerst nach unten, sodass sein Haken fest hinter der Leiste sitzt, und klemmen dann die Zunge. Ihre Köpfe enden versenkt im Boden der Schale.
6. Rütteln Sie am Leser. Er darf sich nicht heben, kippen oder klappern.

![Schnitt durch die Oberkante: Der Haken des Kerns sitzt hinter der Leiste des Docks](../../../_media/hardware/touch-p4/manual/06-cleat-cutaway.png)

Schnitt durch die Oberkante, neben einer der Rippen des Hakens. Der Haken des Kerns sitzt hinter der Leiste des Docks, sodass sich der Leser nicht gerade von der Wand ziehen lässt. Drei Rippen verbinden den Haken mit dem übrigen Kern; sie gehen durch Kerben in der Leiste.

![Schnitt durch die Unterkante: Sicherungsschraube durch untere Wand und Dock-Zunge in die Messing-Einschmelzmutter in der Sicherungsleiste](../../../_media/hardware/touch-p4/manual/07-lock-cutaway.png)

Schnitt durch eine Sicherungsschraube. Sie geht durch die untere Wand und die Zunge des Docks in die Einschmelzmutter in der Sicherungsleiste. Der Kopf der Schraube steht im Loch im Boden der Schale.

![Ansicht von unten: zwei Sicherungsschrauben unter ihren Zugangslöchern und ein Kabel, das durch die untere Aussparung austritt](../../../_media/hardware/touch-p4/manual/08-lock-from-below.png)

Die Ansicht von unten, mit den Sicherungsschrauben aus ihren Löchern herausgezogen gezeichnet und einem Kabel, das durch die untere Aussparung austritt.

Nach dem Sichern sind Stecker und Buchsen eingeschlossen. Ein Kabel, das hinter dem Dock aus der Wand kommt, ist von außen nicht erreichbar und braucht nichts weiter.

### Wo die Kabel hinter dem Leser verlaufen

Beide Buchsen zeigen nach unten und sitzen etwa 10 mm vor der Wand. Ein Kabel aus der Wand tritt deshalb unterhalb seines Steckers aus der Wand und biegt nach oben in ihn ab. Ein Teil dieser Biegung findet innerhalb der Wand statt, weshalb das Loch 20 mm breit ist.

![Schnitt durch die Ethernet-Buchse: Das Kabel kommt unter dem Stecker aus einem Loch in der Wand, biegt nach oben und tritt von unten in den Stecker ein; Abbrechlasche und Kabelbinder-Sattel ungenutzt](../../../_media/hardware/touch-p4/manual/13-cable-into-wall.png)

Schnitt durch die Ethernet-Buchse, von links gesehen, die Wand links. Das Kabel kommt aus dem Loch, biegt nach oben und tritt von unten in den Stecker ein. Die Abbrechlasche und der Kabelbinder-Sattel bleiben ungenutzt.

![Leser an der Wand ohne Front, Display und Platine: Ethernet-Stecker und Kabel links, das in das Loch in der Wand führt, Hohlstecker rechts, dessen Leitung über der Sicherungsleiste zum selben Loch läuft](../../../_media/hardware/touch-p4/manual/14-cable-route-front.png)

Der Leser an der Wand, ohne Front, Display und Platine. Ethernet ist links. Rechts steckt ein Hohlstecker in der DC-Buchse, und seine Leitung läuft über der Sicherungsleiste zum selben Loch.

- **Biegung.** Das Ethernet-Kabel macht eine Vierteldrehung mit einem Radius von etwa 18 bis 20 mm. Nehmen Sie ein flexibles Patchkabel; steifes Installationskabel macht diese Biegung nicht mit.
- **Steckerlänge.** Die Zeichnung geht davon aus, dass Stecker und Knickschutz 30 mm unter der Buchse enden. Ein längerer Knickschutz drückt die Biegung nach unten und macht sie enger. Ein gerader Hohlstecker darf höchstens 10 mm dick sein, und sein steifer Teil darf höchstens 28 mm unter der DC-Buchse enden, sonst stößt er an den Kern. Gängige angespritzte Patchkabel enden 24 bis 31 mm unter der Buchse. Ein schlankes Patchkabel (28 AWG, unter 4 mm dick) biegt enger und lässt den meisten Platz.
- **Reserve.** Lassen Sie etwa 10 cm Kabel außerhalb der Wand zum Einstecken. Bis auf etwa 2 cm davon gleitet es beim Zuschwenken des Lesers zurück in das Loch, hinter dem Loch muss also freier Raum sein: ein Leerrohr, ein Hohlraum oder eine Dose.
- **Strom.** Wird die Platine über PoE versorgt, ist das Ethernet-Kabel das einzige Kabel. Andernfalls führen Sie zwei Adern aus demselben Loch zur DC-Klemme neben der DC-Buchse oder nutzen einen Hohlstecker wie abgebildet. Eine Leitung von 3,5 mm passt neben dem Ethernet-Kabel durch das Loch.
- **Freie Platte.** Halten Sie Kabel, Aderreserven und Etiketten von der Platte des Docks unmittelbar unter und links vom Ring des Magneten fern, von vorn gesehen. Der Leser misst das Licht, das diese Stelle reflektiert, um zu erkennen, dass er am Dock sitzt. Ein Draht, der dort liegt, verändert den Messwert, und ein Draht, der sich dort bewegt, sieht aus, als nähme jemand den Leser ab.
- **Unterputzdose.** Eine Dose sitzt höher als dieses Loch, auf Höhe des Steckers statt darunter. Ein Kabel aus der Dose muss neben dem Stecker nach unten laufen und im Leser eine U-Kehre mit höchstens 19 mm Radius machen. Das schafft nur ein dünnes, sehr flexibles Patchkabel, und dieser Weg ist nicht modelliert.

### Das Kabel am unteren Austritt festbinden

Ein Kabel, das durch die untere Aussparung austritt, kann von außen gepackt werden und bekommt deshalb im Leser einen Kabelbinder. Ohne den Kabelbinder geht ein Zug direkt in die Buchse: Ein Hohlstecker rutscht heraus, und ein Ethernet-Stecker hängt an seiner Verriegelung und den Lötstellen der Buchse. Mit dem Kabelbinder geht der Zug durch Kern und Dock in die Wandschrauben.

![Leser mit der Vorderseite nach unten: Das Ethernet-Kabel läuft vom Stecker über einen Sattel und durch die untere Aussparung hinaus, von einem Kabelbinder gehalten; ein zweiter, leerer Sattel neben der anderen Aussparung](../../../_media/hardware/touch-p4/manual/11-tie-cap.png)

Leser mit der Vorderseite nach unten, von seinem oberen Ende gesehen. Neben jeder unteren Aussparung liegt ein Sattel: eine kleine Brücke mit einer Öffnung darunter. Hier ist das Ethernet-Kabel an seinen Sattel gebunden.

1. Legen Sie das eingesteckte Kabel über den Sattel und in die Aussparung. Ethernet nutzt den Sattel auf der Seite der Ethernet-Buchse, Strom den anderen.
2. Biegen Sie die Spitze des Kabelbinders zu einem Haken und drücken Sie sie zwischen Sattel und Seitenwand nach unten. Eine Rampe unten lenkt sie durch die Öffnung unter dem Sattel, und eine zweite Rampe dreht sie auf der Seite der Sicherungsleiste wieder nach oben. Eine Pinzette hilft beim Fangen.
3. Schließen Sie den Kabelbinder um das Kabel, mit seinem Kopf auf der Seite der Seitenwand, neben dem Kabel. Ein Kopf auf dem Kabel würde gegen das Dock stoßen.
4. Ziehen Sie den Kabelbinder so fest, dass das Kabel nicht rutschen kann, ohne es zu quetschen, und schneiden Sie das Ende bündig ab.
5. Ziehen Sie am Kabel. Der Stecker darf sich nicht bewegen.

Der Sattel nimmt Kabel bis etwa 7 mm Dicke auf. Für Wartungsarbeiten schneiden Sie den Kabelbinder durch, sobald der Leser vom Dock abgenommen ist.

## Tischständer statt Wand

Auf einem Tisch wird dasselbe Dock statt an eine Wand auf die schräge Fläche des Ständers geschraubt. Der Leser lehnt sich dann um 35° zurück.

![Explosionsansicht des Tischständers: Ständer, vier Einschmelzmuttern, Dock, vier Schrauben und der Leser](../../../_media/hardware/touch-p4/manual/09-desk-stand.png)

1. Drücken Sie vier Standard-Einschmelzmuttern in die vier Löcher in der schrägen Fläche des Ständers, bündig mit der Oberfläche.
2. Legen Sie das Dock mit der Leiste oben auf die schräge Fläche und befestigen Sie es mit vier M3 × 8 Linsenkopfschrauben durch die vier kleinen Löcher, die weiter innen liegen als die Wandlöcher. Die fünf gesenkten Wandlöcher bleiben leer.
3. Führen Sie das Kabel durch die Aussparung an der hinteren Unterkante des Ständers hinein und durch das Fenster hinter der Öffnung des Docks nach oben.
4. Stecken Sie ein, haken Sie ein und schwenken Sie zu wie an der Wand.
5. Heben Sie den Ständer vom Tisch, um die beiden Sicherungsschrauben einzudrehen. Steht der Ständer auf dem Tisch, blockiert der Tisch den Schraubendreher, was die Schrauben auch im Alltag unerreichbar hält.
6. Binden Sie das Kabel, solange der Ständer angehoben ist, an eine der beiden Rippen neben der Aussparung. Führen Sie einen Kabelbinder durch beide Schlitze der Rippe und um das Kabel, wobei das Kabel auf der Aussparungsseite der Rippe liegt, und schneiden Sie das Ende ab. Lassen Sie das Kabel im Ständer etwas durchhängen. Jede Rippe hält ein Kabel.

![Rückseite des Tischständers mit der Kabelaussparung an der Unterkante und einer Kabelbinder-Rippe, innen sichtbar](../../../_media/hardware/touch-p4/manual/10-desk-cable-exit.png)

Die Aussparung an der hinteren Unterkante ist die Stelle, an der das Kabel den Ständer verlässt. Sie ist 12 mm breit, 11 mm hoch und zum Tisch hin offen, das Kabel wird also von unten eingelegt.

![Tischständer von unten gesehen: Das Kabel kommt vom Fenster herunter, ist an eine von zwei Rippen neben der Aussparung gebunden und tritt durch die Aussparung aus](../../../_media/hardware/touch-p4/manual/12-tie-stand.png)

Der umgedrehte Ständer. Das Kabel vom Leser ist an eine Rippe gebunden und tritt durch die Aussparung aus, sodass ein Zug daran am Ständer endet und nicht am Stecker.

## Zur Wartung wieder öffnen

Zwei Schrauben lösen den Leser, vier weitere die Schale, vier weitere die Platine. Ein Schraubendreher passt für alle. USB-C, die Reset- und Boot-Taster und die Testpunkte sind nur für die Wartung gedacht und nicht so gegen elektrostatische Entladung geschützt wie die Außenseite des Lesers: Berühren Sie ein geerdetes Metallteil (oder tragen Sie ein Erdungsarmband), bevor Sie USB-C einstecken oder einen Taster drücken, und halten Sie die Platine an den Rändern.

1. Entfernen Sie die beiden Sicherungsschrauben von unten.
2. Schwenken Sie die Unterseite des Lesers etwa 20 mm von der Wand weg und heben Sie den Leser dann 6 mm von der Leiste.
3. Schneiden Sie den Kabelbinder durch, falls ein Kabel festgebunden ist. Drücken Sie die Verriegelung des Ethernet-Steckers und ziehen Sie die Kabel ab. USB-C, Reset und Boot sind jetzt zum Flashen erreichbar.
4. Um die Schale abzunehmen, legen Sie den Leser mit der Vorderseite nach unten, entfernen Sie die vier Schrauben an den Ecken der Rückseite des Kerns und heben Sie den Kern aus der Schale.
5. Um die Platine herauszunehmen, entfernen Sie die vier M3 × 4 Schrauben, öffnen Sie den Verriegelungsbügel des Flexanschlusses und heben Sie die Platine schräg heraus, zuerst die Kante, die von der Buzzer-Kammer entfernt ist.
6. Das Display kommt zusammen mit seinem Rahmen heraus. Um das Display selbst zu ersetzen, ziehen Sie den Rahmen von der Metallrückseite ab und kleben Sie das neue Display mit frischem Klebeband ein (Schritte 3 bis 5 unter „Den Leser zusammenbauen“). Bricht der Rahmen dabei, drucken Sie einen neuen.

## Noch nicht geprüft

Nichts davon wurde an echten Teilen geprüft. Jeder Punkt kann einen Schritt oder ein Teil ändern.

- [ ] **Gedruckte Passungen.** Glas in seinem Fenster (0,25 mm Spalt pro Seite), Zunge in ihrem Schlitz (0,2 mm zur Sicherungsleiste), Haken an der Leiste (0,1 mm), Kern in der Schale (0,2 mm pro Seite, mit sechs Rippen, die 0,1 mm in sie drücken), Schienen des Docks in der Schale (0,15 mm pro Seite). Stimmen Sie beim ersten Druck ab.
- [ ] **Displaymaße.** Die Gesamtdicke von 3,5 mm ist an einem Muster-Panel gemessen; zusammen mit dem 0,2-mm-Klebeband unter der Metallrückseite entscheidet sie, ob der Bildschirm bündig sitzt. Ein Eckenradius von mindestens 1 mm wird angenommen. Vermessen Sie das Panel vor dem Drucken.
- [ ] **Einschmelzmuttern in den Platinen-Schraubdomen.** Ihre Löcher reichen in die Frontwand und lassen 1,1 mm davon stehen. Prüfen Sie beim ersten Druck, dass die Front des Kerns nach dem Einpressen der Einschmelzmuttern eben bleibt.
- [ ] **Boden des Displayrahmens.** Neu am 28.11.2026 und nur im CAD geprüft: der Boden auf die ganze Metallrückseite geklebt, die Tasche um das LCD (0,4 mm pro Seite) und der Rand im Fenster (0,1 mm pro Seite). Die Höhe des Glases ergibt sich jetzt aus den 3,5 mm des Displays und dem 0,2-mm-Klebeband: Ein dickeres oder dünneres Band hebt oder senkt das Glas um den Unterschied.
- [ ] **Abstand und Flexkabel des Displays.** Der Boden des Rahmens und sein Klebeband halten das Display 1,7 mm von der Platine entfernt; das gefaltete Flexkabel mit seinem Chip liegt in diesem Spalt (siehe das [Gehäuse](hardware/touch-p4/case.md#noch-nicht-geprüft)). Prüfen Sie mit dem echten Panel, dass der Teil mit dem Chip flach auf der Rückseite des Displays liegt und dass das Flexkabel seinen Anschluss durch den Schlitz erreicht.
- [ ] **Dock-Magnet.** Mit am Dock hängendem Leser muss die Platine „am Dock“ melden und „ab“, sobald er weggehoben wird.
- [ ] **Dock-Platte und Näherungssensor.** Die Platine misst auch das Infrarotlicht, das die Platte des Docks reflektiert. Was sie am Dock liest, mit jeder verwendeten Dock-Farbe, und ob Licht auf dem Gehäuse den Wert verändert, ist noch nicht gemessen (siehe die Inbetriebnahmenotizen der Platine).
- [ ] **Buchsenpins hinter dem Display.** Auf 1 mm gekürzt sollten sie 0,5 mm oder mehr Abstand zur Metallrückseite des Displays halten. Messen Sie, wie weit die Pins einer eingelöteten Buchse herausstehen, und prüfen Sie den Abstand bei eingebautem Display.
- [ ] **Höhe des PoE-Moduls.** Angenommen 10 mm.
- [ ] **Schwenkbewegung beim Einhängen.** In CAD kollisionsfrei bei fünf Winkeln zwischen 7° und geschlossen, nachdem die Zunge des Docks am 19. Nov. 2026 angeschrägt wurde. Die Kerben der Leiste für die Rippen des Hakens (Dezember 2026) fügen im CAD keine Kollision hinzu. Docks, die vor Dezember 2026 geslict wurden, fehlen die Kerben; sie nehmen den neuen Kern nicht auf.
- [ ] **Zugentlastung.** Die Kabelbinder-Sättel im Kern und die Kabelbinder-Rippen im Ständer wurden am 19. Nov. 2026 hinzugefügt und sind nur in CAD geprüft. Fädeln Sie beim ersten Druck einen Kabelbinder ein und ziehen Sie am Kabel. Die Kabelaussparung des Ständers wurde in derselben Änderung auf 11 mm erhöht; vorher war sie für ein Ethernet-Kabel zu niedrig. Kappen und Ständer, die vorher geslict wurden, müssen neu geslict werden.
- [ ] **Kabelweg in die Wand.** Am 19. Nov. 2026 modelliert, mit einem 5,5-mm-Ethernet-Kabel bei 18 mm Biegeradius und einer 3,5-mm-Stromleitung; in CAD kollidiert nichts. Mit echten Kabeln nicht erprobt. Der Weg aus einer Unterputzdose ist nicht modelliert.
- [ ] **Tap-Kachel.** Nur im CAD geprüft; die Kachel wurde am 27. Nov. 2026 für den Ring aus 16 LEDs der Platine vergrößert. Wie gleichmäßig und hell die Lichtlinien der Kachel über den echten LEDs leuchten (die Linien aus transparentem ABS sind neu am 2. Dez. 2026, gewählt an Testdrucken, die ein Handy beleuchtete), und ob die Platine mit der darunter eingeklemmten Kachel auf allen vier Schraubdomen sitzt. Seit dem 28. Nov. 2026 sitzt die vierte Platinenschraube unter der Kachel, in einer Zunge der Platine neben dem Ethernet-Stecker, statt neben der Kachel; nur im CAD geprüft.
- [ ] **Kern und Schale.** Nur im CAD geprüft. Ob sich die Schale ohne Gewalt über den Kern und seine Rippen schieben lässt, ob die Einschmelzmuttern in die oberen Blöcke der Schale gehen, ohne dass sich die obere Wand abzeichnet, und ob der Haken, von drei Rippen und den Eckblöcken gehalten, hält, wenn Sie am eingehängten Leser ziehen. Seine Oberkante druckt als kurze Brücke zwischen den Rippen.
- [ ] **Schräges Einsetzen von Display und Platine.** In CAD kollisionsfrei von 12° bis flach. Prüfen Sie es mit der echten Platine und dem durch seinen Schlitz gesteckten Flexkabel.
- [ ] **Stützen und Polster.** Die Polster sollen die Platine am geschlossenen Leser gerade berühren. Schließt der Leser nicht, sind sie zu dick; gibt der Bildschirm unter dem Finger nach, sind sie zu dünn. Wie weit sich jede Stelle bewegt, ist auf der Seite [Gehäuse](hardware/touch-p4/case.md#steifigkeit-und-haptik) gerechnet, nicht gemessen.
- [ ] **Schalen aus Metall.** Eine Schale aus Aluminium braucht den Schlitz für den Streifen durch ihren Boden (für NFC) und das Antennenfenster in ihrer oberen Wand (für WLAN). Beides ist nicht simuliert: Prüfen Sie die Lesereichweite und machen Sie einen WLAN-Reichweitentest am echten Leser.
- [ ] **Passung der Einschmelzmuttern.** Die gedruckten Löcher sind 4,0 mm für gängige M3-Einschmelzmuttern. Prüfen Sie sie gegen die Einschmelzmuttern, die Sie kaufen.
- [ ] **Betrieb im Freien.** Es gibt keine Dichtungen; die Buzzerlöcher und Kabelaussparungen sind offen, und ABS+ altert im Sonnenlicht. Behandeln Sie es als nur für Innenräume: Eine abgedichtete Variante bräuchte außerdem ein auf die im Freien erlaubten Kanäle beschränktes WLAN.
