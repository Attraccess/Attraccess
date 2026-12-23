# Unterstützungsgrenzen der CC100-FW31-Software

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

## Firmware-Richtlinie für alle Varianten

Jede CC100-Variante, die Attraccess in Betrieb nimmt (`751-9301`, `751-9401`, `751-9402`, `751-9403`; siehe
[unterstützte Controller-Varianten](plugins/wago/cc100-commissioning.md#unterstützte-controller-varianten)),
muss die Firmware **04.09.01(31)** oder **04.10.06(32)** ausführen. Dieselbe Regel gilt für alle
Varianten, nicht eine je Variante. Beide Firmwares liefern dieselbe `/etc/os-release` aus; nur
`/etc/REVISIONS` unterscheidet sie. Die Bereitstellung lehnt jede andere Firmware ab und nennt
die gefundene und die akzeptierten Versionen; aktualisieren Sie den Controller, starten Sie ihn neu
und beginnen Sie eine neue Inbetriebnahmesitzung. Die Servereinstellung `WAGO_CC100_FIRMWARE_BASELINE`
bleibt `31`: Sie nennt die älteste akzeptierte Firmware-Generation, und Firmware 32 wird darunter
akzeptiert.

Der `751-9402` betreibt seine Onboard-E/A auf einem Koprozessor; die Laufzeit steuert ihn über das
Shared-Memory-Gerät `/dev/ONBOARD_IO` an (siehe
[unterstützte Controller-Varianten](plugins/wago/cc100-commissioning.md#unterstützte-controller-varianten)).

## Ablösung vom 2026-09-06: destruktive Inbetriebnahme

Die Produktentscheidung vom **2026-09-06** löst die unten aufgeführten Anforderungen zur Erhaltung
und Wiederherstellung früherer Workloads ab. Die Inbetriebnahme übernimmt den CC100: Vorhandene
Anwendungen und Workloads funktionieren möglicherweise nicht mehr oder werden gelöscht. Attraccess
erhält vorhandene CODESYS-Programme, remanente SPS-Daten (Retain-Daten), andere Workloads
oder deren Host-Einstellungen nicht, erstellt keine Sicherungskopie davon und stellt sie nicht wieder her. Es gibt eine einzige Bestätigung der destruktiven
Installationsfolgen; keine separate Freigabe eines SPS-Backups und keine verpflichtende WBM-Schranke.

Der aktuelle Übertragungsvertrag stoppt und deaktiviert CODESYS immer dauerhaft und
verifiziert Prozess- und Boot-Zustand, **bevor digitale E/A freigegeben wird**. Schlägt die
Verifizierung fehl, wird Registrierung bzw. Laufzeitstart verhindert. Dies gilt auch dann, wenn CODESYS
bereits gestoppt war. Die unterstützte Docker-Aktivierung/-Installation des Herstellers und die
dauerhafte, eng begrenzte E/A-Vorbereitung sind Teil der Übertragung; nicht unterstützte Komponenten,
fehlende Register und unabhängige Ausgangsschreiber schlagen weiterhin geschlossen fehl (fail closed). Siehe den aktuellen
[Plattformvertrag](plugins/wago/commissioning-platform.md) und die
[Anleitung für Betreiber](plugins/wago/cc100-commissioning.md).

Die Bereinigung gleicht die fehlgeschlagene Installation und ihre Zugangsdaten ab; sie macht die
destruktive Übernahme nicht rückgängig und aktiviert CODESYS nicht wieder. Integritätsjournale, gepinntes
SSH, prüfsummengeprüfte Offline-Artefakte, TLS-Registrierung, frische Zugangsdaten/Zustimmung bei
Wiederholung und die Wiederherstellung des Verwaltungszugangs bleiben erforderlich. Die vollständige
Härtung der Verwaltung ist davon getrennt; eine erfolgreiche Installation stellt sie nicht her.

Die folgenden Abschnitte bleiben als Entscheidungshistorie erhalten. Ihre alten Erhaltungsschranken und
pauschalen Aussagen, die Docker-/E/A-Vorbereitung sei nicht implementiert, sind überholt und keine
Anweisungen für den aktuellen Betreiber-Ablauf. Prüfungen der Quellkompatibilität bleiben erforderlich;
die Produktentscheidung bedeutet nicht, dass beliebige Firmware oder unbekannte Komponentenversionen
unterstützt werden.

### Sicherheits-Nachtrag vom 2026-09-06

Die spätere Sicherheitsrevision löst den zwischenzeitlichen Docker-Neustartentwurf `on-failure:5` ab.
Die aktuelle Bereitstellung verwendet die Docker-Neustartrichtlinie `no` und einen Host-Supervisor im Besitz von root.
Jeder von höchstens fünf Absturz-Neustarts pro Supervisor-Lauf wiederholt die vollständige Schranke aus CODESYS-Prüfung,
Besitzprüfung und Prüfung der eng begrenzten Berechtigungen; laufende Schreiber werden zusätzlich periodisch
geprüft. Beobachtungsfehler, Konflikte und erschöpfte Wiederholungen deaktivieren die Aktivierung
und versuchen eine begrenzte Eindämmung. Ein nicht verfügbarer Daemon oder ein nicht verifiziertes Stoppen
des Containers bleibt ein Fehler, wobei der Wiederherstellungsbesitz erhalten bleibt.

Die spätere Korrektur der Spezifikation löst außerdem die zwischenzeitliche Anweisung ab, den Boot-Hook
nach jedem Supervisor-Fehler aufzurufen. Ein gewöhnlicher Neustart nur des Daemons erlaubt einen
geprüften Start nur, solange die Aktivierung vorhanden bleibt. Die Eindämmung entfernt diese Aktivierung;
der Hook-Aufruf `start` endet derzeit mit `0`, ohne neu zu starten, und ein Neustart hebt die Sperre
nicht auf. Aktuelle geführte Sitzungen behalten die mit Token versehene
[Bereinigungs-/Neuinbetriebnahmeroute des
Assistenten](plugins/wago/cc100-commissioning.md#wiederherstellung-nach-dauerhaft-gesperrter-eindämmung):
Bereinigung, dann eine noch nicht registrierte Installation erneut versuchen oder die bestehende
Registrierung entfernen und neu in Betrieb nehmen. Nur die Installation stellt die Aktivierung wieder
her; es gibt weder eine manuelle Marker-Erstellung noch einen UI-/API-Vorgang zum erneuten Aktivieren.
Fehlender Wiederherstellungsbesitz oder eine nicht verifizierte Bereinigung bleibt ein Hindernis.

Der Host-Schutz lehnt Kollisionen von Konten/Gruppen mit UID/GID 10001, fremde Prozesse
mit dieser Identität, nicht verifizierte Namespace-Zuordnungen und nicht der Laufzeit gehörende (fremde) beschreibbare DOUT-
Deskriptoren ab, einschließlich Inode-Aliasen. Ausnahmen für die eigene Laufzeit erfordern vollständige Docker-
ID-, Namespace- und cgroup-Prüfungen. Konfigurations-/Sperrpfade und die bereitgestellte Boot-Veröffentlichung
müssen die Prüfungen auf Root-Besitz, Berechtigungen und Dateityp bestehen. Dies ist Software-
Durchsetzung mit Beobachtungs- und Race-Grenzen, keine Sicherheitsfunktion.

## Entscheidungshistorie vor der Umfangsänderung vom 2026-09-06

Die Bedienoberfläche für Betreiber ist die geführte Inbetriebnahme; die folgenden Hinweise sind keine
Anleitungen zur manuellen Einrichtung durch Betreiber.

### Implementierte Teilmenge (historisch)

Host- und Shell-Prüfungen erfordern eine eindeutige CC100-FW31-Identität. Ein BSP-Label allein
genügt nicht. Die Übertragung der Laufzeit behält die Wiederherstellung nach unterbrochener Übertragung, minimale
Container-Rechte, exakte Mounts digitaler Register und Prüfungen auf konkurrierende Container bei.
Sowohl ein laufender CODESYS-Prozess als auch sein gespeicherter Boot-Link `S98_runtime` blockieren
die Installation, ohne SPS-Daten zu verändern.

Die Verwaltungsoberfläche unterstützt additive Schlüssel für ein vorhandenes Nicht-Root-OpenSSH-Konto
oder einen **Dropbear-2025.88**-Peer (Firmware 31) bzw. **Dropbear-2025.89**-Peer (Firmware 32), der auf derselben erfolgreich authentifizierten,
gepinnten SSH-Verbindung identifiziert wurde. Der Identifikationsdatensatz von OpenSSH wird im Speicher geparst
und verworfen; fehlende, doppelte oder widersprüchliche Datensätze bleiben unbekannt. Der Zugriff auf die ausführbare Datei von Root-Prozessen
ist nicht erforderlich. Unbekannte Versionen, gemischte Daemons und Root-Konten
werden abgelehnt. Anderen Dropbear-Prozessen wird nicht die Version des verbundenen Peers zugewiesen.
Das Datensatzformat stammt aus dem [Identifikationsaustausch von OpenSSH](https://github.com/openssh/openssh-portable/blob/V_10_0_P2/kex.c).
Es wird nur verwendet, nachdem derselbe SSH-Client erfolgreich mit strikter Hostschlüssel-Prüfung
und Authentifizierung beendet wurde. Die Verbindungsfreigabe ist deaktiviert.
Jeder neue Schlüssel deaktiviert Agent-, Port- und X11-Weiterleitung sowie die PTY-Zuweisung. Das
Journal sorgt für atomares Hinzufügen, Ablauf, Wiederherstellung nach Unterbrechung und Ablehnung
gleichzeitiger Bearbeitung. Eine frische gepinnte Verbindung muss sich nur mit dem neuen Schlüssel
authentifizieren. Ein eigenes Verzeichnis für autorisierte Schlüssel oder eine PAM-Ablehnung lässt die Verifizierung
fehlschlagen und löst die Wiederherstellung aus. Dies belegt den Befehlszugriff des Kontos, keinen
Ausführer mit minimalen Rechten; Shell-Befehle behalten die Rechte dieses Kontos. Die Unterstützung der vollständigen Baseline
ist ausdrücklich `UNSUPPORTED`; die Registrierung behauptet keine Root-/Passwort- oder WBM-Einschränkungen.

Die alte Start-Aktion für installiertes Docker ist deaktiviert. Der angenommene LSB-Vertrag `status=3`
wird durch den Herstellerquellcode widerlegt, und das Daemon-only-Journal kann
Netzwerk-Hooks nicht rückgängig machen. Die Prüfung ruft nie eine Init-Statusaktion auf
und akzeptiert die Existenz der normalen Hersteller-Datei `daemon.json`. Eine gestoppte installierte
Laufzeit meldet `unsupported-lifecycle-dependencies`. Gespeicherte Berichte können die veraltete
Aktivierungsaktion nicht freischalten; der Koordinator lehnt sie ab, bevor er ein Token speichert
oder den Controller kontaktiert. Vorhandene Tokens bleiben erhalten.

Journale mit `start-intent` oder `started` bleiben ungelöst, selbst wenn Docker
gestoppt ist oder eine alte Quittung `restored` meldet: Der Start durch den Hersteller kann nach einem fehlgeschlagenen Daemon-Start
`WAGO_DOCKER_IPT` hinterlassen. Wiederherstellung und Abschluss behalten diese
Journale mit `unresolved-lifecycle-effects`; es wird kein Hersteller-Stopp abgeleitet. Ein fehlendes
Journal kann die Wiederherstellung ebenfalls nicht belegen. Nur ein vorbereitetes Journal ohne einen der beiden Start-Marker
kann passiv abgeglichen werden. Moderne Firmware-/Dienst-Snapshots müssen übereinstimmen; Basis-Journale
enthielten diese Snapshots nie, daher wird der aktuelle Kontext separat in `reconciliation/` erfasst,
ohne historische Nachweise zu erfinden. Teilweise moderne Snapshots werden nicht als Legacy behandelt.
Der Hilfsmechanismus für den Abschluss `accepted` hat keinen Produktionsaufrufer und bietet keinen geführten Abschluss des Lebenszyklus.
