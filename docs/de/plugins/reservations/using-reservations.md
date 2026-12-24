# Reservierungen nutzen

<!-- llms-description: Wie Mitglieder im Web oder am Reader eine Maschine buchen, einchecken, ändern oder stornieren und wie Buchungen genehmigt werden. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Reservierungen** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Buchen Sie eine Maschine vorab, im Web oder am Reader, und sie gehört für diese Zeit Ihnen.

## Im Web buchen

1. Öffnen Sie die Seite der Maschine.
2. Wählen Sie im Abschnitt **Diese Woche** **Reservieren**.
3. Wählen Sie, wie lange Sie sie brauchen.
4. Wählen Sie einen Tag. Der Kalender zeigt, welche Tage meist frei sind.
5. Wählen Sie eine der freien Zeiten.
6. Wählen Sie **10:00 reservieren** (die Schaltfläche nennt Ihre Zeit).

![Der Buchungsdialog mit Dauer, Kalender und freien Zeiten](../../../_media/app/de/reservations-book.webp)

Steht auf der Schaltfläche **anfragen**, muss erst eine verwaltende Person die Buchung genehmigen. Sie erhalten eine Nachricht, sobald sie entschieden hat.

**Eine andere Zeit:** Wählen Sie **Andere Zeit an diesem Tag**. Ziehen Sie Ihre Zeit am Balken entlang, oder geben Sie Beginn und Dauer ein.

![Der Balken des Tages mit freien und reservierten Zeiten und der eigenen Zeit](../../../_media/app/de/reservations-book-other-time.webp)

Nimmt jemand anderes die Zeit, während Sie noch wählen, wird nichts gebucht. Der Dialog sagt es Ihnen und wählt die nächste freie Zeit aus.

### Wenn Sie nicht buchen können

Der Dialog nennt den Grund. Häufig ist es einer von diesen:

- Ihre Rolle: Für jede Maschine ist festgelegt, wer buchen darf.
- Sie haben schon die Höchstzahl an Buchungen für diese Maschine. Ändern oder stornieren Sie eine.
- Die Zeit ist zu kurz, zu lang, zu kurzfristig oder zu weit voraus oder liegt außerhalb der buchbaren Zeiten.

**Eine Wartung** hindert Sie nicht am Buchen, aber der Dialog warnt Sie: Dauert sie länger, können Sie die Maschine nicht starten, und die Buchung wird freigegeben.

## Am Reader buchen

An einem Attractap Touch können Sie auch buchen. Sie brauchen nur Ihre Karte.

1. Halten Sie Ihre Karte an den Reader und tippen Sie auf die Maschine.
2. Tippen Sie auf **Reservieren**. Haben Sie hier schon Buchungen, tippen Sie auf **Neu reservieren**.
3. Tippen Sie auf einen Tag.
4. Wählen Sie die Dauer und eine der vorgeschlagenen Zeiten.
5. Tippen Sie auf die Schaltfläche mit der Zeit, zum Beispiel **18:00 reservieren**.
6. Prüfen Sie die Zeit und bestätigen Sie.

| Vorgeschlagene Zeiten                                                                                            | Jede andere Zeit                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| ![Reader mit vier Dauern und vier vorgeschlagenen Zeiten](../../../_media/attractap/de/reserve-suggestions.webp) | ![Reader mit dem Balken des Tages und Tasten für Beginn und Dauer](../../../_media/attractap/de/reserve-time.webp) |

Für jede andere Zeit tippen Sie auf **Andere Zeit** und stellen Beginn und Dauer mit **-** und **+** ein.

**Ändern oder stornieren:** Tippen Sie wieder auf **Reservieren** und dann auf Ihre Buchung.

| Ihre Buchungen                                                                                          | Eine Buchung                                                                                                                     |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| ![Reader mit einer Liste der eigenen Buchungen](../../../_media/attractap/de/reserve-own-bookings.webp) | ![Reader mit einer Buchung und den Tasten Zeit ändern und Buchung stornieren](../../../_media/attractap/de/reserve-booking.webp) |

Der Reader zeigt nur Ihre eigenen Buchungen, und Sie erhalten bei jeder Änderung eine Nachricht. Waren Sie es nicht, hat jemand Ihre Karte: Sagen Sie in Ihrer Werkstatt Bescheid. Mehr zum Reader: [Eine Maschine reservieren](attractap/using-the-reader.md#eine-maschine-reservieren).

## Einchecken: einfach die Maschine starten

Sie checken ein, indem Sie die Maschine starten. Das geht von einigen Minuten vor Ihrer Buchung bis zu ihrem Ende.

```mermaid
flowchart LR
  accTitle: Check-in mit den voreingestellten Zeiten bei einer Buchung um 14:00
  early[Ab 13:45: Sie können starten] --> begin[14:00: Buchung beginnt]
  begin --> late[14:15: noch nicht gestartet?]
  late --> gone[Nicht erschienen: frei für andere]
```

Das Bild zeigt die voreingestellten Zeiten; Ihre Bestätigung nennt die Ihrer Maschine. Auch eine Sitzung von Ihnen, die schon läuft, zählt. Türen und manche Maschinen brauchen keinen Check-in: Dort bleibt die Buchung bis zu ihrem Ende.

## Ihre Buchungen

**Reservierungen** in der Seitenleiste zeigt Ihre Buchungen als Kalender. Wählen Sie **Tag**, **Woche** oder **Monat** und **Zeilen je Ressource** oder **Ein Kalender**. Klicken Sie auf eine Buchung, um sie zu ändern, zu stornieren oder zu beenden.

| Status                     | Bedeutung                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Wartet auf Genehmigung** | Eine verwaltende Person entscheidet. Niemand sonst kann die Zeit buchen, aber die Maschine lässt sich starten. |
| **Bestätigt**              | Die Zeit gehört Ihnen.                                                                                         |
| **Abgelehnt**              | Eine verwaltende Person hat abgelehnt.                                                                         |
| **Abgelaufen**             | Bis zum Beginn hat niemand entschieden.                                                                        |
| **Nicht erschienen**       | Sie haben nicht rechtzeitig eingecheckt.                                                                       |
| **Storniert**              | Sie oder eine verwaltende Person haben storniert.                                                              |
| **Abgeschlossen**          | Sie ist vorbei.                                                                                                |

Zuerst sehen Sie nur angefragte und bestätigte Buchungen. Für die übrigen wählen Sie **Alle Status**.

### Eine Buchung ändern

1. Öffnen Sie die Buchung und wählen Sie **Zeit ändern**.
2. Wählen Sie die neue Zeit und dann **Neue Zeit speichern**.

- Sie behalten die alte Zeit, bis die neue Ihnen gehört.
- Braucht die Maschine eine Genehmigung, wählen Sie **Neue Zeit anfragen**. Bis zur Entscheidung sind beide Zeiten für Sie freigehalten. **Änderung zurückziehen** nimmt die Anfrage zurück.
- Kürzer buchen dürfen Sie immer ohne Genehmigung.
- Läuft die Buchung schon, lässt sich nur das Ende ändern, und verlängern geht nur, wenn die Zeit danach frei ist.

### Eine Buchung stornieren

Öffnen Sie die Buchung, wählen Sie **Buchung stornieren** und bestätigen Sie. Die Zeit ist sofort für andere frei. Das lässt sich nicht rückgängig machen.

### Früher fertig?

Beenden Sie die Maschine vor dem Ende Ihrer Buchung, werden Sie gefragt, ob Sie den Rest behalten möchten:

- **Rest behalten:** Die Buchung bleibt, zum Beispiel für eine Pause. Das passiert auch, wenn Sie nicht antworten.
- **Rest freigeben:** Andere können die Maschine jetzt nutzen.

Sie können auch die Buchung öffnen und **Jetzt beenden und Rest freigeben** wählen.

## Wenn eine Maschine reserviert ist

```mermaid
flowchart TD
  accTitle: Kann ich eine Maschine starten, die andere gebucht haben?
  start[Sie möchten starten] --> running{Läuft gerade eine Buchung von jemandem?}
  running -- Ja --> no[Sie können nicht starten]
  running -- Nein --> soon{Beginnt bald eine?}
  soon -- Nein --> go[Maschine startet]
  soon -- Ja --> ask[Sie werden gefragt: Trotzdem starten?]
```

- „Bald“ heißt: innerhalb einer Stunde, falls nichts anderes eingestellt ist. Bitte werden Sie fertig, bevor die Buchung beginnt.
- Ihre eigene Buchung hält Sie nie auf.
- Verwaltende und betreuende Personen können nach einer Bestätigung trotz Buchung starten. Wer gebucht hat, erfährt davon.
- Startet eine Aufsicht die Maschine für Sie, kann niemand die Frage beantworten. Der Start wird dann abgelehnt.

### Wer sieht, wer gebucht hat

Wer sehen darf, [wer eine Maschine gerade benutzt](settings/overview.md#sichtbarkeit-der-ressourcennutzung), sieht auch, wer sie gebucht hat. Alle anderen sehen nur **Reserviert**. Notizen und Gründe sehen nur Sie und die verwaltenden Personen.

### Maschinen mit mehreren Plätzen

Können mehrere eine Maschine gleichzeitig nutzen, belegt eine Buchung **einen Platz**. Gesperrt ist die Maschine für Sie erst, wenn alle Plätze benutzt oder reserviert sind. Zwei Buchungen zur selben Zeit sind nicht möglich.

## Genehmigung

Für verwaltende Personen einer Maschine:

1. Öffnen Sie **Reservierungen → Zu genehmigen**.
2. Öffnen Sie das Menü **⋮** einer Anfrage, oder klicken Sie sie an, um die Details zu sehen.
3. Wählen Sie **Genehmigen** oder **Ablehnen**. Sie können einen Grund angeben.

![Die Liste der Anfragen, die auf Genehmigung warten](../../../_media/app/de/reservations-approvals.webp)

Entscheidet niemand, läuft eine Anfrage ab, sobald die Buchung beginnen sollte. Mit **Alle** über dem Kalender sehen Sie jede Buchung Ihrer Maschinen. Ändern Sie die Buchung einer anderen Person, gilt das sofort, und sie wird benachrichtigt.

## Attractap-Reader

Ein Reader mit Display zeigt, wann die Maschine reserviert ist, auch bevor jemand eine Karte vorhält:

| Der Reader zeigt               | Bedeutung                                        |
| ------------------------------ | ------------------------------------------------ |
| **Frei bis 14:00**             | Um 14:00 beginnt die nächste Buchung.            |
| **Reserviert bis 16:00**       | Eine Buchung läuft.                              |
| **Res., Check-in bis 14:15**   | Startet bis dahin niemand, wird sie freigegeben. |
| **2 von 3 Plätzen reserviert** | Ein Platz ist noch frei.                         |

- Namen erscheinen erst, nachdem Sie Ihre Karte vorgehalten haben, und nur, wenn Sie sie sehen dürfen.
- Beginnt bald eine Buchung, fragt der Reader nach, bevor er die Maschine startet. Keine Antwort heißt nein.
- Hören Sie früher auf, fragt er, ob Sie den Rest behalten möchten. Ohne Antwort bleibt die Buchung.

**Reader ohne Display** (Attractap Lite) können nicht fragen. Sie lehnen den Start ab, wenn bald eine Buchung beginnt; verwaltende Personen können das [ändern](attractap/reader-ui.md#reader-ohne-bildschirm).

## Nachrichten

Sie erhalten Nachrichten in der App, auf dem Handy und per E-Mail, so wie Sie es bei Ihren Benachrichtigungen eingestellt haben.

| Wann                             | Nachricht                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Nach dem Buchen oder Entscheiden | Bestätigt, abgelehnt oder abgelaufen, mit den Regeln für den Check-in                                   |
| Zwei Tage vorher                 | **Kommen Sie noch?** mit **Ja, ich komme** und **Buchung stornieren**. Ohne Antwort bleibt die Buchung. |
| Einen Tag vorher                 | Erinnerung                                                                                              |
| Buchung geändert oder storniert  | Was passiert ist, auch wenn Sie es selbst waren                                                         |
| Wartung oder ein Problem         | Wenn es Ihre Buchung betrifft. Die Buchung bleibt.                                                      |
| Bald beginnt eine andere Buchung | Wenn Sie die Maschine gerade nutzen: Bitte werden Sie rechtzeitig fertig                                |
| Jemand nutzt die Maschine noch   | Zu Beginn Ihrer Buchung, an Sie beide                                                                   |
| Jemand hat trotzdem gestartet    | Wer es war                                                                                              |

Die Frage zwei Tage vorher steht auch auf der Seite **Reservierungen**. Haben Sie kurzfristiger gebucht, kommt sie nicht.

Ein Link in einer E-Mail öffnet nur die Seite. Es ändert sich nichts, bis Sie dort bestätigen.

## Kalender-Feeds (iCal)

Ein Feed zeigt Buchungen in Ihrer eigenen Kalender-App, zum Beispiel auf dem Handy.

1. Öffnen Sie Ihre Kontoseite oder **Reservierungen** und wählen Sie **Neuer Feed**.
2. Geben Sie einen Namen ein und wählen Sie, was der Feed enthält, zum Beispiel **Nur meine eigenen Buchungen**.
3. Wählen Sie **Feed erstellen**.
4. Wählen Sie gleich **Link kopieren**: Er wird nur einmal angezeigt.
5. Fügen Sie in Ihrer Kalender-App einen Kalender über eine Webadresse hinzu und setzen Sie den Link ein.

![Der Dialog für einen neuen Feed mit Name und Auswahl der Buchungen](../../../_media/app/de/reservations-feed.webp)

> [!WARNING]
> Wer den Link hat, kann den Kalender ohne Anmeldung lesen. Gerät er in falsche Hände, wählen Sie **Neu erzeugen** (neuer Link, der alte endet) oder **Widerrufen** (der Feed endet).

Anfragen, die noch auf Genehmigung warten, erscheinen als vorläufig. Sie können bis zu 20 Feeds haben, und sie zeigen nur Maschinen, die Sie sehen dürfen. Alle Zeiten richten sich nach der Uhr des Servers.
