# Ressourcengruppen

<!-- llms-description: Wie Gruppen ähnliche Ressourcen bündeln, sodass Personen, Einweisungen und Formulare für alle auf einmal gelten. -->

Eine Gruppe bündelt Ressourcen, die zusammengehören, zum Beispiel alle 3D-Drucker. Sie weisen eine Person einmal ein, und sie darf jede Maschine der Gruppe nutzen.

```mermaid
flowchart LR
  accTitle: Eine Einweisung für die ganze Gruppe
  A[Person] -->|eine Einweisung| B[Gruppe: 3D-Drucker]
  B --> C[Drucker 1]
  B --> D[Drucker 2]
  B --> E[Später ergänzter Drucker]
```

Um Gruppen zu verwalten, benötigen Sie die Berechtigung **Ressourcen bearbeiten**.

## Gruppe erstellen

1. Öffnen Sie eine beliebige Ressource und dann **Einstellungen** → **Gruppen**.
2. Klicken Sie auf **Neue Gruppe**.
3. Geben Sie einen **Namen** und bei Bedarf eine Beschreibung ein.
4. Wenn Einweisungen für diese Gruppe ablaufen sollen, füllen Sie die **Nachschulungspflicht** aus. Sie funktioniert wie unter [Nachschulung](resources/introductions.md#nachschulung) beschrieben.
5. Klicken Sie auf **Gruppe erstellen**.

> [!NOTE]
> Legen Sie die Nachschulungspflicht jetzt fest. Auf der Seite der Gruppe können Sie sie später nicht einstellen.

## Ressource zu Gruppe hinzufügen

1. Öffnen Sie die Ressource und dann **Einstellungen** → **Gruppen**.
2. Klicken Sie in der Zeile der Gruppe auf **Hinzufügen**. **Entfernen** nimmt die Ressource wieder heraus.

Eine Ressource kann zu mehreren Gruppen gehören.

![Die Gruppen einer Ressource: eine Tabelle mit den Schaltflächen Hinzufügen und Entfernen](../../_media/app/de/resources-groups.webp)

Wenn Sie eine Ressource hinzufügen oder entfernen, ändert sich sofort:

- **Zugang:** Personen, die nur über die Gruppe eingewiesen sind, dürfen die Ressource ab jetzt nutzen oder nicht mehr nutzen.
- **Formulare:** Die [Formulare der Gruppe](forms/overview.md#wo-ein-formular-gilt) gelten ab jetzt für sie oder nicht mehr.

## Gruppen verwalten

Öffnen Sie die Gruppe über das Zahnrad an ihrem Kasten auf der Seite **Ressourcen** oder über **Gruppe öffnen** im Menü **⋮** der Tabelle oben.

![Die Seite einer Gruppe mit Name, Sichtbarkeit und Personen](../../_media/app/de/resources-group-page.webp)

- **Details:** Name und Beschreibung. Klicken Sie auf **Änderungen speichern**.
- **Personen & Berechtigungen:** Weisen Sie Personen für die ganze Gruppe ein oder ernennen Sie Einweiser und Wartende. Das funktioniert wie auf dem [Tab Personen einer Ressource](resources/introductions.md#einweisung-erteilen).

### Eine Gruppe ausblenden

Schalten Sie **Vor Benutzern verbergen, die nicht Teil dieser Gruppe sind** ein, wenn eine Gruppe nicht für alle wichtig ist. Ihr Kasten verschwindet dann von der Seite **Ressourcen** dieser Personen. Eingewiesene, Einweiser und Wartende der Gruppe und Personen mit **Ressourcen bearbeiten** sehen sie weiterhin.

> [!NOTE]
> Das räumt nur die Liste auf. Wer eine Maschine sehen und nutzen darf, bestimmen die [Einweisungen](resources/introductions.md) und die [Sichtbarkeit der Maschinenliste](settings/overview.md#sichtbarkeit-der-maschinenliste).

### Eine Gruppe löschen

Klicken Sie auf der Seite der Gruppe auf **Gruppe löschen** und bestätigen Sie.

> [!WARNING]
> Das lässt sich nicht rückgängig machen. Die Ressourcen bleiben, aber Personen, die nur über die Gruppe eingewiesen sind, können sie nicht mehr nutzen. Formulare der Gruppe werden gelöscht, bereits gegebene Antworten bleiben erhalten.

## Siehe auch

- [Einweisungen](resources/introductions.md)
- [Formulare](forms/overview.md)
