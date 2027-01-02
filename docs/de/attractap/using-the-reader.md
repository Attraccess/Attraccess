# Den Attractap-Reader benutzen

<!-- llms-description: Bilderanleitung für den Attractap-Touchleser: mit Karte anmelden, Maschinen starten und beenden, Türen öffnen und was Farben und Meldungen bedeuten. -->

Der Reader neben einer Maschine oder Tür kennt Ihre Karte. Karte auflegen, antippen, was Sie tun möchten, fertig.

| 1. Karte auflegen                                                                                                                     | 2. Rechts auf die Schaltfläche tippen                                                                                                               | 3. Auf den grünen Haken warten                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| ![Der Reader vor der Anmeldung: Uhrzeit, Datum und die Aufforderung, eine RFID-Karte aufzulegen](../../_media/attractap/de/lock.webp) | ![Die Liste nach der Anmeldung: links Maschinen und Türen, rechts zu jeder eine farbige Schaltfläche](../../_media/attractap/de/resource-list.webp) | ![Ein grüner Haken, „Nutzung gestartet“ und der Name der Maschine](../../_media/attractap/de/usage-started.webp) |

Sie brauchen eine RFID-Karte, die zu Ihrem Attraccess-Konto gehört. Sie [registrieren sie selbst](attractap/rfid-cards.md#eine-karte-registrieren), in Attraccess und an einem Reader mit Bildschirm.

_Nach der Anmeldung zeigt der Reader alles in Ihrer Sprache. Ein Reader ohne Bildschirm antwortet mit [Licht und Ton](attractap/led-guide.md)._

## Mit der Karte anmelden

1. Halten Sie Ihre Karte an den Reader, bis oben Ihr Name erscheint.
2. Nehmen Sie die Karte weg. Sie bleiben angemeldet.

Wie lange, zeigt der Balken neben Ihrem Namen: Nach **30 Sekunden** ohne Berührung meldet der Reader Sie ab. Jede Berührung startet die Zeit neu.

Tippen Sie zuerst auf eine Maschine und legen dann die Karte auf, öffnet der Reader gleich diese Maschine.

## Eine Maschine starten oder eine Tür öffnen

1. Melden Sie sich mit Ihrer Karte an.
2. Tippen Sie neben der Maschine auf das grüne **Start** oder neben der Tür auf das blaue **Öffnen**.
3. Beantworten Sie Fragen des Readers, zum Beispiel wie lange Sie die Maschine brauchen.
4. Warten Sie auf den grünen Haken.

Die Schaltfläche neben dem Namen zeigt, was gerade möglich ist:

| Schaltfläche             | Farbe | Bedeutung                                                                                                                               |
| ------------------------ | ----- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Start**                | Grün  | Die Maschine ist frei, und Sie dürfen sie nutzen. Darunter steht der Preis.                                                             |
| **Stop**                 | Rot   | Sie nutzen diese Maschine gerade. Zum Beenden antippen.                                                                                 |
| **Öffnen**               | Blau  | Öffnet die Tür.                                                                                                                         |
| **Einweisung**           | Gelb  | Sie brauchen zuerst eine Einweisung. Tippen Sie auf den Namen, um [eine anzufragen](#eine-einweisung-anfragen).                         |
| **Aufsicht**             | Gelb  | Sie dürfen die Maschine nutzen, wenn jemand [die Aufsicht übernimmt](#eine-aufsicht-anfordern).                                         |
| **Übernehmen**           | Gelb  | Jemand nutzt die Maschine, Sie dürfen sie aber übernehmen. Die andere Sitzung endet dann.                                               |
| **Gesperrt**             | Gelb  | Wegen einer Wartung oder Störung gesperrt. Tippen Sie auf den Namen, um [den Grund zu sehen](#sehen-warum-eine-maschine-gewartet-wird). |
| **Belegt** oder **Voll** | Grau  | Jemand anderes nutzt die Maschine, oder alle Plätze sind vergeben. Bitte warten Sie.                                                    |
| **Laden ...**            | Grau  | Der Reader prüft noch. Warten Sie einen Moment.                                                                                         |

### Die Seite einer Ressource

Tippen Sie **links** auf den Namen oder das Bild, um mehr über eine Maschine oder Tür zu sehen:

![Die Seite einer freien Maschine mit Status, Preiskarte, vier Kacheln und der Schaltfläche zum Verwenden](../../_media/attractap/de/resource-page.webp)

- **Unter dem Namen:** was gerade gilt, zum Beispiel _Verfügbar_ oder _Belegt von Anna_. Tippen Sie auf den Namen, um die Beschreibung zu lesen.
- **Die Karte mit dem Pfeil:** der Preis, Ihre laufende Sitzung oder der Grund einer Wartung. Antippen zeigt Einzelheiten.
- **Die Kacheln:** alles Weitere, zum Beispiel **Projekt**, **Reservieren**, **Anleitung** und **Problem melden**. Gibt es mehr, wischen Sie nach oben.
- **Die große Schaltfläche unten:** **Ressource verwenden** oder **Sitzung beenden**. Bei einer Tür: **Abschließen**, **Aufschließen** und **Falle öffnen** oder nur **Öffnen**.

### Bilder von Ressourcen

Zu jeder Maschine und Tür sehen Sie das [Bild, das Ihre Werkstatt gewählt hat](resources/creating-resources.md#bilder-am-leser), oder das Attraccess-Logo. Bilder erscheinen einen Moment nach dem Text. Während einer Wartung ist das Bild grau.

## Die Nutzung einer Maschine beenden

1. Melden Sie sich mit Ihrer Karte an.
2. Tippen Sie neben der Maschine auf das rote **Stop**. Auf der Seite der Maschine heißt die Schaltfläche **Sitzung beenden**.
3. Beantworten Sie die Frage **Ist die Maschine in Ordnung?**, falls sie kommt. **Maschine ist in Ordnung** beendet die Sitzung. Bei **Wartung nötig** beschreiben Sie das Problem; danach endet die Sitzung, und das Wartungsteam erfährt davon.
4. Der Reader bedankt sich, zeigt Dauer und Kosten und meldet Sie ab.

| Ihre laufende Sitzung                                                                                                                                                           | Das Ende Ihrer Sitzung                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| ![Die Seite einer Maschine während der eigenen Sitzung: Dauer, Kosten, automatischer Stopp und die rote Schaltfläche zum Beenden](../../_media/attractap/de/usage-details.webp) | ![Danke, mit der Dauer der Sitzung und dem abgerechneten Betrag](../../_media/attractap/de/session-summary.webp) |

> [!WARNING]
> **Abmelden** beendet **nicht** die Nutzung. Ihre Sitzung läuft weiter und kostet weiter, bis Sie auf **Stop** oder **Sitzung beenden** tippen.

### Ihre Sitzungen an anderen Maschinen

Läuft noch eine Sitzung von Ihnen woanders, steht das unter Ihrem Namen, zum Beispiel **Läuft noch: Festool Kapex KS 120 · 1 h 48 min**. Tippen Sie darauf und dann auf **Stop**, um sie von hier aus zu beenden. Der Reader fragt vorher nach, denn die Maschine kann sofort stromlos werden.

![Die eigenen laufenden Sitzungen an anderen Maschinen, jeweils mit der Schaltfläche Stop](../../_media/attractap/de/sessions-elsewhere.webp)

## Wenn etwas nicht funktioniert

| Sie sehen                                                                                                       | Das hilft                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Ein rotes Kreuz und „Anmeldung fehlgeschlagen“](../../_media/attractap/de/sign-in-failed.webp)                | **Anmeldung fehlgeschlagen.** Der Reader nimmt diese Karte nicht an. Legen Sie sie noch einmal auf, und halten Sie sie ruhig. Hilft das nicht, lassen Sie die Karte in Ihrer Werkstatt prüfen. |
| ![Eine dunkelrote Schaltfläche mit Warnzeichen und dem Grund](../../_media/attractap/de/button-error.webp)      | **Eine Schaltfläche wird dunkelrot.** Diese Aktion hat nicht geklappt; der Grund steht darauf. Tippen Sie sie an, um es erneut zu versuchen.                                                   |
| ![Ein rotes Warndreieck, „Etwas ist schiefgelaufen“ und ein Code](../../_media/attractap/de/generic-error.webp) | **Etwas ist schiefgelaufen.** Tippen Sie auf **Zurück**, und sehen Sie nach der Maschine. Kommt die Meldung wieder, nennen Sie Ihrer Werkstatt den Code.                                       |

- **Unzureichendes Guthaben:** [Laden Sie Guthaben auf](#guthaben-aufladen), und starten Sie dann erneut.
- **! NET** oder **x NET** oben rechts: Der Reader hat eine schlechte oder keine Verbindung. Warten Sie einen Moment; er verbindet sich von selbst wieder. Eine laufende Sitzung geht weiter.
- **Status nicht verfügbar:** Der Reader konnte die Maschinen nicht laden und hat Sie abgemeldet. Legen Sie Ihre Karte noch einmal auf.

### Die Sitzung lässt sich nicht beenden

Tut das Gerät, das die Maschine ausschaltet, nicht das Verlangte, zeigt der Reader **Sitzung nicht beendet**. Ihre Sitzung läuft dann weiter und kostet weiter.

![„Sitzung nicht beendet“ mit dem Grund und den Schaltflächen Erneut versuchen, Verantwortliche benachrichtigen, Zurück und Trotzdem beenden](../../_media/attractap/de/session-not-ended.webp)

1. Tippen Sie auf **Erneut versuchen**. Je nach Maschine beendet der zweite Fehlversuch die Sitzung trotzdem. Die Maschine geht dann in Wartung, oder ihr Team wird gebeten, nach ihr zu sehen.
2. Mit **Verantwortliche benachrichtigen** schicken Sie eine fertige Nachricht an alle, die die Maschine verwalten.
3. Verwalten Sie die Maschine selbst? Dann beendet **Trotzdem beenden** die Sitzung ohne das Gerät.

> [!WARNING]
> Nach einem solchen Ende ist die Maschine möglicherweise noch an. Schalten Sie sie von Hand aus.

## Guthaben, Preise und Kosten

Kostet die Nutzung bei Ihnen Geld, steht der Preis auf der Schaltfläche **Start**. Alles Weitere zeigen diese Seiten:

| Mein Guthaben                                                                             | Preise                                                               | Kosten bisher                                                                                 |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| ![Ihr Guthaben und die Schaltfläche zum Aufladen](../../_media/attractap/de/balance.webp) | ![Alle Preise einer Maschine](../../_media/attractap/de/prices.webp) | ![Die Posten der Kosten einer laufenden Sitzung](../../_media/attractap/de/running-cost.webp) |
| Tippen Sie oben in der Liste auf **€** (oder Ihre Währung).                               | Tippen Sie auf der Seite der Maschine auf die Karte mit dem Preis.   | Tippen Sie auf der Seite der Maschine auf die Karte mit Ihrer Sitzung.                        |

- Eine angefangene Minute zählt ganz. Maschinen ohne Preis sind kostenlos.
- Die Kosten einer laufenden Sitzung sind geschätzt. Bezahlt wird, wenn Sie die Sitzung beenden.
- **Warte auf Messwert** heißt: Ein Zähler hat noch keinen Wert gesendet. **Erst nach der Nutzung** heißt: Der Betrag steht erst am Ende fest.
- Die Kachel **Verbrauch** zeigt die Zähler Ihrer laufenden Sitzung, zum Beispiel Strom.

### Guthaben aufladen

1. Tippen Sie in der Liste auf **€** und dann auf **Guthaben aufladen**. Fehlt die Schaltfläche, gibt es kein Zahlungsterminal; fragen Sie Ihre Werkstatt.
2. Tippen Sie auf einen Betrag oder auf **Anderer Betrag**. Er geht sofort an das Zahlungsterminal.
3. Bezahlen Sie innerhalb von zwei Minuten an dem Terminal, das der Bildschirm nennt.

**Aufgeladen** heißt: Das Geld ist auf Ihrem Konto. Nach **Nicht bezahlt** können Sie es mit **Nochmal** wieder versuchen. Bei **Zahlung noch offen** erscheint das Geld in Ihrem Guthaben, sobald die Zahlung bestätigt ist. Wenn Sie die Seite verlassen, wird die Zahlung nicht abgebrochen; das geht nur am Terminal.

![Die Beträge zum Aufladen](../../_media/attractap/de/top-up.webp)

## Sitzungsdauer und Verlängern

Manche Maschinen fragen vor dem Start, wie lange Sie sie brauchen. Zu dieser Zeit **stoppt die Maschine von selbst**.

So bekommen Sie mehr Zeit:

1. Tippen Sie auf den Namen der Maschine.
2. Tippen Sie auf die Kachel **Verlängern**. In den letzten 15 Minuten ist sie gelb.
3. Wählen Sie **+1 h** bis **+24 h** oder **Auf Maximum verlängern**.

> [!WARNING]
> Ist die Zeit um, stoppt die Maschine auch mitten in der Arbeit, zum Beispiel während eines 3D-Drucks. Dabei kann der Strom abgeschaltet werden.

### Warnungen vor dem automatischen Stopp

![Warnung auf dem ganzen Bildschirm mit Countdown, Maschine, Person und der Aufforderung, zum Verlängern eine Karte aufzulegen](../../_media/attractap/de/stop-warning.webp)

- **15 Minuten vorher:** zwei lange Töne, und die Zeile der Maschine wird gelb.
- **5 Minuten vorher:** drei lange Töne und ein Countdown auf dem ganzen Bildschirm, außer es ist gerade jemand angemeldet.

Legen Sie Ihre Karte auf, solange die Warnung zu sehen ist: Dann können Sie gleich verlängern. Ist die längste erlaubte Zeit der Maschine erreicht, geht das nicht mehr. Zusätzlich warnt Attraccess Sie [in der App, als Push-Nachricht oder per E-Mail](resources/usage-tracking.md).

## Projekte

### Ein Projekt auswählen

Tippen Sie auf den Namen der Maschine und dann auf die Kachel **Projekt**. Wählen Sie das Projekt, und starten Sie die Maschine auf dieser Seite. Wer aus der Liste startet, nutzt die Maschine ohne Projekt.

### Das Projekt einer laufenden Sitzung wechseln

1. Tippen Sie auf den Namen der Maschine und dann auf **Projekt wechseln**.
2. Wählen Sie ein anderes Projekt oder **Kein Projekt**.
3. Wählen Sie, was zum neuen Projekt gehört: die **Ganze Sitzung** oder nur die Zeit **Ab jetzt**. Bei **Ab jetzt** wird die Zeit bis hierher sofort abgerechnet.

Die Maschine läuft weiter. Steht dort **Projekt nicht gewechselt** oder wird die Schaltfläche rot, bleibt es beim bisherigen Projekt. Mehr dazu: [Das Projekt einer laufenden Sitzung wechseln](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln).

## Ein Problem melden

1. Melden Sie sich an, und tippen Sie auf den Namen der Maschine.
2. Tippen Sie auf die Kachel **Problem melden**. Es ist die letzte.
3. Beschreiben Sie das Problem, und tippen Sie auf **Senden**.

**Wartungsteam benachrichtigt** bestätigt die Meldung. Die Maschine bleibt nutzbar, bis jemand eine Wartung startet. Fehlt die Kachel, arbeitet Ihre Werkstatt ohne Problemmeldungen, oder Sie betreuen die Maschine selbst.

## Eine Einweisung anfragen

![Die Seite einer Maschine mit den Einweisern und der Schaltfläche zum Anfragen](../../_media/attractap/de/introduction-request.webp)

1. Melden Sie sich an, und tippen Sie auf den Namen der Maschine. Eine gelbe Karte zeigt, wer einweist.
2. Tippen Sie auf **Einweisung anfragen**. Eine Nachricht steht schon da; zum Ändern tippen Sie darauf.
3. Tippen Sie auf **Anfrage senden**.

Die Einweiser bekommen Ihre Nachricht und antworten in Attraccess unter **Nachrichten**. Fehlt die Schaltfläche, zeigt Ihre Werkstatt Maschinen [nur eingewiesenen Personen](settings/overview.md#sichtbarkeit-der-maschinenliste); fragen Sie dann das Team.

## Die Anleitung lesen

Tippen Sie auf der Seite der Maschine auf die Kachel **Anleitung**. **Inhalt** zeigt die Kapitel, **Weiter** blättert um, und **Aufs Handy** zeigt einen QR-Code zum Weiterlesen auf dem Handy. Beim Lesen bleiben Sie nach der letzten Berührung 2 Minuten angemeldet.

![Ein Kapitel der Anleitung mit den Schaltflächen für den Inhalt und das nächste Kapitel](../../_media/attractap/de/documentation-chapter.webp)

## Eine Maschine reservieren

Wenn Ihre Werkstatt [Reservierungen](plugins/reservations/overview.md) nutzt:

1. Melden Sie sich an, tippen Sie auf den Namen der Maschine und dann auf **Reservieren**. Haben Sie hier schon Buchungen, tippen Sie als Nächstes auf **Neu reservieren**.
2. Tippen Sie im Kalender auf einen Tag.
3. Wählen Sie, wie lange Sie die Maschine brauchen, und eine der gezeigten Zeiten. Oder tippen Sie auf **Andere Zeit**, und stellen Sie die Zeit mit **-** und **+** oder durch Schieben auf dem Balken ein.
4. Tippen Sie auf die Schaltfläche unten, zum Beispiel **10:00 reservieren**.
5. Prüfen Sie Tag und Zeit, und bestätigen Sie. Vorher ist nichts gebucht.

| Eine andere Zeit wählen                                                                                                          | Ihre Buchungen                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| ![Ein Tag als Balken mit freien und reservierten Zeiten, darunter Beginn und Dauer](../../_media/attractap/de/reserve-time.webp) | ![Die Liste der eigenen Buchungen und die Schaltfläche für eine neue](../../_media/attractap/de/reserve-own-bookings.webp) |

Der Reader sagt Ihnen dann, bis wann Sie die Maschine starten müssen. Kommen Sie später, wird die Buchung wieder frei. Steht auf der Schaltfläche **anfragen**, muss erst jemand zustimmen, der Reservierungen verwaltet.

Zum Verschieben oder Stornieren tippen Sie wieder auf **Reservieren**, dann auf die Buchung und auf **Zeit ändern** oder **Buchung stornieren**. Während der Buchung können Sie auch ihr Ende ändern oder sie früher beenden. Die Regeln stehen unter [Reservierungen nutzen](plugins/reservations/using-reservations.md).

> [!NOTE]
> Wird eine Buchung von Ihnen geändert, storniert oder beendet, bekommen Sie eine Nachricht. Waren Sie das nicht selbst, benutzt vielleicht jemand Ihre Karte. Sagen Sie Ihrer Werkstatt Bescheid.

## 3D-Drucker

Mit dem Plugin [3D-Drucker](plugins/printers/overview.md) zeigt eine Maschine mit Drucker den Fortschritt und die Restzeit eines Drucks, solange keine Sitzung läuft. An einem Touch-Lesegerät halten Sie Ihre Karte vor und tippen auf **3D-Drucker**, um den Druck zu sehen, anzuhalten, fortzusetzen oder abzubrechen, das Filament zu wechseln, den Drucker zu bewegen und zu heizen oder eine Datei zu starten, die Sie in der Web-App hochgeladen haben. Siehe [Am Lesegerät](plugins/printers/overview.md#am-lesegerät).

## Gemeinsam genutzte Maschinen

An manchen Maschinen können mehrere Personen gleichzeitig arbeiten. Die Liste zeigt dann, wer dort ist und wie viele Plätze belegt sind, zum Beispiel **Sie, Anna · 2/3**. Sie beenden immer nur **Ihre eigene** Sitzung; die anderen arbeiten weiter.

## Formulare, Fotos und Aufsicht

### Ein erforderliches Formular ausfüllen

Manche Maschinen stellen vor dem Start oder am Ende Fragen.

1. Tippen Sie auf jedes Feld, und antworten Sie. Felder mit **\*** sind Pflicht.
2. Tippen Sie auf **Weiter** und nach der letzten Frage auf **Absenden**.

Manche Zahlenfelder nehmen nur Zahlen aus einem bestimmten Bereich an. Liegt Ihre Zahl außerhalb, bleibt der Reader bei der Frage und zeigt, was erlaubt ist, zum Beispiel „Bitte eine Zahl von 1 bis 10 eingeben“. Tippen Sie auf das Feld, ändern Sie die Zahl, bestätigen Sie sie mit dem Häkchen, und tippen Sie erneut auf **Weiter** oder **Absenden**. Dezimalzahlen geben Sie am Reader mit Punkt ein, zum Beispiel 2.5. Reader mit einer Firmware vor 2.32.0 bitten nur um eine gültige Zahl.

**Abbrechen** oben links schließt das Formular. Die Maschine startet dann nicht, oder Ihre Sitzung läuft weiter.

![Ein Formular am Ende einer Sitzung mit einer Pflichtfrage](../../_media/attractap/de/usage-end-form.webp)

### Fotos mit dem Smartphone hinzufügen

1. Scannen Sie den QR-Code am Reader mit Ihrem Handy. Eine Anmeldung ist nicht nötig.
2. Machen Sie die Fotos. Der Reader zählt mit.
3. Machen Sie am Reader weiter.

Der Link gilt 15 Minuten und nur, solange das Formular offen ist. Alle, die ihn scannen, können Fotos hinzufügen oder entfernen.

### Eine Aufsicht anfordern

1. Tippen Sie auf **Aufsicht**.
2. Bitten Sie die Aufsichtsperson, **ihre** Karte aufzulegen oder auf dem eigenen Handy in Attraccess zu bestätigen. Dafür sind 30 Sekunden Zeit.

![Die Aufforderung, die Karte der Aufsicht aufzulegen](../../_media/attractap/de/supervision-request.webp)

## Für Einweiser und Wartungsteam

Betreuen Sie eine Maschine, öffnet ein **Zahnrad** neben ihrem Namen die Seite **Verwalten**. Die Zahl daran zählt offene Problemmeldungen.

![Die Seite Verwalten mit ihren Kacheln](../../_media/attractap/de/manage.webp)

### Am Reader einweisen :id=am-leser-einweisen

**Eine Person:**

1. Tippen Sie auf das Zahnrad und dann auf **Einweisung geben**.
2. Lassen Sie die Person ihre Karte auflegen. Sie selbst bleiben angemeldet.
3. Prüfen Sie den Namen, und wählen Sie diese Maschine oder eine ihrer Gruppen.
4. Tippen Sie auf **Einweisung geben**. Vorher wird nichts gespeichert.

**Eine ganze Gruppe:**

1. Tippen Sie auf das Zahnrad und dann auf **Sammeleinweisung**.
2. Wählen Sie diese Maschine oder eine ihrer Gruppen, und tippen Sie auf **Starten**. Sie werden abgemeldet, damit niemand in Ihrem Namen handeln kann.
3. Alle legen nacheinander ihre Karte auf. Ohne Karte: QR-Code scannen und die sechsstellige Zahl daneben eingeben.
4. Tippen Sie auf **Beenden**, wenn alle fertig sind. Nach 15 Minuten endet die Sammeleinweisung von selbst.

| Eine Person                                                                                                                  | Eine ganze Gruppe                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| ![Der Name der Person und die Wahl zwischen der Maschine und ihrer Gruppe](../../_media/attractap/de/introduction-give.webp) | ![QR-Code, sechsstellige Zahl und die Aufforderung für die nächste Karte](../../_media/attractap/de/mass-introduction.webp) |

> [!WARNING]
> Während einer Sammeleinweisung wird **jede Person**, die eine Karte auflegt, ohne weitere Frage eingewiesen. Bleiben Sie am Reader, bis Sie sie beendet haben.

Ihre eigene Karte und unbekannte Karten lehnt der Reader ab. Wer einweisen darf, steht unter [Einweisungen](resources/introductions.md#rollen).

### Wartung am Reader :id=wartung-am-leser

#### Sehen, warum eine Maschine gewartet wird

![Eine Maschine in Wartung: unter dem Namen das voraussichtliche Ende, auf einer gelben Karte der Grund](../../_media/attractap/de/maintenance-card.webp)

Unter dem Namen steht, bis wann die Wartung dauert, auf der gelben Karte der Grund. Tippen Sie auf die Karte, um alles zu lesen. **überfällig** heißt: Das voraussichtliche Ende ist vorbei, aber die Wartung muss noch jemand beenden. Eine rote Karte zeigt eine Störung, die die Maschine selbst gemeldet hat.

Dürfen Sie die Maschine trotzdem nutzen, heißt die Schaltfläche **Trotz Wartung verwenden** oder **Trotz Störung verwenden**.

> [!WARNING]
> Den Grund können alle am Reader lesen, auch ohne Karte. Schreiben Sie keine Namen und nichts Vertrauliches hinein.

#### Eine Maschine verwalten

| Das möchten Sie                   | Tippen Sie auf das Zahnrad, dann auf                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eine Wartung starten              | **Wartung starten**. Wählen Sie bei Bedarf Grund und voraussichtliches Ende, dann **Jetzt starten**. Die Maschine ist sofort gesperrt; eine laufende Sitzung geht weiter. |
| Eine Wartung beenden              | **Wartung beenden**, und bestätigen Sie. Eine Wartung endet nie von selbst.                                                                                               |
| Ein gemeldetes Problem bearbeiten | **Gemeldete Probleme**. **Wartung starten** macht aus der Meldung eine Wartung; **Ablehnen** entfernt sie endgültig.                                                      |

| Eine Wartung starten                                                                                     | Ein gemeldetes Problem                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| ![Das Formular mit Schnellauswahl für Grund und Dauer](../../_media/attractap/de/maintenance-start.webp) | ![Eine Meldung mit den Schaltflächen zum Ablehnen und zum Starten einer Wartung](../../_media/attractap/de/maintenance-report.webp) |

#### Eine Maschine als gesund markieren

Prüfen Sie zuerst die Maschine. Tippen Sie dann auf die rote Karte mit der Störung, auf **Als gesund markieren**, und bestätigen Sie mit **Ist in Ordnung**. Meldet die Maschine die Störung wieder, ist sie erneut gesperrt.

### Sitzungen anderer Personen verwalten

- **An einer gemeinsam genutzten Maschine:** Tippen Sie auf das Zahnrad und dann auf **Andere Sitzungen**. Jede davon können Sie **Verlängern** oder **Beenden**.
- **An allen anderen Maschinen:** Tippen Sie auf den Namen der Maschine. **Sitzung von … beenden** und **Verlängern** stehen direkt dort.

Bevor der Reader die Sitzung einer anderen Person beendet, fragt er immer nach. Das dürfen Ressourcenmanager, Einweiser und Wartungsverantwortliche der Maschine und Aufsichtspersonen für die Sitzungen, die sie beaufsichtigen.

![Die Sitzungen anderer Personen an einer gemeinsam genutzten Maschine, jeweils mit Verlängern und Beenden](../../_media/attractap/de/other-sessions.webp)

## Weiterführende Anleitungen

- [Ressourcen in der Web-App nutzen](end-user/using-resources.md)
- [Ihre RFID-Karten](attractap/rfid-cards.md)
- [LED-Anleitung für den Reader ohne Bildschirm](attractap/led-guide.md)
- [Einstellungen und Netzwerkstatus des Readers](attractap/setup.md) (für Administratoren)
