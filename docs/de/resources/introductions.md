# Einweisungen

<!-- llms-description: Wie Personen eine Maschine nutzen dürfen: Einweisungen erteilen und entziehen, Einweiser, Sammeleinweisung, Beaufsichtigung und Nachschulung. -->

Mit einer Einweisung bestätigen Sie, dass jemand eine Maschine sicher bedienen kann. Ohne sie kann niemand eine Sitzung starten.

```mermaid
flowchart TD
  accTitle: Von nicht eingewiesen zu darf die Maschine nutzen
  A[Nicht eingewiesen] -->|fragt an| B[Einweiser erklärt die Maschine]
  B -->|erteilt die Einweisung| C[Darf die Maschine nutzen]
  A -->|arbeitet unter Aufsicht| D[Genug beaufsichtigte Sitzungen]
  D -->|automatisch| C
  C -->|Nachschulung fällig| B
```

## Einweisung erteilen

Sie müssen Einweiser der Ressource sein oder die Berechtigung **Ressourcen-Zugriff verwalten** haben.

1. Öffnen Sie die Ressource und den Tab **Personen**.
2. Klicken Sie auf **Einweisung gewähren**.
3. Wählen Sie den **Benutzer**. Wenn Sie möchten, schreiben Sie einen Kommentar, zum Beispiel „Sicherheitseinweisung am 15. März“.
4. Klicken Sie auf **Bestätigen**. Die Person wird benachrichtigt.

![Der Tab Personen: alle, die die Maschine nutzen dürfen, mit ihrer Rolle und der Art der Einweisung](../../_media/app/de/resources-people.webp)

Sie können Personen auch [am Attractap-Touch-Leser einweisen](attractap/using-the-reader.md#am-leser-einweisen), mit deren Karte.

## Viele Personen auf einmal einweisen

Nach einer Sicherheitseinweisung für viele Personen tragen sich alle selbst mit dem Smartphone ein:

1. Klicken Sie auf dem Tab **Personen** auf **Einweisung gewähren** und wählen Sie **Sammeleinweisung (QR-Code)**.
2. Wenn auch Karten möglich sein sollen, schalten Sie die Option für den Leser ein und wählen Sie einen Leser.
3. Klicken Sie auf **Starten** und zeigen Sie den Bildschirm allen, zum Beispiel über einen Beamer.
4. Alle scannen den QR-Code, melden sich an und geben den sechsstelligen Code ein. Ihre Namen erscheinen in der Liste.
5. Klicken Sie auf **Sammeleinweisung beenden**, wenn alle dabei sind.

![Eine laufende Sammeleinweisung mit dem QR-Code, dem sechsstelligen Code und der verbleibenden Zeit](../../_media/app/de/resources-mass-introduction.webp)

Der QR-Code gilt 15 Minuten. Der sechsstellige Code ändert sich alle 15 Sekunden, damit nur Anwesende teilnehmen können. Als Einweiser werden Sie eingetragen.

## Um eine Einweisung bitten

Wer nicht eingewiesen ist, sieht auf der Seite der Maschine **Sie brauchen zuerst eine Einweisung** und die Namen der Einweiser. **… fragen** oder **Die Einweiser fragen** öffnet eine Unterhaltung mit einer fertigen Nachricht. **Zuerst die Sicherheitsregeln lesen** öffnet die [Dokumentation](resources/documentation.md).

![Die Seite einer Maschine für jemanden ohne Einweisung, mit der Schaltfläche, um den Einweiser zu fragen](../../_media/app/de/resources-introduction-needed.webp)

Gibt es mehrere Einweiser, führen sie alle eine gemeinsame Unterhaltung mit der Person. Nur die Beteiligten können sie lesen. Auch [am Touch-Leser](attractap/using-the-reader.md#eine-einweisung-anfragen) kann man fragen.

## Rollen

|                                     | Eingewiesene Person | Wartender | Einweiser |  Ressourcen-Verwalter   |
| ----------------------------------- | :-----------------: | :-------: | :-------: | :---------------------: |
| Maschine nutzen                     |         Ja          |    Ja     |    Ja     |           Ja            |
| Wartung starten und beenden         |                     |    Ja     |    Ja     |           Ja            |
| Sitzungen anderer beenden           |                     |    Ja     |    Ja     |           Ja            |
| Einweisungen erteilen und entziehen |                     |           |    Ja     |           Ja            |
| Andere beaufsichtigen               |                     |           |    Ja     | Nur wenn auch Einweiser |
| Einweiser und Wartende ernennen     |                     |           |           |           Ja            |

Einweiser und Wartende ernennen Sie für eine Ressource oder für eine [Gruppe](resources/resource-groups.md):

1. Öffnen Sie den Tab **Personen**.
2. Klicken Sie auf **Als Einweiser ernennen** oder **Als Wartenden ernennen**.
3. Wählen Sie die Person und klicken Sie auf **Bestätigen**.

## Einweisungen für eine Gruppe

Sie können Personen für eine ganze [Ressourcengruppe](resources/resource-groups.md) einweisen, zum Beispiel für alle 3D-Drucker. Sie dürfen dann jede Ressource darin nutzen, auch später hinzugefügte. Auf dem Tab **Personen** einer Ressource steht **Eingewiesen über …** bei ihnen.

> [!NOTE]
> Wenn Sie eine Ressource aus der Gruppe nehmen, können Personen, die nur über die Gruppe eingewiesen sind, sie nicht mehr nutzen.

### Wenn jemand eine Ressource verpasst hat

Eine Einweisung für eine Gruppe gilt immer für die ganze Gruppe: Sie können nicht eine Ressource für eine Person ausnehmen. Auch das Widerrufen der direkten Einweisung in diese Ressource hilft nicht, weil die Gruppen-Einweisung weiter zählt. Gehen Sie stattdessen so vor:

- **Es betrifft eine Person:** Weisen Sie sie einzeln in die anderen Ressourcen ein, nicht in die Gruppe. Hat sie die Gruppe schon? Dann gewähren Sie zuerst die einzelnen Ressourcen und widerrufen danach die Gruppen-Einweisung. Ressourcen, die später in die Gruppe kommen, sind nicht dabei.
- **Es passiert oft bei derselben Ressource:** Nehmen Sie diese Ressource aus der Gruppe und weisen Sie getrennt in sie ein. Für gefährliche Ressourcen ist das ohnehin besser.

Hat die Person die Einweisung nachgeholt, weisen Sie sie in die Gruppe ein. All das geht an einer Stelle auf der [Seite der Person](#einweisungen-einer-person).

## Einweisungen einer Person

Öffnen Sie unter **Benutzer** eine Person. **Was darf … nutzen?** zeigt, in wie viele Ressourcen sie eingewiesen ist, und listet die [Ressourcengruppen](resources/resource-groups.md). Jede Gruppe hat einen Status: **Nachschulung fällig**, **Ganze Gruppe**, **Einige Ressourcen**, **Alle Ressourcen** (jede einzeln) oder **Keine**. Gruppen mit fälliger Nachschulung stehen oben.

- Öffnen Sie eine Gruppe, um ihre Ressourcen zu sehen, mit dem Datum der Einweisung oder **Gewähren**, wo sie fehlt.
- **Ganze Gruppe gewähren** weist die Person in die Gruppe ein. **Erneuern** gewährt eine fällige Einweisung erneut; tun Sie das nach der Nachschulung.
- Das Menü **⋮** zeigt den Verlauf und widerruft eine Einweisung oder gewährt sie erneut.
- **Ressource suchen** durchsucht Ressourcen und Gruppennamen und sagt, warum die Person jede nutzen darf oder nicht: direkt eingewiesen, über eine Gruppe, widerrufen, Nachschulung fällig oder als Einweiser oder Wartender.
- **Einweisungen gewähren** weist die Person in mehrere Gruppen und Ressourcen auf einmal ein.

Wer die Berechtigung **Ressourcen bearbeiten** hat, darf jede Ressource ohne Einweisung nutzen; die Seite sagt das.

## Einweisung entziehen

1. Öffnen Sie auf dem Tab **Personen** das Menü **⋮** in der Zeile der Person.
2. Wählen Sie **Einweisung widerrufen** oder, wenn die Person auch über eine Gruppe eingewiesen ist, **Direkte Einweisung widerrufen**.
3. Schreiben Sie bei Bedarf einen Kommentar und bestätigen Sie.

> [!WARNING]
> Die Person kann ab sofort keine neuen Sitzungen starten. Eine laufende Sitzung geht weiter.

Im selben Menü finden Sie **Einweisung erneut gewähren**, **Einweiser-Status entziehen** und **Wartenden-Status entziehen**. **Verlauf anzeigen** zeigt, wer die Einweisung wann erteilt oder entzogen hat, mit Kommentar.

## Beaufsichtigungsmodus

Manche Maschinen sind zu gefährlich, um allein daran zu arbeiten, andere lernt man am besten mit jemandem neben sich. In beiden Fällen können Sie eine zweite Person im Raum verlangen. Das stellen Sie unter **Einstellungen** → **Beaufsichtigung** ein.

![Die Einstellungen zur Beaufsichtigung mit den drei Modi und der automatischen Einweisung](../../_media/app/de/resources-supervision.webp)

| Modus                            | Eingewiesene Personen  | Alle anderen                |
| -------------------------------- | ---------------------- | --------------------------- |
| **Einweisung erforderlich**      | Dürfen allein starten  | Können nicht starten        |
| **Beaufsichtigung erlaubt**      | Dürfen allein starten  | Dürfen mit Aufsicht starten |
| **Beaufsichtigung erforderlich** | Brauchen eine Aufsicht | Brauchen eine Aufsicht      |

Beaufsichtigen können nur Einweiser der Ressource oder ihrer Gruppe. So startet eine beaufsichtigte Sitzung:

```mermaid
sequenceDiagram
  accTitle: So startet eine beaufsichtigte Sitzung
  participant P as Person
  participant A as Attraccess
  participant E as Einweiser
  P->>A: Startet die Maschine
  A->>P: Wer beaufsichtigt Sie?
  P->>A: Wählt Einweiser oder Leser
  A->>E: Bittet um Freigabe
  E->>A: Gibt frei oder legt die Karte am Leser auf
  A->>P: Sitzung beginnt
```

Der Einweiser hat 30 Sekunden Zeit. Danach kann die Person erneut fragen. In der Historie steht, wer die Sitzung beaufsichtigt hat.

### Automatische Einweisung

Nach genügend beaufsichtigten Sitzungen kann Attraccess Personen automatisch einweisen:

1. Öffnen Sie **Einstellungen** → **Beaufsichtigung**.
2. Tragen Sie unter **Beaufsichtigte Sitzungen bis zur Einweisung** eine Zahl ein. Leer schaltet die Funktion aus.
3. Wählen Sie unter **Einweisung erteilen für** entweder **Diese Ressource** oder **Eine Ressourcengruppe**. Bei einer Gruppe zählen beaufsichtigte Sitzungen an allen ihren Ressourcen.
4. Klicken Sie auf **Änderungen speichern**.

## Nachschulung

Was man nicht benutzt, vergisst man, und manche Vorschriften verlangen regelmäßige Schulungen. Einweisungen können deshalb ablaufen, zum Beispiel nach einem Jahr oder wenn jemand die Maschine lange nicht genutzt hat. Öffnen Sie **Einstellungen** → **Nachschulung**:

![Die Einstellungen zur Nachschulung: Tage seit der Einweisung, Tage ohne Nutzung und ob der Zugriff gesperrt wird](../../_media/app/de/resources-retraining.webp)

- **Nachschulung nach (Tagen seit Einweisung)** zählt ab der letzten Einweisung.
- **Nachschulung nach Inaktivität (Tage)** zählt ab der letzten Nutzung.
- Wenn Sie beides ausfüllen, gilt der frühere Zeitpunkt. Lassen Sie beide Felder leer, wenn Einweisungen nicht ablaufen sollen.

Ist die Nachschulung fällig, bekommt die Person eine E-Mail, und an der Maschine steht **Nachschulung fällig**. Sie kann die Maschine weiter nutzen, außer Sie schalten **Zugriff bis zur Nachschulung sperren** ein.

Nach der Nachschulung öffnet ein Einweiser das Menü **⋮** in der Zeile der Person und wählt **Einweisung erneut gewähren**. Die Zeit beginnt dann von vorn.

Einweiser, Wartende und Personen mit **Ressourcen bearbeiten** werden nicht gesperrt. Das gilt auch für Personen, die noch eine zweite, gültige Einweisung haben. Für Einweisungen über eine Gruppe zählt die [Nachschulungsregel der Gruppe](resources/resource-groups.md#gruppe-erstellen).

## Wer die Listen sehen darf

- Den Tab **Personen** sehen Einweiser der Ressource oder ihrer Gruppen und Personen mit **Ressourcen bearbeiten** oder **Ressourcen-Zugriff verwalten**.
- Wer eine Ressource sieht, sieht auch die Namen ihrer Einweiser und Wartenden und weiß so, wen man fragen kann. E-Mail-Adressen werden nicht angezeigt.

## Siehe auch

- [Sitzungen und Historie](resources/usage-tracking.md)
- [Sichtbarkeit der Maschinenliste](settings/overview.md#sichtbarkeit-der-maschinenliste)
