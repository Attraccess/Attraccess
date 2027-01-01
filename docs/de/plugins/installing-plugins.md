# Plugins installieren

<!-- llms-description: Wie Administratoren Plugins installieren, aktualisieren und entfernen, automatische Updates einschalten und Ladefehler beheben. -->

Administratoren verwalten [Plugins](plugins/overview.md) unter **Einstellungen → Plugins**: installieren, aktualisieren und entfernen. Jede Änderung wirkt erst nach einem Neustart von Attraccess, den Sie über einen Hinweis starten.

```mermaid
flowchart LR
  accTitle: Vom Marktplatz zum laufenden Plugin
  choose[Plugin wählen] --> confirm[Quelle und Rechte bestätigen]
  confirm --> restart[Jetzt neu starten]
  restart --> active[Plugin ist aktiv]
```

## Aus dem Marktplatz installieren

1. Öffnen Sie **Einstellungen → Plugins**.
2. Wählen Sie **Plugin installieren → Marktplatz durchsuchen**.
3. Öffnen Sie ein Plugin mit **Details** und wählen Sie **Installieren**.
4. Prüfen Sie die Quelle und die angeforderten Berechtigungen und haken Sie **Ich bestätige diese Quelle und die angeforderten Berechtigungen.** an.
5. Braucht das Plugin weitere Plugins, sind sie aufgelistet. Haken Sie das Kästchen unter der Liste an, um sie mitzuinstallieren.
6. Wählen Sie **Plugin installieren**.
7. [Starten Sie neu](#neustart-zum-Übernehmen-von-Änderungen), sobald es passt.

![Der Marktplatz mit offiziellen und Community-Plugins](../../_media/app/de/plugins-marketplace.webp)

**Offizielle** Plugins pflegt Attraccess oder hat sie freigegeben. **Community**-Plugins stammen von anderen: Prüfen Sie, wer sie herausgibt. Ein Plugin aus einer ZIP-Datei steht als **Aus Datei installiert** in der Liste: Attraccess kann nicht prüfen, woher es kommt.

Widersprechen sich Plugins oder brauchen sie eine andere Attraccess-Version, nennt der Dialog den Grund und installiert nichts.

**Eine eigene Registry:** Der Marktplatz durchsucht die öffentliche npm-Registry. Mit **Registries verwalten** fügen Sie eine weitere hinzu, zum Beispiel eine private, mit Adresse und Zugriffstoken. Entfernen Sie eine Registry später, lassen sich daraus installierte Plugins nicht mehr aktualisieren, auch wenn Sie sie erneut hinzufügen.

## Aus einer Datei installieren

1. Öffnen Sie **Einstellungen → Plugins**.
2. Wählen Sie **Plugin installieren → ZIP-Datei hochladen** und dann die Datei.
3. Wählen Sie **Hochladen oder aktualisieren**. Ist ein Plugin mit demselben Namen installiert, ersetzt die Datei es.
4. [Starten Sie neu](#neustart-zum-Übernehmen-von-Änderungen).

Plugins aus einer Datei aktualisieren sich nie selbst: Laden Sie die neuere Datei hoch.

## Neustart zum Übernehmen von Änderungen

Nach jeder Änderung sehen Administratoren oben auf jeder Seite den Hinweis **Neustart erforderlich**. Sie können erst mehrere Änderungen vornehmen und dann einmal neu starten.

1. Wählen Sie im Hinweis **Jetzt neu starten** und bestätigen Sie.
2. Attraccess ist kurz nicht erreichbar. Browser und Reader verbinden sich von selbst wieder, und die Seite lädt neu.

Bis dahin läuft ein aktualisiertes Plugin in seiner alten Version weiter. Ein entferntes Plugin steht nicht mehr in der Liste, läuft aber noch im Hintergrund.

Bei mehreren Attraccess-Servern startet **Jetzt neu starten** nur den, der gerade antwortet. Starten Sie die anderen ebenfalls neu.

## Plugin entfernen

1. Öffnen Sie **Einstellungen → Plugins**.
2. Öffnen Sie das Menü **⋮** des Plugins und wählen Sie **Plugin entfernen**.
3. Entscheiden Sie, ob auch seine Daten gelöscht werden (siehe unten), und bestätigen Sie mit **Entfernen**.
4. [Starten Sie neu](#neustart-zum-Übernehmen-von-Änderungen).

![Der Dialog mit der Frage, ob auch die Daten des Plugins gelöscht werden sollen](../../_media/app/de/plugins-remove.webp)

| Die Daten des Plugins auch dauerhaft löschen | Was passiert                                                                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Aus (voreingestellt)                         | Die Daten bleiben. Installieren Sie das Plugin wieder, egal aus welcher Quelle, macht es dort weiter, wo es war. |
| Ein                                          | Seine Daten und seine Reader werden endgültig gelöscht.                                                          |

> [!WARNING]
> Gelöschte Plugin-Daten lassen sich nicht wiederherstellen. Erstellen Sie vorher ein [Backup](installation/backup-restore.md), wenn Sie sie noch brauchen könnten.

- **Geschützte Daten:** Bei manchen Plugins, zum Beispiel Matter, müssen Sie den Plugin-Namen eingeben, bevor die Daten gelöscht werden.
- **Andere Plugins brauchen es:** Der Dialog listet sie auf. Brechen Sie ab, oder stimmen Sie zu, sie mitzuentfernen. Der Schalter für die Daten gilt dann für alle.
- **Daten später löschen:** Unter der Liste zeigt **Daten entfernter Plugins**, was von entfernten Plugins übrig ist. Wählen Sie im Menü **⋮** **Daten löschen**.

Vergebene Berechtigungen und Einträge im Audit-Log bleiben in jedem Fall.

## Ein Plugin aktualisieren

Gibt es Updates, sagt das ein Hinweis unter **Einstellungen → Plugins**. Attraccess sucht etwa stündlich danach; **Alle jetzt prüfen** sucht sofort.

1. Öffnen Sie das Menü **⋮** des Plugins und wählen Sie **Version verwalten**.
2. Wählen Sie unter **Verfügbare Versionen** eine Version. Lässt sich eine nicht installieren, steht der Grund dabei.
3. Lesen Sie, was sich ändert, und haken Sie die Genehmigungen an, falls es welche gibt.
4. Wählen Sie **Auf … aktualisieren** oder **Auf … zurückstufen**.
5. [Starten Sie neu](#neustart-zum-Übernehmen-von-Änderungen).

Eine ältere Version versteht die Daten der neueren vielleicht nicht: Erstellen Sie ein [Backup](installation/backup-restore.md), bevor Sie zurückstufen.

## Automatische Updates

So bekommen Sie Fehlerbehebungen, ohne daran denken zu müssen: Attraccess kann Plugin-Updates selbst installieren und neu starten, nur zu den Zeiten, die Sie wählen. Dafür geschieht ein Neustart, während niemand hinsieht. [Unser Rat](best-practices/operation.md#updates)

Das ist ausgeschaltet, bis Sie es einschalten, und gilt nur für Plugins aus dem Marktplatz.

1. Öffnen Sie **Einstellungen → Plugins**. Oben steht der Bereich **Automatische Updates**.
2. Schalten Sie **Updates automatisch installieren** ein.
3. Wählen Sie den **Größten Update-Schritt**.
4. Wählen Sie die Wochentage, die **Startzeit** und die **Dauer (Minuten)**. In diesem Zeitfenster startet Attraccess neu; wählen Sie also eine Zeit, zu der niemand arbeitet.
5. Wählen Sie **Automatische Updates einschalten** und bestätigen Sie.

![Der Bereich mit Update-Schritt, Wochentagen, Startzeit und Dauer](../../_media/app/de/plugins-automatic-updates.webp)

| Größter Update-Schritt | Was installiert wird                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| **Nur Patches**        | Fehlerbehebungen (1.4.2 → 1.4.3)                                          |
| **Patches und Minor**  | Fehlerbehebungen und neue Funktionen (1.4.2 → 1.5.0)                      |
| **Paketregel folgen**  | Nur, was **Gewünschte Version oder Kanal** des jeweiligen Plugins erlaubt |

Der Schritt begrenzt auch, welche Updates gemeldet werden. Andere Versionen stehen unter **Version verwalten**.

**Nie von selbst installiert** werden Versionen, die

- eine neue Hauptversion (1.x → 2.0) oder eine Vorabversion sind,
- mehr Berechtigungen verlangen oder weitere Plugins brauchen,
- von einem anderen Herausgeber stammen als die installierte,
- als veraltet markiert sind oder nicht zu Ihrer Attraccess-Version passen,
- über eine unverschlüsselte Verbindung (ohne HTTPS) von einem anderen Rechner kommen.

Solche Versionen installieren Sie selbst über **Version verwalten**.

**Wenn ein Update fehlschlägt**, bleibt die installierte Version, und Attraccess versucht es nach einem Tag erneut. Wird die neue Version installiert, startet aber nicht, wird sie abgeschaltet, und die Liste zeigt den Fehler. Attraccess kehrt nicht von selbst zur alten Version zurück: Wählen Sie unter **Version verwalten** eine andere.

**Das Zeitfenster** richtet sich nach der Uhr des Servers; der Bereich nennt dessen Zeitzone. Es darf über Mitternacht reichen und gehört zu dem Tag, an dem es beginnt. Läuft eine Installation noch, wenn es endet, startet Attraccess nicht neu; der Hinweis **Neustart erforderlich** bleibt.

### Einstellungen für ein einzelnes Plugin

1. Öffnen Sie das Menü **⋮** des Plugins und wählen Sie **Version verwalten**.
2. Ändern Sie unter **Update-Einstellungen** die **Automatische Update-Regel des Plugins**: ein anderer Schritt oder **Aus**.
3. Wählen Sie **Update-Einstellungen speichern**.

Solange die automatischen Updates insgesamt ausgeschaltet sind, installiert diese Einstellung nichts.

> [!WARNING]
> Soll ein Plugin auf einer älteren Version bleiben, stellen Sie seine Regel auf **Aus**. Sonst aktualisiert das nächste Zeitfenster es wieder.

## Lizenz fehlt

**Reservierungen** und **WAGO** brauchen jeweils ein bezahltes Lizenzmodul. Die kostenlose Community-Lizenz enthält keines davon.

Fehlt das Modul, zeigt das Plugin den Status **Lizenz fehlt** und was es braucht, zum Beispiel „Benötigt das Lizenzmodul: wago“. Es ist installiert, tut aber nichts: keine Menüeinträge, keine Seiten, keine Flow-Bausteine.

Möchten Sie eines davon nutzen, wenden Sie sich bitte an uns: [contact@attraccess.com](mailto:contact@attraccess.com). Sobald Ihre Lizenz das Modul enthält, startet Attraccess von selbst neu und lädt das Plugin.

- Läuft eine Lizenz ab, arbeitet das Plugin bis zum nächsten Start weiter.
- Bleibt der Status trotz gültiger Lizenz, konnte sie beim Start nicht geprüft werden: Starten Sie Attraccess neu.

## Wenn ein Plugin nicht funktioniert

Sehen Sie unter **Einstellungen → Plugins** auf den **Status**:

| Status                   | Bedeutung                                                         | Was tun                                                                                 |
| ------------------------ | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Geladen**              | Es läuft.                                                         | Stimmt trotzdem etwas nicht, hilft das Server-Log.                                      |
| **Laden fehlgeschlagen** | Es hat einen Fehler gemeldet und wurde abgeschaltet.              | Siehe [unten](#ein-plugin-das-beim-start-fehlschlägt).                                  |
| **Lizenz fehlt**         | Die Lizenz enthält es nicht.                                      | Siehe [Lizenz fehlt](#lizenz-fehlt).                                                    |
| **Ausgeschaltet**        | Sein Lizenzmodul ist ausgeschaltet.                               | Schalten Sie das Modul unter [Einstellungen → Lizenz](settings/overview.md#module) ein. |
| **Abgelehnt**            | Es ist beschädigt oder für eine andere Attraccess-Version gebaut. | Installieren Sie eine funktionierende, passende Version, oder entfernen Sie es.         |
| **Nur Frontend**         | Es ergänzt nur Seiten; auf dem Server gibt es nichts zu laden.    | Nichts.                                                                                 |

- **Alle Plugins sind aus:** Die Seite meldet, dass Plugins deaktiviert sind. Entfernen Sie `DISABLE_PLUGINS=true` aus den [Umgebungsvariablen](installation/environment-variables.md#plugins) und starten Sie neu.
- **„Installation blocked: …“:** Es wurde nichts installiert, weil das Plugin nicht zu Ihrer Attraccess-Version passt. Wählen Sie eine andere Version.

### Ein Plugin, das beim Start fehlschlägt

Ein defektes Plugin hält Attraccess nicht vom Starten ab. Attraccess schaltet es ab und startet bei Bedarf einmal neu. Alles andere läuft weiter, außer Plugins, die es brauchen.

```mermaid
flowchart TD
  accTitle: Was passiert, wenn ein Plugin beim Start fehlschlägt
  start[Attraccess startet] --> fails[Ein Plugin schlägt fehl]
  fails --> off[Attraccess startet ohne es neu]
  off --> status[Status: Laden fehlgeschlagen]
  status --> fix[Sie beheben die Ursache]
  fix --> retry[Erneut versuchen und neu starten]
  retry --> start
```

1. Wählen Sie den Status **Laden fehlgeschlagen** und lesen Sie den Grund.
2. Beheben Sie die Ursache, zum Beispiel einen Server, der nicht erreichbar ist.
3. Wählen Sie **Erneut versuchen und neu starten**. Attraccess startet sofort neu.

> [!NOTE]
> Mit Docker braucht der Container eine Neustartregel wie `unless-stopped`, sonst bleibt er nach dem fehlgeschlagenen Start aus.

Bricht ein Start ab, ohne dass die Ursache klar ist, zum Beispiel nach einem Stromausfall oder bei zu wenig Speicher, schaltet Attraccess beim nächsten Start **alle** Plugins ab. Wählen Sie dann nacheinander bei jedem **Erneut versuchen und neu starten**.

## Release-Kanäle

Das brauchen Sie nur, wenn Sie Nightly-Builds von Attraccess betreiben.

| Kanal    | Inhalt                                                                                                                  |
| -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `latest` | Veröffentlichte Plugin-Versionen. Verwendet von veröffentlichten Versionen von Attraccess.                              |
| `next`   | Builds aus `main`, zum Beispiel `0.2.0-nightly.1180.1`. Verwendet von Nightly-Images, wenn sie neuer sind als `latest`. |
| `alpha`  | Alte Builds, die sich nicht mehr ändern.                                                                                |

`ATTRACCESS_PLUGIN_CHANNEL` legt den Kanal fest (siehe [Umgebungsvariablen](installation/environment-variables.md#plugins)).

Ein als `latest` installiertes Plugin bleibt dabei, auch auf einem Nightly-Server. So stellen Sie es um:

1. Öffnen Sie das Menü **⋮** des Plugins und wählen Sie **Version verwalten**.
2. Tragen Sie `next` als **Gewünschte Version oder Kanal** ein und wählen Sie **Update-Einstellungen speichern**.
3. Wählen Sie die Version unter **Verfügbare Versionen**, dann **Auf … aktualisieren**.
4. [Starten Sie neu](#neustart-zum-Übernehmen-von-Änderungen).

Auf einem Nightly-Server folgen auch automatische Updates dem Kanal `next`, außer mit **Nur Patches**.

## Upgrade auf Attraccess 2.0

- **Plugins für 1.x** werden nicht mehr geladen. Sie bleiben mit dem Status **Abgelehnt** und dem Grund in der Liste.
- **Die Daten der Plugins** ziehen nicht mit um: Jedes Plugin beginnt leer und muss neu eingerichtet werden (siehe [Plugin-Daten werden nicht übernommen](installation/updating.md#plugin-daten-werden-nicht-übernommen)).

1. Aktualisieren Sie Attraccess.
2. Entfernen Sie die abgelehnten Plugins.
3. Installieren Sie die aktuellen Versionen aus dem Marktplatz.

Wenn Sie selbst ein Plugin entwickeln, lesen Sie [Plugins auf SDK 2.0 umstellen](plugins/migrating-to-2.md).
