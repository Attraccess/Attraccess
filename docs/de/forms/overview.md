# Formulare

<!-- llms-description: Formulare fragen beim Start oder Ende einer Sitzung nach Angaben oder einer Bestätigung, für eine Maschine, eine Gruppe oder alle Maschinen. -->

Mit Formularen fragen Sie im richtigen Moment nach: eine Sicherheitsprüfung vor dem Start, die Materialmenge am Ende, ein Foto, wenn etwas kaputt ist.

![Ein Formular, das vor dem Start der Sitzung erscheint, mit einer Auswahl, einem Schalter und einer Zahl](../../_media/app/de/forms-fill-in.webp)

Sie legen ein Formular einmal an und wählen, wo es gilt. [Formulare erstellen](forms/creating-forms.md) zeigt, wie das geht.

## Wo ein Formular gilt

```mermaid
flowchart TD
  accTitle: Globale Formulare, Gruppen- und Ressourcen-Formulare
  G[Globales Formular] --> L[Laser]
  G --> P1[Drucker 1]
  G --> P2[Drucker 2]
  Q[Gruppe: 3D-Drucker] --> P1
  Q --> P2
  R[Ressource: Laser] --> L
```

| Geltungsbereich | Das Formular gilt für                                                                  |
| --------------- | -------------------------------------------------------------------------------------- |
| **Ressource**   | Eine Ressource                                                                         |
| **Gruppe**      | Alle Ressourcen einer [Gruppe](resources/resource-groups.md), auch später hinzugefügte |
| **Global**      | Alle Ressourcen                                                                        |

Gelten mehrere Formulare, füllen Personen sie nacheinander aus: zuerst globale, dann die der Gruppen, dann die der Maschine selbst. Dasselbe Formular kommt nie doppelt.

Türen zeigen keine Formulare.

## Wann ein Formular erscheint

| Moment                              | Beispiel                                                                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Sitzungsstart**                   | „Tragen Sie eine Schutzbrille?“                                                                                              |
| **Übernahme**                       | „In welchem Zustand haben Sie die Maschine vorgefunden?“                                                                     |
| **Sitzungsende**                    | „Wie viel Material haben Sie verbraucht?“                                                                                    |
| **Projektwechsel (Aufteilung)**     | Jemand [teilt die eigene Sitzung](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln) auf Projekte auf |
| **Projektänderung (ganze Sitzung)** | Jemand bucht die ganze Sitzung auf ein anderes Projekt um                                                                    |

Ein Formular ohne einen dieser Momente erscheint nie. [Endet eine Sitzung von selbst](resources/usage-tracking.md#automatisches-stoppen-und-sitzung-verlängern), entfällt das Formular für das Ende.

Sie können ein Formular [für eine einzelne Maschine](forms/creating-forms.md#ausnahmen-für-eine-maschine) ausschalten oder seine Momente ändern.

## Feldtypen

| Typ               | Geeignet für                                                               |
| ----------------- | -------------------------------------------------------------------------- |
| **Text**          | Kurze Notizen oder längere Beschreibungen                                  |
| **Zahl**          | Gewicht, Länge, Menge                                                      |
| **Ja / Nein**     | Bestätigungen. Ist das Feld ein Pflichtfeld, geht es nur mit **Ja** weiter |
| **Einzelauswahl** | Ein Eintrag aus einer Liste, zum Beispiel das Material                     |
| **Bild**          | Fotos, zum Beispiel von einem Schaden                                      |

## Antworten

Die Antworten gehören zur Sitzung. Sie sehen sie in der [Nutzungshistorie](resources/usage-tracking.md#nutzungshistorie) der Maschine und für alle Maschinen zusammen auf dem Tab **Einreichungen** des Formulars. Wenn Sie das Formular später ändern, bleiben alte Antworten, wie sie waren.

Auch [Flows](flows/overview.md) können die Antworten verwenden, zum Beispiel um Material abzurechnen.

## An Attractap-Lesern

Touch-Leser zeigen dieselben Formulare. Für Fotos zeigt der Leser einen QR-Code, und die Person fotografiert mit ihrem Smartphone. Leser mit älterer Firmware können das nicht. Ein Formular mit einem Pflichtfoto muss dann in der Web-App ausgefüllt werden.

## Siehe auch

- [Formulare erstellen](forms/creating-forms.md)
- [Nutzungsverfolgung](resources/usage-tracking.md)
