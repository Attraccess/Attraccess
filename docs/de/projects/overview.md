# Projekte

<!-- llms-description: Projekte bündeln Sitzungen an verschiedenen Maschinen, damit Sie Stunden und Kosten einer Arbeit sehen, allein oder im Team. -->

Ein Projekt bündelt Ihre Arbeit an verschiedenen Maschinen. Sie sehen auf einen Blick, wie viele Stunden und wie viel Geld hineingeflossen sind, allein oder gemeinsam mit anderen.

![Die Seite eines Projekts mit Sitzungen, Personenstunden, Maschinenstunden, Ausgaben und zwei Diagrammen](../../_media/app/de/projects-details.webp)

```mermaid
flowchart LR
  accTitle: So kommen Sitzungen in ein Projekt
  A[Projekt erstellen] --> B[Bei Bedarf andere einladen]
  B --> C[Beim Start an der Maschine wählen]
  C --> D[Stunden und Kosten sehen]
```

## Ihre Projekte

Öffnen Sie **Projekte** in der Seitenleiste. Die Liste zeigt Ihre eigenen Projekte und die, zu denen Sie eingeladen wurden. Klicken Sie auf eine Zeile, um ein Projekt zu öffnen.

![Die Liste der Projekte mit Suchfeld und Filter](../../_media/app/de/projects-list.webp)

- Mit **Projekt erstellen** [legen Sie ein Projekt an](projects/creating-projects.md).
- [Archivierte](projects/creating-projects.md#projekt-archivieren) Projekte erscheinen, wenn Sie **Archivierte Projekte** auf **Anzeigen** stellen.

> [!NOTE]
> Nur der Besitzer und die eingeladenen Mitglieder sehen ein Projekt. Auch Administratoren sehen fremde Projekte nicht.

## Nutzung mit Projekten verknüpfen

Wählen Sie das Projekt unter **Projekt**, bevor Sie auf **Ressource verwenden** klicken. Vergessen oder falsch gewählt? Sie können es [während der Sitzung wechseln](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln) oder später in der Historie.

Das Projekt bezahlt die Sitzung nicht. Sie wird weiterhin der Person berechnet, die die Maschine genutzt hat.

## Nutzungsstatistiken

| Angabe               | Bedeutung                                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------- |
| **Sitzungen**        | Abgeschlossene Sitzungen des Projekts                                                         |
| **Personenstunden**  | Alle Sitzungen zusammengezählt                                                                |
| **Maschinenstunden** | Zeit, in der mindestens eine Sitzung des Projekts lief. Gleichzeitige Sitzungen zählen einmal |
| **Ausgaben**         | Was die Sitzungen gekostet haben                                                              |

Darunter finden Sie ein Diagramm mit Stunden und Kosten pro Tag, die **Top-Ressourcen** und die **Nutzungshistorie** mit allen Sitzungen der Mitglieder. Den Unterschied zwischen den beiden Stundenarten erklärt [Maschinenstunden und Personenstunden](resources/usage-tracking.md#maschinenstunden-und-personenstunden).

## Siehe auch

- [Projekte erstellen](projects/creating-projects.md)
- [Im Team arbeiten](projects/team-management.md)
