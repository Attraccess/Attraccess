# Matter

<!-- llms-description: Das Plugin Matter verbindet Attraccess mit einem separaten Matter-Sidecar, der mit Matter-Geräten spricht; Überblick, Voraussetzungen und Links zu den Anleitungen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Das Plugin **Matter** ist die Grundlage für die Unterstützung von Matter-Smart-Home-Geräten in Attraccess. Es verbindet
sich mit einem separaten **Matter-Sidecar**-Prozess, der als Einziger den Matter-Stack ausführt. Die Matter-Fabric liegt
in der Datenbank von Attraccess. In Betrieb genommene Geräte werden live mit ihren
[Standard-Fähigkeitsprofilen](plugins/matter/profiles.md) (Schalter, Sensoren, Batterie, Energie) und normalisierten
Werten aufgelistet. Benutzer mit `matter.devices.command-direct` können **Testbefehle** (Ein, Aus, Umschalten,
Dimmstufe) von der Geräteseite oder über die API an ein Gerät senden; siehe
[Direkte Befehle](plugins/matter/data-model.md#direkte-befehle). In
[Flows](plugins/matter/flow-node.md) steuern Sie die Geräte, starten durch sie, lesen ihre Werte und warten auf sie, zum Beispiel um eine Sitzung nach einem Energiezähler abzurechnen. Ein/Aus ist keine Maschinensicherheitssteuerung.

> [!WARNING]
> **Das Löschen der Plugin-Daten löscht die Matter-Fabric endgültig.** Das Deinstallieren behält die Daten des Plugins
> und damit die Fabric, egal wie es installiert wurde; eine erneute Installation setzt mit ihnen fort. Nur wenn Sie die
> Daten zusätzlich löschen (im Bestätigungsdialog oder später unter **Daten entfernter Plugins**), wird die Fabric
> gelöscht, und danach müssen alle Geräte auf Werkseinstellungen zurückgesetzt werden. Die Matter-Daten sind geschützt:
> Zum Löschen muss der Plugin-Name zur Bestätigung eingegeben werden. Erstellen Sie vorher eine
> [Datenbanksicherung](plugins/matter/backup-restore.md). Deaktivieren oder Aktualisieren des Plugins erhält die Fabric.
> Siehe [Deaktivieren, Aktualisieren und Deinstallieren](plugins/matter/data-model.md#deaktivieren-aktualisieren-und-deinstallieren).

## Voraussetzungen

- Attraccess 2.1.0-beta.0 oder neuer und das Plugin `matter`, installiert wie unter
  [Plugins installieren](plugins/installing-plugins.md) beschrieben. Es benötigt die Berechtigungen `PLUGIN_STORAGE`
  und `MANAGE_SECRETS`, `SEND_NOTIFICATIONS` und `READ_USERS` für Batteriehinweise sowie `BLE_TRANSPORT` für die
  Inbetriebnahme über Bluetooth. Automatische Updates installieren nie eine Version, die mehr Berechtigungen verlangt
  als bestätigt: Eine Administratorin oder ein Administrator muss sie erst bestätigen.
- Das Upgrade einer 1.x-Installation (SQLite) übernimmt die Daten des Plugins nicht: Das Plugin startet auf
  PostgreSQL leer und muss neu eingerichtet werden (siehe
  [Umzug von SQLite auf PostgreSQL](installation/updating.md#umzug-von-sqlite-auf-postgresql)).
- Der **Matter-Sidecar**, ein separater Node.js-Prozess oder Container (Node.js `>=26.13.0 <27`), den Sie selbst bauen,
  absichern und betreiben. Attraccess spricht ihn mit einem Service-Token an, über Loopback oder TLS. Siehe die
  [Betriebsanleitung](plugins/matter/operator.md).
- Netzwerkzugriff vom Sidecar zu Ihren Matter-Geräten (mDNS und UDP), sobald eine Fabric existiert.

## Wo es erscheint

Matter hat keinen Eintrag in der Seitenleiste. Seine Geräte stehen in der Liste aller Geräte (**Geräte → Alle Geräte**,
Filter **Herkunft** = **Matter**), werden mit **Gerät hinzufügen** → **Matter-Gerät** hinzugefügt und haben die übliche
Geräteseite mit den zusätzlichen Tabs **Teile**, **Details** und **Verlauf**. Was Matter als Ganzes betrifft, ist der
Bereich **Matter** unter **Einstellungen** mit Tabs für das Netzwerk (die Fabric), Thread-Netzwerk, Infrastruktur
(Verbindungseinstellungen zum Sidecar), Batterien, Systemzustand und Software-Updates.

## Auf der Ressourcenseite

Personen mit **Ressourcen verwalten** sehen die Matter-Geräte, die die Flows einer Ressource verwenden, in der Kachel [Geräte](devices/overview.md#geräte-auf-der-ressourcenseite) ihrer Detailseite. Unter **Handlungsbedarf** steht ein Gerät, das nicht erreichbar ist, sich nicht rechtzeitig gemeldet hat, eine Störung oder einen Alarm meldet, eine schwache Batterie hat oder nicht mehr in der Fabric ist. Ein schlafendes Gerät (eines, das Strom spart und selten meldet) ist in Ordnung.

## Matter-Begriffe in einfachen Worten

Die Verwaltungsseite erklärt diese Begriffe dort, wo sie zuerst vorkommen, in einem sichtbaren Satz. Ein **?**-Knopf
daneben öffnet mehr Details; er funktioniert mit Maus, Touch und Tastatur (Enter oder Leertaste).

| Begriff          | In einfachen Worten                                                                                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fabric           | Das sichere Matter-Netz Ihrer Attraccess-Installation: die Geräte, die ihr vertrauen, und ihre Schlüssel. Jede Matter-App hat ihre eigene Fabric, und ein Gerät kann zu mehreren gleichzeitig gehören.                                                              |
| Sidecar          | Ein kleiner eigener Dienst, der für Attraccess per Matter mit den Geräten spricht. Er muss im selben Netzwerk wie die Geräte sein. Er selbst speichert nichts.                                                                                                      |
| Inbetriebnahme   | Ein Matter-Gerät zu Attraccess hinzufügen, damit Attraccess es steuern kann. Attraccess prüft das Gerät, gibt ihm die Schlüssel der Fabric und liest aus, welche Teile es hat.                                                                                      |
| Einrichtungscode | Der QR-Code oder die 11- oder 21-stellige Nummer, die einem neuen Gerät beiliegt. Er zeigt, dass Sie das Gerät in der Hand haben. Attraccess nutzt ihn einmal und speichert ihn nie.                                                                                |
| Freigabecode     | Ein befristeter Code aus einer anderen Matter-App (Apple Home, Google Home, SmartThings, Home Assistant) für ein Gerät, das diese App schon steuert. Er funktioniert ein paar Minuten lang wie ein Einrichtungscode. Matter nennt ihn auch manuellen Kopplungscode. |
| Teil (Endpunkt)  | Ein Gerät kann mehrere Teile haben, die für sich arbeiten, zum Beispiel die zwei Steckdosen einer Steckdosenleiste. Attraccess schaltet oder liest jedes Teil einzeln. In Matter heißt ein Teil Endpunkt.                                                           |
| Attestierung     | Die Prüfung des Gerätezertifikats, um sicherzugehen, dass es ein echtes, zertifiziertes Matter-Gerät ist. Ein Gerät, das sie nicht besteht, lässt sich nur mit einer Entwicklungs-Ausnahme hinzufügen.                                                              |

## In diesem Bereich

- [Architektur](plugins/matter/architecture.md): wer was besitzt, Vertrag, Fehler und Ereignisse
- [Geräte in Flows](plugins/matter/flow-node.md): Teile, Werte, Schlossereignisse und Befehle in Flows
- [Verwaltungsseite](plugins/matter/admin-ui.md): wo die Teile von Matter sind (Geräteseiten und Bereich unter Einstellungen), Berechtigungen und degradierte Zustände
- [Betriebsanleitung](plugins/matter/operator.md): Sidecar bauen und starten, Konfiguration, Attraccess verbinden
- [Datenmodell und Verlauf](plugins/matter/data-model.md): Geräte, Namen, Zustand, Befehle und Verlauf
- [Backup und Wiederherstellung](plugins/matter/backup-restore.md): Matter ist Teil der Datenbanksicherung von Attraccess
