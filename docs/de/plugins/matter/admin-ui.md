# Matter: Verwaltungsseite

<!-- llms-description: Die Matter-Verwaltungsseite unter Geräte: ihre Tabs, wer was sieht, degradierte Zustände, die Oberfläche für den Gerätelebenszyklus, Live-Updates und was noch kommt. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

**Geräte → Matter** ist die zentrale Stelle, um Matter in Attraccess zu verwalten. Es gibt nur einen Eintrag in der
Seitenleiste und darunter mehrere Tabs. Die Adresse jedes Tabs lässt sich als Lesezeichen speichern oder teilen; die
Zurück- und Vor-Schaltflächen des Browsers und ein Neuladen behalten Ihre Position bei.

```text
 Matter
 ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
 │ ⚠ Matter-Sidecar nicht erreichbar                                                            │
 │   Nicht erreichbar seit 12:03. [Infrastruktur öffnen] [Jetzt erneut versuchen]               │
 ├──────────────────────────────────────────────────────────────────────────────────────────────┤
 │ Geräte │ Infrastruktur │ Thread-Netzwerk │ Inbetriebnahme │ Systemzustand │ Software-Updates │
 ├──────────────────────────────────────────────────────────────────────────────────────────────┤
 │ Anzeigen: [Alle aktiven ▾]   ( ) Archivierte und entfernte einbeziehen                       │
 │ ┌────────────────────────────────────────────────────────────────────────────────────────┐   │
 │ │ Plug (7)   [Nicht übernommen] [Erreichbar]                                             │   │
 │ │ ⚠ Nicht übernommenes Gerät – in Flows erst nach Übernahme nutzbar.                     │   │
 │ │ Acme / Plug · Software 1.0.3 · 2 Teile · zuletzt gesehen 12:01                         │   │
 │ │ [Übernehmen] [Archivieren] [Entfernen erzwingen] [Details]                             │   │
 │ └────────────────────────────────────────────────────────────────────────────────────────┘   │
 └──────────────────────────────────────────────────────────────────────────────────────────────┘
```

Auf dem Smartphone werden die Tabs zu einer Auswahlliste über dem Inhalt.

## Wer was sieht

Die Seite öffnet sich für Benutzer mit `matter.devices.read` oder `thread.network.read`. Jeder Tab prüft dann seinen
eigenen Schlüssel, und Benutzer sehen nur die Tabs, die sie nutzen dürfen. Ein Link auf einen Tab, den Sie nicht sehen
dürfen, führt Sie zum ersten Tab, den Sie sehen dürfen. Die Schlüssel stehen in [Matter: Berechtigungen](plugins/matter/permissions.md).

| Tab              | Sichtbar mit                                     | Aktionen erfordern                                                                                                                   |
| ---------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Geräte           | `matter.devices.read`                            | `matter.devices.manage`: übernehmen, reparieren, neu verknüpfen, archivieren, wiederherstellen, Entfernen erzwingen, Namen, Abgleich |
| Infrastruktur    | `matter.devices.read`                            | `matter.devices.manage`: Einstellungen, Fabric, Wiederherstellungsschlüssel, Backup, Restore                                         |
| Thread-Netzwerk  | `thread.network.read`                            | `thread.network.manage` (noch keine Aktion)                                                                                          |
| Inbetriebnahme   | `matter.devices.commission`                      | –                                                                                                                                    |
| Systemzustand    | `matter.devices.read` oder `thread.network.read` | – (Thread-Karten brauchen `thread.network.read`)                                                                                     |
| Software-Updates | `matter.devices.read`                            | `matter.devices.manage` (Freigeben und Einspielen, später)                                                                           |

Benutzer mit reinem Leserecht sehen keine Bearbeiten- oder Lebenszyklus-Schaltfläche, und Attraccess sendet nie eine
Anfrage, die ihre Berechtigungen ablehnen würden.

## Degradierte Zustände

Solange der Sidecar nicht verbunden ist, nennt ein Banner auf jedem Tab den Grund und wo er behoben wird: **nicht
eingerichtet**, **Verbindung wird aufgebaut**, **nicht erreichbar**, **Token abgelehnt**, **inkompatibel** oder
**falsch konfiguriert**. Es zeigt, seit wann das so ist und wann der nächste Versuch stattfindet, und verlinkt auf die
**Infrastruktur**. Benutzer mit `matter.devices.manage` erhalten außerdem **Jetzt erneut versuchen**, das sofort neu
verbindet, statt auf den nächsten Versuch zu warten. Eine Warnung vor einer unverschlüsselten Verbindung (einfaches
`http` zu einem anderen Rechner) erscheint an derselben Stelle.

Der Rest der Seite bleibt nutzbar: Die Geräteliste zeigt, was Attraccess zuletzt wusste, und eine fehlschlagende Anfrage
betrifft nur den Bereich, zu dem sie gehört. Sollte die ganze Matter-Seite einmal abstürzen, fängt Attraccess das ab; der
Rest der Anwendung arbeitet weiter.

## Matter einrichten

Geräte treten der eigenen Matter-Netzwerkidentität von Attraccess bei, der **Fabric**. Bei einer frischen Installation
gibt es noch keine. Solange der Sidecar verbunden ist, aber keine Fabric hat, erscheint unter dem Verbindungsbanner auf
jedem Tab außer Infrastruktur und Inbetriebnahme (dort bieten die Fabric-Karte und der Hinweis der Inbetriebnahme
dasselbe) ein Banner **Zuerst Matter einrichten**.
Benutzer mit `matter.devices.manage` erhalten **Matter einrichten**, das den Einrichtungsdialog an Ort und Stelle öffnet:
Sie bleiben auf dem Tab, auf dem Sie waren. Alle anderen lesen, dass ein Administrator mit **Matter-Geräte verwalten**
die Einrichtung übernehmen muss.

Der Einrichtungsdialog erklärt die Fabric und bietet zwei Wege:

- **Neu einrichten** legt eine neue Fabric an. Nach einer ausdrücklichen Bestätigung (**Anlegen**) legt Attraccess die
  Fabric, einen Wiederherstellungsschlüssel und das erste Backup an und zeigt den Wiederherstellungsschlüssel einmal an.
  Der Dialog lässt sich erst schließen, wenn Sie bestätigt haben, dass Sie den Schlüssel gesichert haben. Gab es schon
  einen Wiederherstellungsschlüssel, entfällt dieser Schritt.
- **Aus Backup wiederherstellen** öffnet den Wiederherstellungsassistenten, zum Beispiel nach einer Neuinstallation. Ist
  keine Wiederherstellung möglich (etwa über eine unverschlüsselte Verbindung), ist die Option mit Begründung
  deaktiviert.

Das Öffnen oder Schließen des Dialogs legt nichts an; nichts wird je automatisch angelegt oder wiederhergestellt. Danach
verschwindet das Banner, und der Tab Inbetriebnahme zeigt den Ablauf ohne Neuladen.

Die Reihenfolge folgt dem, was zuerst behoben werden muss: Solange der Sidecar nicht verbunden ist, erscheint nur das
Verbindungsbanner. Muss die Fabric wiederhergestellt werden, führt ein Banner **Matter muss wiederhergestellt werden** zur
Wiederherstellung auf der Infrastruktur (**Wiederherstellung öffnen**, für Benutzer, die nur lesen dürfen, **Infrastruktur
öffnen**); eine neue Fabric bietet es nie an. Siehe
[Matter: Backup und Wiederherstellung](plugins/matter/backup-restore.md).

## Geräte

Die Liste zeigt jedes Gerät mit Name (oder Produktname und Node-ID), Lebenszyklus-Zustand, Zustand (erreichbar, schläft,
veraltet, nicht erreichbar, Störung; ein schlafendes Gerät erscheint nicht als offline), Hersteller und
Produkt, Software- und Hardwareversion, Anzahl der Teile und dem Zeitpunkt, zu dem es zuletzt gesehen wurde.
**Anzeigen** filtert nach Zustand; archivierte und entfernte Geräte sind ausgeblendet, solange Sie sie nicht einbeziehen.

Geräte, die eine Entscheidung brauchen, stehen zuerst und werden erklärt:

| Zustand          | Bedeutung                                                                                        | Was Sie tun können                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Nicht übernommen | Das Gerät ist in der Fabric, aber niemand hat es übernommen. Es ist in Flows nicht nutzbar.      | **Übernehmen** (mit optionalem Namen), **Archivieren**, **Entfernen erzwingen** |
| Getrennt         | Der Datensatz hat sein Gerät verloren (nicht mehr gelistet oder Fabric geändert). Nicht nutzbar. | **Reparieren**, **Neu verknüpfen**, **Archivieren**, **Entfernen erzwingen**    |
| Übernommen       | In Benutzung.                                                                                    | **Reparieren**, **Entfernen erzwingen** (auf der Detailseite)                   |
| Archiviert       | In der Liste ausgeblendet, nicht nutzbar.                                                        | **Wiederherstellen**, **Entfernen erzwingen**                                   |
| Entfernt         | Aus Attraccess entfernt; der Verlauf bleibt erhalten.                                            | –                                                                               |

Nicht übernommene und getrennte Geräte lassen sich nur über diese Aktionen ändern: keine Testbedienung und keine „Benutzen“-Schaltfläche (**Jetzt auslesen** liest nur).
**Neu verknüpfen** lässt Sie das nicht übernommene Gerät wählen, das das getrennte ersetzt hat. Unterscheiden sich
Hersteller, Produkt oder Seriennummer, bestätigen Sie das in einem zweiten Schritt. **Entfernen erzwingen** verlangt eine
Bestätigung, die sagt, dass das Gerät nur aus Attraccess entfernt wird: Es wird nicht auf Werkseinstellungen
zurückgesetzt und nicht aus der Matter-Fabric entfernt. Was jede Aktion bewirkt, steht in
[Matter: Datenmodell und Lebenszyklus](plugins/matter/data-model.md).

Der **Abgleich** zeigt das Ergebnis des letzten Vergleichs mit dem Inventar des Sidecars, und **Abgleich jetzt
ausführen** startet einen.

### Ein Gerät

**Details** öffnet das Gerät auf einer eigenen Seite (`/matter/devices/<id>`) mit einem Link zurück zur Liste. Sie zeigt

- die Identität, die das Gerät meldet: Hersteller, Produkt, Seriennummer, Hardware- und Softwareversion, Attestierung,
- Name, Beschreibung und Ort, bei einem übernommenen Gerät bearbeitbar (höchstens 100, 500 und 100 Zeichen),
- **Teile dieses Geräts**: die Endpunkte als Baum, mit demselben Erklärsatz wie im Benennen-Schritt. Jedes Teil trägt
  seinen Namen als Titel, sonst seinen Alltagstyp mit Nummer (etwa „Steckdose (Teil 1)“ oder „Unbekannte Art von Teil
  (Teil 3)“); ein benanntes Teil zeigt diese Typbezeichnung neben dem Namen. Ein Chip ergänzt das primäre Profil in
  verständlichen Worten (etwa „Schalter“), wenn die Typbezeichnung das nicht schon sagt. Teile, die nur dem Gerät
  dienen (das Gerät selbst, der Aggregator einer Bridge, Software-Updates, Stromversorgung), tragen eine einzeilige
  Erklärung und kein Namensfeld. Hat das Gerät kein anderes Teil oder hat das Teil schon einen Namen, steht dort statt
  der Erklärung ein Namensfeld. Jedes andere Teil hat einen bearbeitbaren Namen. Jedes Teil zeigt die Bridge, hinter
  der es hängt, und ob die Bridge es sieht, sowie seine Fähigkeiten: jedes zugeordnete
  [Standardprofil](plugins/matter/profiles.md) mit Werten und Einheiten, **Unterstützt** oder **Teilweise
  unterstützt**, **Von Attraccess getestet** oder **Nicht von Attraccess getestet** (nur zur Information),
  Markierungen **Veraltet**, den Grund für unbekannte Werte, Zählerrücksetzungen und -überläufe mit dem Wert davor, den
  Zeitraum periodischer Energiewerte, Dimmerstufen in Prozent und bei Schaltern den Hinweis, dass sie keine Freigabe im
  Sinne der Maschinensicherheit sind. Teile mit Befehlen können eine [Testbedienung](#testbedienung) haben, und **Jetzt auslesen** liest die Werte frisch vom Gerät. Weiterer aktueller Zustand (etwa eines
  Schlosses) folgt mit Markierungen **Aktuell** oder **Veraltet** und dem Zeitpunkt der Beobachtung,
- **Zustand**: den Zustand und seit wann, das letzte Lebenszeichen, das Meldeintervall, wie lange das Gerät schweigen
  darf, seinen Energiesparmodus, eine aktive Störung und einen Hinweis, solange Ereignisse verpasst sein können,
- ein Wert, der nach einer unbeobachteten Zeit verändert vorgefunden wurde, trägt **Unbeobachtet geändert**,
- wo das Gerät in Flows verwendet wird (noch nicht verfügbar: Die Seite sagt „In keinem Flow verwendet“),
- **Verlauf**: was das Gerät gemeldet hat, neueste zuerst, mit der Herkunft (ein anderes Ökosystem, das Tastenfeld, ein
  Attraccess-Befehl), nachträglich gelesene Einträge als solche markiert, und **Ältere Einträge anzeigen** für mehr. Er
  wird aus dem Audit-Log gelesen; ist das nicht lesbar, sagt die Seite das, statt einen leeren Verlauf zu zeigen,
- einen eingeklappten Bereich **Diagnose** mit rohen Gerätetypen, Cluster-, Attribut- und Befehls-IDs, den Fähigkeiten
  und zugeordneten Profilen (mit dem, was fehlt) als JSON, den Clustern, die noch kein Profil liest, und für jeden
  Endpoint, woher jeder Fähigkeitswert stammt. Sie brauchen ihn nie, um ein Gerät zu nutzen; er ist für den Support gedacht.

### Testbedienung

Benutzer mit `matter.devices.command-direct` sehen bei jeder Fähigkeit mit Befehlen eines übernommenen Geräts eine
Testbedienung: **Ein**, **Aus** und **Umschalten**, bei Dimmern eine Stufe (0 bis 254) mit **Stufe setzen**. Ein Befehl,
den das Gerät gerade nicht annehmen kann, ist deaktiviert, mit dem Grund in einfachen Worten. Neben der Bedienung steht,
dass sie **keine Maschinensicherheitssteuerung** ist.

Die Testbedienung startet **gesperrt**. **Testbedienung entsperren** öffnet einen Dialog, der erklärt, dass sie das echte
Gerät sofort schaltet, dass Ein/Aus keine Maschinensicherheitssteuerung ist und dass ein Befehl mit Zeitüberschreitung
nie wiederholt wird. Entsperrt wird erst nach dem Ankreuzen von **Mir ist klar, dass diese Schaltflächen das echte Gerät
schalten**. Danach werden Befehle ohne weitere
Rückfragen gesendet. **Testbedienung sperren**, das Verlassen oder Neuladen der Seite sperren sie wieder; das Entsperren
wird nicht gespeichert.

Unter jeder Fähigkeit zeigt die Seite das Ergebnis ihres letzten Befehls und aktualisiert es laufend: wartet auf
Bestätigung, bestätigt, abgelehnt (mit dem Status des Geräts), nicht gesendet, Gerät meldet einen anderen Wert, nicht bestätigt, ungewiss
(„hat vielleicht geschaltet, vielleicht auch nicht; wird nicht wiederholt“), eine späte Meldung oder warum der Befehl abgewiesen wurde.
Kommt keine Antwort, wiederholt ein erneuter Druck auf dieselbe Schaltfläche die Anfrage mit derselben Befehls-ID: Der Befehl
wird höchstens einmal gesendet. Hat Attraccess die erste Anfrage nie erhalten, wird er jetzt gesendet. Die
Ergebnisse beschreibt [Direkte Befehle](plugins/matter/data-model.md#direkte-befehle).

**Jetzt auslesen** (braucht nur `matter.devices.read`, kein Entsperren) liest die Werte des Teils vom Gerät.

### Hilfetexte

Name, Ort und Beschreibung sagen, wofür sie da sind, mit einem Beispiel und wo der Wert erscheint. Der
Benennen-Schritt, die Geräteseite und der Übernehmen-Dialog nutzen dieselben Texte. Matter-Begriffe (Fabric, Sidecar,
Inbetriebnahme, Einrichtungs- und Freigabecode, Wiederherstellungsschlüssel, Teil, Attestierung, Abgleich, übernommen
und nicht übernommen) tragen dort, wo sie zuerst vorkommen, einen sichtbaren Erklärsatz und einen **?**-Knopf, der mehr
Details öffnet. Der Knopf öffnet sich per Klick, Tippen oder mit Enter oder Leertaste und ist nach seiner Frage benannt
(zum Beispiel „Was ist eine Fabric?“). Siehe
[Matter-Begriffe in einfachen Worten](plugins/matter/overview.md#matter-begriffe-in-einfachen-worten).

## Infrastruktur

Der Verbindungsstatus (Zustand, Sidecar-, matter.js- und Wire-Version, Kompatibilität, Fähigkeiten), die
**Verbindungseinstellungen** und der Bereich **Fabric und Backup**. Solange der Sidecar nicht verbunden ist, sind die
Versionen als **zuletzt bekannt** markiert. Das Einstellungsformular prüft URL (`http` oder `https`), Token (32 bis 512
druckbare Zeichen) und CA-Zertifikat (PEM) schon beim Tippen. Speichert ein anderer Administrator währenddessen andere
Einstellungen, sagt Ihnen das Formular das, behält Ihre Änderungen und verlangt ein Neuladen, bevor Sie speichern können:
So wird nichts stillschweigend überschrieben. **CA-Zertifikat entfernen** lässt sich bis zum Speichern rückgängig machen.
Das Token wird nach dem Speichern nie wieder angezeigt. Alles Weitere zur Verbindung steht in
[Matter: Betriebsanleitung](plugins/matter/operator.md), Fabric und Backups in
[Matter: Backup und Wiederherstellung](plugins/matter/backup-restore.md). Ohne Fabric bietet die Fabric-Karte **Matter
einrichten** an, das denselben Einrichtungsdialog wie das Banner öffnet.

## Thread-Netzwerk, Inbetriebnahme und Software-Updates

Thread und Software-Updates gibt es, damit Adresse und Berechtigung bereitstehen; die Funktionen kommen mit späteren Plugin-Versionen.
Jeder sagt das, ausgehend von dem, was der Sidecar meldet (Funktionsfamilien `thread`, `commissioning` und `ota`):

- **Thread-Netzwerk** erklärt, dass Thread nicht eingerichtet ist, und gibt Hinweise, wie sich Thread, Zigbee und WLAN das
  2,4-GHz-Band teilen. Bereiche für Dataset, Border Router, Radio-Co-Prozessoren und SMLIGHT-Diagnose sind Platzhalter.
- **Inbetriebnahme** ist ein geführter Ablauf auf einer eigenen Seite: Gerät vorbereiten, Code eingeben oder scannen,
  Fortschritt verfolgen, Gerät benennen. Meldet der Sidecar die Familie `commissioning` nicht, sagt der Tab das und bietet
  keine Eingabe an. Die Code-Eingabe erscheint erst, wenn es eine Fabric gibt: Ohne Fabric erklärt der Tab den Grund und
  bietet **Matter einrichten** an (oder nennt, wer das übernehmen muss); ist der Sidecar nicht verbunden oder muss die
  Fabric wiederhergestellt werden, sagt er das stattdessen. Teilen, das Entfernen aus der Fabric und die weiteren Administratoren eines Geräts stehen nicht in
  diesem Tab, sondern auf der Seite des Geräts selbst. Siehe
  [Inbetriebnahme, Teilen und Entfernen](plugins/matter/commissioning.md).
- **Software-Updates** listet die Software, die jedes Gerät gerade nutzt. Updates finden, freigeben und einspielen kommt
  mit der OTA-Unterstützung.

## Systemzustand

Eine Seite mit Verbindung, Kompatibilität, Fabric, Backup, Abgleich und Ereigniszählern, Gerätezuständen, den Funktionsfamilien, die der
Sidecar unterstützt, und für Benutzer mit `thread.network.read` einem Thread-Platzhalter. Eine Karte, die nicht in
Ordnung ist, verlinkt auf den Tab, auf dem Sie das beheben können. Die Verbindungskarten folgen dem Status, den die Seite
alle 5 Sekunden prüft; Fabric, Backup und Abgleich aktualisieren sich alle 30 Sekunden. Beides pausiert, solange der
Browser-Tab im Hintergrund ist.

## Live-Updates

Geräteliste, Gerät und sein Zustand aktualisieren sich ohne Neuladen: Attraccess sendet ein kurzes „etwas hat sich
geändert“-Signal, und die Seite liest die neuen Daten über die normale, berechtigungsgeprüfte API. Sind Live-Updates nicht
verfügbar, sagt die Seite, dass das Angezeigte veraltet sein kann, und aktualisiert sich etwa alle 15 Sekunden selbst,
bis sie wieder funktionieren.
