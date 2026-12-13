# CNC Fräse

## Sicherheit

> Nie in die laufende Maschine greifen. Not-Aus: roter Pilzknopf rechts vorne und am Bedienpult.

### Persönliche Schutzausrüstung

- Schutzbrille und Gehörschutz
- Eng anliegende Kleidung, **keine Handschuhe**
- Lange Haare zusammenbinden, Schmuck ablegen

### Verboten

- Metall, Glas, MDF ohne Absaugung
- Maschine unbeaufsichtigt laufen lassen ⚠️

Beim Fräsen entsteht Staub. Die Absaugung muss laufen, bevor die Spindel startet. Filterstand am Manometer prüfen: ab 2,5 kPa den Beutel wechseln.

## Vor dem Start

1. Sichtprüfung: Kabel, Spannzange, Fräser
2. Opferplatte reinigen und Werkstück spannen
   - mindestens 4 Spannpratzen
   - keine Pratze im Fahrweg
3. Absaugung einschalten
4. Nullpunkt setzen (X, Y, dann Z mit Taster)

![Nullpunkt-Taster auf dem Werkstück](https://werkstatt.example.org/taster.jpg)

Programm mit **Luftfahrt** prüfen: Z um 50 mm anheben und einmal ohne Material durchlaufen lassen.

![Schaltplan](https://werkstatt.example.org/plan.svg)

## Bedienung

Datei per USB-Stick laden. Erlaubt sind **.nc** und **.tap**.

```
G21 (mm)
G90
M3 S18000
G0 X0 Y0 Z5
```

Vorschub am Drehknopf zwischen 50 und 120 % anpassen. Mehr dazu in der [Anleitung des Herstellers](https://www.hersteller.example.com/downloads/cnc-1325/betriebsanleitung-de.pdf).

## Material und Drehzahlen

Richtwerte für Zweischneider. Im Zweifel langsamer beginnen.

| Material  | ⌀    | U/min  | mm/min |
| --------- | ---- | ------ | ------ |
| Multiplex | 6 mm | 18 000 | 2 400  |
| Eiche     | 6 mm | 16 000 | 1 800  |
| Plexiglas | 3 mm | 12 000 | 900    |
| POM       | 4 mm | 14 000 | 1 500  |

### Fräser

| Fräser           | Schaft | Zustellung | Eintauchen | Kühlung |
| ---------------- | ------ | ---------- | ---------- | ------- |
| Planfräser 22 mm | 8 mm   | max. 1 mm  | nur Rampe  | Luft    |

## Störungen

### Spindel startet nicht

Not-Aus gelöst? Haube geschlossen? Danach am Pult quittieren.

### Maße stimmen nicht

Nullpunkt neu setzen, Spannung des Werkstücks prüfen. Abweichung > 0,3 mm bitte über „Problem melden“ melden.
