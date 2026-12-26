# Formulare erstellen

<!-- llms-description: Formulare anlegen, ändern und löschen, Felder einrichten, Ausnahmen für eine Maschine festlegen und Antworten lesen. -->

Ein Formular stellt beim Start oder am Ende einer Sitzung die richtigen Fragen. So wird keine Sicherheitsprüfung vergessen, und Sie erfahren, wie viel Material verbraucht wurde. Fragen Sie so wenig wie möglich: [unser Rat](best-practices/machines.md#formulare).

Sie benötigen die Berechtigung **Ressourcen bearbeiten**.

![Der Formular-Editor mit den Momenten, dem Geltungsbereich und einer Live-Vorschau der Felder](../../_media/app/de/forms-editor.webp)

## Neues Formular anlegen

1. Öffnen Sie **Geräte** → **Formulare** in der Seitenleiste.
2. Klicken Sie auf **Neues Formular**.
3. Geben Sie einen **Formularnamen** ein. Er steht über den Fragen.
4. Schalten Sie unter **Standardwerte: wann dieses Formular erforderlich ist** die Momente ein, in denen es erscheinen soll.
5. Wählen Sie unter **Geltungsbereich**, [wo das Formular gilt](forms/overview.md#wo-ein-formular-gilt).
6. Klicken Sie für jede Frage auf **Feld hinzufügen** und prüfen Sie die **Live-Vorschau**.
7. Klicken Sie auf **Formular speichern**.

Sie können auch an einer Maschine beginnen: **Einstellungen** → **Formulare** → **Neues Formular**. Das Formular gilt dann für diese Maschine.

## Felder einrichten

Jedes Feld hat eine **Beschriftung** (Ihre Frage), einen **Typ** und bei Bedarf eine **Beschreibung**, die beim Antworten hilft. Bei einem **Pflichtfeld** geht es ohne Antwort nicht weiter. Ziehen Sie ein Feld an seinem Griff, um es zu verschieben.

| Typ               | Einstellungen                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| **Text**          | **Platzhaltertext** und **Mehrzeilige Eingabe erlauben** für längere Antworten                          |
| **Zahl**          | **Minimaler Wert**, **Maximaler Wert** und **Schrittweite**                                             |
| **Ja / Nein**     | Keine. Die Beschriftung steht neben dem Schalter, zum Beispiel „Ich habe die Sicherheitsregeln gelesen“ |
| **Einzelauswahl** | **Option hinzufügen** für jeden Eintrag der Liste                                                       |
| **Bild**          | **Max. Bilder**, von 1 bis 10                                                                           |

Eine Zahl unter dem **Minimalen Wert** oder über dem **Maximalen Wert** wird nicht angenommen, weder in der Web-App noch am Leser. Die Web-App und Leser ab Firmware 2.32.0 nennen den erlaubten Bereich, zum Beispiel „Bitte eine Zahl von 1 bis 10 eingeben“. Die beiden Werte selbst sind erlaubt. Die **Schrittweite** ist nur eine Eingabehilfe.

> [!TIP]
> Sollen Personen etwas bestätigen? Verwenden Sie ein Feld vom Typ **Ja / Nein** und machen Sie es zum **Pflichtfeld**. Dann geht es nur mit **Ja** weiter.

## Fotos

In der Web-App tippen Personen auf **Foto aufnehmen** oder **Hochladen**. Am Touch-Leser scannen sie einen QR-Code und fotografieren mit dem Smartphone, ohne sich anzumelden. Der Code gilt höchstens 15 Minuten und nur, solange das Formular am Leser offen ist.

> [!WARNING]
> Fotos können Personen zeigen. Sehen können sie nur die Person, die das Foto gesendet hat, und Personen mit **Ressourcen bearbeiten**. Attraccess entfernt versteckte Angaben wie den Aufnahmeort, aber nicht, was auf dem Bild zu sehen ist.

- Das Smartphone muss die **Anwendungs-URL** aus Ihren [Einstellungen](settings/overview.md) erreichen.
- Fotos brauchen Platz auf Ihrem Server und gehören in Ihre [Datensicherung](installation/backup-restore.md). Sie bleiben so lange erhalten wie die Antworten.

## Formular ändern

Öffnen Sie **Geräte** → **Formulare** und klicken Sie auf das Formular. Ihre Änderungen gelten überall, wo das Formular verwendet wird, auch an den Lesern. Bereits gegebene Antworten ändern sich nicht.

![Die Liste der Formulare mit Geltungsbereich und Anzahl der Maschinen](../../_media/app/de/forms-list.webp)

- **Anderer Geltungsbereich:** Sie können ihn jederzeit ändern, zum Beispiel von einer Maschine auf eine Gruppe. Die Antworten bleiben erhalten. [Ausnahmen](#ausnahmen-für-eine-maschine) für Maschinen, die nicht mehr dazugehören, werden entfernt.
- **Feld löschen:** **Feld löschen** entfernt es ohne Rückfrage. Endgültig ist das erst, wenn Sie auf **Formular speichern** klicken. Alte Antworten bleiben erhalten.

## Ausnahmen für eine Maschine

Eine Maschine kann ein Formular anders verwenden als die übrigen:

1. Öffnen Sie die Maschine und dann **Einstellungen** → **Formulare**.
2. Schalten Sie das Formular mit dem Schalter für diese Maschine aus.
3. Oder wählen Sie für jeden Moment **Erben** (wie im Formular festgelegt), **Erforderlich** oder **Nicht erforderlich**.

![Die Formulare einer Maschine mit einem Schalter und einer Auswahl für jeden Moment](../../_media/app/de/forms-resource.webp)

## Antworten lesen

Öffnen Sie das Formular und den Tab **Einreichungen**. Klicken Sie auf eine Zeile, um Antworten und Fotos zu sehen. **Zurück** und **Weiter** führen durch die Liste, und ein Filter zeigt nur eine Ressource.

## Formular löschen

1. Öffnen Sie das Formular.
2. Öffnen Sie das Menü **⋮** und wählen Sie **Löschen**.
3. Bestätigen Sie.

Das Formular gilt dann für keine Maschine mehr. Die Antworten bleiben erhalten und sind weiter in der Nutzungshistorie zu sehen.

> [!NOTE]
> Wenn Sie eine [Gruppe](resources/resource-groups.md) löschen, werden auch die Formulare dieser Gruppe gelöscht. Ihre Antworten bleiben ebenfalls erhalten.

## Siehe auch

- [Was Formulare können](forms/overview.md)
- [Antworten in Flows verwenden](flows/overview.md)
