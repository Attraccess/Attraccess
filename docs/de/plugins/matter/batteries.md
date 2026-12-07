# Matter: Batterien und Alarme

<!-- llms-description: Batteriestände von Matter-Geräten, der Tab Batterien, Benachrichtigungen bei schwacher Batterie, erkannte Batteriewechsel und Alarme von Rauch-, CO- und Wassermeldern. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Viele Matter-Geräte laufen mit Batterie: Sensoren, Türschlösser, Rauchmelder. Attraccess zeigt alle Batterien an einer
Stelle und sagt Ihnen Bescheid, bevor eine leer ist. Dieselbe Übersicht zeigt jeden Alarm, den die Geräte gerade melden.

## Was eine Batterie meldet

Eine Batterie stammt aus dem Power-Source-Cluster des Geräts. Je nach Gerät meldet sie:

| Wert                           | Bedeutung                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------- |
| **Ladestand**                  | Die Ladung in Prozent                                                                        |
| **Batteriestatus**             | Die eigene Stufe des Geräts: OK, Warnung oder kritisch. Warnung und kritisch erscheinen gelb |
| **Batterietausch**             | Ob das Gerät meldet, dass die Batterie getauscht werden muss (gelb)                          |
| **Batterietyp**                | Die Batterie, die das Gerät nennt, etwa „CR2032“, und die **Anzahl Batterien**               |
| **Wiederaufladbar**, **Laden** | Ob sie wiederaufladbar ist und ob sie gerade lädt                                            |
| **Ladefehler**                 | Ein Fehler beim Laden (gelb)                                                                 |
| **Spannung**                   | Die Batteriespannung in V                                                                    |
| **Zuletzt gewechselt**         | Wann Attraccess zuletzt einen Batteriewechsel gesehen hat (siehe unten)                      |

Ein Wert, den das Gerät nicht meldet, ist **unbekannt**, nie 0. Ein Gerät ohne Prozentangabe zeigt nur seinen
Batteriestatus.

## Wo Sie Batterien sehen

- **Geräteliste**: ein Chip mit der schwächsten Batterie des Geräts, etwa **Batterie 8%**. Rot, wenn die Batterie
  kritisch ist oder nicht laden kann, gelb, wenn sie Aufmerksamkeit braucht.
- **Tab Batterien** (mit `matter.devices.read`): alle Batterien der Fabric, die schwächste zuerst, unbekannte Ladungen
  zuletzt. Siehe [Batterien](plugins/matter/admin-ui.md#batterien).
- **Geräteseite**: alle Werte jeder Batterie.

## Benachrichtigungen

Attraccess benachrichtigt **alle mit `matter.devices.read` oder `matter.devices.manage`** in der App und per E-Mail,
jeweils in ihrer Sprache:

| Benachrichtigung      | Wann                                                                        |
| --------------------- | --------------------------------------------------------------------------- |
| **Batterie schwach**  | Die Ladung fällt auf die Schwelle für schwach oder darunter (Standard 20 %) |
| **Batterie kritisch** | Die Ladung fällt auf die kritische Schwelle oder darunter (Standard 10 %)   |
| **Batterie ersetzen** | Das Gerät meldet, dass die Batterie ersetzt werden muss                     |
| **Ladefehler**        | Das Gerät meldet einen Fehler beim Laden                                    |

Benutzer mit `matter.devices.manage` stellen die beiden Schwellen unter **Infrastruktur → Batterie-Benachrichtigungen**
ein. Beide sind ganze Zahlen mit 0 < kritisch < schwach ≤ 100. Meldet ein Gerät keine Prozentangabe, entscheidet
stattdessen sein eigener Batteriestatus (Warnung, kritisch), und die Benachrichtigung nennt statt einer Prozentzahl
**vom Gerät gemeldet**.

**Jede Benachrichtigung kommt einmal**, bis sich die Batterie erholt:

- Die Benachrichtigungen für schwach und kritisch sind wieder scharf, wenn die Ladung 5 Punkte über ihre Schwelle
  steigt (oder, ohne Prozentangabe, wenn der Status des Geräts wieder OK ist). Bei einer kritischen Schwelle von 10 %
  ist die Benachrichtigung für kritisch ab 15 % wieder scharf.
- Kritisch nach schwach wird gesendet, schwach nach kritisch nicht.
- **Batterie ersetzen** ist wieder scharf, wenn das Gerät keinen Wechsel mehr verlangt, **Ladefehler**, wenn der Fehler
  weg ist.
- Was gesendet wurde, wird vor dem Senden gespeichert, sodass ein Neustart von Attraccess nie eine Benachrichtigung
  doppelt sendet.
- Geprüft werden nur Geräte, die erreichbar sind oder schlafen. Ein nicht erreichbares Gerät oder ein veralteter Wert
  sendet nichts.

Die E-Mails nutzen die Vorlagen **Matter: Batterie schwach**, **Matter: Batterie kritisch**, **Matter: Batterie
ersetzen** und **Matter: Ladefehler**, die Sie unter [E-Mail-Vorlagen](setup/email-templates.md) anpassen können. Die
Benachrichtigungen in der App haben die Kategorie `battery`.

## Batteriewechsel

Springt die Ladung um 30 Punkte oder mehr nach oben, oder wird eine Benachrichtigung wieder scharf, weil sich die
Batterie erholt hat, hält Attraccess die Batterie als getauscht fest. **Zuletzt gewechselt** auf der Geräteseite und
**Zuletzt gewechselt** im Tab Batterien zeigen diesen Zeitpunkt; bis dahin steht im Tab **Noch nicht beobachtet**.

## Alarme

Manche Werte sind Alarme: Rauch oder CO, ein Wasserschaden, Regen, Frost, ein blockiertes oder aufgebrochenes Schloss,
ein Ventilfehler und der Warn- oder kritische Zustand eines Rauchmelders. Solange ein Gerät einen meldet, ist der Wert
auf der Geräteseite rot, und die Geräteliste zeigt einen roten Chip **Alarm: …** mit seinem Namen. Werte, die
Aufmerksamkeit brauchen, etwa ein Melder am Ende seiner Lebensdauer, eine angelehnte Tür oder schlechte oder noch
schlechtere Luftqualität, sind gelb. Welche Werte zählen, steht im [Profilkatalog](plugins/matter/profiles.md#der-katalog).

## API

`GET /api/matter/overview` (braucht `matter.devices.read`) liefert `batteries`, die schwächste Ladung zuerst und
unbekannte zuletzt, und `alarms`, jeden Wert, der gerade ein Alarm ist. Ein Gerät, das gerade nicht lesbar ist, fehlt.
`GET` und `PUT /api/matter/battery-settings` (brauchen `matter.devices.manage`) lesen und ändern die beiden Schwellen.
