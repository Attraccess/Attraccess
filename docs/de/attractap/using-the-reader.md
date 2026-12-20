# Den Attractap-Leser benutzen

<!-- llms-description: So bedienen Sie den Attractap-Touchleser: mit Karte anmelden, Maschinen starten oder beenden, Türen öffnen und Formulare ausfüllen. -->

Mit Ihrer RFID-Karte und dem Attractap-Touchdisplay können Sie die Nutzung einer Maschine starten oder beenden, eine Tür öffnen oder eine Aufsicht anfordern. Der Leser zeigt die ihm zugeordneten Maschinen und Türen sowie die für Sie verfügbaren Aktionen.

Sie benötigen eine RFID-Karte, die mit Ihrem Attraccess-Konto verknüpft ist. Wenn Sie noch keine haben, bitten Sie Ihre Administration, eine Karte für Sie zu registrieren.

## Mit der Karte anmelden

1. Halten Sie Ihre Karte an den Leser, bis Ihr Name oben auf dem Bildschirm erscheint.
2. Nehmen Sie die Karte weg. Sie bleiben angemeldet und können eine Maschine oder Tür aus der Liste auswählen.
3. Tippen Sie auf die Aktion **rechts**, um eine Ressource zu nutzen, oder auf ihren Namen oder ihr Bild **links**, um die Details zu öffnen.

![Angemeldeter Leser mit Ressourcennamen links und den Schaltflächen Start, Einweisung und Öffnen rechts](../../_media/attractap/resource-list-signed-in.png)

_Oben sehen Sie Ihren Namen und die verbleibende Zeit bis zur automatischen Abmeldung._

Der Leser zeigt Ihren Anzeigenamen: Vor- und Nachname, sofern Ihr Konto sie hat, sonst Ihren Benutzernamen. Das gilt für die Kopfzeile, den Sperrbildschirm, Einrichtungs- und Zurücksetzen-Ansichten, Gruppeneinweisungen, Aufsicht und die Sitzungszusammenfassung. Leser mit älterer Firmware oder älterem Server zeigen weiterhin den Benutzernamen. Zeichen außerhalb der Leserschrift (Latin-1) werden ersetzt, sehr lange Namen werden auf dem Bildschirm gekürzt.

Sie können eine Ressource auch **vor der Anmeldung** auswählen. Tippen Sie auf ihren Namen und halten Sie Ihre Karte an den Leser, wenn Sie dazu aufgefordert werden. Nach der Anmeldung öffnen sich die Details. Mit dem Pfeil ganz links in der Kopfzeile gelangen Sie zurück zur Liste.

![Kartenaufforderung für eine ausgewählte Ressource mit Zurück-Pfeil oben links](../../_media/attractap/card-prompt.png)

### Uhrzeit und Datum

Solange niemand angemeldet ist, dient der Leser auch als Uhr. Die Kartenaufforderung zeigt die aktuelle Uhrzeit und das Datum in großer Schrift, darunter **RFID-Karte auflegen**. Die Ressourcenliste zeigt beides oben an. Der Leser zeigt die Zeit in der [Zeitzone](attractap/reader-ui.md#uhrzeit-und-zeitzone) Ihres Attraccess-Servers. Solange Sie angemeldet sind, zeigt eine kleine Uhr in der Fußleiste die aktuelle Zeit. Nach einem Neustart erscheint die Uhr, sobald der Leser mit dem Server verbunden ist; bis dahin zeigt er den gewohnten Anmeldetext. Bricht die Verbindung später ab, läuft die Uhr intern weiter. Das Display zeigt jedoch bis zur erneuten Verbindung den Initialisierungsbildschirm.

Während einer Unterbrechung läuft die UTC-Zeit mit dem zuletzt vom Server empfangenen Zeitzonenversatz weiter. Dieser Versatz bleibt unverändert: Sommerzeit- und Winterzeitwechsel oder eine Änderung der Zeitzone des Servers werden erst nach dem nächsten gültigen Zeitwert vom Server berücksichtigt.

Die Kartenaufforderung zeigt die Uhr auch dann, wenn die ausgewählte Ressource bereits verwendet wird und niemand am Leser angemeldet ist. Die Kopfzeile zeigt weiterhin den Namen der Person, die die Ressource verwendet. Nach der Anmeldung öffnen sich die gewohnten Ressourcendetails und Bedienelemente für die Sitzung.

## Bilder von Ressourcen

Hat eine Ressource in Attraccess ein [Bild](resources/creating-resources.md#bilder-am-leser), zeigt es ein Touch-Reader mit Firmware 2.26.0 oder neuer:

- In der **Liste** als Quadrat links in jeder Zeile. Ab Firmware 2.29.0 zeigt eine Ressource ohne Bild stattdessen das Standardbild von Attraccess (das Logo); ältere Firmware zeigt ihre Initialen. Eine Ressource in Wartung ist ausgegraut.
- Hinter der **Kartenaufforderung** einer Ressource, unter der Uhr.
- Hinter dem **Kopf** der Details, unter dem Namen und der Statuszeile.
- In einem runden Rahmen mit grünem Haken im Ergebnis **Nutzung gestartet**. Ab Firmware 2.29.0 zeigt eine Ressource ohne Bild auch dort das Standardbild von Attraccess.

![Die Ressourcenliste mit einem Bild links in jeder Zeile](../../_media/attractap/resource-pictures-list.png)

![Die Details einer Ressource mit ihrem Bild hinter dem Kopf](../../_media/attractap/resource-pictures-details.png)

![Die Kartenaufforderung einer Ressource mit ihrem abgedunkelten Bild hinter der Uhr und RFID-Karte auflegen](../../_media/attractap/resource-pictures-lock.png)

![Das Ergebnis Nutzung gestartet mit dem Bild der Ressource in einem runden Rahmen und einem grünen Haken](../../_media/attractap/resource-pictures-usage-started.png)

Die Bilder kommen einen Moment nach der Liste, eines nach dem anderen. Nach dem Verbinden des Lesers oder nach dem Öffnen einer Ressource kann ein Bild deshalb einige Sekunden fehlen. Bis es da ist, und bei jedem Bild, das der Leser nicht laden kann, zeigen die Liste und das Ergebnis **Nutzung gestartet** das Standardbild; die übrigen Bildschirme sehen so aus wie ohne Bilder. Ändert oder entfernt ein Administrator ein Bild, folgt der Leser von selbst.

## Die Seite einer Ressource

Tippen Sie in der Liste auf den Namen oder das Bild einer Ressource, um ihre Seite (die Details) zu öffnen. Ab Firmware 2.28.0 ist sie immer gleich aufgebaut, egal in welchem Zustand die Maschine ist:

![Die Seite einer freien Maschine: Name und Statuszeile, darunter die Karte mit dem Preis, die Kacheln und ganz unten Ressource verwenden](../../_media/attractap/resource-page.png)

1. **Name und Status.** Unter dem Namen steht in einer Zeile, was gerade gilt, zum Beispiel **Verfügbar**, **Von Ihnen belegt · seit 18:30**, **Belegt von Kim Sommer** oder **In Wartung · bis Do 18:00**. Tippen Sie auf den Namen, um die Beschreibung der Ressource und einen abgekürzten Namen ganz zu lesen. Das Zahnrad daneben sehen nur Personen, die hier [etwas verwalten](#eine-maschine-verwalten) dürfen.
2. **Die Karte.** Sie zeigt das Wichtigste: den Preis, Ihre laufende Sitzung, die fehlende Einweisung oder den Grund einer Wartung. Mit einem Pfeil rechts lässt sie sich antippen und zeigt mehr.
3. **Die Kacheln.** Hier steht alles andere, was Sie tun können, zum Beispiel **Projekt**, **Verlängern**, **Reservieren**, **Anleitung** und **Problem melden**. Karte und Kacheln lassen sich gemeinsam nach oben schieben, wenn nicht alles auf den Bildschirm passt.
4. **Die Hauptaktion.** Die große Schaltfläche ganz unten bleibt immer sichtbar, zum Beispiel **Ressource verwenden** oder **Sitzung beenden**. Können Sie gerade nichts tun, fehlt sie.

Ältere Firmware zeigt dieselben Angaben und Schaltflächen untereinander in einer langen Liste.

## Eine Maschine starten oder eine Tür öffnen

Tippen Sie in der Ressourcenliste neben einer Maschine auf **Start** oder neben einer Tür auf **Öffnen**. Füllen Sie gegebenenfalls ein Formular aus oder lassen Sie die angeforderte Aufsicht bestätigen. Warten Sie anschließend auf das Ergebnis auf dem Display.

Eine Tür mit der Option [„Nur Zutritt“](resources/creating-resources.md#tür-optionen) hat eine einzige Aktion: Ihre Details zeigen unten statt **Abschließen**, **Aufschließen** und **Falle öffnen** eine einzige Schaltfläche **Öffnen**. An einem Attractap-Lite-Leser (ohne Display) öffnet jedes Auflegen Ihrer Karte eine solche Tür, ob kurz oder lang; der Leser signalisiert dort kein langes Auflegen.

Während der Leser eine Aktion verarbeitet, sind die Bedienelemente kurzzeitig nicht verfügbar. Warten Sie, bis der Status der Ressource aktualisiert wurde, bevor Sie erneut tippen. Nach dem Start einer Maschine zeigt deren Zeile Ihren Namen und die Schaltfläche **Stop**.

### Ein Projekt auswählen

Um die Maschinennutzung einem Projekt zuzuordnen, öffnen Sie über den Namen der Maschine deren Details. Tippen Sie auf die Kachel **Projekt**, wählen Sie Ihr Projekt aus und starten Sie die Nutzung dort. Die Kachel nennt das gewählte Projekt oder **Keins gewählt**. Um ein gewähltes Projekt wieder zu entfernen, tippen Sie erneut auf **Projekt** und dann auf **Kein Projekt** oder noch einmal auf das gewählte Projekt. Wenn Sie direkt aus der Liste starten, wird die Nutzung ohne Projekt erfasst.

### Das Projekt einer laufenden Sitzung wechseln

An einem Touch-Leser mit aktueller Firmware (Fähigkeit **projectSwitch**) zeigen die Details Ihrer eigenen laufenden Sitzung die Kachel **Projekt wechseln** mit dem aktuellen Projekt oder **Kein Projekt**. Sie erscheint, wenn die Sitzung bereits ein Projekt hat oder Sie eines zum Wechseln haben.

1. Öffnen Sie über den Namen der Maschine deren Details und tippen Sie auf **Projekt wechseln**
2. Wählen Sie ein Projekt aus der Liste (sie lässt sich durchsuchen und blättern), oder tippen Sie neben der Überschrift auf **Kein Projekt**. Die aktuelle Auswahl ist nicht wählbar.
3. Wählen Sie, worauf sich der Wechsel bezieht. Jede Schaltfläche sagt, wohin Ihre Nutzung geht:
   - **Ganze Sitzung**, zuerst aufgeführt und hervorgehoben: Alles, was in der Sitzung bisher genutzt wurde, und alles ab jetzt geht an das neue Projekt. Wurde die Sitzung zuvor aufgeteilt, gilt das nur für die Zeit seit der letzten Aufteilung.
   - **Ab jetzt**: Die Zeit bisher bleibt beim aktuellen Projekt und wird jetzt abgerechnet; die Sitzung läuft unter dem neuen weiter.

   **Abbrechen** ändert nichts.

4. Füllen Sie die für Ihre Wahl erforderlichen Formulare aus
5. Der Leser bestätigt mit **Projekt gewechselt** und dem neuen Projekt

Die Maschine läuft weiter, und die angezeigte Startzeit bleibt die Ihrer Sitzung. Endet Ihre Sitzung oder wird ihr Projekt anderswo geändert, während die Projektliste, die Auswahl oder ein Formular geöffnet ist, schließt der Leser diese und zeigt den aktuellen Stand.

Wird der Wechsel abgelehnt, behält die Sitzung ihr Projekt:

- Nur **Ab jetzt**: Ein Zähler ist nicht lesbar. Die Schaltfläche zeigt **⚠ Zähler nicht lesbar. Projekt unverändert.**
- Nur **Ab jetzt**: Das Guthaben reicht nicht für eine neue Sitzung, wenn die Ressource [eine Aufteilung wie eine solche abrechnet](billing/configuration.md#abrechnung-beim-aufteilen-einer-sitzung-auf-projekte). Der Leser meldet [zu geringes Guthaben](#ergebnisse-meldungen-und-niedriges-guthaben)
- Ihre Sitzung wurde genau während Ihrer Auswahl beendet: Ein Warnbildschirm mit der Überschrift **Projekt nicht gewechselt** meldet **Ihre Sitzung läuft nicht mehr.** Tippen Sie auf **OK** oder warten Sie.
- Die Maschine oder Ihre Sitzung ist mit einer anderen Änderung beschäftigt, etwa weil die Sitzung gerade beendet wird: Die Schaltfläche zeigt **⚠ Server ausgelastet, bitte erneut versuchen**
- Andere Ablehnungen, etwa ein fehlgeschlagener Ablauf oder ein genau während Ihrer Auswahl anderswo geändertes Projekt, nennen keinen genauen Grund: Die Schaltfläche zeigt **⚠ Fehlgeschlagen – erneut tippen**

Ist **Projekt wechseln** schon verschwunden, wenn der neu geladene Status erscheint, etwa weil die Sitzung inzwischen beendet wurde, wechselt jeder andere Grund, den eine Schaltfläche zeigen würde, auf den [Bildschirm **Etwas ist schiefgelaufen**](#ergebnisse-meldungen-und-niedriges-guthaben).

Ältere Firmware, Attractap Lite, die BLE-Bridge und Plugin-Leser bieten dies nicht an. Siehe [Das Projekt einer laufenden Sitzung wechseln](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln).

### Ergebnisse, Meldungen und niedriges Guthaben

Der Leser zeigt Ergebnisse auf einem eigenen Vollbild und kehrt danach zu Ihrem Bildschirm zurück:

- Ein grüner Haken mit **Nutzung gestartet** oder **Nutzung beendet** und dem Ressourcennamen, oder **Aktion bestätigt** nach einer Tür- oder Ablauf-Schaltfläche. Tippen Sie irgendwo, um fortzufahren, oder warten Sie einen Moment.
- Der Bildschirm **Gesamtkosten dieser Sitzung** mit dem Betrag, wenn ein Stopp abgerechnet wird. Tippen Sie auf **OK** oder warten Sie.
- Ein rotes Kreuz mit **Anmeldung fehlgeschlagen**, wenn die Karte nicht akzeptiert wird. Tippen Sie auf **OK** oder halten Sie Ihre Karte erneut an den Leser.
- Eine Warnung mit Erklärung, zum Beispiel **Status nicht verfügbar**, wenn der Leser Sie abgemeldet hat, weil der Maschinenstatus nicht geladen wurde. Tippen Sie auf **OK**, warten Sie, oder halten Sie Ihre Karte an den Leser, um sich erneut anzumelden.

![Nutzung gestartet: ein grüner Haken mit dem Ressourcennamen](../../_media/attractap/usage-started.png)

![Gesamtkosten der Sitzung auf einem eigenen Bildschirm](../../_media/attractap/billing-total.png)

![Anmeldung fehlgeschlagen: ein rotes Kreuz, der Grund und eine OK-Schaltfläche](../../_media/attractap/sign-in-failed.png)

Schlägt die Aktion einer einzelnen Schaltfläche fehl, zum Beispiel **Start**, färbt sich die Schaltfläche selbst etwa vier Sekunden rot und zeigt **⚠ Fehlgeschlagen – erneut tippen** oder den Grund, zum Beispiel **⚠ Karte ist nicht aktiv**. Sie behält Größe und Platz, sonst bewegt sich nichts auf dem Bildschirm. Tippen Sie darauf, um es erneut zu versuchen. Lädt der Leser nach dem Fehler den Maschinenstatus neu, erscheint die Meldung erst, wenn der Status da ist. Bedeutet die Schaltfläche inzwischen etwas anderes, etwa weil jemand anderes die Maschine gestartet hat, entfällt die Meldung. Ist die Schaltfläche nicht mehr da, zeigt der Leser den Bildschirm **Etwas ist schiefgelaufen** mit dem Fehlercode und einer Schaltfläche **Zurück**.

Dasselbe gilt für Nutzungsformulare: Kann der Server eine Seite nicht annehmen, erscheint der Grund auf **Weiter** oder **Absenden**; lässt sich das Formular gar nicht laden, schließt es sich und der Grund erscheint auf der Schaltfläche, die es geöffnet hat.

![Eine fehlgeschlagene Start-Schaltfläche, rot und an Ort und Stelle](../../_media/attractap/button-error.png)

![Etwas ist schiefgelaufen, mit Fehlercode und einer Zurück-Schaltfläche](../../_media/attractap/generic-error.png)

Schlägt eine Aktion wegen zu geringen Guthabens fehl und es gibt ein Zahlungsterminal, öffnet der Leser von selbst **Unzureichendes Guthaben** mit den Beträgen zum [Aufladen](#guthaben-aufladen). **Abbrechen** bringt Sie zurück. Nach dem Aufladen starten Sie die Aktion selbst noch einmal. Ohne Zahlungsterminal stehen unter demselben Titel Ihr Guthaben und der Hinweis, dass Sie hier nicht aufladen können; wenden Sie sich dann an die Verwaltung. Auch Nutzungsformulare und die Projektauswahl sind eigene Bildschirme. Meldet der Leser Sie währenddessen ab, wird der geöffnete Bildschirm wie jeder andere ersetzt.

Der Neustart aus dem Wartungsmenü und das Ausschalten des Lesers (bei Geräten mit Ein/Aus-Taste) fragen auf einem eigenen Vollbild nach, mit **Abbrechen** und der Aktion nebeneinander.

![Neustart-Rückfrage mit Abbrechen und Neustart nebeneinander](../../_media/attractap/reboot-confirm.png)

## Guthaben, Preise und Kosten

Rechnet Ihre Organisation die Nutzung von Maschinen ab, zeigt der Leser nach der Anmeldung Ihr Guthaben, die Preise und die Kosten Ihrer laufenden Sitzung. Alle Beträge kommen vom Server und sind dieselben wie in der Web-App. Abgemeldet zeigt der Leser nichts davon.

Das können Leser mit Touch-Display. Attractap Lite, BLE Bridge und Plugin-Leser zeigen nichts davon. Dafür brauchen Leser und Server eine Version mit dieser Funktion (Leser-Firmware ab 2.27.0) und Attraccess eine Lizenz mit Abrechnung. Sonst fehlen die Schaltfläche **€** und die Preise. Bei einer anderen Währung steht ihr Kürzel auf der Schaltfläche, zum Beispiel **CHF**.

### Mein Guthaben

Tippen Sie oben in der **Ressourcenliste** auf **€**. Auf der Seite einer einzelnen Ressource gibt es die Schaltfläche nicht. **Mein Guthaben** zeigt Ihr aktuelles Guthaben; ein Minus ist rot. Kosten laufender Sitzungen sind noch nicht abgezogen. Der Pfeil bringt Sie zurück.

![Die Seite Mein Guthaben mit dem aktuellen Guthaben und der Schaltfläche Guthaben aufladen](../../_media/attractap/balance.png)

### Preise vor dem Start

In der Liste steht der Preis unter **Start**, **Übernehmen** und **Aufsicht**, zum Beispiel `1,00 EUR + 0,25 EUR/Min.` Passt nicht alles hinein, endet er mit **+ weitere** oder die Liste verweist mit **Preis: siehe Details** auf die Details. Kostet eine Maschine nur nach Verbrauch, steht dort **Preis nach Zähler**. Maschinen ohne Preis kosten nichts.

Tippen Sie in den Details auf die Karte mit dem Preis, um alle Preise zu sehen: pro Nutzung, pro Minute, pro Betriebsminute, pro Zählereinheit und Zusatzposten. Angefangene Minuten zählen voll. Zahlen Sie wegen eines Zahlungsfaktors (in der Verwaltung: Abrechnungsfaktor) einen anderen Anteil, steht er hinter dem Preis (`· 50 %`) und auf der Seite; die Preise selbst sind die vollen Preise. Können Sie die Maschine starten, während die Karte etwas anderes zeigt, zum Beispiel eine Wartung, gibt es stattdessen die Kachel **Preis**.

![Die Seite Preise mit den einzelnen Preisen einer Maschine](../../_media/attractap/prices.png)

### Kosten der laufenden Sitzung

In den Details Ihrer eigenen Sitzung zeigt die Karte rechts den geschätzten Betrag, zum Beispiel `ca. 7,09 EUR`. Er wird alle 10 Sekunden aktualisiert. Tippen Sie auf die Karte, um zu sehen, wie er sich zusammensetzt. Ist die Maschine während Ihrer Sitzung in Wartung oder gestört, steht der Betrag auf der Kachel **Kosten bisher**. Abgerechnet wird erst beim Beenden.

![Die Seite Kosten bisher mit den einzelnen Posten und dem geschätzten Betrag](../../_media/attractap/running-cost.png)

| Anzeige                   | Bedeutung                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Warte auf Messwert**    | Ein Zähler, nach dem abgerechnet wird, hat noch keinen Wert geliefert.                                                   |
| **Erst nach der Nutzung** | Alle Kosten stehen erst am Ende fest, zum Beispiel die Betriebszeit.                                                     |
| **Nicht verfügbar**       | Der Betrag lässt sich nicht berechnen, oder der Leser hat seit 25 Sekunden keinen erhalten. Alte Beträge zeigt er nicht. |

Posten, die erst am Ende feststehen, nennt die Seite unter **Noch nicht enthalten**. An einer gemeinsam genutzten Maschine zählt nur Ihr Anteil am Verbrauch. Wurde die Sitzung auf Projekte aufgeteilt, zeigt der Leser die Kosten seit der letzten Aufteilung; die Abschnitte davor sind schon abgerechnet.

### Guthaben aufladen

1. Tippen Sie auf **€** und dann auf **Guthaben aufladen**. Fehlt die Schaltfläche, gibt es kein Zahlungsterminal; wenden Sie sich an die Verwaltung.
2. Tippen Sie auf **10**, **20**, **50** oder **100**. Der Betrag geht sofort an das Zahlungsterminal. Für andere ganze Beträge tippen Sie auf **Anderer Betrag**.
3. Bezahlen Sie am genannten Terminal. Der Leser wartet bis zu zwei Minuten und meldet Sie in dieser Zeit nicht ab.

![Die Beträge zum Aufladen](../../_media/attractap/top-up.png)

Danach sehen Sie das Ergebnis:

- **Aufgeladen**: Der Betrag ist auf Ihrem Konto, mit Ihrem neuen Guthaben.
- **Nicht bezahlt**: Die Zahlung wurde abgebrochen oder abgelehnt. Mit **Nochmal** kommen Sie zurück zu den Beträgen.
- **Zahlung noch offen**: Nach zwei Minuten gibt es noch kein Ergebnis. Sobald die Zahlung bestätigt ist, erscheint sie in Ihrem Guthaben. Tippen Sie nicht auf **OK**, meldet der Leser Sie nach 8 Sekunden ab.

**Zurück** und **Abmelden** brechen die Zahlung nicht ab; das geht nur am Terminal. Eine bestätigte Zahlung wird Ihnen auch dann gutgeschrieben, wenn Sie den Leser schon verlassen haben. Kann der Server eine Aufladung nicht starten, steht der Grund auf der angetippten Schaltfläche.

## Live-Statistiken ansehen

Tippen Sie nach der Anmeldung auf den Namen der Maschine, die Sie gerade nutzen. Die Karte zeigt, wie lange Ihre Sitzung schon dauert, was sie bisher kostet, wann sie automatisch stoppt, den ersten Zähler und ob die Maschine **läuft** oder im **Leerlauf** ist. Gibt es eine Buchung zu nennen, zum Beispiel **Kim ab 14:00**, steht sie statt des Zählers auf der Karte.

Die Kachel **Verbrauch** öffnet eine Seite mit allen Zählern, ihren Preisen und der Betriebszeit. Sie erscheint, wenn die Maschine Zähler oder eine Betriebszeit hat. Die Messwerte werden alle 10 Sekunden aktualisiert.

![Die Seite Verbrauch mit den Zählern einer laufenden Sitzung und der Betriebszeit](../../_media/attractap/consumption.png)

Energiewerte benötigen eine eingerichtete Verbrauchsmessung; die Betriebszeit benötigt die Erfassung des Betriebszustands. **Warte auf Messwert** bedeutet, dass kein aktueller Energiewert vorliegt. **Keine Daten** bedeutet, dass keine Betriebszeitdaten verfügbar sind. Fehlende Messwerte werden nicht als null gezählt. Die Seite schließt sich, sobald Ihre Sitzung endet oder Sie sich abmelden.

## Die Nutzung einer Maschine beenden

1. Falls Sie inzwischen abgemeldet wurden, halten Sie Ihre Karte erneut an den Leser.
2. Tippen Sie neben der von Ihnen genutzten Maschine auf **Stop**. Alternativ können Sie ihre Details öffnen und auf **Sitzung beenden** tippen.
3. Fragt der Leser, ob die Maschine in Ordnung ist, beantworten Sie die Frage (siehe unten).
4. Füllen Sie gegebenenfalls das Formular zum Nutzungsende aus und warten Sie, bis das Display das Ende der Nutzung bestätigt.

![Die Details während der eigenen Sitzung: die Karte mit Dauer, Kosten und automatischem Stopp, die Kacheln und unten Sitzung beenden](../../_media/attractap/usage-details.png)

_**Sitzung beenden** steht immer unten und ist ohne Scrollen erreichbar. Mit dem Zurück-Pfeil gelangen Sie wieder zur Ressourcenliste. Beim Wechsel zwischen Liste und Details bleiben Sie angemeldet._

> [!IMPORTANT]
> **Abmelden** beendet Ihre Anmeldung am Leser. Eine laufende Maschinennutzung wird dadurch **nicht** beendet. Nutzen Sie **Stop** oder **Sitzung beenden**, wenn Sie mit der Maschine fertig sind.

### Ihre Sitzungen an anderen Maschinen

Läuft bei der Anmeldung noch eine Sitzung von Ihnen an einer Maschine, die **nicht** an diesem Leser ist, steht das in einer Zeile unter Ihrem Namen, zum Beispiel **Läuft noch: Tischkreissäge · 1 h 48 min**. Bei mehreren Sitzungen zeigt sie deren Anzahl. Sie wird gelb, wenn eine davon innerhalb von 15 Minuten automatisch stoppt. Die Liste zeigt die Zeile immer, die Details ab Firmware 2.28.0 nur, solange sie gelb ist. Sie verschwindet, wenn woanders nichts mehr von Ihnen läuft.

Tippen Sie auf die Zeile, um Ihre Sitzungen zu sehen und eine davon zu beenden:

![Seite mit den laufenden Sitzungen der angemeldeten Person an anderen Maschinen, jeweils mit der Schaltfläche Stop](../../_media/attractap/sessions-elsewhere.png)

1. Tippen Sie neben der Maschine auf **Stop**.
2. Bestätigen Sie mit **Beenden**. Der Leser fragt immer nach, weil Sie die Maschine nicht sehen: Sie kann sofort stromlos werden, auch mitten in der Arbeit.
3. Beantworten Sie die Maschinenprüfung und füllen Sie das Formular zum Nutzungsende aus, falls die Maschine beides hat. Danach sehen Sie dieselbe Zusammenfassung wie bei einer Maschine am Leser und kommen zur Seite zurück.

Schlägt das Beenden fehl, zeigt die Schaltfläche einige Sekunden lang den Grund. Tippen Sie darauf, um es erneut zu versuchen. Die Seite zeigt bis zu 10 Sitzungen. Sie sehen und beenden dort nur **Ihre eigenen** Sitzungen. Verlängern können Sie sie am Leser der jeweiligen Maschine oder in der Web-App.

Dafür brauchen Sie einen Touch-Leser mit Firmware 2.24.0 oder neuer und einen Server, der zusammen mit dieser Firmware oder später erschienen ist.

### „Ist die Maschine in Ordnung?“

Mit dem Lizenzmodul maintenance fragt der Leser **Ist die Maschine in Ordnung?**, bevor er Ihre eigene Sitzung beendet, außer Ihre Administration hat die [Frage für die Ressource abgeschaltet](resources/maintenance.md#ist-die-maschine-in-ordnung-beim-sitzungsende) oder Sie dürfen ihre Wartung selbst verwalten.

- **Maschine ist in Ordnung** beendet die Sitzung.
- **Wartung nötig** öffnet ein Textfeld mit der Bildschirmtastatur. Beschreiben Sie das Problem (3 bis 500 Zeichen) und tippen Sie auf **Weiter**. Die Sitzung endet, und das Wartungsteam wird benachrichtigt.
- **Abbrechen** lässt die Sitzung weiterlaufen.

Die Sitzung endet erst, wenn Sie antworten. Gehen Sie einfach weg, meldet der Leser Sie nach [30 Sekunden ohne Bedienung](#zum-schluss-abmelden) ab, und die Sitzung läuft weiter.

Die Formulare zum Nutzungsende folgen auf die Antwort; danach fragt der Leser nicht erneut. Die Zusammenfassung oder die Bestätigung zeigt **Wartungsteam benachrichtigt**, oder **Meldung nicht gesendet. Bitte erneut melden.**, wenn die Sitzung beendet wurde, die Anfrage aber nicht erstellt werden konnte. Wird die Sitzung an anderer Stelle beendet, während Sie den Grund eingeben, zeigt der Leser **Meldung nicht gesendet** und bittet Sie, das Problem erneut zu melden. Beim Beenden einer fremden Sitzung wird nie gefragt.

### Zusammenfassung zum Nutzungsende

Nach dem erfolgreichen Beenden Ihrer eigenen Maschinennutzung zeigt der Leser **Danke, {name}!** mit Ihrem Anzeigenamen (Ihr Name oder, ohne Namen, Ihr Benutzername). **Dauer** ist die vergangene Sitzungszeit in Stunden, Minuten und Sekunden, nicht die Betriebszeit oder die abgerechneten Minuten. Die Stunden können 24 überschreiten. **Abgerechnet** zeigt den formatierten Endbetrag bei einer Gebühr ungleich null. Ohne Gebühr steht nur die Dauer mittig. Wurde während der Sitzung [das Projekt gewechselt](#das-projekt-einer-laufenden-sitzung-wechseln), gelten beide für die ganze Sitzung: **Dauer** zählt ab ihrem ursprünglichen Start, und **Abgerechnet** addiert die Kosten aller Abschnitte, auch wenn der letzte Abschnitt nichts gekostet hat.

![Vollbild-Zusammenfassung mit Dauer und Endbetrag](../../_media/attractap/session-summary-billed.png)

![Zusammenfassung ohne Gebühr mit mittiger Dauer](../../_media/attractap/session-summary-unbilled.png)

Die Zusammenfassung bleibt etwa **3,5 Sekunden** sichtbar (etwa **6 Sekunden**, wenn sie auch das Ergebnis einer Wartungsanfrage nennt) und meldet Sie danach ab. Tippen Sie auf eine beliebige Stelle oder legen Sie erneut eine Karte auf, um sie früher zu schließen. Ein bereits gehaltener Finger oder eine bereits aufliegende Karte schließt sie nicht. Die Karte zum Schließen wird nicht zur Anmeldung verwendet; nehmen Sie sie weg und legen Sie sie zur Anmeldung erneut auf. Andere laufende Maschinennutzungen bleiben aktiv.

Das Beenden aus der Liste, aus den Details oder nach dem Absenden eines Pflichtformulars zeigt dieselbe Zusammenfassung. Bei einem fehlgeschlagenen Stop erscheint sie nicht. Wenn Sie als Ressourcenverwalter, Einweiser oder Wartender die Sitzung einer anderen Person beenden, fragt der Leser vorher nach, und Sie bleiben angemeldet. Mit einem älteren Server ohne Zusammenfassungsdaten bleibt die bisherige Bestätigung erhalten.

Die Gerätebeschriftungen bleiben vorerst deutsch, einschließlich **Bis bald!**. Vorgesehene englische Entsprechungen: **Thanks, {name}!**, **Duration**, **Charged**, **See you soon!**.

## Ein Problem melden

Sie können jederzeit ein Problem melden, egal ob eine Sitzung läuft, und auch während die Ressource gewartet wird:

1. Melden Sie sich mit Ihrer Karte an und tippen Sie auf den Namen der Ressource, um ihre Details zu öffnen.
2. Tippen Sie auf die Kachel **Problem melden**. Sie ist die letzte Kachel; schieben Sie die Kacheln nach oben, wenn Sie sie nicht sehen.
3. Beschreiben Sie das Problem (3 bis 500 Zeichen) und tippen Sie auf **Senden**.

Der Leser bestätigt mit **Wartungsteam benachrichtigt** oder zeigt **Meldung nicht gesendet** auf der Schaltfläche, damit Sie es erneut versuchen können. Dürfen Sie dort nichts mehr melden, etwa weil die Ressource jetzt für Sie ausgeblendet ist, sagt der Leser das auf einem eigenen Bildschirm. Ihr Text bleibt für Sie erhalten: Er wird beim nächsten Öffnen der Problemmeldung oder des Grunds nach **Wartung nötig** an derselben Ressource wieder angeboten, bis er gesendet ist, Sie auf diesem Textbildschirm **Abbrechen** tippen oder Sie Ihre eigene Sitzung dort ohne Wartungsanfrage beenden. Die Taste zum Ausblenden der Tastatur blendet nur die Tastatur aus; tippen Sie auf das Textfeld, um sie wieder einzublenden. Die Schaltfläche erscheint nur mit dem Lizenzmodul maintenance, nur bei Ressourcen, die Sie sehen dürfen, und nur, wenn Sie die Wartung der Ressource nicht selbst verwalten dürfen. Attractap-Lite-Reader haben keinen Bildschirm und bieten weder die Schaltfläche noch die Frage.

## Wartung am Leser

Touch-Leser mit Firmware 2.20.0 oder neuer zeigen, warum eine Maschine gewartet wird und bis wann. Wer die Wartung der Maschine verwalten darf, erledigt auch die alltäglichen Schritte dort, ohne Computer. Ältere Firmware oder ein Server, der das noch nicht unterstützt, zeigt weiterhin nur den kurzen Hinweis **In Wartung**.

### Sehen, warum eine Maschine gewartet wird

In den Details steht die Wartung in der Statuszeile, zum Beispiel **In Wartung · bis Do 18:00**, und der Grund auf einer gelben Karte. Tippen Sie auf die Karte, um alles zu lesen: den ganzen Grund, **Seit**, **Voraussichtlich bis** und das Wartungsteam. Die Listen zeigen es in einer Zeile, zum Beispiel **In Wartung bis 16:00**, und der Sperrbildschirm der Maschine zeigt den Grund ebenfalls. Zum Lesen muss sich also niemand anmelden.

![Maschinendetails mit der gelben Karte, die den Grund der Wartung nennt, und dem voraussichtlichen Ende in der Statuszeile](../../_media/attractap/maintenance-card.png)

- Ist das voraussichtliche Ende vorbei, steht **überfällig** in der Statuszeile. Eine Wartung endet nie von selbst; jemand muss sie beenden.
- Ohne Grund steht auf der Karte **Kein Grund angegeben**, ohne Ende in der Statuszeile **noch offen**.
- Bei mehreren Wartungen zugleich gilt das späteste voraussichtliche Ende oder **noch offen**, wenn eine davon kein Ende hat. Die Seite hinter der Karte zeigt jede Wartung einzeln.
- Eine Störung, die ein Gerät meldet, steht als **Außer Betrieb** in der Statuszeile, und eine rote Karte nennt ihren Grund. Gibt es auch eine Wartung, nennt die gelbe Karte die Störung in der zweiten Zeile.
- Dürfen Sie die Maschine trotzdem benutzen, heißt die Schaltfläche unten **Trotz Wartung verwenden** oder **Trotz Störung verwenden**.

> [!IMPORTANT]
> Den Grund kann jeder am Leser lesen, auch ohne Anmeldung. Schreiben Sie keine Namen oder vertraulichen Angaben hinein.

### Eine Maschine verwalten

Mit dem Lizenzmodul für Wartung steht in den Details einer Maschine, deren Wartung [Sie verwalten dürfen](resources/maintenance.md#berechtigungen), neben dem Namen ein Zahnrad. Es öffnet die Seite **Verwalten**. Die Zahl am Zahnrad zählt die offenen Problemmeldungen. Bis Firmware 2.27.0 ist es eine Schaltfläche **Verwalten**. Das funktioniert mit jeder Karte, mit der Sie sich anmelden können.

![Der Bildschirm Verwalten mit den Kacheln Wartung starten und Gemeldete Probleme](../../_media/attractap/manage.png)

**Eine Wartung starten**

1. Tippen Sie auf das Zahnrad, dann auf **Wartung starten**.
2. Wählen Sie einen Grund oder tippen Sie auf das Textfeld, um einen eigenen zu schreiben (bis zu 500 Zeichen). Wählen Sie, wann Sie voraussichtlich fertig sind. Beides ist freiwillig.
3. Tippen Sie auf **Jetzt starten**.

Die Maschine ist sofort für andere gesperrt. Eine laufende Sitzung wird nicht beendet; nutzt gerade jemand die Maschine, steht das im Formular.

![Das Formular zum Starten einer Wartung mit Schnellauswahl für Grund und Dauer](../../_media/attractap/maintenance-start.png)

**Eine Wartung beenden**

Tippen Sie auf das Zahnrad, dann auf **Wartung beenden**, und bestätigen Sie. Laufen mehrere Wartungen, wählen Sie zuerst eine aus. Die Frage weist darauf hin, wenn noch Problemmeldungen offen sind oder eine Störung die Maschine weiter sperrt.

**Gemeldete Probleme bearbeiten**

Tippen Sie auf das Zahnrad, dann auf **Gemeldete Probleme**. Die neueste Meldung steht oben; eine einzelne öffnet sich direkt. In einer Meldung können Sie:

- auf **Wartung starten** tippen, um daraus eine Wartung zu machen. Der Text wird zum Grund, und Sie können ihn ändern.
- auf **Ablehnen** tippen, um sie zu entfernen. Das lässt sich nicht rückgängig machen.

Solange eine Wartung läuft, können Sie eine Meldung nur ablehnen. Auch die Ressourcenliste zeigt Ihnen die Zahl der offenen Meldungen, zum Beispiel **3 gemeldete Probleme**.

![Eine Problemmeldung mit den Schaltflächen Ablehnen und Wartung starten](../../_media/attractap/maintenance-report.png)

### Eine Maschine als gesund markieren

Tippen Sie in den Details auf die Karte mit der Störung. Die Seite dahinter zeigt jede Störung; dürfen Sie die Wartung verwalten, hat jede die Schaltfläche **Als gesund markieren**. Prüfen Sie erst die Maschine und bestätigen Sie dann mit **Ist in Ordnung**. Meldet das Gerät die Störung erneut, wird die Maschine wieder gesperrt. Das Lizenzmodul für Wartung ist dafür nicht nötig. Bis Firmware 2.27.0 steht die Schaltfläche direkt auf der roten Karte in den Details.

![Die Seite Störungen mit einer gemeldeten Störung und der Schaltfläche Als gesund markieren](../../_media/attractap/fault-card.png)

War jemand anderes schneller, etwa beim Beenden derselben Wartung, sagt der Leser das und zeigt den aktuellen Stand.

## Eine Einweisung anfragen

Sind Sie für eine Ressource nicht eingewiesen, nennt eine gelbe Karte in ihren Details die Einweiser, und unten steht **Einweisung anfragen**. Können Sie die Maschine unter Aufsicht starten, steht unten **Ressource verwenden** und die Anfrage ist eine Kachel. Dafür braucht es einen Touch-Leser mit Firmware 2.22.0 oder neuer.

> **Keine Schaltfläche?** Gilt bei der [Sichtbarkeit der Maschinenliste](settings/overview.md#sichtbarkeit-der-maschinenliste) **Nur in eine Maschine eingewiesene Personen** (bei neuen Installationen voreingestellt), bietet der Leser Nicht-Eingewiesenen weder **Einweisung anfragen** noch die **Anleitung** an, wie im Web. Mit **Alle mit „Ressourcen lesen“** erscheinen beide.

1. Melden Sie sich mit Ihrer Karte an und tippen Sie auf den Namen der Ressource, um ihre Details zu öffnen.
2. Tippen Sie auf **Einweisung anfragen**. Eine Nachricht ist schon vorbereitet; tippen Sie darauf, um sie zu ändern (höchstens 500 Zeichen).
3. Tippen Sie auf **Anfrage senden**.

![Details einer Maschine mit den Einweisern und der Schaltfläche Einweisung anfragen](../../_media/attractap/introduction-request.png)

Ihre Nachricht geht an alle Einweiser der Ressource, in dieselbe Unterhaltung wie beim [Anfragen in der Web-App](resources/introductions.md#um-eine-einweisung-bitten). Die Einweiser werden benachrichtigt; ihre Antworten finden Sie in Attraccess unter **Nachrichten**. Die Karte zeigt danach, wann Sie zuletzt gefragt haben, und die Schaltfläche heißt **Erneut anfragen**.

Wurde die Anfrage nicht gesendet, sagt der Leser das und behält Ihren Text für **Nochmal**. Nach mehreren Anfragen in kurzer Zeit warten Sie bitte etwa eine Minute. Hat die Ressource keinen Einweiser, steht das in den Details; wenden Sie sich dann an das Team.

## Die Anleitung lesen

Hat eine Ressource eine [Dokumentation](resources/documentation.md), zeigen ihre Details die Kachel **Anleitung**, auch ohne Einweisung, während einer Wartung und während einer laufenden Sitzung.

- Die Anleitung ist an ihren Überschriften in Kapitel geteilt. Wählen Sie eines unter **Inhalt** oder lesen Sie am Ende eines Kapitels mit **Weiter** weiter.
- Bilder erscheinen im Text, sobald sie geladen sind. Tippen Sie auf ein Bild oder auf die Beschreibung eines Bildes, das der Leser nicht zeigen kann, um die Anleitung auf dem Handy zu öffnen.
- **Aufs Handy** zeigt einen QR-Code für die Seite in Attraccess. Tippen Sie im Text auf einen Link, erscheint ein QR-Code für diesen Link. Ist bei der Ressource statt eines Textes ein Link hinterlegt, sehen Sie immer dessen QR-Code (bei Adressen über 200 Zeichen den der Seite in Attraccess).
- Ein sehr langer Text endet mit **Auf dem Handy weiterlesen**.

![Ein Kapitel der Anleitung mit Sicherheitshinweis und den Schaltflächen Inhalt und Weiter](../../_media/attractap/documentation-chapter.png)

Beim Lesen bleiben Sie nach der letzten Berührung **2 Minuten** angemeldet. 15 Sekunden vor der Abmeldung warnt der Leser.

## Am Leser einweisen

[Einweiser](resources/introductions.md#rollen) einer Ressource oder einer ihrer Gruppen sowie Benutzer mit **Ressourcen-Zugriff verwalten** finden in den Details einer Ressource hinter dem Zahnrad zwei Kacheln. Angeboten werden nur Ressourcen und Gruppen, für die Sie einweisen dürfen. Dafür braucht es Firmware 2.22.0 oder neuer.

### Eine Person per Karte einweisen

1. Tippen Sie auf das Zahnrad und dann auf **Einweisung geben**.
2. Lassen Sie die Person ihre Karte auflegen. Sie selbst bleiben angemeldet.
3. Prüfen Sie den Namen auf dem Bildschirm und wählen Sie, wofür die Einweisung gilt: nur diese Ressource oder eine ihrer Gruppen (der Leser bietet höchstens 8 an).
4. Tippen Sie auf **Einweisung geben**.

![Der Name der Person und die Wahl zwischen der Maschine und ihrer Gruppe](../../_media/attractap/introduction-give.png)

Der Leser bestätigt mit **Eingewiesen**. Mit **Nächste Person** machen Sie weiter. Bis zur Bestätigung wird nichts gespeichert; **Andere Karte** beginnt von vorn. Ohne Karte schließt sich der Bildschirm nach 60 Sekunden.

Eine unbekannte oder gesperrte Karte und Ihre eigene Karte lehnt der Leser ab. Eine [UID-only-Karte](attractap/rfid-cards.md#uid-only-karten-unsicher) funktioniert nur, solange ein Administrator solche Karten erlaubt. Ist die Person schon eingewiesen, sagt der Leser das und ändert nichts.

### Mehrere Personen nacheinander einweisen

Bei einer Sammeleinweisung erhält 15 Minuten lang jede Person die Einweisung, die ihre Karte auflegt oder mit dem Handy teilnimmt.

1. Tippen Sie auf das Zahnrad und dann auf **Sammeleinweisung**.
2. Wählen Sie die Ressource oder eine ihrer Gruppen und tippen Sie auf **Starten**. **Sie werden dabei abgemeldet**, damit niemand den Leser in Ihrem Namen benutzt.
3. Alle legen nacheinander ihre Karte auf. Der Leser nennt jede Person, die er eingewiesen hat. Mit dem Handy scannt man den QR-Code, meldet sich in Attraccess an und gibt die sechsstellige Zahl neben dem Code ein; sie wechselt alle 15 Sekunden.
4. Tippen Sie auf **Beenden**. Damit endet die Sammeleinweisung überall, auch für den QR-Code. Der Leser zeigt, wer dabei war; die Liste schließt sich nach 30 Sekunden.

![Die laufende Sammeleinweisung mit QR-Code, sechsstelliger Zahl und dem Hinweis für die nächste Karte](../../_media/attractap/mass-introduction.png)

> [!WARNING]
> Wer während der Sammeleinweisung eine Karte auflegt, wird ohne weitere Nachfrage eingewiesen, und wer den Code scannt und die Zahl vom Bildschirm eingibt, ebenso. Bleiben Sie am Leser und beenden Sie sie, sobald alle fertig sind.

Eine gleichzeitig laufende Maschinensitzung läuft weiter und lässt sich danach wie gewohnt beenden. Die Sammeleinweisung endet auch nach 15 Minuten, wenn Sie keine Einweisungen mehr geben dürfen und wenn der Leser die Verbindung zum Server verliert. Starten Sie selbst für dieselbe Ressource oder Gruppe eine neue, ersetzt sie Ihre laufende; die eines anderen Einweisers läuft weiter.

Zeigt der Bildschirm keinen QR-Code, kennt Attraccess seine eigene Webadresse nicht; ein Administrator trägt sie als **Anwendungs-URL** in den [Einstellungen](settings/overview.md) ein. Karten funktionieren auch ohne sie.

## Sitzungsdauer und Verlängern

Bei einer Maschine, die [eine Dauerschätzung verlangt](resources/creating-resources.md#maximale-sitzungsdauer-und-dauerschätzung), öffnen Touch-Leser mit Firmware, die das unterstützt (Fähigkeit **sessionDuration**), nach der Projektauswahl und vor der Startanfrage, also vor allen Formularen, eine Vollbild-Eingabe. Stellen Sie Stunden und Minuten mit den Schaltflächen ein oder nutzen Sie eine Schnellauswahl. Der Bildschirm zeigt die maximale Sitzungsdauer an, falls die Maschine eine hat, und lässt keine längere Zeit zu. Er weist außerdem darauf hin, dass die Maschine spätestens nach dieser Zeit automatisch stoppt. **Abbrechen** bricht den Start ab. Das gilt auch für die Übernahme und für einen beaufsichtigten Start.

Während Sie die Maschine nutzen, zeigt die Karte in den Details die verbleibende Zeit und die Uhrzeit des automatischen Stopps. Die Kachel **Verlängern** öffnet einen Bildschirm mit **+1 h**, **+2 h**, **+4 h**, **+6 h**, **+12 h**, **+24 h** und **Auf Maximum verlängern**. In den letzten 15 Minuten werden Karte und Kachel gelb. Schaltflächen, die über die maximale Sitzungsdauer hinausgehen würden, sind deaktiviert. Es gelten dieselben Kartenregeln wie beim Beenden: der Sitzungsbesitzer oder ein Manager, der die Sitzung beenden darf (wo der Leser anbietet, die Sitzung einer anderen Person zu beenden, bietet er auch das Verlängern an). Bei einer Maschine, die mehrere Personen gleichzeitig nutzen, verlängern Sie in den Details Ihre eigene Sitzung; andere Sitzungen verlängern Sie auf der Seite [Andere Sitzungen](#sitzungen-anderer-personen-verwalten). Verlängerungen aus der Web-App erscheinen live am Leser.

Leser, die nicht fragen können, lehnen einen Start nie wegen einer fehlenden Schätzung ab: Attractap Lite Ethernet, die GL-S10-Bridge, Plugin-Leser und Touch-Leser mit älterer Firmware. Ihre Sitzung startet normal und endet bei der maximalen Sitzungsdauer. Ohne Maximum endet sie bei der Standardschätzung der Maschine (60 Minuten, wenn der Admin keine gesetzt hat). Verlängern Sie sie in der Web-App.

> [!WARNING]
> Zum Endzeitpunkt stoppt der Server die Maschine selbst, auch ohne Leser und auch mitten in einem Auftrag wie einem 3D-Druck. Flows laufen, der Strom kann also abgeschaltet werden. 15 und 5 Minuten vorher erhalten Sie eine Warnung: in der App, als Push oder per E-Mail und an einem Touch-Leser mit Firmware 2.24.0 oder neuer (siehe unten).

### Warnungen vor dem automatischen Stopp

Der Touch-Leser an der Maschine warnt alle in der Nähe:

- **15 Minuten vorher** piept er zweimal lang, und die Zeile der Maschine wird gelb, zum Beispiel **Stoppt in 15 min · Alex**. Sie bleibt gelb, bis die Sitzung stoppt oder verlängert wird. Eine Maschine, die in Wartung oder außer Betrieb ist, behält diese Anzeige in ihrer Zeile.
- **5 Minuten vorher** piept er dreimal lang. Ist niemand angemeldet, zeigt eine Warnung auf dem ganzen Bildschirm den Countdown. **Ausblenden** schließt sie. Sie schließt sich auch nach einer Minute oder wenn die Sitzung woanders verlängert oder beendet wird. Ist jemand angemeldet, wird dessen Bildschirm nicht verdeckt.

![Warnung auf dem ganzen Bildschirm mit Maschine, Countdown, Uhrzeit des Stopps, Person und der Aufforderung, zum Verlängern eine Karte aufzulegen](../../_media/attractap/stop-warning.png)

Halten Sie Ihre Karte an den Leser, solange die Warnung zu sehen ist. Bei Ihrer eigenen Sitzung öffnet sich sofort der Bildschirm zum Verlängern. Betrifft die Warnung nur eine Maschine und dürfen Sie die Sitzung dort verwalten, öffnen sich die Details der Maschine. Auch der Sperrbildschirm der Maschine zeigt in den letzten 15 Minuten den Countdown.

Ist die maximale Sitzungsdauer erreicht, weist die Warnung darauf hin, dass Verlängern nicht möglich ist. Ist der Piepser des Lesers ausgeschaltet, piept er nicht. Eine Warnung, deren Zeitpunkt beim Start der Sitzung oder nach einem Neustart oder einer neuen Verbindung des Lesers schon vorbei war, piept nicht. Nach einer Verlängerung warnt der Leser erneut.

## Gemeinsam genutzte Maschinen

Manche Maschinen erlauben es, dass mehrere Personen gleichzeitig arbeiten (siehe [Ressourcen nutzen](end-user/using-resources.md#gemeinsam-genutzte-maschine-verwenden)). Am Touchleser gilt:

- Die Liste zeigt, wer die Maschine nutzt, zum Beispiel **Alex, Sam · 2/3**: zuerst Ihre eigene Sitzung (als **Sie**, zum Beispiel **Sie, Sam · 2/3**), dann die anderen, dann die Zahl der belegten Plätze. Namen, die nicht mehr passen, werden als **+N** zusammengefasst (**Alex, Sam +2 · 4/6**); ein einzelner Name, der zu lang für die Zeile ist, wird mit **...** gekürzt. Ist kein Platz mehr frei, steht **Voll** statt der Zahl (**Alex, Sam, Robin · Voll**). Mit einem älteren Server, der keine Namen sendet, zeigt die Liste **In Verwendung k/N**. Die Details zeigen **Verfügbar · In Verwendung k/N**, solange andere die Maschine nutzen und ein Platz frei ist. Die Aktion **Start** bleibt in der Liste (in den Details **Ressource verwenden**) verfügbar, solange ein Platz frei ist und Sie keine eigene Sitzung haben. Sind alle Plätze belegt, zeigt die Schaltfläche in der Liste **Voll**, und die Details zeigen **Voll · N/N** ohne Startschaltfläche.
- Haben Sie eine Sitzung an der Maschine, nennt die Liste Sie (**Sie**) und bietet **Stop** an; die Details zeigen **Von Ihnen belegt** und **Sitzung beenden**. Karte und **Verbrauch** gelten für Ihre eigene Sitzung.
- Ressourcenverwalter, Einweiser, Wartende und Aufsichten verlängern und beenden die Sitzungen anderer Personen auf einer eigenen Seite (siehe [unten](#sitzungen-anderer-personen-verwalten)).
- Der Sperrbildschirm zeigt, wer die Maschine nutzt, und die Zahl der belegten Plätze (**Alex, Sam · 2/3**), bei voller Maschine **Voll** statt der Zahl.
- Ist die Maschine in Wartung oder meldet sie ein Problem, zeigen die Liste und der Sperrbildschirm **In Wartung** (mit dem voraussichtlichen Ende) oder **Außer Betrieb** statt der Namen und der Zahl, auch während Sitzungen laufen. Wartung hat Vorrang. Ihr eigenes **Stop** bleibt verfügbar. Leser mit einer Firmware vor 2.18.0 zeigen weiterhin die Namen.

An Maschinen mit einem Limit von 1 arbeitet der Leser wie in den Abschnitten oben beschrieben, einschließlich Übernahme und Beenden der Sitzung einer anderen Person. Wurde das Limit auf 1 gesenkt, während mehrere Sitzungen laufen, behandelt der Leser sie wie eine gemeinsam genutzte Maschine, damit jede Sitzung beendet werden kann.

### Sitzungen anderer Personen verwalten

Öffnen Sie an einer gemeinsam genutzten Maschine die Details, tippen Sie auf das Zahnrad und dann auf **Andere Sitzungen**. Ab Firmware 2.24.0 ersetzt diese Seite die Liste **Andere Sitzung beenden:**, die vorher in den Details stand.

![Seite mit den Sitzungen anderer Personen an einer gemeinsam genutzten Maschine, dem jeweiligen Stopp und den Schaltflächen Verlängern und Beenden](../../_media/attractap/other-sessions.png)

Die Seite zeigt jede Sitzung, die Sie verwalten dürfen; die nächste, die stoppt, steht oben. Ihre eigene Sitzung steht nicht dabei.

- **Verlängern** öffnet den Bildschirm zum Verlängern für die Sitzung dieser Person, mit denselben Schritten und Grenzen wie bei Ihrer eigenen. Die Schaltfläche ist ausgegraut, wenn die maximale Sitzungsdauer erreicht ist, und fehlt, wenn die Sitzung keinen automatischen Stopp hat.
- **Beenden** fragt immer nach.

Ressourcenverwalter, Einweiser und Wartende sehen alle anderen Sitzungen. Wenn Sie Aufsicht führen, sehen Sie die Sitzungen, die Sie beaufsichtigen. Alle anderen haben diesen Eintrag nicht. Der Leser listet höchstens 16 Sitzungen auf; weitere verwalten Sie auf der [Detailseite](resources/resource-details.md) in der Weboberfläche.

An einer Maschine für eine Person verwalten Sie die Sitzung direkt in den Details: Unten steht **Sitzung von … beenden** mit dem Namen der Person, daneben **Übernehmen**, wenn die Übernahme erlaubt ist. Die Kachel **Verlängern** gilt für diese Sitzung. Auch dort fragt der Leser vor dem Beenden nach.

### Attractap-Lite-Leser

An Attractap-Lite-Lesern (ohne Display) startet ein kurzes Auflegen Ihrer Karte Ihre Sitzung. Um Ihre eigene Sitzung zu beenden, halten Sie die Karte an den Leser, bis dieser das lange Auflegen signalisiert (nach etwa 1,5 Sekunden mit einem Signalton und einem LED-Blitz), und nehmen Sie sie dann weg. An einer gemeinsam genutzten Maschine beendet ein langes Auflegen nie die Sitzung einer anderen Person. An einer Maschine mit einem Limit von 1 beendet ein langes Auflegen auch die laufende Sitzung einer anderen Person, wenn Sie Ressourcenverwalter, Einweiser, Wartender oder die Aufsicht dieser Sitzung sind und dort selbst keine Sitzung haben. Ist die Maschine voll oder haben Sie bereits eine Sitzung, gibt der Leser den Fehlerton aus.

## Eine Maschine reservieren

Mit dem Plugin [Reservierungen](plugins/reservations/overview.md) können Sie an einem Touchleser ab Firmware 2.23.0 eine Ressource buchen, Ihre Buchung ändern und sie stornieren. Reservierungen müssen für die Ressource eingeschaltet sein.

1. Melden Sie sich mit Ihrer Karte an und tippen Sie auf den Namen der Ressource, um die Details zu öffnen. Tippen Sie auf die Kachel **Reservieren**. Haben Sie dort schon Buchungen, erscheinen zuerst diese; tippen Sie dann auf **Neu reservieren**.
2. Tippen Sie im Kalender auf einen Tag. Die Markierungen zeigen, welche Tage meist frei sind (für die Standarddauer) und an welchen nur noch wenig frei ist.
3. Wählen Sie, wie lange Sie sie brauchen, und eine der vorgeschlagenen Zeiten an diesem Tag. Die Schaltfläche unten nennt die gewählte Zeit, zum Beispiel **10:00 reservieren**, und öffnet den Bestätigungsbildschirm (Schritt 5); gebucht ist damit noch nichts. Der Zurück-Pfeil führt zum Kalender zurück.
4. Für eine andere Zeit tippen Sie auf **Andere Zeit**. Ändern Sie Beginn und Dauer mit **-** und **+**, tippen Sie auf den Balken, um zu einer Uhrzeit zu springen, oder auf das Datum, um einen anderen Tag im Kalender zu wählen. Ein Tipp auf den Balken setzt die Mitte der Buchung dorthin, auf die nächste freie Zeit. Ab Firmware 2.30.0 können Sie den Finger auch am Balken entlang ziehen: Die Buchung folgt ihm, und wenn Sie loslassen, wählt der Reader die nächste freie Zeit. Bei einer laufenden Buchung verschiebt das Ziehen ihr Ende. Wählbar sind nur freie Zeiten. Auch hier öffnet die Schaltfläche unten den Bestätigungsbildschirm.
5. Der Bestätigungsbildschirm fragt **Diese Zeit reservieren?** und zeigt Tag, Zeit und Ressource. Muss zuerst eine verwaltende Person die Buchung genehmigen, sagt er das, und Frage und Schaltfläche lauten auf **anfragen**, zum Beispiel **10:00 anfragen**. Er warnt, wenn die Zeit eine Wartung überschneidet (mit „Ende unbekannt“, wenn es keins gibt). Eine Wartung hindert Sie nie am Buchen. **Zurück** führt zur gewählten Zeit zurück; **10:00 reservieren** bucht sie.
6. Ist gebucht, bestätigt der Leser die Buchung und sagt, bis wann Sie die Maschine starten müssen. Braucht die Ressource eine Genehmigung, sagt er, dass zuerst jemand darüber entscheidet.

![Dauern und vier vorgeschlagene Zeiten, darunter die Schaltfläche, die die gewählte Zeit bucht](../../_media/attractap/reserve-suggestions-de.png)

![Der Tag als Balken mit freien und reservierten Zeiten, darunter Beginn und Dauer](../../_media/attractap/reserve-time-de.png)

> [!NOTE]
> Die ersten beiden Bilder zeigen den früheren Ablauf, bei dem die Vorschläge vor der Tageswahl kamen. Der Kalenderschritt und der Bestätigungsbildschirm sind darauf noch nicht zu sehen.

Haben Sie eigene Buchungen für diese Ressource, steht ihre Zahl auf der Kachel **Reservieren**, zum Beispiel **2 eigene Buchungen**. Tippen Sie darauf, um sie zu sehen. Tippen Sie auf eine Buchung und dann auf **Zeit ändern** oder **Buchung stornieren**. Während eine Buchung läuft, können Sie ihr Ende ändern oder sie beenden und den Rest freigeben. Auch eine neue Zeit geht über den Bestätigungsbildschirm: Er fragt **Diese neue Zeit speichern?** oder, wenn eine verwaltende Person sie genehmigen muss, **Diese neue Zeit anfragen?**; bis dahin behalten Sie die bisherige Zeit. Vor einer Wartung in der neuen Zeit warnt er wie bei einer neuen Buchung. Vor dem Ändern einer Zeit, dem Stornieren und dem Beenden fragt der Leser immer nach. Dürfen Sie hier nichts Neues reservieren, heißt die Kachel **Ihre Buchungen**.

![Die Liste der eigenen Buchungen mit der Schaltfläche Neu reservieren](../../_media/attractap/reserve-own-bookings-de.png)

![Eine Buchung mit ihrer Zeit, dem Hinweis zum Einchecken und den Schaltflächen zum Ändern und Stornieren](../../_media/attractap/reserve-booking-de.png)

Nimmt jemand anderes die Zeit, während Sie noch wählen, wird nichts gebucht: Der Leser sagt es und springt zur nächstgelegenen freien Zeit. Wenn Sie eine Buchung ändern, stornieren oder beenden, erhalten Sie eine Benachrichtigung. Waren Sie das nicht selbst, nutzt möglicherweise jemand Ihre Karte; melden Sie sich dann bei den Verantwortlichen Ihrer Werkstatt.

Wann die nächste Reservierung beginnt, steht auch ohne Tippen in den Details: in der Statuszeile (**frei bis 14:00**) und auf der Karte. Die eigene Liste und diese Angaben brauchen Firmware 2.28.0 und die dazu passende Version von Server und Plugin; sonst stehen die Buchungen einzeln unter **Reservieren**.

Der Leser verwendet Ihre Sprache. Regeln, Genehmigung und Check-in beschreibt [Reservierungen nutzen](plugins/reservations/using-reservations.md). Attractap Lite und Touchleser mit älterer Firmware bieten das nicht an; buchen Sie dort in der Web-App.

## Ein erforderliches Formular ausfüllen

Ihre Organisation kann vor dem Start oder Ende einer Nutzung Angaben abfragen, zum Beispiel zum Zustand der Maschine oder zum verwendeten Material.

1. Tippen Sie auf das Feld, um eine Antwort einzugeben oder auszuwählen. Mit **\*** markierte Felder sind Pflichtfelder.
2. Tippen Sie auf **Weiter**, wenn es weitere Fragen gibt.
3. Tippen Sie bei der letzten Frage auf **Absenden** und warten Sie, bis die Aktion abgeschlossen ist.

![Formular zum Nutzungsende mit dem Pflichtfeld Sichtprüfung und der Schaltfläche Absenden](../../_media/attractap/usage-end-form.png)

Zum Abbrechen tippen Sie auf das **×** oben rechts. Sie kehren zur Liste oder zu den Details zurück, von wo aus Sie die Aktion begonnen haben. Wenn Sie ein erforderliches Formular abbrechen, wird auch die Anfrage zum Starten oder Beenden der Nutzung abgebrochen.

### Fotos mit dem Smartphone hinzufügen

Ein Fotofeld zeigt einen QR-Code, den Hinweis **Mit dem Handy scannen, um Fotos hinzuzufügen** und einen Zähler wie **0 von 3 Fotos**.

1. Scannen Sie den QR-Code mit Ihrem Smartphone. Die Seite öffnet sich ohne Anmeldung.
2. Nehmen Sie Fotos auf oder laden Sie sie vom Smartphone hoch.
3. Der Zähler am Leser aktualisiert sich innerhalb weniger Sekunden. Tippen Sie dann wie gewohnt auf **Weiter** oder **Absenden**.

Ist das Feld erforderlich und noch kein Foto angekommen, erscheint der Grund auf der Schaltfläche. Wer den QR-Code scannt, solange der Link gilt, kann in diesem Feld Fotos hinzufügen oder entfernen. Der Link ist deshalb kurzlebig: Er funktioniert nach 15 Minuten nicht mehr, oder schon früher, wenn Sie das Formular absenden oder abbrechen, sich abmelden oder sich jemand anderes anmeldet. Sobald die maximale Anzahl hochgeladen ist, nimmt er keine weiteren Fotos mehr an (ein entferntes Foto schafft wieder Platz). Ist er abgelaufen, öffnen Sie das Formular am Leser erneut. Ein Leser mit älterer Firmware kann keine Fotofelder anzeigen: Er überspringt optionale, bei einem erforderlichen zeigt er **Formular mit Foto** und bittet Sie, das Formular in der Web-App auszufüllen.

## Eine Aufsicht anfordern

Steht auf der Schaltfläche **Aufsicht**, können Sie darüber eine beaufsichtigte Nutzung anfragen. Bitten Sie einen für diese Ressource berechtigten Einweiser, die Aufsicht zu übernehmen.

Die Aufsicht kann ihre Karte an den Leser halten oder die Anfrage in Attraccess auf dem Smartphone oder Computer bestätigen. Folgen Sie anschließend den weiteren Aufforderungen und warten Sie auf die Bestätigung, dass die Maschinennutzung gestartet wurde.

![Aufsichtsanfrage mit der Aufforderung, die Aufsichtskarte aufzulegen oder per App zu bestätigen](../../_media/attractap/supervision-request.png)

Tippen Sie auf **Abbrechen**, wenn Sie nicht fortfahren möchten. Sie bleiben angemeldet und können eine andere Ressource auswählen.

## Die weiteren Schaltflächen verstehen

Welche Aktion verfügbar ist, hängt von Ihren Berechtigungen und dem aktuellen Zustand der Ressource ab. Über den Ressourcennamen können Sie die Details auch dann öffnen, wenn Sie die Nutzung nicht starten können.

| Anzeige        | Was Sie tun können                                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Einweisung** | Sie benötigen eine Einweisung, bevor Sie diese Ressource nutzen können. Öffnen Sie die Details, um [eine anzufragen](#eine-einweisung-anfragen).                               |
| **Belegt**     | Eine andere Person nutzt die Maschine. Warten Sie, bis diese ihre Nutzung beendet hat.                                                                                         |
| **Übernehmen** | Die Übernahme der laufenden Nutzung ist erlaubt. Tippen Sie auf die Schaltfläche, um die Details zu öffnen, und wählen Sie dort die Übernahme aus.                             |
| **Gesperrt**   | Die Ressource ist wegen einer Wartung oder eines gemeldeten Problems für Sie nicht verfügbar. Wenden Sie sich an einen Wartenden oder Ressourcenverwalter für diese Ressource. |
| **Laden ...**  | Der Leser prüft, welche Aktionen für Sie verfügbar sind. Warten Sie, bis sich die Schaltfläche aktualisiert.                                                                   |

## Zum Schluss abmelden

Tippen Sie oben auf **Abmelden**. Der Leser meldet Sie auch nach **30 Sekunden ohne Bedienung** automatisch ab. Der Countdown und der Balken zeigen die verbleibende Zeit. Eine Berührung des Displays setzt den Countdown zurück. Während der Leser eine Aktion verarbeitet, pausiert er.

Nach der Abmeldung können Sie sich mit Ihrer Karte erneut anmelden. Eine laufende Maschinennutzung bleibt aktiv, auch wenn der Leser Sie automatisch abmeldet.

## Wenn etwas nicht funktioniert

| Was Sie sehen                              | Was Sie tun können                                                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Die Anmeldung mit Ihrer Karte klappt nicht | Versuchen Sie es erneut und lassen Sie die Karte am Leser, bis die Anmeldung abgeschlossen ist. Falls es weiterhin nicht klappt, bitten Sie Ihre Administration zu prüfen, ob die Karte Ihrem Konto zugeordnet ist. |
| Start, Stop oder Türöffnung schlägt fehl   | Lesen Sie die Meldung und prüfen Sie vor einem erneuten Versuch den aktuellen Status der Ressource. Wenden Sie sich bei anhaltenden Problemen an einen Wartenden oder Ressourcenverwalter für diese Ressource.      |
| Der Leser verliert die Verbindung          | Warten Sie, bis die Verbindung wiederhergestellt ist, und melden Sie sich erneut an. Ein Verbindungsabbruch beendet keine laufende Maschinennutzung.                                                                |

### Netzwerk-Hinweis und Verbindungsstatus

Solange die Verbindung zum Server gut ist, zeigt der Leser keinen Netzwerk-Hinweis. Ein Hinweis oben rechts erscheint nur bei einem Problem:

| Hinweis   | Bedeutung                                                                                                                                                                                                      |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **! NET** | Die Verbindung ist eingeschränkt: Nachrichten kommen verspätet an, Pings sind langsam oder gehen verloren, oder das Senden ist fehlgeschlagen. Der Leser funktioniert weiter, reagiert aber eventuell langsam. |
| **x NET** | Der Leser ist offline und erreicht den Server nicht. Er verbindet sich automatisch neu.                                                                                                                        |

Für Details öffnen Sie das Wartungsmenü (den Griff am oberen Rand herunterziehen), tippen auf **Netzwerk** und geben die Geräte-PIN ein. Der Bildschirm **Netzwerkstatus** zeigt den aktuellen Verbindungszustand und aktualisiert sich jede Sekunde. Der Leser bleibt dabei verbunden, sodass Sie Änderungen der Verbindung direkt verfolgen können. Der Pfeil zurück führt zum vorherigen Bildschirm, oder zum Startbildschirm, wenn die Verbindung zwischendurch abgebrochen ist:

| Wert                                   | Bedeutung                                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Verbindungsqualität                    | **Gut**, **Eingeschränkt** oder **Offline**, dieselbe Einschätzung wie beim Hinweis.                 |
| Zeit seit letzter Nachricht            | Wie lange der Leser nichts mehr vom Server empfangen oder sich zuletzt mit ihm verbunden hat.        |
| Letzter Ping / Durchschnittlicher Ping | Antwortzeit des letzten Pings und der Durchschnitt der letzten Minute.                               |
| Ping-Trend                             | Unterschied zwischen dem ältesten und dem neuesten Ping der letzten Minute; positiv heißt langsamer. |
| Neuverbindungen (1 Min.)               | Wie oft die Verbindung in der letzten Minute neu aufgebaut wurde.                                    |
| Sendewarteschlange                     | Nachrichten, die auf das Senden warten.                                                              |
| Warteschlange voll (1 Min.)            | Wie oft eine Nachricht nicht eingereiht werden konnte, weil die Warteschlange voll war.              |
| Sendefehler (1 Min.)                   | Nachrichten, die nicht gesendet werden konnten.                                                      |
| Verbindungs-Timeouts (1 Min.)          | Wie oft der Server zu lange schwieg und der Leser die Verbindung trennte.                            |
| Ping-Timeouts / Ping-Verlust           | Pings ohne Antwort, als Anzahl und als Anteil aller Pings der letzten Minute.                        |
| Verpasste Heartbeats (1 Min.)          | Heartbeats, die der Leser nicht rechtzeitig senden konnte.                                           |

**Nicht verfügbar** bedeutet, dass es keinen Messwert gibt: Die Pings zeigen es, bis nach dem Start des Lesers der erste Ping beantwortet wurde, Durchschnitt und Trend zusätzlich, wenn in der letzten Minute kein Ping beantwortet wurde.

> [!NOTE]
> Leser-Firmware und Server werden gemeinsam ausgeliefert. Der Server aktualisiert die Leser automatisch auf die mitgelieferte Firmware-Version (siehe [Firmware-Updates](attractap/firmware-updates.md)).

## Weiterführende Anleitungen

- [Ressourcen nutzen](end-user/using-resources.md) – Maschinen und Werkzeuge über die Attraccess-App nutzen
- [RFID-Karten](attractap/rfid-cards.md) – Karten registrieren und verwalten
- [Einweisungen](resources/introductions.md) – Wie Sie Zugang zu einer Ressource erhalten
