# CSV-Export

<!-- llms-description: Nutzungs-, Stunden- und Abrechnungsdaten als CSV exportieren: Berechtigungen, Spalten, Vorlagen, verfügbare Felder und Dateiformat. -->

Exportieren Sie Nutzungs-, Stunden- und Abrechnungsdaten als CSV-Datei zur Analyse, für Berichte, die Buchhaltung oder den Upload in andere Systeme. Sie legen fest, welche Spalten die Datei enthält, wie ihre Überschriften heißen und in welcher Reihenfolge sie stehen. Gespeicherte **Vorlagen** machen dieselbe Konfiguration wiederverwendbar.

## Berechtigungen

| Export                          | Erforderliche Berechtigungen                                             |
| ------------------------------- | ------------------------------------------------------------------------ |
| **Ressourcen-Nutzung**          | `resources.reports.export`                                               |
| **Ressourcen-Stundenübersicht** | `resources.reports.export`                                               |
| **Abrechnungstransaktionen**    | `resources.reports.export` und `billing.read` (und das Abrechnungsmodul) |

Der Seitenleisten-Eintrag **CSV-Export** und die CSV-Export-Seiten brauchen `resources.reports.export`. Abrechnungsberechtigungen allein (zum Beispiel `billing.manage` oder `billing.read`) geben in diesem Bereich keinen Zugriff, ebenso wenig `resources.update`. Die eingebaute Rolle **Abrechnungs-Verwalter** enthält `resources.reports.export`. Die Startseite zeigt nur die Export-Typen, die Sie verwenden dürfen; der Export der Abrechnungstransaktionen ist ausgeblendet und seine Seite verweigert den Zugriff, wenn Ihnen `billing.read` oder das Abrechnungsmodul fehlt. Die API wendet dieselben Regeln an.

## Daten exportieren

1. Öffnen Sie die Seite **CSV-Export** über die Seitenleisten-Navigation.
2. Wählen Sie einen Zeitraum über eine Voreinstellung (z. B. _Letzte 30 Tage_) oder einen eigenen Zeitraum.
3. Klicken Sie auf die Karte des gewünschten Export-Typs. Damit öffnet sich die Konfigurationsseite dieses Exports (`/csv-export/resource-usage-hours`, `/csv-export/resource-hours-summary` oder `/csv-export/billing-transactions`).
4. Wählen Sie eine Vorlage oder konfigurieren Sie die Spalten (siehe unten). Die Vorschau zeigt die ersten Zeilen genau so, wie sie in der Datei stehen werden.
5. Klicken Sie auf **CSV herunterladen**. Die Datei wird auf Ihren Computer heruntergeladen, sobald alle Daten geladen sind.

Der Zeitraum ist Teil der Seitenadresse (`?start=…&end=…`). Neu laden oder den Link teilen behält ihn daher bei. Fehlt der Zeitraum in der Adresse oder ist er ungültig, werden die letzten 30 Tage verwendet. Mit dem Pfeil neben dem Seitentitel gelangen Sie zurück zur Zeitraumauswahl.

<!-- TODO: Screenshot der CSV-Export-Konfigurationsseite einfügen -->

## Spalten konfigurieren

Ohne Vorlage startet der Export mit den Standardspalten seines Typs. Unterhalb des Vorlagenbereichs können Sie sie ändern:

- **Feldspalte**: Wählen Sie ein beliebiges verfügbares Datenfeld. Verwenden Sie **Feldspalte hinzufügen**.
- **Konstantenspalte**: Schreibt in jede Zeile denselben festen Wert, z. B. eine Kostenstelle oder eine vom Zielsystem verlangte Organisations-ID. Verwenden Sie **Konstantenspalte hinzufügen**. Eine Konstante darf leer sein.
- **Überschrift**: Jede Spalte hat eine eigene Überschrift. Bleibt sie leer, wird die Standardbezeichnung des Felds verwendet (als Platzhalter angezeigt).
- **Reihenfolge**: Mit den Pfeiltasten verschieben Sie eine Spalte nach oben oder unten. Die Datei enthält die Spalten genau in dieser Reihenfolge.
- **Entfernen**: Entfernt die Spalte aus dem Export.

Der Download ist deaktiviert, solange keine Spalten oder keine Zeilen vorhanden sind oder Daten geladen werden.

### Nach Benutzer und Ressource gruppieren (Ressourcen-Nutzung)

Ist diese Option aktiviert, enthalten Vorschau und Datei eine Zeile pro Benutzer und Ressource statt einer Zeile pro Sitzung:

- **Nutzung in Minuten / Stunden**, **Gesamte Sitzungsdauer (ms)** und **Gesamte Betriebsdauer (ms)** addieren die Sitzungen der Zeile. Die gesamte Betriebsdauer bleibt leer, wenn für die Ressource keine Betriebsdaten vorliegen.
- **Sitzungen** zählt die Sitzungen. Eine [auf Projekte aufgeteilte](resources/usage-tracking.md#ab-jetzt-aufteilen) Sitzung zählt einmal.
- **Erste Startzeit (ISO)** und **Letzte Endzeit (ISO)** zeigen, wann die früheste Sitzung begann und die letzte endete.
- Die Zeilen sind nach Ressourcen-Name und danach nach Benutzer sortiert. Sitzungen gelöschter Benutzer bilden eine Zeile pro Ressource.
- Felder, die nur für eine einzelne Sitzung sinnvoll sind (Start- und Endzeiten, Notizen, Aufsicht, Sitzungs-ID, Fortsetzung von Sitzungs-ID), werden nicht angeboten. Eine Spalte mit einem dieser Felder, von Hand oder aus einer Vorlage, wird als **In den aktuellen Daten nicht verfügbar** markiert und bleibt in der Datei leer.

Die Vorschau gruppiert nur die bisher geladenen Zeilen. **CSV herunterladen** lädt vorher alle Seiten, sodass die Datei den ganzen Zeitraum abdeckt. Deaktivieren Sie die Option, um wieder eine Zeile pro Sitzung zu erhalten.

## Vorlagen

Eine Vorlage speichert die komplette Spaltenkonfiguration (Felder, Konstanten, eigene Überschriften, Reihenfolge) unter einem Namen. Vorlagen gehören zu einem Export-Typ und sind für **alle sichtbar**, die den CSV-Export verwenden dürfen. Vorlagennamen sind pro Export-Typ eindeutig. Vorlagen des Exports der Abrechnungstransaktionen werden nur Benutzern angezeigt und zur Bearbeitung angeboten, die diesen Export verwenden dürfen (`resources.reports.export`, `billing.read` und das Abrechnungsmodul); allen anderen bleiben sie verborgen, und die API verweigert den direkten Zugriff.

- **Vorlage auswählen** lädt ihre Spalten in den Editor. **Keine Vorlage (Standardspalten)** stellt die Standardspalten wieder her.
- **Als neue Vorlage speichern** fragt nach einem Namen und speichert die aktuelle Konfiguration.
- **Änderungen speichern** überschreibt die ausgewählte Vorlage mit der aktuellen Konfiguration. Der Name kann vor dem Speichern geändert werden.
- **Vorlage löschen** entfernt die Vorlage nach Bestätigung für alle.

Nach dem Laden einer Vorlage können Sie weiter bearbeiten, ohne zu speichern. Der Download verwendet immer, was Sie aktuell im Editor sehen. Existiert bereits eine Vorlage mit diesem Namen, wird eine Fehlermeldung angezeigt und nichts gespeichert.

> [!NOTE]
> Enthält eine Vorlage ein Feld, das in den aktuellen Daten fehlt (z. B. einen Ressourcen-Metadatenschlüssel, den keine Ressource im gewählten Zeitraum hat), wird die Spalte trotzdem mit ihrer Überschrift und leeren Werten exportiert. Der Editor markiert sie mit _In den aktuellen Daten nicht verfügbar_ und behält sie in der Vorlage.

## Verfügbare Felder

### Ressourcen-Nutzung

| Feld                                     | Beschreibung                                                                                                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ressourcen-ID / Ressourcen-Name          | Die genutzte Ressource                                                                                                                                                  |
| Benutzer-ID / Benutzer-Name              | Der Benutzer der Sitzung                                                                                                                                                |
| **Benutzer-E-Mail**                      | E-Mail-Adresse des Benutzers                                                                                                                                            |
| **Externe Benutzer-ID**                  | Die externe Kennung des Benutzers (z. B. von Ihrem SSO-Anbieter)                                                                                                        |
| Startzeit / Endzeit                      | Passend zu Ihrer Sprache formatiert (auch als ISO-Zeitstempel verfügbar)                                                                                                |
| Nutzung in Minuten / Stunden             | Dauer der Sitzung                                                                                                                                                       |
| Exakte Sitzungsdauer (ms)                | Sitzungsdauer in Millisekunden                                                                                                                                          |
| Betriebsdauer (ms, Sitzung)              | Der Sitzung zugeordnete Betriebszeit (sofern Betriebsdaten vorliegen)                                                                                                   |
| Status der Betriebsdaten                 | Ob die Betriebsdauer final, vorläufig oder nicht verfügbar ist                                                                                                          |
| Start-Notizen / End-Notizen              | Notizen zu Beginn und Ende der Sitzung                                                                                                                                  |
| Aufsicht-ID / Aufsicht-Name              | Der beaufsichtigende Benutzer, falls vorhanden                                                                                                                          |
| **Aufsicht-E-Mail**                      | E-Mail-Adresse des beaufsichtigenden Benutzers                                                                                                                          |
| Sitzungs-ID                              | Die ID des Nutzungseintrags                                                                                                                                             |
| Fortsetzung von Sitzungs-ID (Aufteilung) | Die ID des vorherigen Abschnitts bei einem Eintrag, der durch eine [Aufteilung auf Projekte](resources/usage-tracking.md#ab-jetzt-aufteilen) entstanden ist; sonst leer |
| **Ressourcen-Metadaten: \<Schlüssel\>**  | Ein Feld für jeden Metadatenschlüssel, der bei den Ressourcen der geladenen Zeilen vorkommt                                                                             |

Ist **Nutzung nach Benutzer und Ressource gruppieren** aktiviert, bietet der Export zusätzlich **Sitzungen**, **Erste Startzeit (ISO)** und **Letzte Endzeit (ISO)** und lässt die Felder pro Sitzung weg (siehe Nach Benutzer und Ressource gruppieren oben).

### Ressourcen-Stundenübersicht

Eine Zeile pro Ressource: jede Ressource mit mindestens einer Nutzungssitzung oder einem aufgezeichneten Betriebsintervall, das den gewählten Zeitraum überlappt, auch inzwischen gelöschte Ressourcen. Damit vergleichen Sie **Personenstunden** mit **Maschinenstunden** (siehe [Maschinenstunden und Personenstunden](resources/usage-tracking.md#maschinenstunden-und-personenstunden)).

| Feld                                       | Beschreibung                                                                                                                                                                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ressourcen-ID / Ressourcen-Name            | Die Ressource                                                                                                                                                                                                                  |
| Sitzungen                                  | Anzahl der Nutzungssitzungen, die den Zeitraum überlappen; eine [auf Projekte aufgeteilte](resources/usage-tracking.md#ab-jetzt-aufteilen) Sitzung zählt einmal                                                                |
| Personenstunden                            | Die Dauern aller Sitzungen addiert. Gleichzeitige Sitzungen zählen jeweils einzeln                                                                                                                                             |
| Maschinenstunden mit Sitzung               | Zeit, in der mindestens eine Sitzung lief. Überlappende Sitzungen zählen einmal                                                                                                                                                |
| Maschinenlaufzeit (Stunden)                | Zeit, in der die Maschine als laufend aufgezeichnet wurde, mit oder ohne Sitzung. Leer, wenn die Ressource keine Betriebsdaten hat                                                                                             |
| Laufzeit außerhalb einer Sitzung (Stunden) | Der Teil der Laufzeit ohne Sitzung (standardmäßig nicht ausgewählt). Leer, wenn die Ressource keine Betriebsdaten hat                                                                                                          |
| Status der Betriebsdaten                   | _Vorläufig_, wenn der Zeitraum noch nicht beendet ist und sich die Werte daher noch ändern können. _Nicht verfügbar_ ohne Betriebsdaten. Beides, getrennt durch `;`, wenn beides zutrifft; leer, wenn die Werte endgültig sind |
| **Ressourcen-Metadaten: \<Schlüssel\>**    | Ein Feld für jeden Metadatenschlüssel, der bei den Ressourcen der geladenen Zeilen vorkommt                                                                                                                                    |

Die Stunden sind Dezimalzahlen, passend zu Ihrer Sprache formatiert. Der Export ist auf `resources.reports.export` beschränkt; ohne diese Berechtigung wird die Anfrage abgelehnt.

> [!IMPORTANT]
> **Die beiden Ressourcen-Exporte behandeln den Zeitraum unterschiedlich; ihre Summen sind daher nicht direkt vergleichbar.**
>
> - **Ressourcen-Nutzung** enthält die Sitzungen, die im Zeitraum **beginnen**, jeweils mit ihrer **vollen** Dauer, auch wenn sie nach dem Zeitraum enden.
> - **Ressourcen-Stundenübersicht** **beschneidet** jede Sitzung und jedes Betriebsintervall auf den Zeitraum (und bei Zeiträumen, die in der Zukunft enden, auf die aktuelle Zeit). Eine Sitzung, die vor dem Zeitraum begann, zählt erst ab dem Beginn des Zeitraums.
>
> Eine Sitzung, die über das Ende des Zeitraums hinausgeht, wird im Nutzungs-Export daher vollständig, in der Übersicht aber nur teilweise gezählt. Der Nutzungs-Export enthält immer Personenzeit; eine Zeile pro Sitzung (oder pro Benutzer und Ressource, wenn gruppiert), parallele Sitzungen werden nicht zusammengefasst.

### Abrechnungstransaktionen

| Feld                                                                    | Beschreibung                                                                |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| ID, Erstellt am, Betrag, Status, Externe Referenz                       | Die Transaktion                                                             |
| Benutzer, **Benutzer-ID**, **Benutzer-E-Mail**, **Externe Benutzer-ID** | Der belastete Benutzer                                                      |
| Ausgelöst von, **E-Mail (ausgelöst von)**                               | Der Benutzer, der die Transaktion ausgelöst hat                             |
| Ressource / Nutzung                                                     | Name der Ressource der zugehörigen Nutzung                                  |
| Erstattung von / Korrektur von                                          | IDs zugehöriger Transaktionen                                               |
| Positionen                                                              | Rechnungspositionen                                                         |
| **Ressourcen-Metadaten: \<Schlüssel\>**                                 | Ein Feld für jeden Metadatenschlüssel der Ressource der zugehörigen Nutzung |

Werte der Ressourcen-Metadaten werden als Text geschrieben. Objekte und Listen werden als JSON geschrieben.

> [!NOTE]
> Reguläre Benutzer-Endpunkte geben keine E-Mail-Adressen aus; nur die Daten des CSV-Exports enthalten sie. Wer den Abrechnungs-Export verwenden darf (siehe oben), sind im Abrechnungs-Export die E-Mail-Felder gefüllt.

## Format der CSV-Datei

- Spalten werden durch ein Semikolon (`;`), Zeilen durch einen Zeilenumbruch getrennt. Das Trennzeichen ist nicht konfigurierbar.
- Zellen und Überschriften mit Semikolon, doppeltem Anführungszeichen oder Zeilenumbruch werden in doppelte Anführungszeichen gesetzt. Doppelte Anführungszeichen innerhalb einer Zelle werden verdoppelt (`"` wird zu `""`), wie es Tabellenkalkulationen erwarten.
- Fehlende Werte werden als leere Zellen geschrieben.
- Werte werden unverändert geschrieben, auch wenn sie mit `=`, `+`, `-` oder `@` beginnen, damit Zielsysteme die Originaldaten erhalten.

> [!WARNING]
> Einige Felder enthalten von Benutzern eingegebenen Text (zum Beispiel Sitzungsnotizen, Benutzernamen oder Ressourcen-Metadaten). Eine Tabellenkalkulation kann einen solchen Wert als Formel auswerten. Öffnen Sie Exporte nur in einer vertrauenswürdigen Tabellenkalkulation und aktivieren Sie dafür keine externen Inhalte oder Makros.

> [!TIP]
> Sie können die CSV-Datei in Tabellenkalkulationsprogrammen wie Microsoft Excel, Google Sheets oder LibreOffice Calc zur weiteren Analyse öffnen.

## Siehe auch

- [Nutzungsverfolgung](resources/usage-tracking.md)
- [Ressourcen](resources/overview.md)
