# Matter: Was Matter-Geräte können

<!-- llms-description: Alle Arten von Matter-Geräten, die Attraccess versteht, mit ihren Werten, Befehlen und den Werten, die einen Alarm auslösen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Attraccess achtet darauf, was ein Gerät kann, nicht auf seine Marke. Alle Geräte einer Art haben dieselben Werte und Befehle, auf ihrer Seite und in [Flows](plugins/matter/flow-node.md).

Ein Gerät kann mehreres zugleich sein: Eine Steckdose, die misst, ist Schalter, Leistungsmesser und Energiezähler.

## Was Sie schalten

| Art                                            | Werte                                               | Befehle                                                       |
| ---------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------- |
| **Schalter** (Steckdose, Lampe, Relais)        | Ein oder aus                                        | **Ein**, **Aus**, **Umschalten**                              |
| **Dimmer**                                     | Stufe                                               | **Stufe setzen**                                              |
| **Farblicht**                                  | Farbe, Weißton                                      | **Farbe einstellen**, **Weißton einstellen**                  |
| **Jalousien und Rollläden**                    | Position, Neigung, in Bewegung oder nicht           | **Öffnen**, **Schließen**, **Stopp**, **Position anfahren**   |
| **Ventilator**                                 | Modus, Geschwindigkeit                              | **Modus einstellen**, **Geschwindigkeit einstellen**          |
| **Ventil**                                     | Offen oder geschlossen, wie weit, Restzeit, Störung | **Öffnen** (auch für eine Zeit), **Schließen**                |
| **[Türschloss](plugins/matter/door-locks.md)** | Schloss, Tür, letzter Alarm, letzte Änderung        | **Verriegeln**, **Entriegeln**, **Tür öffnen (Falle ziehen)** |

> [!WARNING]
> Schalter, Lampen, Jalousien, Ventile und Ventilatoren sind für den Komfort, **keine Sicherheitsfunktion**. Machen Sie die Sicherheit von Menschen oder Maschinen nie davon abhängig. Ein Schloss öffnet eine echte Tür.

## Was misst

| Art                                                               | Werte                                                          |
| ----------------------------------------------------------------- | -------------------------------------------------------------- |
| **Leistungsmesser**                                               | Leistung (W), Spannung (V), Strom (A)                          |
| **Energiezähler**                                                 | Bezogene und eingespeiste Energie (kWh)                        |
| **Temperatursensor**, **Feuchtesensor**                           | °C, %                                                          |
| **Kontaktsensor**                                                 | Offen oder geschlossen, zum Beispiel eine Tür oder ein Fenster |
| **Belegungssensor**                                               | Jemand ist da oder nicht                                       |
| **Luftqualität**, **CO₂**, **PM1**, **PM2,5**, **PM10**, **TVOC** | Messwert und eine Stufe von niedrig bis kritisch               |
| **Beleuchtungsstärke**, **Druck**, **Durchfluss**                 | lx, kPa, m³/h                                                  |
| **[Batterie](plugins/matter/batteries.md)**                       | Ladestand, Typ, Tausch nötig                                   |

## Was warnt

**Rauch- und CO-Melder**, **Wassermelder**, **Regensensor** und **Frostmelder** lösen einen [Alarm](plugins/matter/batteries.md#alarme) aus, der rot angezeigt wird.

## Unterstützung

- **Unterstützt:** Alles an dieser Art funktioniert.
- **Teilweise unterstützt:** Das Gerät lässt Angaben weg. Was es meldet, funktioniert trotzdem.
- Ein Gerät einer Art, die hier nicht steht, erscheint ohne Werte und Befehle.

Geräte hinter einer **Bridge** (einem Kasten, der andere Geräte mit Matter verbindet) erscheinen als Teile der Bridge.

## Werte

- Ein Wert, den das Gerät nicht meldet, heißt **unbekannt**, nie 0.
- Energie zählt immer weiter hoch. Beginnt sie plötzlich wieder bei 0, etwa nach einem Zurücksetzen, merkt Attraccess das und rechnet nie mit einem negativen Betrag.

## Befehle

Ein Befehl gilt als ausgeführt, wenn das Gerät den neuen Zustand **meldet**, nicht schon, wenn es ihn annimmt. Attraccess wiederholt einen Befehl nie von selbst, mit einer Ausnahme: [Nach einer Unterbrechung](devices/overview.md#nach-einer-unterbrechung) stellt es wieder her, was Flows zuletzt eingestellt haben, zum Beispiel ein, aus oder eine Helligkeit. Es öffnet oder entriegelt dabei nie etwas.

Ein Befehl ist ausgegraut, wenn

- das Gerät diese Funktion nicht hat,
- das Gerät nicht erreichbar ist oder schläft,
- es eine Störung meldet, etwa ein klemmendes Schloss. Beheben Sie sie zuerst am Gerät.

Manche Lampen gehen nie auf die niedrigste Stufe. Die Seite sagt dann, dass das Gerät einen anderen Wert meldet als angefordert. Dasselbe passiert, wenn Sie eine langsame Änderung von mehr als etwa 10 Sekunden verlangen.

---

Für Entwickler: `GET /api/matter/profiles` liefert diese Liste mit allen Schlüsseln, Einheiten, Grenzen und Argumenten. Wie Befehle ablaufen, beschreibt das [Datenmodell](plugins/matter/data-model.md#direkte-befehle).
