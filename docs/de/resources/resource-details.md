# Detailseite

<!-- llms-description: Rundgang über die Seite einer Ressource: Sitzung starten und beenden, Handlungsbedarf sehen und Verlauf, Personen, Wartung und Einstellungen öffnen. -->

Jede Ressource hat ihre eigene Seite. Das Wichtigste steht zuerst: eine Sitzung starten oder beenden. Darunter und daneben finden Sie alles andere über die Maschine.

![Die Seite eines Lasercutters, wie Verantwortliche sie sehen: links die Schaltfläche zum Starten, rechts offene Aufgaben und Kacheln](../../_media/app/de/resources-detail.webp)

## Was Sie wo finden

| Stelle            | Was dort steht                                                                                | Wer es sieht                                                           |
| ----------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Oben**          | Name, Status, Preis, nächste Buchung und nächste Wartung                                      | Alle                                                                   |
| **Übersicht**     | Sitzung, Dokumentation, eigene Sitzungen; für Verantwortliche auch offene Aufgaben            | Alle                                                                   |
| **Verlauf**       | [Alle Sitzungen](resources/usage-tracking.md#nutzungshistorie)                                | Alle, manche nur ihre eigenen Sitzungen                                |
| **Personen**      | [Einweisungen](resources/introductions.md) und Rollen                                         | Einweiser, **Ressourcen bearbeiten**, **Ressourcen-Zugriff verwalten** |
| **Wartung**       | [Anfragen, geplante Wartungen und Zeitpläne](resources/maintenance.md)                        | Wer die Wartung verwaltet                                              |
| **Einstellungen** | [Alle Einstellungen](resources/creating-resources.md#einstellungen-ändern)                    | **Ressourcen bearbeiten**                                              |
| Menü **⋮**        | An das [Dashboard](end-user/dashboard.md) anheften, [QR-Code](resources/qr-codes.md), löschen | Anheften: alle. Das Übrige: nur mit der Berechtigung dafür             |

## Eine Sitzung starten und beenden

Die erste Karte zeigt immer, was gerade möglich ist:

| Die Karte zeigt                          | Bedeutung                                                                                                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ressource verwenden**                  | Die Maschine ist frei                                                                                                                                                |
| **Sitzung beenden**                      | Sie nutzen sie gerade. Kosten, Zähler und [automatisches Ende](resources/usage-tracking.md#automatisches-stoppen-und-sitzung-verlängern) stehen ebenfalls hier       |
| **Ressource wird derzeit verwendet von** | Jemand anderes nutzt sie. Sie können die Person kontaktieren oder, falls erlaubt, die [**Ressource übernehmen**](resources/creating-resources.md#Übernahme-erlauben) |
| **In Benutzung 2/4**                     | Eine [gemeinsam genutzte Maschine](resources/usage-tracking.md#gemeinsam-genutzte-maschinen-parallele-sitzungen) mit freien Plätzen                                  |
| **Sie brauchen zuerst eine Einweisung**  | Ihnen fehlt eine [Einweisung](resources/introductions.md#um-eine-einweisung-bitten)                                                                                  |
| **In Wartung**                           | Niemand kann starten, bis die [Wartung](resources/maintenance.md) erledigt ist                                                                                       |
| **Start nicht möglich**                  | Die Einrichtung ist unvollständig. Verantwortliche sehen den Grund und die Lösung                                                                                    |

Auf derselben Karte steht **Problem melden**. Wer die Wartung verwaltet, sieht stattdessen **Sofort-Wartung**. Auch Schaltflächen aus Ihren [Flows](flows/overview.md) erscheinen hier.

## Betrieb dieser Maschine

Diesen Teil sehen nur Personen, die sich um die Maschine kümmern. **Handlungsbedarf** zeigt, was nicht stimmt oder fällig ist, das Dringendste zuerst, jeweils mit einer Schaltfläche zur Lösung. Zum Beispiel:

- eine offene [Wartungsanfrage](resources/maintenance.md#wartungsanfragen) oder eine Wartung in den nächsten 7 Tagen
- ein [Gerät](devices/overview.md#geräte-auf-der-ressourcenseite), das nicht erreichbar ist, oder ein Geräteproblem, das die Maschine sperrt. Ist es behoben, können Sie auf **Als gesund markieren** klicken
- ein [gestoppter Flow](flows/flow-editor.md#ein-gestoppter-flow)
- eine fehlende Einrichtung, die Sitzungen verhindert

Die Kacheln darunter zeigen die wichtigste Angabe und öffnen die Details:

| Kachel            | Zeigt                                                                    | Wer sie sieht                                               |
| ----------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| **Zähler**        | [Zähler](flows/energy-metering.md) und ihre Werte                        | **Ressourcen bearbeiten**                                   |
| **Geräte**        | Geräte aus den Flows der Maschine                                        | **Ressourcen bearbeiten**                                   |
| **Wartung**       | Offene Anfragen, nächste Wartung, Fortschritt der Zeitpläne              | Wer die Wartung verwaltet                                   |
| **Preise**        | Was eine Sitzung kostet                                                  | **Ressourcen bearbeiten** oder wer die Abrechnung verwaltet |
| **Personen**      | Wie viele Personen eingewiesen sind                                      | Wie beim Tab **Personen**                                   |
| **Nutzung**       | Sitzungen und Stunden in diesem Monat                                    | Wer die Ressource oder ihre Wartung verwaltet               |
| **Einstellungen** | Alle Einstellungen, auch die [Dokumentation](resources/documentation.md) | **Ressourcen bearbeiten**                                   |

Teile, die das Abrechnungs- oder Wartungsmodul brauchen, fehlen ohne diese Lizenz.

## Auf dem Smartphone

Die Karte für die Sitzung steht zuerst und in voller Größe. Alles andere erscheint als kleine Karten, die sich vom unteren Bildschirmrand aus öffnen.

## Siehe auch

- [Ressourcen anlegen und einrichten](resources/creating-resources.md)
- [Ressourcen nutzen](end-user/using-resources.md): die Anleitung für Nutzer
