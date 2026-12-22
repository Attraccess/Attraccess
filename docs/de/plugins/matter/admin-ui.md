# Matter: Verwaltungsseite

<!-- llms-description: Wo Matter in Attraccess zu finden ist: Geräte auf den gemeinsamen Geräteseiten und der Bereich Matter unter Einstellungen, wer was sieht, degradierte Zustände, Batterien, Fabric und Systemzustand. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Matter hat keinen Eintrag in der Seitenleiste und keine eigenen Seiten. Matter-Geräte werden auf denselben
[Geräteseiten](devices/overview.md#die-seite-eines-geräts) hinzugefügt, angezeigt, getestet und bearbeitet wie jedes
andere Gerät. Was Matter als Ganzes betrifft (das Netzwerk, die Verbindung zum Sidecar, Batterien, Systemzustand), ist
ein Bereich **Matter** unter **Einstellungen**.

| Was Sie wollen                                   | Wo                                                                                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Alle Matter-Geräte sehen                         | **Geräte** → **Alle Geräte**, Filter **Herkunft** = **Matter**                                                               |
| Ein Gerät hinzufügen                             | **Gerät hinzufügen** → **Matter-Gerät**                                                                                      |
| Ein Gerät ansehen, testen, umbenennen, entfernen | Die Geräteseite: **Übersicht**, **Einstellungen**, **Flows**, **Teile · Matter**, **Details · Matter**, **Verlauf · Matter** |
| Verbindung, Fabric, Thread, Batterien, Zustand   | **Einstellungen** → Bereich **Matter**                                                                                       |

Die alten Adressen funktionieren weiter: `/matter` und `/matter/devices` öffnen die Matter-Geräte in der Liste,
`/matter/devices/<nodeId>` öffnet die Geräteseite, `/matter/commissioning` öffnet **Gerät hinzufügen** →
**Matter-Gerät**, und `/matter/batteries`, `/matter/infrastructure`, `/matter/thread`, `/matter/health` und
`/matter/updates` öffnen den passenden Tab des Bereichs unter Einstellungen.

## Wer was sieht

Geräte brauchen `resources.update` (**Ressourcen verwalten**), um überhaupt aufgelistet zu werden, wie jedes Gerät. Die
Matter-Teile prüfen darüber hinaus ihre eigenen Schlüssel; sie stehen in [Matter: Berechtigungen](plugins/matter/permissions.md).

Auf der Geräteseite:

| Teil                                              | Sichtbar mit                                   | Aktionen erfordern                                     |
| ------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------ |
| Tabs **Teile**, **Details**, **Verlauf**          | `matter.devices.read`                          | `matter.devices.command-direct`: Testbedienung         |
| Namensfeld (**Einstellungen** → **Allgemein**)    | `resources.update` und `matter.devices.manage` | Der Name wird auf das Gerät geschrieben, siehe unten   |
| Karte **Fabric und Freigabe** (**Einstellungen**) | `matter.devices.commission`                    | Aus der Fabric entfernen, mit anderem Ökosystem teilen |
| **Gerät hinzufügen** → **Matter-Gerät**           | `matter.devices.commission`                    | –                                                      |

Die Seite **Einstellungen** mit dem Bereich **Matter** ist für Benutzer mit `system.settings.manage`. Darin prüft jeder
Tab seinen eigenen Schlüssel, und Benutzer sehen nur die Tabs, die sie nutzen dürfen. Ein Link auf einen Tab, den Sie
nicht sehen dürfen, führt Sie zum ersten Tab, den Sie sehen dürfen.

| Tab              | Sichtbar mit                                     | Aktionen erfordern                                                    |
| ---------------- | ------------------------------------------------ | --------------------------------------------------------------------- |
| Netzwerk         | `matter.devices.read`                            | `matter.devices.manage`: Fabric anlegen                               |
| Thread-Netzwerk  | `thread.network.read`                            | `thread.network.manage` (noch keine Aktion)                           |
| Infrastruktur    | `matter.devices.read`                            | `matter.devices.manage`: Verbindungseinstellungen, Batterie-Schwellen |
| Batterien        | `matter.devices.read`                            | –                                                                     |
| Systemzustand    | `matter.devices.read` oder `thread.network.read` | – (Thread-Karten brauchen `thread.network.read`)                      |
| Software-Updates | `matter.devices.read`                            | `matter.devices.manage` (Freigeben und Einspielen, später)            |

Benutzer mit reinem Leserecht sehen keine Bearbeiten-Schaltfläche, und Attraccess sendet nie eine Anfrage, die ihre
Berechtigungen ablehnen würden. Der Tab wird mit dem Adressparameter `matterTab` gewählt (zum Beispiel
`/settings?matterTab=infrastructure`) und lässt sich so als Lesezeichen speichern oder teilen.

## Degradierte Zustände

Solange der Sidecar nicht verbunden ist, nennt ein Banner oben im Bereich **Matter** unter Einstellungen und über den
Schritten von **Gerät hinzufügen** → **Matter-Gerät** den Grund und wo er behoben wird: **nicht
eingerichtet**, **Verbindung wird aufgebaut**, **nicht erreichbar**, **Token abgelehnt**, **inkompatibel** oder
**falsch konfiguriert**. Es zeigt, seit wann das so ist und wann der nächste Versuch stattfindet, und verlinkt auf den
Tab **Infrastruktur**. Benutzer mit `matter.devices.manage` erhalten außerdem **Jetzt erneut versuchen**, das sofort neu
verbindet. Eine Warnung vor einer unverschlüsselten Verbindung (einfaches `http` zu einem anderen Rechner) erscheint an
derselben Stelle. Über eine solche Verbindung läuft Matter nicht (siehe
[Betriebsanleitung](plugins/matter/operator.md#tls-oder-loopback-ist-pflicht)).

**Letzter Fehler** auf der Statuskarte sagt in Ihrer Sprache, was fehlgeschlagen ist, darunter das **Technische Detail**
(zum Beispiel `ECONNREFUSED`, `HTTP 502` oder die eigene Meldung des Sidecars) und die Korrelations-ID, mit der Sie den
Vorgang in den Logs finden.

Die Geräte werden live vom Sidecar gelesen. Kann der Sidecar nicht antworten oder ist Matter pausiert, sagen die Tabs des
Geräts, dass das Gerät nicht verfügbar ist (mit **Erneut versuchen**). Alte Daten zeigen sie nie. Sollte ein Matter-Teil
einmal abstürzen, fängt Attraccess das ab; der Rest der Anwendung arbeitet weiter.

## Matter einrichten

Geräte treten der eigenen Matter-Netzwerkidentität von Attraccess bei, der **Fabric**. Bei einer frischen Installation
gibt es noch keine. Solange der Sidecar verbunden ist, aber keine Fabric hat, erscheint im Bereich Matter ein Banner
**Zuerst Matter einrichten**. Benutzer mit `matter.devices.manage` erhalten **Matter einrichten**; der Dialog erklärt die
Fabric und legt sie nach einer Bestätigung an. Alle anderen lesen, dass ein Administrator mit **Matter-Geräte
verwalten** das übernehmen muss. Attraccess legt nie von sich aus eine Fabric an.

Es gibt nichts zu sichern oder herunterzuladen: Die Fabric liegt in der Datenbank von Attraccess und gehört zu deren
[normaler Sicherung](plugins/matter/backup-restore.md).

## Geräte

Die Geräteliste ist die Liste von Attraccess (siehe [Geräte](devices/overview.md#die-geräteseite)), gefiltert mit
**Herkunft** = **Matter**. Sie zeigt die Geräte, die **jetzt** in der Fabric sind, live vom Sidecar gelesen: Name
(NodeLabel, sonst Produktname und Node-ID), Erreichbarkeit (erreichbar, schläft, veraltet, nicht erreichbar, Störung; ein
schlafendes Gerät wird nicht als offline angezeigt) und die Werte, die das Gerät anbietet. Ein Gerät, das die Fabric
verlassen hat, steht nicht in der Liste; sein Verlauf bleibt im Audit-Log. Geräte, die Aufmerksamkeit brauchen (eine
schwache Batterie, ein Alarm), sind wie in jeder Geräteliste markiert.

### Ein Gerät hinzufügen

**Gerät hinzufügen** → **Matter-Gerät** (`matter.devices.commission`) öffnet die geführten Schritte: Code eingeben oder
scannen, Netzwerk oder Bluetooth wählen, den Fortschritt beobachten, das Gerät benennen. Ist das Gerät in der Fabric,
öffnet **Gerät öffnen** seine Seite; war das Gerät schon in der Fabric, bietet der Fehlerbildschirm dasselbe an.
**Geräte öffnen** geht zurück zur Liste. Die Code-Eingabe erscheint erst, wenn es eine Fabric gibt: Ohne sie erklärt die
Seite den Grund und bietet **Matter einrichten** an (oder nennt, wer das tun muss). Siehe
[Inbetriebnahme, Teilen und Entfernen](plugins/matter/commissioning.md).

### Ein Gerät

Die Geräteseite ist `/devices/matter/<nodeId>`. Die **Übersicht** ist die von Attraccess: der Status, die aktuellen Werte
mit **Jetzt auslesen**, die **Aktionen testen** und die **Ereignisse**. Eine Testaktion, die entriegelt, die Tür öffnet oder
eine Maschine einschaltet, fragt vorher nach. Es folgen **Einstellungen** und **Flows**, dann die Matter-Tabs **Teile · Matter**, **Details · Matter** und **Verlauf · Matter**.

**Teile** zeigt

- die **Teile** des Geräts. Jedes Teil zeigt seine eigene Bezeichnung oder, ohne eine, Typ und Nummer (etwa „Steckdose
  (Teil 1)“). Es zeigt seine Fähigkeiten: jedes zugeordnete [Standardprofil](plugins/matter/profiles.md) mit Werten und
  Einheiten, **Unterstützt** oder **Teilweise unterstützt**, **Von Attraccess getestet** oder **Nicht von Attraccess
  getestet** (nur zur Information) und den Grund für unbekannte Werte. Ein nicht gemeldeter Wert heißt „unbekannt“, nie 0.
  Ein Alarm (Rauch, Wasser, ein verklemmtes Schloss) ist ein roter Chip, ein Wert, der Aufmerksamkeit braucht (schwache
  Batterie, angelehnte Tür), ein gelber. Jede Fähigkeit zeigt den Warnhinweis, den ihr Profil nennt:
  jedes Schloss allen, die das Gerät sehen, einen **Warnhinweis zur physischen Sicherheit** (wer es
  entriegeln kann, öffnet eine Tür), Schalter, Leuchten und andere Aktoren den Hinweis, dass sie **keine
  Sicherheitsfunktion** sind. Ein Teil hinter einer Bridge zeigt auch deren Sicht darauf. Einen Teil können Sie
  umbenennen, wo das Gerät es erlaubt,
- die [Bedienung](#bedienung),
- einen eingeklappten Bereich **Diagnose** mit der Unique ID, rohen Gerätetypen, Clustern, Attribut- und Befehls-IDs und
  den zugeordneten Profilen. Sie brauchen ihn nie, um ein Gerät zu nutzen; er ist für den Support gedacht.

**Details** zeigt

- die Identität, die das Gerät meldet: Hersteller, Produkt, Seriennummer, Hardware- und Softwareversion und
  Attestierung, dazu seine Node-ID,
- **Zustand**: den Zustand und seit wann, das letzte Lebenszeichen, das Meldeintervall, den Energiesparmodus und eine
  aktive Störung,
- die weiteren Administratoren des Geräts.

**Verlauf** zeigt, was mit dem Gerät passiert ist, neueste zuerst, mit der Herkunft (ein anderes Ökosystem, das
Tastenfeld, ein Attraccess-Befehl), nachträglich gelesene Einträge als solche markiert. Er wird aus dem Audit-Log
gelesen; ist das nicht lesbar, sagt die Seite das, statt einen leeren Verlauf zu zeigen. Er erscheint auch unter
**Details**, wenn das Gerät selbst nicht gelesen werden kann.

**Einstellungen** hat die Karte **Allgemein** von Attraccess mit dem **Namen** (das NodeLabel des Geräts, höchstens 32
Bytes; Umlaute und andere Sonderzeichen zählen als zwei oder mehr Bytes) und die Matter-Karte **Fabric und Freigabe**. Das
Namensfeld gibt es, wo das Gerät das Schreiben seiner Bezeichnung erlaubt. Der neue Name wird auf das Gerät geschrieben. Umbenennen geht daher nur, solange das Gerät erreichbar ist: Sonst nennt
die Karte den Grund, und Sie können erneut speichern, sobald das Gerät wieder da ist. Prüfen Sie nach einer
Zeitüberschreitung zuerst den Namen, denn das Schreiben kann trotzdem angekommen sein.
**Löschen** in der Kopfzeile (braucht `matter.devices.commission` und `resources.update`) entfernt das Gerät aus der Fabric wie **Aus der Fabric entfernen** weiter unten.

### Entfernen und teilen

Auf dem Tab **Einstellungen**, mit `matter.devices.commission`, hat die Karte **Fabric und Freigabe** **Mit anderem
Controller teilen** und **Aus der Fabric entfernen**, das das Gerät bittet, die Attraccess-Fabric zu verlassen.
**Entfernen aus der Fabric erzwingen** vergisst es, ohne es zu kontaktieren, und wird angeboten, wenn das Gerät nicht
erreichbar ist. Beide Entfernungen brauchen eine Bestätigung. Siehe
[Ein Gerät entfernen](plugins/matter/commissioning.md#ein-gerät-entfernen) und
[Inbetriebnahme, Teilen und Entfernen](plugins/matter/commissioning.md).

### Bedienung

Benutzer mit `matter.devices.command-direct` sehen im Tab **Teile** bei jeder Fähigkeit mit Befehlen eine Bedienung. Sie wird aus dem
[Profil-Manifest](plugins/matter/profiles.md#ein-manifest) erzeugt, gruppiert wie im Profil (etwa Höhe und Lamellen
bei einer Beschattung), und Flows bieten genau dasselbe:

- eine Schaltfläche für einen Befehl ohne Argumente (**Ein**, **Verriegeln**, **Stopp**),
- einen Schieberegler mit genauem Zahlenfeld für eine Stufe, eine Position oder eine Farbtemperatur, mit dem Bereich
  darunter,
- ein Zahlenfeld für eine Dauer, als **optional** markiert, wo es leer bleiben darf,
- nebeneinanderstehende Auswahlmöglichkeiten für einen Modus. Ein Lüfter bietet nur die Modi, die seine Modusfolge
  erlaubt,
- einen Schalter für ein Ja/Nein-Argument und eine Farbauswahl für ein Farblicht.

Ein Befehl, den das Gerät gerade nicht annehmen kann, ist deaktiviert, mit dem Grund in einfachen Worten. Fehlt dem
Gerät das Feature für einen Befehl, steht das an seiner Stelle: Ein Schloss ohne das Feature zum Öffnen zeigt **Dieses
Schloss kann die Tür nicht öffnen.** Neben jeder Bedienung außer der eines Schlosses steht, dass sie **keine
Maschinensicherheitssteuerung** ist.

Die Bedienung startet **gesperrt**. **Testbedienung entsperren** öffnet einen Dialog, der erklärt, dass sie das echte
Gerät sofort schaltet, dass sie keine Maschinensicherheitssteuerung ist und dass ein Befehl mit Zeitüberschreitung nie
wiederholt wird. Entsperrt wird erst nach dem Ankreuzen von **Mir ist klar, dass diese Schaltflächen das echte Gerät
schalten**. Danach werden Befehle ohne weitere Rückfragen gesendet, mit einer Ausnahme: **Entriegeln** und **Tür öffnen
(Falle ziehen)** an einem Türschloss fragen jedes Mal in einem Dialog nach („Diese Tür entriegeln?“, „Diese Tür
öffnen?“). **Testbedienung sperren**, das Verlassen oder Neuladen der Seite sperren sie wieder; das Entsperren wird
nicht gespeichert. Türschlösser beschreibt [Matter: Türschlösser](plugins/matter/door-locks.md).

Unter jeder Fähigkeit zeigt die Seite das Ergebnis ihres letzten Befehls und aktualisiert es laufend: wartet auf
Bestätigung, bestätigt, abgelehnt (mit dem Status des Geräts), nicht gesendet, Gerät meldet einen anderen Wert, nicht
bestätigt, ungewiss („hat vielleicht geschaltet, vielleicht auch nicht; wird nicht wiederholt“), eine späte Meldung oder
warum der Befehl abgewiesen wurde. Kommt keine Antwort, wiederholt ein erneuter Druck auf dieselbe Schaltfläche die
Anfrage mit derselben Befehls-ID: Der Befehl wird höchstens einmal gesendet. Hat Attraccess die erste Anfrage nie
erhalten, wird er jetzt gesendet. Die Ergebnisse beschreibt
[Direkte Befehle](plugins/matter/data-model.md#direkte-befehle).

Die **Aktionen testen** der **Übersicht** senden dieselben Befehle. **Jetzt auslesen** (braucht nur `matter.devices.read`, keine Entsperrung) liest die Werte des Teils vom Gerät.

### Hilfetexte

Matter-Begriffe (Fabric, Sidecar, Inbetriebnahme, Einrichtungs- und Freigabecode, Teil, Attestierung) haben an der
Stelle, an der sie zuerst vorkommen, einen sichtbaren Erklärsatz und einen **?**-Knopf mit mehr Details. Der Knopf öffnet
per Klick, Tippen oder Enter bzw. Leertaste und ist nach seiner Frage benannt (etwa „Was ist eine Fabric?“). Siehe
[Matter-Begriffe in einfachen Worten](plugins/matter/overview.md#matter-begriffe-in-einfachen-worten).

## Batterien

Der Tab **Batterien** des Bereichs Matter zeigt alle Batterien der Fabric in einer Tabelle: das **Gerät** (ein Link auf seine Seite), die **Ladung** in Prozent, die
**Stufe**, die das Gerät meldet, **Tausch nötig** (mit Batterietyp und -anzahl, die das Gerät nennt, etwa „4 × AA“, und
einem Ladefehler), **Zuletzt getauscht** und der **Zustand** des Geräts. Eine Ladung, die das Gerät nicht meldet, heißt „unbekannt“, nie 0.
Die Tabelle lässt sich durchsuchen und sortieren; sie beginnt mit der schwächsten Ladung, unbekannte Ladungen stehen
zuletzt. **Zuletzt getauscht** zeigt **Noch nicht beobachtet**, bis Attraccess einen Tausch gesehen hat. Ein Gerät,
das gerade nicht lesbar ist, fehlt. Die Benachrichtigungen zu Batterien beschreibt
[Matter: Batterien und Alarme](plugins/matter/batteries.md).

## Netzwerk und Infrastruktur

Der Tab **Netzwerk** enthält die **Fabric**: Die Fabric-Karte legt die Fabric an und zeigt Fabric-ID, Fingerabdruck des Root-Zertifikats und Speicherzustand. Sie warnt auch, dass das Löschen der Plugin-Daten die Fabric löscht: Das Deinstallieren behält die Daten, außer Sie entscheiden sich, sie ebenfalls zu löschen (siehe [Deaktivieren, Aktualisieren und Deinstallieren](plugins/matter/data-model.md#deaktivieren-aktualisieren-und-deinstallieren)).

Der Tab **Infrastruktur** enthält den Verbindungsstatus (Zustand, Versionen von Sidecar, matter.js und Wire-Protokoll, Kompatibilität, Fähigkeiten) und die
**Verbindungseinstellungen**. Solange der Sidecar nicht verbunden ist, sind die Versionen als **zuletzt bekannt**
markiert. Das Einstellungsformular prüft URL (`http` oder `https`), Token (32 bis 512 druckbare Zeichen) und
CA-Zertifikat (PEM) schon beim Tippen. Speichert ein anderer Administrator andere Einstellungen, während Sie bearbeiten,
sagt das Formular das, behält Ihre Eingaben und bittet Sie, vor dem Speichern neu zu laden. **CA-Zertifikat löschen**
lässt sich bis zum Speichern rückgängig machen. Das Token wird nach dem Speichern nie wieder angezeigt. Alles Weitere zur
Verbindung steht in der [Betriebsanleitung](plugins/matter/operator.md).

Gibt die Installation die Verbindung vor (die mitgelieferten Setups für Docker Compose, Coolify und balena), sind die
Einstellungen nur lesbar und als **Von der Installation vorgegeben** markiert: Die Seite zeigt die URL, dass ein Token
gesetzt ist (nie das Token), das CA-Zertifikat, wenn es aus einer CA-Datei stammt, und ob das Zertifikat gegen die aus
dem Token abgeleitete CA, eine CA-Datei oder gar nicht geprüft wird (`http` zu diesem Rechner). **Speichern**,
**Ersetzen** und **Konfiguration entfernen** sind gesperrt, mit Begründung. Der Hinweis nennt die Variablen,
`MATTER_SIDECAR_URL` und `MATTER_SIDECAR_AUTH_TOKEN` oder `MATTER_SIDECAR_AUTH_TOKEN_FILE`, und sagt, dass Sie sie dort
ändern, wo Attraccess installiert ist (die `.env` von Docker Compose, Coolify- oder balena-Variablen), und Attraccess
neu starten. Ein falscher Wert der Installation erscheint hier mit der zu korrigierenden Variable. Lehnt der Sidecar das
Token ab, sagt der Statushinweis, dass Sie für den Sidecar und Attraccess dasselbe Token setzen und beide neu starten.
Siehe [Von der Installation vorgegeben](plugins/matter/operator.md#von-der-installation-vorgegeben).

Benutzer mit `matter.devices.manage` sehen außerdem **Batterie-Benachrichtigungen**: **Schwach bei (%) oder weniger**
(Standard 20) und **Kritisch bei (%) oder weniger** (Standard 10). Beide sind ganze Zahlen, und die kritische Schwelle muss unter
der für schwach liegen. Das Formular prüft das schon beim Tippen. Siehe
[Matter: Batterien und Alarme](plugins/matter/batteries.md#benachrichtigungen).

## Thread-Netzwerk und Software-Updates

Thread und Software-Updates gibt es, damit Tab und Berechtigung schon stehen; die Funktionen kommen mit späteren
Plugin-Versionen. Jeder Tab sagt das, abhängig davon, was der Sidecar meldet (Funktionsfamilien `thread` und `ota`):

- **Thread-Netzwerk** erklärt, dass Thread nicht eingerichtet ist, und gibt Hinweise zum gemeinsamen 2,4-GHz-Band von
  Thread, Zigbee und WLAN. Die Abschnitte für Dataset, Border-Router, Funk-Koprozessoren und SMLIGHT-Diagnose sind
  Platzhalter.
- **Software-Updates** listet die Software, die jedes Gerät gerade ausführt. Updates suchen, freigeben und einspielen
  kommt mit der OTA-Unterstützung.

Die Inbetriebnahme ist kein Tab mehr: Sie ist **Gerät hinzufügen** → **Matter-Gerät**, siehe
[Ein Gerät hinzufügen](#ein-gerät-hinzufügen).

## Systemzustand

Eine Seite mit Verbindung und Kompatibilität des Sidecars, dem **Speicherzustand**, der Fabric, der Zahl der Geräte je
Zustand, den vom Sidecar unterstützten Funktionsfamilien und, für Benutzer mit `thread.network.read`, einem
Thread-Platzhalter. Eine Karte, die nicht in Ordnung ist, verlinkt auf den Tab, wo Sie es beheben können. Es ist der Tab **Systemzustand** des Bereichs Matter.

| Speicherzustand            | Bedeutung                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Speicher verbunden         | Matter läuft                                                                                                    |
| Speicher wird verbunden    | Matter pausiert, während Attraccess seinen Speicher bereitstellt                                                |
| Speicher getrennt          | Matter pausiert. Attraccess stellt den Speicher wieder bereit, sobald der Sidecar verbunden ist                 |
| Von anderer Instanz belegt | Eine andere Attraccess-Instanz belegt den Speicher. Verwenden Sie je Installation einen eigenen Sidecar         |
| Unsichere Verbindung       | Matter braucht TLS oder einen Sidecar auf demselben Rechner (Loopback)                                          |
| Speicherfehler             | Matter konnte nicht aus dem Speicher starten. Prüfen Sie die Protokolle und ob `AUTH_SESSION_SECRET` gleich ist |

## Live-Updates

Geräteliste, Geräteseite und Zustand aktualisieren sich ohne Neuladen der Seite: Attraccess sendet ein kurzes Signal „etwas
hat sich geändert“, und die Seite liest die neuen Daten über die normale, berechtigungsgeprüfte API. Sind die
Live-Updates nicht verfügbar, sagt die Seite, dass das Gezeigte veraltet sein kann, und aktualisiert sich etwa alle 15
Sekunden selbst, bis sie wieder funktionieren.
