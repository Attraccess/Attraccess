# CC100-Inbetriebnahme: Plattform-Software

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Seit dem **2026-09-06** ist die Inbetriebnahme destruktiv. Vorhandene Anwendungen und Workloads können
aufhören zu funktionieren oder gelöscht werden. Attraccess bewahrt vorhandene CODESYS-Anwendungen,
remanente SPS-Daten (Retain-Daten), andere Workloads oder deren Host-Einstellungen nicht auf, erstellt
keine Sicherungskopie davon und stellt sie nicht wieder her. Die [frühere Entscheidung zur
Bewahrung](plugins/wago/fw31-support.md) bleibt als Historie bestehen.

## Geführte Einrichtung

Die [Einrichtung](plugins/wago/cc100-commissioning.md) ist eine bestätigte Aktion: **Löschen und einrichten**. Bevor
sich an der Steuerung etwas ändert, prüft der Server:

- die Identität des CC100: ein unterstützter `751-9301`, `751-9401`, `751-9402` oder `751-9403` mit Firmware
  `04.09.01(31)` oder `04.10.06(32)`. Device-Tree-`model` und das DEVCONF-Suffix des ersten `compatible`-Eintrags
  müssen ein bekanntes Paar bilden (siehe
  [unterstützte Controller-Varianten](plugins/wago/cc100-commissioning.md#unterstützte-controller-varianten)).
  `/etc/os-release` wird als Text gelesen; BSP `VERSION_ID="2024.12.0"` allein genügt nicht.
- Administratorrechte, die Werkzeuge des Herstellers, die Kontowerkzeuge für den verwalteten SSH-Zugang und freien
  Speicher;
- das Laufzeit-Bundle des Servers, die Einstellungen des MQTT-Servers und dass die Steuerung diesen erreicht.

Danach führt er unter einer Operationssperre Folgendes aus:

1. Er entfernt, was eine frühere Einrichtung oder Verwaltung hinterlassen hat, und ersetzt die Werks-Hostschlüssel von
   WAGO.
2. Er stoppt CODESYS und deaktiviert es dauerhaft, auch eine gestoppte SPS, die beim Booten aktiviert ist, und prüft
   Prozess- und Boot-Zustand, bevor E/A gewährt wird.
3. Er bereitet die von der Firmware installierte Docker-Laufzeit des Herstellers vor und aktiviert sie bei Bedarf. Er
   zieht weder Engine noch Image aus einer externen Registry; nicht unterstützte Pakete, fehlende Werkzeuge und
   mehrdeutige Dienstzustände schlagen geschlossen fehl.
4. Er richtet dauerhaften Zugriff nur auf die erforderlichen digitalen Register ein und prüft Ausgangs-Eigentümerschaft
   und Berechtigungen des Laufzeit-Kontos erneut.
5. Er überträgt die Laufzeit mit eingeschränkten Registrierungs-Zugangsdaten, legt den verwalteten Zugang an,
   registriert die Steuerung und wartet auf ihre Live-Werte.

Jeder Schritt lässt sich wiederholen. **Erneut versuchen** und das Fortsetzen nach einem Neustart von Attraccess führen
denselben Versuch von vorne aus, der die Steuerung zuerst in den bekannten Zustand bringt. Das eingegebene Passwort wird
nie gespeichert: Ein temporärer Schlüssel von Attraccess ersetzt es, bis der verwaltete Zugang übernimmt.

## Hardware- und Neustart-Grenze

Das Installationsprogramm folgt dem [Hardware-Vertrag der Laufzeit](https://github.com/Attraccess/Attraccess/blob/main/apps/plugins/wago/cc100-runtime/HARDWARE.md)
und stellt bereit mit:

```text
--user 10001:10001 --cap-drop ALL --security-opt no-new-privileges
--network host --restart no
--env WAGO_HARDWARE_PROFILE=cc100-751-9301-fw31-digital-rtu-v1
--mount type=bind,src=/sys/devices/platform/soc/44009000.spi/spi_master/spi0/spi0.0/din,dst=/run/attraccess-wago/io/din,readonly
--mount type=bind,src=/sys/kernel/dout_drv/DOUT_DATA,dst=/run/attraccess-wago/io/dout
--mount type=bind,src=/sys/devices/platform/led/leds/run-green/brightness,dst=/run/attraccess-wago/io/led-run-green
--mount type=bind,src=/sys/devices/platform/led/leds/run-red/brightness,dst=/run/attraccess-wago/io/led-run-red
```

Auf einem `751-9402` liegt die Onboard-E/A auf einem Koprozessor, es gibt also keine DIN-/DOUT-Register.
Das Installationsprogramm reicht statt der beiden Register-Mounts das Shared-Memory-Gerät durch:

```text
--env WAGO_ONBOARD_IO=shared-memory
--device /dev/ONBOARD_IO:/run/attraccess-wago/io/onboard:rw
```

Es gibt UID `10001` das UIO-Gerät selbst frei (Modus `0600`, bei jedem Booten neu gesetzt).
Die Laufzeit übernimmt die Schreibberechtigung des Koprozessors vor ihrer ersten Anfrage und
startet nicht, solange ein anderer Besitzer sie hält.

Die beiden RUN-LED-Mounts sind optionale Statusrückmeldung. Sie werden nur hinzugefügt, wenn die
Dateien existieren, und eine fehlgeschlagene LED-Freigabe blockiert nie die E/A (siehe [RUN-LED-Status](#run-led-status)).
Beide DIN-/DOUT-Quellen müssen als die erwarteten regulären Dateien existieren, nicht als Ersatzverzeichnisse
oder Symlinks in der letzten Pfadkomponente. Es ist kein Root-Fallback, kein privilegierter Modus und kein breiter Mount von `/sys`,
`/dev`, Host-Root oder Docker-Socket zulässig. Das geschützte Laufzeit-
Statusverzeichnis und der separate schreibgeschützte Mount der privaten CA behalten ihren TLS-Vertrag.

Der dauerhafte Boot-Hook `/etc/rc.d/S99_zz_attraccess_wago start` verifiziert die Deaktivierung von CODESYS, die Eigentümerschaft und den
engen Registerzugriff, bevor Attraccess gestartet wird.
Die Neustartrichtlinie von Docker ist `no`. Ein root-eigener Host-Supervisor erlaubt höchstens fünf
Absturz-Neustarts pro Supervisor-Lauf und wiederholt vor jedem Start das vollständige Host-Gate.
Er prüft außerdem in jedem Zyklus den laufenden Schreiber, mit einer Pause von zwei Sekunden
zwischen den Zyklen. Beobachtungsfehler, Konflikte und erschöpfte Wiederholungsversuche deaktivieren die Freigabe der
Laufzeit und versuchen eine begrenzte Eindämmung. Ein fehlgeschlagenes oder nicht verifizierbares Stoppen bleibt
ein Fehler, der eine Wiederherstellung erfordert; es wird nie als erfolgreiche Eindämmung gemeldet.
Der Start erfordert außerdem eine begrenzte Bestätigung von einem Supervisor, der seine
eigene Sperre hält; der Start eines Hintergrundprozesses allein ist keine erfolgreiche Startquittung.

Ein Neustart des Docker-Daemons startet den Container nicht von selbst. Solange die Freigabe der Laufzeit
besteht, kann der Supervisor oder der geprüfte Hook ihn über das vollständige Gate und innerhalb seiner Grenzen fortsetzen.
Eine fehlgeschlagene Beobachtung während eines Daemon-Ausfalls kann stattdessen eine dauerhaft gesperrte Eindämmung auslösen, indem
`/etc/attraccess-wago/runtime-enabled` entfernt wird.
Nach dieser Sperre aktiviert weder der Hook-Start noch ein Neustart des Controllers die Laufzeit erneut.
Der Hook-`start` beendet sich derzeit mit `0`, ohne zu starten, wenn die Freigabe fehlt; das
ist ein deaktivierter No-op, kein erfolgreicher Start der Laufzeit.

Beheben Sie die Ursache und
[entfernen Sie die Steuerung und richten sie neu ein](plugins/wago/cc100-commissioning.md#wiederherstellung-nach-dauerhaft-gesperrter-eindämmung).
Nur eine Installation erzeugt die Freigabe neu. Es gibt keine Schaltfläche zum erneuten Aktivieren und keinen Schritt
zum Bearbeiten der Markierung. Die
[Ablösung durch die Sicherheitsentscheidung vom 2026-09-06](plugins/wago/fw31-support.md#sicherheits-nachtrag-vom-2026-09-06)
hält die ersetzte vorläufige Neustartrichtlinie fest.

Die Vorabprüfung verifiziert die Berechtigungen als UID/GID 10001, ohne zusätzliche Gruppen oder
Capabilities, mit kompatiblen Werkzeugen zur Rechteabgabe und no-new-privileges. Sie testet
DIN-Lesezugriff und DOUT-Lese-/Schreibzugriff, ohne Testwerte in Register zu schreiben.
Fehlende Werkzeuge, fehlende Register und nicht verifizierbare Berechtigungen schlagen geschlossen fehl.

Die Vorbereitung stoppt ausdrücklich beide Hersteller-Laufzeitauswahlen, bevor sie die Auswahl
`0` erzwingt. Sie verifiziert fehlende SPS-Prozesse, eine reguläre `rtsversion`, die genau `0` enthält,
fehlendes `S98_runtime` und keinen anderen aktivierten Boot-Eintrag, der auf eine bekannte
SPS-/Laufzeit-Ausführungsdatei auflöst. Die Prüfungen wiederholen sich nach einem Persistenz-Flush und
bevor die Laufzeit startet.

Die Prüfung der Ausgangs-Eigentümerschaft untersucht CODESYS-Prozesse/Boot-Zustand und alle Container,
einschließlich gestoppter Container. Mounts der exakten Ausgangsdatei, übergeordneter Verzeichnisse und kanonischer
Symlink-Aliasse sowie andere privilegierte Container stellen einen Konflikt dar. Nur der exakte
Vorgänger `attraccess-wago` ist ausgenommen, da das unter der Installationssperre laufende Installationsprogramm seine
Ersetzung steuert. Vor dem Gewähren von Berechtigungen muss dieser Vorgänger als
gestoppt mit deaktiviertem Neustart verifiziert sein.

Die Host-Absicherung lehnt die Nutzung der UID/GID 10001 durch Host-Konten/-Gruppen, nicht zugehörige Prozesse ab,
die diese numerische Identität verwenden, ebenso nicht verifizierte User-Namespace-Zuordnungen und offene beschreibbare
DOUT-Deskriptoren, einschließlich Pfaden, die dasselbe Gerät/denselben Inode referenzieren. Ein eigener Laufzeit-
Prozess ist nur nach vollständigen Prüfungen von Docker-ID, Namespace-Zuordnung und cgroup ausgenommen.
Unbekannte oder fehlgeschlagene Beobachtungen blockieren den Start. Dies sind wiederholte Beobachtungen,
kein Schutz vor jedem privilegierten Host-Schreiber, der eine Prüfung überholt; exklusive
Eigentümerschaft bleibt eine Betriebsanforderung.

Konfigurationsverzeichnisse und Sperren müssen die erwartete root-Eigentümerschaft,
restriktive Berechtigungen und Dateitypen haben. Die Boot-Veröffentlichung verwendet eine eindeutige reguläre
Staging-Datei im validierten Boot-Verzeichnis. Unsichere vorhandene Pfade werden abgelehnt.

Docker-Befehle wählen den lokalen Unix-Endpunkt des Controllers und verwerfen geerbte
Remote-Kontext-Einstellungen. Sie zielen nie auf den Daemon des Entwicklerrechners.

## RUN-LED-Status

Die Laufzeit steuert die RUN-LED des CC100 (grüne und rote Diode; beide leuchtend ergeben Gelb):

| Muster                                  | Bedeutung                                                |
| --------------------------------------- | -------------------------------------------------------- |
| Dauerhaft gelb                          | Laufzeitprozess startet                                  |
| Gelbes Blinken                          | Verbunden, wartet auf Registrierung (Kopplung)           |
| Rotes Blinken                           | MQTT-Broker nicht erreichbar                             |
| Abwechselnd grün/gelb                   | Registriert, noch keine Konfiguration akzeptiert         |
| Überwiegend rot, kurze Lücke            | Hardware- oder Konfigurationsfehler; Bereitschaft prüfen |
| Grüner Heartbeat, periodische Lichtshow | Bereit                                                   |
| Aus                                     | Laufzeit gestoppt (oder LED-Zugriff nicht verfügbar)     |

WAGO `ledserverd` belässt RUN auf `STATIC_OFF`, sobald CODESYS deaktiviert ist, und konkurriert daher nicht mit der
Laufzeit. Die LED ist kosmetisch: Fehlende Dateien oder Berechtigungen deaktivieren sie lediglich,
und sie ist keine Sicherheitsanzeige.

## Bereinigung und Sicherheit

Das Entfernen einer Steuerung, **Einrichtung abbrechen** und der nächste Einrichtungsversuch stoppen und entfernen die
Laufzeit und prüfen, dass der Container weg ist. Ein fehlender oder nicht erreichbarer Docker-Daemon oder eine
fehlgeschlagene Docker-Abfrage ist kein Beweis für einen gestoppten Schreiber; der Versuch schlägt dann fehl und kann
wiederholt werden. Keine dieser Aktionen stellt vorhandene SPS-Programme, Workloads, Daten oder Docker-Host-Einstellungen
wieder her oder aktiviert CODESYS erneut.

Gepinntes SSH, Prüfungen von Laufzeit-Prüfsumme und Manifest, TLS und der Widerruf der Registrierung bleiben erzwungen.
Der Start des Containers allein ist kein Abschluss: Die Einrichtung wartet auf einen frischen dauerhaften Heartbeat und
Live-Werte.

## Herstellerreferenzen

Die [Direkt-E/A-Anleitung](https://github.com/WAGO/cc100-howtos/blob/main/HowTo_Access_Onboard_IO/README.md) von WAGO
dokumentiert die exakten Register, den gepackten Dezimalzugriff und die Zuordnung des niederwertigsten Bits.
Das offizielle [CC100-Firmware-SDK](https://github.com/WAGO/cc100-firmware-sdk/tree/b2a09cc66ad07af54a34701d6cfc90f31aca5cd0)
liefert die Docker-, Laufzeit- und Boot-Skripte des Herstellers (diese Revision ist FW30-V04.08.09).

Die Herstelleraktivierung kann Boot-Links, Routing, Firewall und Speicher verändern; die
Deaktivieren-/Entfernen-Aktionen des Herstellers sind keine allgemeinen Umkehrungen. Die destruktive
Produktentscheidung entfernt die Pflicht, alte Workloads/Einstellungen wiederherzustellen. Sie
entfernt weder Kompatibilitätsprüfungen der Komponenten, dauerhafte Operations-Eigentümerschaft,
Verifikation der Nachbedingungen noch minimale E/A-Berechtigungen. Der
[FW31-Support-Eintrag](plugins/wago/fw31-support.md) bewahrt die Entscheidungshistorie.
