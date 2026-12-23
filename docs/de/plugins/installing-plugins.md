# Plugins installieren

<!-- llms-description: Plugins über die Weboberfläche hochladen, aktivieren, deaktivieren und entfernen, mit Fehlerbehebung. -->

Plugins werden durch Hochladen ueber die Attraccess-Weboberflaeche installiert. Diese Seite erklaert, wie Sie Plugins hochladen, aktivieren und verwalten.

## Voraussetzungen

- Sie benoetigen **Administratorzugang** zur Plugin-Verwaltung
- Das Plugin-System darf nicht deaktiviert sein (siehe [Umgebungsvariablen](installation/environment-variables.md))

## Abhängigkeiten im Marktplatz

Öffnen Sie **Einstellungen → Plugins → Plugin installieren → Marktplatz durchsuchen** und wählen Sie ein Plugin. Details und Installationsbestätigung zeigen erforderliche Plugins einschließlich indirekter Abhängigkeiten, aufgelöste Versionen, Berechtigungen und ob sie installiert oder weiterverwendet werden. Eine Bestätigung installiert den gesamten Baum. Konflikte oder Zyklen verhindern die Installation und erklären die Ursache.

Updates und Downgrades dürfen keine Abhängigkeiten verletzen. Beim Entfernen eines benötigten Plugins zeigt die Bestätigung alle abhängigen Plugins: Behalten Sie das Plugin oder bestätigen Sie ihre gemeinsame Entfernung ausdrücklich. Automatisch installierte Abhängigkeiten bleiben normale Plugins und werden beim Entfernen ihres Anbieters nicht automatisch entfernt. Beim Entfernen bleiben Daten und Geheimnisse erhalten, außer Sie löschen die Daten ausdrücklich (siehe [Plugin entfernen](#plugin-entfernen)).

Wenn eine Abhängigkeit nicht geladen werden kann, bleiben ihre abhängigen Plugins inaktiv. Öffnen Sie die Fehlerdetails unter **Einstellungen → Plugins**, reparieren Sie die Abhängigkeit oder versuchen Sie, sie erneut zu laden, und starten Sie neu.

## Neustart zum Übernehmen von Änderungen

Wenn Sie ein Plugin installieren, aktualisieren, zurückstufen, hochladen oder entfernen, speichert Attraccess die
Änderung, läuft aber weiter. Die Änderung wird beim nächsten Neustart wirksam. So können Sie mehrere Plugins
installieren oder aktualisieren und danach einmal neu starten.

Solange Änderungen ausstehen, sehen Plugin-Administratoren (Benutzer mit der Berechtigung `system.plugins.manage`) oben
auf jeder Seite den Hinweis **Neustart erforderlich**. Er lässt sich nicht ausblenden. Wählen Sie im Hinweis **Jetzt
neu starten** und bestätigen Sie: Attraccess ist kurz nicht erreichbar, offene Sitzungen und Verbindungen von
Lesegeräten verbinden sich selbst wieder, und die Seite lädt neu, sobald der Server wieder läuft. Danach verschwindet
der Hinweis und die geänderten Plugins sind aktiv.

- Bis zum Neustart liegt ein installiertes oder aktualisiertes Plugin auf dem Datenträger, ist aber nicht geladen. Ein
  aktualisiertes Plugin läuft in seiner alten Version weiter, und auch seine Seiten bleiben bei dieser Version.
- Ein entferntes Plugin läuft bis zum Neustart im Hintergrund weiter, wird aber nicht mehr aufgeführt und kann keine
  Lesegeräte mehr anlegen und kein Bluetooth mehr nutzen. Nach dem Entfernen lädt die Seite einmal neu, weil die Seiten des Plugins fehlen.
- Zwei Aktionen starten Attraccess weiterhin sofort neu: **Erneut versuchen und neu starten** bei einem Plugin, das nicht geladen
  werden konnte, und eine Änderung des Lizenzschlüssels, die ändert, welche Plugins geladen werden dürfen (siehe
  [Lizenz fehlt](#lizenz-fehlt)). Ein solcher Neustart übernimmt auch ausstehende Änderungen.
- Attraccess startet außerdem von selbst neu, wenn [ein Plugin beim Start fehlschlägt](#ein-plugin-das-beim-start-fehlschlägt).
- [Automatische Updates](#automatische-updates) starten Attraccess selbst innerhalb ihres Update-Zeitfensters neu,
  wenn ein Plugin-Verwalter sie eingeschaltet hat. Dieser Neustart übernimmt auch ausstehende Änderungen.
- Bei mehreren API-Instanzen merkt sich jede Instanz ihre ausstehenden Änderungen selbst, und **Jetzt neu starten**
  startet die Instanz neu, die die Anfrage beantwortet.

## Ein Plugin, das beim Start fehlschlägt

Wirft der Code eines Plugins einen Fehler, während Attraccess startet, zum Beispiel weil eine benötigte Datei oder ein
MQTT-Server fehlt, wird nur dieses Plugin deaktiviert:

1. Dieser Start schlägt fehl, und das Server-Log nennt das Plugin und den Fehler.
2. Attraccess startet von selbst ohne das Plugin neu. Alle anderen Plugins starten wie gewohnt, außer denen, die es
   voraussetzen. (In Docker beendet sich der Container; er startet nur wieder, wenn er eine Neustartrichtlinie wie `unless-stopped`
   hat.)
3. **Einstellungen → Plugins** zeigt das Plugin mit dem Status **Laden fehlgeschlagen**. Wählen Sie den Status, um den
   Grund zu lesen, zum Beispiel „Disabled because it failed during startup (onModuleInit in ExampleService): …“.
   Plugins, die es voraussetzen, bleiben inaktiv. Den Grund sehen nur Plugin-Verwalter.
4. Beheben Sie die Ursache, wählen Sie den Status erneut und dann **Erneut versuchen und neu starten**. Attraccess
   aktiviert das Plugin und startet neu. Schlägt es weiterhin fehl, wird es auf dieselbe Weise wieder deaktiviert, mit
   einem weiteren automatischen Neustart.

Ein Plugin, das beim Laden oder bei der Migration seiner Datenbanktabellen fehlschlägt, wird im selben Start ohne
Neustart deaktiviert. Erfasst das Audit-Log den Bereich **Administration**, zeigt es in beiden Fällen nach einem
abgeschlossenen Start **Plugin-Start fehlgeschlagen** (durch **System oder anonym**), mit Name und Version des Plugins
und, soweit bekannt, der Phase des Starts. Die Fehlermeldung enthält das Audit-Log nicht: Sie steht nur unter
**Einstellungen → Plugins** und im Server-Log.

Manchmal bricht ein Start ab, und Attraccess kann nicht erkennen, welches Plugin dafür verantwortlich ist. Die Ursache
muss gar kein Plugin sein, zum Beispiel wenn dem Prozess der Speicher ausging oder der Strom ausfiel. Dann deaktiviert Attraccess zunächst nichts und
startet nicht von selbst neu: Das muss Ihre Neustartrichtlinie oder Dienstverwaltung tun. Bei diesem nächsten Start
deaktiviert es alle Plugins, die aktiv waren, mit dem Grund „Plugin was disabled after an incomplete startup with no
attributable stack frame.“ Beheben Sie die Ursache und aktivieren Sie die Plugins dann mit **Erneut versuchen und neu
starten** einzeln wieder.

## Release-Kanäle

Offizielle Plugins werden auf npm unter diesen Dist-Tags veröffentlicht:

| Tag      | Gesetzt von               | Inhalt                                                                                                                                       |
| -------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `latest` | Attraccess-Releases       | Die mit einem Attraccess-Release veröffentlichte Plugin-Version. **Der Marktplatz eines Release-Hosts zeigt und installiert diese Version.** |
| `next`   | Nightly-Builds von `main` | Builds aus `main`, z. B. `0.2.0-nightly.1180.1` (Plugin-Version, dann `-nightly.<Lauf>.<Versuch>`).                                          |
| `alpha`  | Niemand (veraltet)        | Eingefrorene Builds aus der Zeit vor den Release-Kanälen.                                                                                    |

### Welchen Kanal ein Host verwendet

Jeder Attraccess-Host hat einen Plugin-Kanal, gesetzt über die Umgebungsvariable `ATTRACCESS_PLUGIN_CHANNEL` (siehe [Umgebungsvariablen](installation/environment-variables.md#plugins)):

- **Release-Images** verwenden `latest`. Der Marktplatz zeigt und installiert die `latest`-Version.
- **Nightly-Images** (`nightly-<sha>`, `nightly-latest`) verwenden `next`. Ihr Marktplatz zeigt, und eine Installation ohne gewählte Version installiert, die höhere der Versionen `next` und `latest` eines Plugins, die der Host ausführen kann. Ein Plugin ohne `next`-Build oder mit einem `next`-Build, der einen neueren Host braucht, bleibt auf `latest`. `next` zeigt auf den neuesten Nightly-Build eines Plugins, der neuer sein kann als Ihr Image.

Eine ausdrücklich gewählte Version (**Version verwalten** oder die API) hat Vorrang. Ausnahme ist `next` auf einem Nightly-Host: Dafür gilt die Regel oben, also die höhere der Versionen `next` und `latest`.

### Nightly-Hosts und `next`

Ein Plugin, das auf einem Nightly-Host über den Marktplatz oder über die API ohne Versionsangabe installiert wird, merkt sich `next` als gewünschte Version. Der Host bietet dann neuere `next`-Builds (oder `latest`, falls höher) als Updates an: von Nightly zu Nightly und von einem Nightly zum Release. **Von selbst installiert er keinen davon**, bis ein Plugin-Verwalter die [automatischen Updates](#automatische-updates) einschaltet. Plugins, die `latest` wünschen, bekommen nur Releases angeboten, und ein Release-Host bietet über `next` nie einen Nightly-Build an, außer `prerelease` wurde über die [API](#api) auf `true` gesetzt.

### Der Dialog Version verwalten

Der Dialog **Version verwalten** zeigt die aktuelle Version, die verfügbaren Versionen (nicht installierbare Versionen
nennen den Grund; ältere davon sind hinter **… ältere inkompatible Versionen anzeigen** eingeklappt), die Änderungen und Genehmigungen der ausgewählten Version und die **Update-Einstellungen** des
Pakets. Das Speichern der Update-Einstellungen ändert nur, welche Versionen die Update-Prüfung anbietet und die
[automatischen Updates](#automatische-updates) installieren dürfen; es installiert nicht sofort etwas. **Auf … aktualisieren** oder **Auf … zurückstufen** installiert die ausgewählte Version, die nach einem
[Neustart](#neustart-zum-Übernehmen-von-Änderungen) wirksam wird.

### Ein Plugin auf `next` umstellen

Ein Plugin, das als `latest` installiert wurde, bleibt auf `latest`, auch auf einem Nightly-Host. Zum Umstellen öffnen Sie **Einstellungen → Plugins**, öffnen das Aktionsmenü (**⋯**) des installierten Plugins, wählen **Version verwalten**, tragen `next` (oder eine bestimmte Nightly-Version) unter **Update-Einstellungen** als **Gewünschte Version oder Kanal** ein und klicken auf **Update-Einstellungen speichern**. Wählen Sie dann die Version unter **Verfügbare Versionen**, klicken Sie auf **Auf … aktualisieren** und [starten Sie neu](#neustart-zum-Übernehmen-von-Änderungen). **Auf … aktualisieren** allein speichert Ihre Eingabe nicht. Alternativ entfernen Sie das Plugin und installieren es erneut über den Marktplatz; seine Daten bleiben erhalten.

Sobald ein Plugin einmal released wurde, bietet der Marktplatz eines Release-Hosts nur noch released Versionen an. npm setzt `latest` bei der ersten Veröffentlichung eines Pakets automatisch; ein Plugin, das zuerst von einem Nightly veröffentlicht wird, hat deshalb bis zu seinem ersten Release ein Nightly als `latest`. Das Release behandelt ein Nightly-`latest` als „noch nie released“ und veröffentlicht das Plugin.

## Automatische Updates

Attraccess kann Updates von über npm installierten Plugins selbst installieren und zum Aktivieren neu starten. Das ist **auf jedem Host standardmäßig ausgeschaltet**, ob Release oder Nightly: Bis ein Plugin-Verwalter es einschaltet, installiert Attraccess kein Update und startet dafür nicht neu. Als ZIP-Datei hochgeladene Plugins werden nicht aktualisiert.

**Die Update-Prüfung ist standardmäßig eingeschaltet** und installiert nichts. Etwa stündlich, und erneut, wenn ein Update-Zeitfenster beginnt, fragt der Host die Registry jedes Plugins nach neueren Versionen. **Einstellungen → Plugins** meldet die Updates, die die Einstellung **Größter Update-Schritt** und die Schutzregeln unten erlauben; neuere Versionen außerhalb davon stehen nur unter **Version verwalten**. Der Bereich **Automatische Updates** zeigt diese Einstellung immer an, auch wenn die automatischen Updates ausgeschaltet sind, denn sie begrenzt, was gemeldet und was installiert wird. Ob ein Update weitere Plugins benötigt, wird erst bei der Installation geprüft; ein solches Update wird deshalb ebenfalls gemeldet. Mit **Alle jetzt prüfen** auf dieser Seite prüfen Sie sofort.

### Automatische Updates einschalten

Dafür brauchen Sie die Berechtigung zum Verwalten von Plugins (`system.plugins.manage`).

1. Öffnen Sie **Einstellungen → Plugins**. Oben steht der Bereich **Automatische Updates**.
2. Schalten Sie **Updates automatisch installieren** ein.
3. Wählen Sie unter **Größter Update-Schritt** eine Option:
   - **Nur Patches**
   - **Patches und Minor** (vorausgewählt; Minor-Releases von `0.x`-Versionen zählen als Minor)
   - **Paketregel folgen**: Updates innerhalb der gewünschten Version, des Bereichs oder des Kanals jedes Plugins
4. Wählen Sie mindestens einen **Wochentag**, die **Startzeit**, die **Dauer** (1 Minute bis 24 Stunden); das Fenster gilt in der Zeitzone des Servers, die das Panel nennt.
5. Prüfen Sie das unter den Feldern angezeigte **nächste Update-Zeitfenster**, klicken Sie auf **Automatische Updates einschalten** und bestätigen Sie.

Zum Ausschalten schalten Sie **Updates automatisch installieren** aus und speichern. Ist **Nach Plugin-Updates suchen** ausgeschaltet, wird nichts gesucht und nichts installiert.

### Das Update-Zeitfenster

- Attraccess **installiert Updates und startet nur innerhalb des Zeitfensters neu**, an den gewählten Wochentagen. Nach der Installation der fälligen Updates startet es einmal neu, ohne auf den Hinweis [Neustart erforderlich](#neustart-zum-Übernehmen-von-Änderungen) zu warten; dieser Neustart übernimmt auch von Hand vorgenommene Änderungen, die noch ausstehen. Der Neustart unterbricht die Nutzung kurz, wählen Sie also eine Zeit, in der das vertretbar ist.
- Ein Zeitfenster gehört zu dem Wochentag, an dem es beginnt, und darf über Mitternacht reichen: Ein Montagsfenster ab 23:00 Uhr für zwei Stunden endet am Dienstag um 01:00 Uhr.
- Der Start ist eine Uhrzeit in der Zeitzone des Servers (`TZ`; ohne Angabe die Systemzeitzone, im Docker-Image UTC), die Zeitumstellung verschiebt ihn also nicht. Eine Startzeit, die in dieser Nacht übersprungen wird, rückt um die übersprungene Stunde vor; eine, die zweimal vorkommt, öffnet das Fenster beim ersten Mal. Die Dauer ist tatsächlich verstrichene Zeit: Am Tag, an dem die Uhr zurückgestellt wird, lässt ein 24-Stunden-Fenster (1440 Minuten), das jeden Tag zur selben Uhrzeit beginnt, eine Stunde ungedeckt, und am Tag, an dem sie vorgestellt wird, überlappen aufeinanderfolgende Fenster um eine Stunde.
- In den letzten zwei Minuten eines Zeitfensters (bei Fenstern unter vier Minuten: in der zweiten Hälfte) beginnt Attraccess keine Installation. Läuft eine Installation noch, wenn das Fenster endet, oder werden die automatischen Updates währenddessen ausgeschaltet, startet Attraccess dann nicht neu. Der Hinweis **Neustart erforderlich** bleibt, bis Sie **Jetzt neu starten** wählen, Attraccess aus einem anderen Grund neu startet oder bei eingeschalteten automatischen Updates ein Update-Zeitfenster beginnt.

### Was installiert wird

- Die neueste Version, die der Update-Schritt erlaubt. Auf einem Nightly-Host wechseln Plugins, die `next` wünschen, mit **Patches und Minor** und **Paketregel folgen** auch auf neuere Nightly-Builds (mit **Nur Patches** wechseln sie nicht auf neuere Nightly-Builds, sondern nur auf Patch-Releases).
- **Nie automatisch installiert:** eine neue Hauptversion, eine Version mit zusätzlichen Berechtigungen, eine als veraltet markierte Version, eine mit dem Host nicht kompatible Version, ein Update, für das weitere Plugins installiert oder geändert werden müssten, eine von einem anderen npm-Benutzer als die installierte veröffentlichte Version (der npm-Benutzer, den die Registry für jede Version erfasst hat, nicht ein Name, den das Paket selbst angibt; eine Registry, die keinen erfasst, wie manche privaten Registries, lässt sich so nicht prüfen), jedes Update, solange die Registry die installierte Version nicht mehr führt, und jede Version aus einer Registry auf einem anderen Rechner, die kein HTTPS verwendet. Versionen, die aus diesen beiden letzten Gründen abgelehnt werden, werden weiterhin als Update gemeldet, solange die automatischen Updates ausgeschaltet sind; sind sie eingeschaltet, werden sie nicht gemeldet und stehen nur unter **Version verwalten**, wo Sie sie von Hand installieren können. Auch Vorabversionen werden nicht installiert, außer es sind die Builds des Kanals `next` für Plugins, die auf einem Nightly-Host `next` wünschen, oder `prerelease` wurde über die [API](#api) auf `true` gesetzt. Solche installieren Sie selbst über **Version verwalten**.
- **Fehler:** Kann ein Update nicht installiert werden, bleibt die installierte Version bestehen, das Server-Log nennt den Grund, und Attraccess versucht diese Version frühestens nach 24 Stunden erneut. Eine neuere Version wird ohne diese Pause versucht. Wird eine neue Version installiert, lädt oder [startet](#ein-plugin-das-beim-start-fehlschlägt) aber nach dem Neustart nicht, wird sie deaktiviert, und Attraccess startet ohne sie (nach einem weiteren Neustart, wenn sie beim Start fehlgeschlagen ist). Attraccess kehrt nicht zur vorherigen Version zurück: **Einstellungen → Plugins** zeigt den Fehler, und Sie können über **Version verwalten** eine andere Version wählen. Ein späteres Update wird weiterhin automatisch installiert. Dazu zählt auch die fehlerhafte Version, wenn Sie auf eine frühere zurückgehen. Setzen Sie deshalb zuerst unter **Version verwalten** die **Automatische Update-Regel des Plugins** auf **Aus**.
- **Audit-Log:** Änderungen an diesen Einstellungen werden mit dem Benutzer festgehalten, der sie vorgenommen hat. Jede automatische Installation, erfolgreich oder nicht, und ihre Aktivierung nach dem Neustart werden ohne Benutzer festgehalten (angezeigt als **System oder anonym**).

### Einstellungen für ein einzelnes Plugin

Unter **⋯ → Version verwalten → Update-Einstellungen** ersetzt die **Automatische Update-Regel des Plugins** den globalen Update-Schritt für dieses Plugin: **Aus**, **Nur Patches**, **Patches und Minor** oder **Paketregel folgen**; **Globale Regel übernehmen** verwendet den globalen. Der globale Schalter geht vor: **Solange die automatischen Updates ausgeschaltet sind, installiert keine Plugin-Einstellung etwas.** Wochentage und Zeitfenster gelten immer.

> [!WARNING]
> Eine gewünschte Version hält ein Plugin mit **Nur Patches** oder **Patches und Minor** nicht auf dieser Version: Installieren Sie eine ältere Version, kann das nächste Update-Zeitfenster sie wieder aktualisieren. Soll ein Plugin auf seiner aktuellen Version bleiben, stellen Sie seine automatische Update-Regel auf **Aus**. Die gewünschte Version oder der Versionsbereich beschränkt automatische Updates nur mit **Paketregel folgen**.

### Nach einem Upgrade von Attraccess

Eine Update-Regel, die eine frühere Version über die API gespeichert hat, gilt nicht als eingeschaltet: Nach dem Upgrade sind die automatischen Updates **aus**. Ob der Host nach Updates sucht, bleibt erhalten; aus dem alten täglichen Zeitfenster wird ein Zeitplan für jeden Wochentag, in der Zeitzone des Servers (`TZ`). Eine Update-Regel mit dem alten Modus `off` kommt als **Patches und Minor** mit ausgeschalteten automatischen Updates zurück, sodass **Einstellungen → Plugins** wieder Updates meldet; um das zu verhindern, schalten Sie **Nach Plugin-Updates suchen** aus. Update-Regeln einzelner Plugins außer **Globale Regel übernehmen** und **Aus** werden auf **Globale Regel übernehmen** zurückgesetzt. Das Server-Log meldet das einmal. Ein Plugin-Verwalter schaltet die automatischen Updates im Bereich **Automatische Updates** ein.

### API

Der Bereich verwendet `GET` und `POST /api/plugins/update-policy` (Berechtigung `system.plugins.manage`). `POST` ändert die enthaltenen Felder:

```json
{
  "checksEnabled": true,
  "automaticUpdates": true,
  "mode": "minor",
  "schedule": { "weekdays": [1, 2, 3, 4, 5], "startMinute": 120, "durationMinutes": 120 },
  "prerelease": false
}
```

Wochentage sind von 1 (Montag) bis 7 (Sonntag) nummeriert, `startMinute` ist die Minute des Tages (120 ist 02:00 Uhr). Das Fenster gilt immer in der Zeitzone des Servers (`TZ`); ein in `schedule` gesendetes `timeZone` wird angenommen und ignoriert (eine früher gespeicherte Richtlinie funktioniert weiter). Die Antwort nennt diese Zone im schreibgeschützten Feld `serverTimeZone`. Ungültige Werte, unbekannte Felder (auch das frühere `maintenanceWindow`) und das Einschalten ohne Wochentag werden mit `400` beantwortet.

## Plugin hochladen

1. Oeffnen Sie **Einstellungen** in der Seitenleiste und waehlen Sie den Bereich **Plugins**
2. Klicken Sie auf die Schaltflaeche **Plugin hochladen**
3. Waehlen Sie die Plugin-Datei von Ihrem Computer aus
4. Das Plugin wird hochgeladen und erscheint in der Plugin-Liste. Es wird nach einem
   [Neustart](#neustart-zum-Übernehmen-von-Änderungen) aktiv.

<!-- TODO: Screenshot des Plugin-Upload-Dialogs -->

> [!NOTE]
> Nach dem Hochladen muss das Plugin moeglicherweise erst aktiviert werden, bevor es aktiv wird. Siehe naechsten Abschnitt.

## Plugins aktivieren und deaktivieren

Plugins koennen ein- oder ausgeschaltet werden, ohne sie zu entfernen:

1. Oeffnen Sie **Einstellungen** in der Seitenleiste und waehlen Sie den Bereich **Plugins**
2. Finden Sie das Plugin in der Liste
3. Schalten Sie den **Aktivieren/Deaktivieren**-Schalter um
4. Das Plugin wird sofort aktiv oder inaktiv

<!-- TODO: Screenshot des Plugin-Aktivieren/Deaktivieren-Schalters -->

> [!WARNING]
> Das Deaktivieren eines Plugins entfernt dessen Seiten aus dem Frontend und dessen API-Endpunkte aus dem Backend. Benutzer koennen auf die vom Plugin bereitgestellten Funktionen nicht mehr zugreifen, bis es wieder aktiviert wird.

## Lizenz fehlt

Einige Plugins brauchen ein bezahltes Lizenzmodul: Das Plugin **WAGO** braucht das Modul `wago`, das Plugin
**Reservierungen** das Modul `reservations`. Die kostenlose Community-Lizenz für Privatpersonen und gemeinnützige
Organisationen (der Schlüssel für gemeinnützige Nutzung) enthält keines der beiden Module.

Deckt die Lizenz ein Plugin nicht ab, zeigt **Einstellungen → Plugins** es mit dem Status **Lizenz fehlt** und nennt,
was es braucht, zum Beispiel "Benötigt das Lizenzmodul: wago". Das Plugin wird nicht geladen: Es hat keine
Menüeinträge, Seiten, Flow-Knoten oder Hintergrundaktivität, und Attraccess zeigt dafür keine Fehlermeldung. Ein
Plugin, das es als Abhängigkeit braucht, wird ebenfalls nicht geladen und zeigt den üblichen Abhängigkeitsfehler.

Fügen Sie unter **Einstellungen → Allgemein → Lizenzschlüssel** einen Schlüssel hinzu, der ändert, welche Plugins
geladen werden dürfen, startet Attraccess automatisch neu und das Plugin wird geladen (oder nicht mehr geladen). Das
Entfernen eines Schlüssels wirkt genauso. Betrifft die Änderung kein Plugin, gibt es keinen Neustart. Ein ungültiger,
abgelaufener oder nicht prüfbarer Schlüssel wird nicht hinzugefügt. Auch solange Schlüssel gespeichert sind und keiner
davon gültig ist, gibt es keinen Neustart, weil Attraccess damit nicht starten würde: Fügen Sie zuerst einen
gültigen Schlüssel hinzu oder entfernen Sie die ungültigen. Eine Lizenz, die während des Betriebs abläuft, wirkt ab dem
nächsten Start. Zeigt ein Plugin trotz gültiger Lizenz **Lizenz fehlt**, konnte die Lizenz beim Start nicht geprüft
werden: Starten Sie Attraccess neu.

## Plugin entfernen

1. Öffnen Sie **Einstellungen** in der Seitenleiste und wählen Sie den Bereich **Plugins**
2. Finden Sie das Plugin in der Liste
3. Öffnen Sie das Aktionsmenü des Plugins (**⋯**) und wählen Sie **Plugin entfernen**
4. Bestätigen Sie die Entfernung

Das Entfernen funktioniert gleich, egal wie das Plugin installiert wurde (Marktplatz, npm, ZIP-Upload oder
Plugin-Ordner): Seine Dateien und Registrierungen werden entfernt, und sein Code läuft bis zum Neustart weiter. Seine
**Daten bleiben** standardmäßig **erhalten**: seine Tabellen (und die Geheimnisse darin), seine Reader und seine
BLE-Endpunkte. Eine erneute Installation, auf jedem Weg, setzt mit den Daten fort.

Um die Daten ebenfalls zu löschen, schalten Sie im Bestätigungsdialog **Die Daten des Plugins auch dauerhaft löschen**
ein. Der Schalter ist standardmäßig aus und wirkt für jede Installationsart gleich. Nimmt das Entfernen abhängige Plugins
mit, gilt der Schalter für jedes davon, und der Dialog nennt, welche davon Daten haben und welche Daten geschützt sind,
ob der Schalter ein- oder ausgeschaltet ist. Kennt Attraccess die Tabellen eines davon nicht, ist der Schalter für alle
gesperrt; die Daten der anderen lassen sich danach unter [Daten entfernter Plugins](#daten-entfernter-plugins) löschen.
Ein Plugin ohne Daten zeigt keinen Schalter. Manche Plugins erklären ihre Daten als **geschützt** (Matter tut das, weil
seine Fabric in seinen Tabellen liegt): Der Dialog zeigt dann die Begründung des Plugins, und **Entfernen** bleibt
gesperrt, bis Sie den Plugin-Namen eingeben. Berechtigungszuweisungen, Audit-Einträge und Benachrichtigungsvorlagen sind
keine Plugin-Daten und bleiben in jedem Fall.

| Was entfernt wird                     | Dateien und Registrierungen        | Tabellen, Reader, BLE-Endpunkte                                                                                                          |
| ------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Jedes Plugin, Schalter aus (Standard) | Entfernt                           | **Bleiben erhalten.** Eine erneute Installation, auf jedem Weg, setzt mit ihnen fort.                                                    |
| Jedes Plugin, Schalter ein            | Entfernt                           | **Werden dauerhaft gelöscht.** Geschützte Daten brauchen vorher den eingegebenen Plugin-Namen.                                           |
| Ein abgelehntes Plugin (etwa 1.x)     | Entfernt, Code wird nie ausgeführt | **Bleiben** standardmäßig **erhalten**, wie bei jedem Plugin. Der Schalter ist nur gesperrt, wenn Attraccess seine Tabellen nicht kennt. |

Schlägt das Löschen der Daten teilweise fehl, wird das Plugin trotzdem entfernt, ein Hinweis meldet es, und was übrig
ist, steht unter [Daten entfernter Plugins](#daten-entfernter-plugins).

> [!WARNING]
> Das Löschen der Daten eines Plugins lässt sich nicht rückgängig machen. Erstellen Sie vorher ein
> [Backup](installation/backup-restore.md), wenn Sie sie noch brauchen könnten.

### Daten entfernter Plugins

**Einstellungen → Plugins** zeigt unter den installierten Plugins die Daten von Plugins, die nicht mehr installiert
sind: Tabellen, Reader und BLE-Endpunkte jedes Plugins und ob die Daten geschützt sind. Attraccess führt einen eigenen
Nachweis der Tabellen jedes Plugins, daher braucht die Liste keine Plugin-Dateien. Wählen Sie im Aktionsmenü (**⋯**)
einer Zeile **Daten löschen**, um diese Daten dauerhaft zu löschen; geschützte Daten brauchen den eingegebenen
Plugin-Namen. Jedes Löschen wird im Audit-Log festgehalten. Eine erneute Installation übernimmt die Daten wieder und
nimmt sie aus der Liste. Die Liste ist ausgeblendet, solange sie leer ist. Sie braucht die Berechtigung
`system.plugins.manage`.

### Installationsart eines Plugins wechseln

Die Identität eines Plugins folgt seinem Namen, nicht der Installationsart. Wenn Sie ein über npm installiertes Plugin
entfernen und dasselbe Plugin als ZIP hochladen (oder umgekehrt), bleiben seine Daten, seine Geheimnisse, seine Reader
und seine BLE-Endpunkte nutzbar. Werte, die ein Plugin vor diesem Verhalten verschlüsselt hat, bleiben lesbar.

## Upgrade auf Attraccess 2.0

Attraccess 2.0 hat das Plugin-SDK geändert: Plugins haben keinen Datenbankzugriff mehr und halten ihre eigenen Daten in
Tabellen, die der Host verwaltet (siehe [Plugin-Speicher](plugins/plugin-storage.md)). Für 1.x gebaute Plugins werden
nicht geladen: Sie bleiben mit einem Fehler in der Plugin-Liste, der das Plugin nennt, den Grund angibt und auf die
[Umstellungsanleitung](plugins/migrating-to-2.md) verweist. Typische Gründe:

- das Plugin zielt auf das SDK 1.x (es deklariert keine Mindest-Host-Version ab `2.0.0-0`);
- es fordert die entfernte Berechtigung `DATABASE_ACCESS` an (2.0-Plugins fordern `PLUGIN_STORAGE`);
- es deklariert noch `persistence.backends` oder einen TypeORM-Migrationseintrag, oder sein Bundle importiert TypeORM
  oder einen Datenbanktreiber.

Jede 1.x-Installation hält ihre Daten in SQLite und überträgt sie beim ersten Start von 2.0 nach PostgreSQL. Dabei
werden nur die Kerndaten übernommen: Plugin-Daten werden nicht übernommen, jedes Plugin startet also mit leerem Speicher
und muss neu eingerichtet werden (siehe
[Plugin-Daten werden nicht übernommen](installation/updating.md#plugin-daten-werden-nicht-übernommen)). Installieren
Sie die 2.0-Builds nach dem Upgrade und löschen Sie die abgelehnten 1.x-Builds aus der Liste. Das Löschen eines
abgelehnten Plugins entfernt seine Dateien, ohne seinen Code auszuführen.

## Fehlerbehebung

Wenn ein Plugin nicht wie erwartet funktioniert:

- Pruefen Sie, ob das Plugin in der Plugin-Liste **aktiviert** ist
- Prüfen Sie, dass der Status nicht **Lizenz fehlt** lautet (siehe [Lizenz fehlt](#lizenz-fehlt))
- Stellen Sie sicher, dass die Umgebungsvariable `DISABLE_PLUGINS` nicht auf `true` gesetzt ist
- Pruefen Sie die Server-Logs auf Fehlermeldungen im Zusammenhang mit dem Plugin
- Kontaktieren Sie den Plugin-Entwickler fuer Unterstuetzung

Eine Installation, die mit `Installation blocked: …` fehlschlägt, installiert nichts: Ihre Attraccess-Version akzeptiert das Paket nicht, zum Beispiel seine [Speicherdeklaration](plugins/plugin-storage.md). Installieren Sie eine für Ihre Attraccess-Version gebaute Version des Plugins oder fragen Sie beim Herausgeber nach.

## Siehe auch

- [Plugins Ueberblick](plugins/overview.md) -- Was sind Plugins?
- [Plugins entwickeln](plugins/developing-plugins.md) -- Eigene Plugins erstellen
- [Umgebungsvariablen](installation/environment-variables.md) -- Plugin-bezogene Einstellungen
