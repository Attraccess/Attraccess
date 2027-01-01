# Geführte Inbetriebnahme des WAGO CC100

<!-- llms-description: So richten Sie eine WAGO-CC100-Steuerung in Attraccess ein: im Netzwerk finden, bestätigen, warten und was bei einem Fehlschlag zu tun ist. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Verwenden Sie diese Anleitung, um einen WAGO CC100 `751-9301`, `751-9401`, `751-9402` oder `751-9403` (siehe [Unterstützte Controller-Varianten](#unterstützte-controller-varianten)) in eine lokale, vom Internet getrennte Attraccess-Installation in Betrieb zu nehmen. Der lokale Attraccess-Server und der Controller müssen sich im selben privaten Netzwerk befinden.

Die Einrichtung einer Steuerung besteht aus zwei Bildschirmen und danach etwa 25 Minuten Wartezeit.

> [!WARNING]
> Die Einrichtung löscht die Steuerung. Ihr aktuelles Programm wird dauerhaft gestoppt, CODESYS wird dauerhaft deaktiviert und andere Workloads können entfernt werden. Attraccess sichert nichts und stellt nichts wieder her. Schalten Sie vorher die an die Steuerung angeschlossenen Geräte aus.

## Sicherheitsgrenze

Die CC100-Laufzeit ist nicht sicherheitsbewertet. Sie ist kein Not-Halt, keine Personenschutzfunktion und kein Ersatz für zertifizierte Sicherheitsschaltkreise. Halten Sie Sicherheitsschaltkreise unabhängig vom Controller und lassen Sie den physischen Aufbau von einer Fachkraft prüfen, bevor Sie Geräte anschließen oder ihn in Betrieb nehmen.

## Unterstützte Controller-Varianten

Attraccess liest die Identität des Controllers nach der SSH-Anmeldung und bevor es etwas verändert: `/etc/os-release`, `/etc/REVISIONS` sowie die Device-Tree-Einträge `model` und `compatible` unter `/sys/firmware/devicetree/base/`. Modell-String und erster `compatible`-Eintrag müssen eines der bekannten Paare unten bilden; jede andere Kombination wird als nicht erkanntes Modell abgelehnt. Das erkannte Modell wird mit der Steuerung gespeichert und in der Oberfläche angezeigt, zum Beispiel „WAGO CC100 751-9403“. Steuerungen, die vor der Variantenerkennung eingerichtet wurden, sind als `751-9301` erfasst.

| Bestellnummer                  | Device-Tree-Modell                          | Erster `compatible`-Eintrag           | Onboard-E/A                                                                                                                    | Status in Attraccess                                     |
| ------------------------------ | ------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `751-9301`                     | `CC100-751-9301`                            | `wago,stm32mp151-cc100-751_9301-1011` | 8 DI (X12), 4 DO 0,5 A (X5), 2 AI 0-10 V (X14), 2 AO 0-10 V (X6), 2 RTD Pt1000/Ni1000 (X13), RS-485 (X11), 2 Ethernet, microSD | Unterstützt                                              |
| `751-9401`                     | `CC100-751-9401`                            | `wago,stm32mp151-cc100-751_9301-1013` | Wie `751-9301`, zusätzlich CAN/CANopen an X8                                                                                   | Unterstützt (gleiche DI/DO-Register wie `751-9301`)      |
| `751-9402`, `751-9402/000-001` | `CC100-751-9401` (Firmware-Fehler von WAGO) | `wago,stm32mp151-cc100-751_9301-1012` | 8 DI, 8 konfigurierbare DIO (X5), 2 AI, 2 AIO, 2 RTD, 2 RS-485 (X8, X11), TPM, USB-C                                           | Unterstützt; X5-Ausgänge benötigen die X5-Feldversorgung |
| `751-9403`                     | `CC100-751-9403`                            | `wago,stm32mp151-cc100-751_9301-1018` | 8 DI, 4 DO, kein AI, 2 AO, 2 RTD, RS-485, DALI (X14)                                                                           | Unterstützt                                              |

Die Firmware des `751-9402` meldet den Modell-String des `751-9401`; Attraccess unterscheidet beide am `compatible`-Eintrag mit `-1012`. Verglichen werden nur das Herstellerpräfix `wago,`, `cc100` und dieses DEVCONF-Suffix des `compatible`-Eintrags; die Einträge in der Tabelle stammen aus den FW28- und FW30-Images. Der `751-9412/000-001` „Secure CC100“ nutzt eine eigene Firmware-Linie und wird nicht unterstützt. Jedes andere Modell wird abgelehnt.

Alle unterstützten Varianten müssen die Firmware `04.09.01(31)` oder `04.10.06(32)` ausführen; siehe [Unterstützungsgrenzen für FW31](plugins/wago/fw31-support.md#firmware-richtlinie-für-alle-varianten). `751-9301`, `751-9401` und `751-9403` teilen sich dieselben digitalen Ein- und Ausgangsregister, daher steuert Attraccess alle drei mit demselben Hardwareprofil der Laufzeit. Auf jedem davon können Sie DI1 bis DI8, DO1 bis DO4 und Modbus RTU über RS-485 konfigurieren. Die Frontplatte zeigt die übrigen Klemmen der Variante (analoge Ein- und Ausgänge, RTD, CAN, DALI) unter **Noch nicht unterstützt**; sie lassen sich nicht konfigurieren.

Der `751-9402` betreibt seine Onboard-E/A auf einem Cortex-M4-Koprozessor. Linux erreicht ihn über das Shared-Memory-Gerät `UIO_SHM` (Link `/dev/ONBOARD_IO`). Die Attraccess-Laufzeit steuert diesen gemeinsamen Speicher direkt an, mit demselben Protokoll wie die Firmware-Bibliothek von WAGO (Version 3, gleich in Firmware 31 und 32). Die Einrichtung reicht `/dev/ONBOARD_IO` in den Laufzeit-Container durch. Auf dem `751-9402` können Sie konfigurieren:

- X12 DI1 bis DI8 als Eingänge.
- X5 DIO1 bis DIO4 als digitale Ausgänge. Es sind dieselben vier Ausgangskanäle wie DO1 bis DO4 der anderen Varianten.
- Modbus RTU über RS-485 an X11.

Die Richtung einer DIO-Klemme lässt sich noch nicht wählen; DIO1–DIO4 sind nur Ausgänge. Das Shared-Memory-Layout des `751-9402` ist im Repository unter `apps/plugins/wago/cc100-runtime/HARDWARE.md` dokumentiert.

X5 DIO5 bis DIO8, die analogen Eingänge, AIO1 und AIO2, RTD/PT1 und PT2 sowie RS-485 an X8 erscheinen unter **Noch nicht unterstützt**.

> [!WARNING]
> Die X5-Ausgänge des `751-9402` schalten die 24-V-Feldversorgung an X5 Uin+ (Pin 1) und 0 V (Pin 2). Ohne diese Versorgung bleiben die Ausgänge aus; Controller und Eingänge funktionieren weiter. Der `751-9301` benötigt sie nicht.

Solange die Attraccess-Laufzeit die Schreibberechtigung des Koprozessors hält, kann die E/A-Prüfung von WAGO im WBM die Ausgänge nicht übernehmen. Das ist die eigene Exklusivitätsregel von WAGO. Wenn Sie den Controller aus Attraccess entfernen, wird die Berechtigung freigegeben.

## Bevor Sie beginnen

- Schließen Sie die Steuerung an die Stromversorgung und an X1 oder X2 an dasselbe private Netzwerk wie Attraccess an (`10.0.0.0/8`, `172.16.0.0/12` oder `192.168.0.0/16`). Eine Steuerung braucht bis zu zwei Minuten zum Starten.
- Geben Sie ihr eine feste IPv4-Adresse (statische Adresse oder DHCP-Reservierung für ihre MAC-Adresse). Attraccess erreicht sie weiterhin unter der Adresse, die bei der Einrichtung verwendet wurde.
- Die Steuerung benötigt die Firmware `04.09.01(31)` oder `04.10.06(32)`; siehe [Unterstützungsgrenzen für FW31](plugins/wago/fw31-support.md#firmware-richtlinie-für-alle-varianten).
- Wählen Sie in den WAGO-Einstellungen den MQTT-Server, den die Steuerung verwenden soll (**Standard-MQTT-Server**). Ist nur ein MQTT-Server konfiguriert, wird dieser verwendet. Die Steuerung muss ihn erreichen können, er darf also nicht `localhost` heißen. Importieren Sie bei TLS mit einer privaten CA deren Zertifikat in den Einstellungen des MQTT-Servers.
- Die Steuerung benötigt etwa 100 MB freien Speicher und muss von ihrem internen Speicher starten. Eine Steuerung, die von einer microSD-Karte startet, wird abgelehnt: Schalten Sie sie aus, entnehmen Sie die Karte und schalten Sie sie wieder ein.
- Die Steuerung benötigt weder eine Internetverbindung noch eine Container-Registry. Ihre Software wird mit dem Attraccess-Server ausgeliefert. Für die lokale Entwicklung führen Sie einmal `pnpm nx run plugin-wago:install-runtime-dev` aus und starten die API neu, oder starten Sie den Entwicklungsserver mit `pnpm serve --with-wago-runtime`.

## Controller in Betrieb nehmen

1. Öffnen Sie **Geräte → Alle Geräte → Gerät hinzufügen → WAGO-Steuerung**. Attraccess durchsucht das Netzwerk selbst und zeigt für jede gefundene Steuerung eine Karte. Wählen Sie Ihre aus und dann **Weiter**.
2. Funktionieren weder das Werkspasswort noch ein von Attraccess aufbewahrter Zugang, fragt Attraccess nach dem auf der Steuerung eingestellten Passwort. Es wird nur für diese Einrichtung verwendet und nie gespeichert. Auch eine schon einmal eingerichtete Steuerung, selbst von einer anderen Attraccess-Installation, hat ein solches Passwort. Kennt es niemand, setzen Sie die Steuerung auf Werkseinstellungen zurück.
3. Attraccess prüft Modell, Firmware, Speicherplatz und ob die Steuerung den MQTT-Server erreicht. Bis hierhin wurde an der Steuerung nichts verändert. Mit **LED blinken lassen** sehen Sie, welche Steuerung Sie gleich einrichten. Geben Sie einen **Namen** ein und wählen Sie **Löschen und einrichten**.
4. Warten Sie. Die Seite zeigt den Fortschritt in vier Schritten: prüfen, vorbereiten, installieren und verbinden. Sie können die Seite verlassen; Sie werden benachrichtigt, wenn die Einrichtung abgeschlossen oder fehlgeschlagen ist. Lassen Sie die Steuerung eingeschaltet.
5. Wählen Sie **Anschlüsse einrichten**, um Attraccess mitzuteilen, was an den Ein- und Ausgängen angeschlossen ist, oder **Später**. Prüfen Sie, dass jeder konfigurierte Ein- und Ausgang die erwartete Klemme ist, bevor Sie Geräte anschließen.

### Zu einer Einrichtung zurückkehren

Öffnen Sie erneut **Gerät hinzufügen → WAGO-Steuerung**. Laufende und fehlgeschlagene Einrichtungen stehen unter **Nicht abgeschlossene Einrichtungen**; mit **Öffnen** sehen Sie den Fortschritt oder was als Nächstes zu tun ist. Auch die Benachrichtigung über eine fehlgeschlagene Einrichtung öffnet sie.

### Wenn Ihre Steuerung nicht in der Liste steht

Wählen Sie **Nicht dabei?** und geben Sie die Adresse ein. Ein Feld für den Netzwerkbereich erscheint nur, wenn Attraccess nicht ermitteln kann, welches Netzwerk durchsucht werden soll, zum Beispiel wenn es in einem Container läuft und keine Adresse in Ihrem Netzwerk konfiguriert ist. Ein eingegebener Bereich darf höchstens ein `/22` sein, zum Beispiel `192.168.0.0/22`. Attraccess durchsucht höchstens 4096 Adressen.

Nur private IPv4-Adressen funktionieren: `10.0.0.0/8`, `172.16.0.0/12` und `192.168.0.0/16`. Link-Local-Adressen (`169.254.x.x`) werden nicht unterstützt.

Eine Steuerung, die Attraccess bereits verwaltet, wird als **Bereits eingerichtet** angezeigt und lässt sich nicht auswählen. Hat sie eine neue Adresse bekommen, erkennt Attraccess sie trotzdem und lehnt eine erneute Einrichtung ab. [Ändern Sie stattdessen ihre Adresse in ihren Einstellungen](plugins/wago/cc100-runtime.md#mqtt-server-oder-gespeicherte-ssh-adresse-ändern).

Attraccess erkennt eine WAGO-Steuerung an ihrer Webseite. An ein Gerät, das es nicht erkannt hat, sendet es keine Anmeldedaten, und auch nicht, bevor Sie es ausgewählt haben.

### Eine Einrichtung abbrechen

**Einrichtung abbrechen** funktioniert jederzeit. Vor dem Löschen der Steuerung wurde nichts verändert. Danach entfernt Attraccess, was es installiert hat, und hinterlässt eine Anmeldung, die Sie kennen: das Werkspasswort oder das Passwort, das die Steuerung hatte. Das vorherige Programm kommt nicht zurück.

Lässt sich die Steuerung nicht aufräumen, zum Beispiel weil sie nicht erreichbar ist, wird die Einrichtung trotzdem geschlossen. Die Steuerung hat dann möglicherweise noch das zufällige Root-Passwort der Einrichtung, sodass Sie sich eventuell nicht an ihr anmelden können. Die nächste Einrichtung in diesem Attraccess entfernt, was übrig ist; andernfalls setzen Sie die Steuerung auf Werkseinstellungen zurück.

Ein Neustart von Attraccess verliert keine Einrichtung: Sie wird selbstständig fortgesetzt.

## Fehlermeldungen

Eine fehlgeschlagene Einrichtung sagt, was passiert ist und was zu tun ist, und bietet eine Hauptschaltfläche an. **Erneut versuchen** entfernt die Reste des früheren Versuchs selbst. **Details für den Support** zeigt Schritt, Fehlercode, Modell, Firmware, Adresse und Zeit, mit einer Schaltfläche **Kopieren**. Derselbe Grund steht im Server-Log. Passwörter, Schlüssel und Ausgaben der Steuerung sind nie enthalten.

| Fehlercode                                                                                   | Was zu tun ist                                                                                                                                                      |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controller-unreachable`                                                                     | Strom und Netzwerkkabel prüfen, zwei Minuten warten, erneut versuchen.                                                                                              |
| `not-a-wago-controller`                                                                      | Das Gerät unter dieser Adresse ist keine WAGO-Steuerung. Adresse prüfen.                                                                                            |
| `unsupported-model`, `unsupported-firmware`                                                  | Ein unterstütztes Modell und Firmware 31 oder 32 verwenden.                                                                                                         |
| `password-refused`                                                                           | Das auf der Steuerung eingestellte Passwort eingeben. Ist es nicht bekannt, die Steuerung auf Werkseinstellungen zurücksetzen.                                      |
| `already-set-up`                                                                             | Hat sich nur die Adresse geändert, diese in den Einstellungen der Steuerung ändern. Für eine neue Einrichtung die Steuerung zuerst aus Attraccess entfernen.        |
| `controller-changed`                                                                         | **Erneut versuchen** hat unter dieser Adresse eine andere Steuerung angetroffen, oder die Steuerung wurde zurückgesetzt. Erneut suchen und die Steuerung auswählen. |
| `controller-tools`                                                                           | Die Steuerung auf Werkseinstellungen zurücksetzen, dann erneut versuchen.                                                                                           |
| `login-rights`                                                                               | `root` oder einen Benutzer verwenden, der `sudo` nutzen darf.                                                                                                       |
| `not-enough-storage`                                                                         | Platz auf der Steuerung schaffen oder sie auf Werkseinstellungen zurücksetzen, dann erneut versuchen.                                                               |
| `sd-card`                                                                                    | Die Steuerung startet von einer microSD-Karte. Ausschalten, Karte entnehmen, wieder einschalten, dann erneut versuchen.                                             |
| `mqtt-not-chosen`                                                                            | In den WAGO-Einstellungen einen Standard-MQTT-Server wählen.                                                                                                        |
| `mqtt-invalid`, `mqtt-certificate`                                                           | Einstellungen oder Zertifikat des MQTT-Servers korrigieren.                                                                                                         |
| `mqtt-no-provisioner`                                                                        | Prüfen, ob der MQTT-Server läuft und eine Zugangsverwaltung hat.                                                                                                    |
| `mqtt-localhost`, `mqtt-unresolvable`, `mqtt-unreachable`                                    | Eine Adresse verwenden, die die Steuerung erreicht, und Port und Firewall prüfen.                                                                                   |
| `runtime-missing`                                                                            | Das WAGO-Plugin aktualisieren oder neu installieren.                                                                                                                |
| `codesys-stop-failed`, `docker-start-timeout`, `host-key-replacement`, `service-not-started` | Steuerung aus- und wieder einschalten, zwei Minuten warten, erneut versuchen.                                                                                       |
| `clock`                                                                                      | Die Uhrzeit auf Steuerung und Server einstellen.                                                                                                                    |
| `transfer-failed`, `connect-timeout`, `secure-access-failed`                                 | Netzwerk und MQTT-Server prüfen, Steuerung eingeschaltet lassen, erneut versuchen.                                                                                  |
| `controller-busy`                                                                            | Warten, bis die andere Aktion an dieser Steuerung beendet ist.                                                                                                      |
| `interrupted-by-update`                                                                      | Attraccess wurde während der Einrichtung aktualisiert. Erneut versuchen.                                                                                            |
| `step-failed`                                                                                | Erneut versuchen. Passiert es wieder, die Details an den Support senden.                                                                                            |

## Was auf der Steuerung passiert

Nach **Löschen und einrichten** führt Attraccess Folgendes aus:

1. Es hinterlegt einen eigenen temporären Anmeldeschlüssel, damit Ihr Passwort nicht gespeichert werden muss.
2. Es entfernt, was eine frühere Einrichtung oder ein früherer Attraccess-Server hinterlassen hat.
3. Es ersetzt [Werks-Hostschlüssel](#werks-hostschlüssel).
4. Es stoppt und deaktiviert CODESYS dauerhaft und bereitet Docker und den eng begrenzten Zugriff auf die Onboard-E/A vor.
5. Es überträgt die Attraccess-Laufzeit, prüft die Uhr der Steuerung, startet die Laufzeit mit einmaligen MQTT-Zugangsdaten, legt ein eigenes Verwaltungskonto an und setzt ein neues zufälliges Root-Passwort, das Attraccess verschlüsselt speichert.
6. Es registriert die Steuerung, wartet auf ihre Live-Werte, entfernt den temporären Schlüssel und beendet als letzten Schritt die Root-Anmeldung mit Passwort über SSH. Dafür startet die Steuerung neu; die Einrichtung ist fertig, wenn ihre Live-Werte wieder ankommen.

Die MQTT-Zugangsdaten werden erst nach der Übertragung der Software erzeugt. Eine registrierte Steuerung, deren Einrichtung nicht abgeschlossen wurde, behält bei einer erneuten Einrichtung Gerät, Name und Konfiguration. Hat Attraccess noch einen Zugang aus einer früheren Verwaltung der Steuerung, zum Beispiel nach **Löschen erzwingen**, meldet sich die Einrichtung damit an.

### Werks-Hostschlüssel

Die Firmware von WAGO liefert auf jeder Steuerung dieselben öffentlichen Platzhalter-Hostschlüssel aus. Die Firmware `04.09.01(31)` ersetzt sie nie; die Firmware `04.10.06(32)` ersetzt sie beim Start, außer beim ersten Start nach einem Firmware-Update. Attraccess behält nie einen davon: Die Einrichtung erzeugt neue Schlüssel auf der Steuerung.

Dem ersten Schlüssel, den Attraccess sieht, vertraut es von da an. Was das bedeutet, beschreibt das [Bedrohungsmodell](plugins/wago/threat-model.md).

### Wiederherstellung nach dauerhaft gesperrter Eindämmung

Der Boot-Hook auf der Steuerung lässt die Laufzeit nach einer fehlgeschlagenen Prüfung aktiviert und versucht es nach bestätigter Eindämmung erneut; der letzte Fehler steht in `/etc/attraccess-wago/supervisor.last-error`. Hooks älterer Releases haben die Aktivierung entfernt und bleiben deaktiviert. [Entfernen Sie dann die Steuerung](plugins/wago/cc100-runtime.md#einen-controller-entfernen) und richten Sie sie neu ein. Beim Entfernen werden auch ihre Konfigurationsrevisionen gelöscht, notieren Sie die Konfiguration daher vorher.

## Nach der Einrichtung

- Live-Werte, Konfiguration, Befehle, Laufzeit-Updates, Erneuerung der Zugangsdaten, Wechsel des MQTT-Servers oder der Adresse und das Entfernen finden Sie auf der Geräteseite der Steuerung.
- Unter **Wiederherstellungsoptionen** in der Karte **Controller** auf dem Tab **Einstellungen** der Steuerung zeigen Sie das Root-Passwort an (im Audit-Protokoll vermerkt), richten den Zugang erneut ein oder wiederholen ein Laufzeit-Update.
- Halten Sie die Uhren von Steuerung und Server per NTP synchron. Attraccess akzeptiert bis zu fünf Sekunden Vorlauf; eine Steuerung mit stärker abweichender Uhr kann offline erscheinen.

### Konfiguration über die API

Die folgenden Endpunkte sind **ausschließlich Referenzen für die Entwicklerintegration** und erfordern `resources.update`:

1. Speichern Sie die vollständige gewünschte Konfiguration mit `POST /api/wago/controllers/:id/configuration/draft` und `{ "snapshot": { ... } }`. Ein über die Oberfläche gespeicherter Entwurf ist ebenfalls gültige Eingabe für die folgenden Schritte.
2. Validieren Sie ihn mit `POST /api/wago/controllers/:id/configuration/validate`. Stoppen Sie und korrigieren Sie jeden zurückgegebenen Validierungsfehler.
3. Prüfen Sie die resultierenden Änderungen mit `POST /api/wago/controllers/:id/configuration/review`. Bestätigen Sie, dass das zurückgegebene `diff` beabsichtigt ist, und behalten Sie den zurückgegebenen `reviewedHash` des Entwurfs.
4. Veröffentlichen Sie den geprüften Entwurf mit `POST /api/wago/controllers/:id/configuration/publish`. Notieren Sie die zurückgegebenen Werte `revision` und `contentHash`; Attraccess veröffentlicht diese gewünschte Konfiguration an den Controller.
5. Fragen Sie `GET /api/wago/controllers/:id/configuration/revisions` ab, bis die notierte Revision `state: "applied"`, ein nicht leeres `reportedAt` und denselben `contentHash` wie beim Veröffentlichen hat. Lautet ihr Zustand `rejected`, stoppen Sie, korrigieren Sie die vollständige gewünschte Konfiguration und wiederholen Sie den Ablauf mit einer neuen Revision.

Bestätigen Sie außerdem einen aktuellen Heartbeat und die erwartete Laufzeitversion. Ein Bericht über eine angewendete Konfiguration belegt die Annahme dieser Revision, nicht die physische Hardware-Bereitschaft oder eine Rückmeldung der Ausgänge. Betreiben Sie Anlagen nicht allein aufgrund einer API-Antwort.

## Aktuelle Einschränkungen des Releases

- Eine gelungene Einrichtung sagt nichts über die physische Verdrahtung aus. Prüfen Sie jeden Ausgang, bevor Sie Geräte anschließen.
- Vorhandene CODESYS-Anwendungen und andere Workloads bleiben nicht erhalten.
- Eigene Laufzeit-Uploads werden nicht unterstützt.
