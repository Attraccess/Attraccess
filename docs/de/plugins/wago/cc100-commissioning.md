# Geführte Inbetriebnahme des WAGO CC100

<!-- llms-description: Anleitung zur Inbetriebnahme eines WAGO-CC100-Controllers in einer lokalen, vom Internet getrennten Installation, einschließlich MQTT-Claim und Wiederherstellung. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Verwenden Sie diese Anleitung, um einen WAGO CC100 `751-9301`, `751-9401`, `751-9402` oder `751-9403` (siehe [Unterstützte Controller-Varianten](#unterstützte-controller-varianten)) in eine lokale, vom Internet getrennte Attraccess-Installation in Betrieb zu nehmen. Der lokale Attraccess-Server und der Controller müssen sich im selben privaten Netzwerk befinden.

## Sicherheitsgrenze

Die CC100-Laufzeit ist nicht sicherheitsbewertet. Sie ist kein Not-Halt, keine Personenschutzfunktion und kein Ersatz für zertifizierte Sicherheitsschaltkreise. Halten Sie Sicherheitsschaltkreise unabhängig vom Controller und lassen Sie den physischen Aufbau von einer Fachkraft prüfen, bevor Sie Geräte anschließen oder ihn in Betrieb nehmen.

## Was Attraccess tut und was nicht

Attraccess verwendet einen reinen SSH-Inbetriebnahmeablauf. Das WAGO Web-Based Management (WBM) ist **kein** Bestandteil der normalen Inbetriebnahme:

- Der Browser automatisiert, leitet oder umgeht weder das WBM noch dessen Zertifikatsbehandlung oder Zugangsdaten.
- Attraccess erkennt keine Controller in einem Subnetz. Die Eingabe einer privaten Controller-IP-Adresse ist nur ein Hinweis und kein Identitätsnachweis.
- Vergleichen Sie vor der Freigabe der Übertragung das physische Etikett und den Standort im Servicenetz des ausgewählten Controllers mit dem Ziel-Controller. Beschaffen Sie anschließend dessen SSH-Fingerabdruck aus einem vertrauenswürdigen Inventar oder von einem autorisierten Techniker über einen unabhängigen Kanal. Den gescannten Fingerabdruck zurück in das Formular zu kopieren ist keine unabhängige Identitätsauthentifizierung. Gehen Sie nicht davon aus, dass der CC100 seinen SSH-Fingerabdruck anzeigt.
- USB-C-Servicezugang und WBM sind ausschließlich Notfallwege (Break-Glass) zur Wiederherstellung. Verwenden Sie die firmwarespezifischen Wiederherstellungsanweisungen von WAGO vor Ort, wenn SSH nicht verfügbar ist; verwenden Sie das WBM nicht, um einen Fehler der Attraccess-Inbetriebnahme zu umgehen.

Der Server prüft den gepinnten Hostschlüssel sowie die Prüfsumme und das Manifest des mitgelieferten Laufzeit-Releases, bereitet die unterstützte Plattform vor, überträgt das Release per SSH und startet die Registrierung. Die Vorbereitung verwendet die in der Firmware installierten Docker-Werkzeuge des Herstellers und richtet dauerhaften Zugriff nur auf die erforderlichen digitalen Register ein. Die FW31-Herstelleraktion `install` lädt keine Engine herunter und entpackt keine; fehlende Docker-Binärdateien bleiben nicht unterstützt. Der Controller benötigt für die Installation weder eine Image-Registry noch eine Internetverbindung.

**Destruktive Inbetriebnahme (2026-09-06):** Vorhandene Anwendungen und Workloads funktionieren möglicherweise nicht mehr oder werden gelöscht. Attraccess erhält vorhandene CODESYS-Anwendungen, remanente SPS-Daten (Retain-Daten), andere Workloads oder deren Host-Einstellungen nicht, erstellt keine Sicherungskopie davon und stellt sie nicht wieder her. CODESYS wird immer gestoppt und dauerhaft deaktiviert; dabei werden Prozess- und Boot-Zustand geprüft, bevor E/A freigegeben wird. Lässt sich dies nicht verifizieren, schlägt die Installation vor der Registrierung bzw. dem Start der Laufzeit fehl. Die [frühere Entscheidung zur Erhaltung](plugins/wago/fw31-support.md) bleibt als überholte Historie erhalten.

## Unterstützte Controller-Varianten

Attraccess liest die Identität des Controllers nach der SSH-Anmeldung und bevor es etwas verändert: `/etc/os-release`, `/etc/REVISIONS` sowie die Device-Tree-Einträge `model` und `compatible` unter `/sys/firmware/devicetree/base/`. Modell-String und erster `compatible`-Eintrag müssen eines der bekannten Paare unten bilden; jede andere Kombination wird als nicht erkanntes Modell abgelehnt. Das erkannte Modell wird mit der Inbetriebnahmesitzung gespeichert, beim Claim in den Controller übernommen und in der Oberfläche angezeigt, zum Beispiel „WAGO CC100 751-9403“. Controller, die vor der Variantenerkennung in Betrieb genommen wurden, sind als `751-9301` erfasst.

| Bestellnummer                  | Device-Tree-Modell                          | Erster `compatible`-Eintrag           | Onboard-E/A                                                                                                                    | Status in Attraccess                                     |
| ------------------------------ | ------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `751-9301`                     | `CC100-751-9301`                            | `wago,stm32mp151-cc100-751_9301-1011` | 8 DI (X12), 4 DO 0,5 A (X5), 2 AI 0-10 V (X14), 2 AO 0-10 V (X6), 2 RTD Pt1000/Ni1000 (X13), RS-485 (X11), 2 Ethernet, microSD | Unterstützt                                              |
| `751-9401`                     | `CC100-751-9401`                            | `wago,stm32mp151-cc100-751_9301-1013` | Wie `751-9301`, zusätzlich CAN/CANopen an X8                                                                                   | Unterstützt (gleiche DI/DO-Register wie `751-9301`)      |
| `751-9402`, `751-9402/000-001` | `CC100-751-9401` (Firmware-Fehler von WAGO) | `wago,stm32mp151-cc100-751_9301-1012` | 8 DI, 8 konfigurierbare DIO (X5), 2 AI, 2 AIO, 2 RTD, 2 RS-485 (X8, X11), TPM, USB-C                                           | Unterstützt; X5-Ausgänge benötigen die X5-Feldversorgung |
| `751-9403`                     | `CC100-751-9403`                            | `wago,stm32mp151-cc100-751_9301-1018` | 8 DI, 4 DO, kein AI, 2 AO, 2 RTD, RS-485, DALI (X14)                                                                           | Unterstützt                                              |

Die Firmware des `751-9402` meldet den Modell-String des `751-9401`; Attraccess unterscheidet beide am `compatible`-Eintrag mit `-1012`. Verglichen werden nur das Herstellerpräfix `wago,`, `cc100` und dieses DEVCONF-Suffix des `compatible`-Eintrags; die Einträge in der Tabelle stammen aus den FW28- und FW30-Images. Der `751-9412/000-001` „Secure CC100“ nutzt eine eigene Firmware-Linie und wird nicht unterstützt. Jedes andere Modell wird abgelehnt.

Alle unterstützten Varianten müssen die Firmware `04.09.01(31)` oder `04.10.06(32)` ausführen; siehe [Unterstützungsgrenzen für FW31](plugins/wago/fw31-support.md#firmware-richtlinie-für-alle-varianten). `751-9301`, `751-9401` und `751-9403` teilen sich dieselben digitalen Ein- und Ausgangsregister, daher steuert Attraccess alle drei mit demselben Hardwareprofil der Laufzeit. Auf jedem davon können Sie DI1 bis DI8, DO1 bis DO4 und Modbus RTU über RS-485 konfigurieren. Die Frontplatte zeigt die übrigen Klemmen der Variante (analoge Ein- und Ausgänge, RTD, CAN, DALI) unter **Noch nicht unterstützt**; sie lassen sich nicht konfigurieren.

Der `751-9402` betreibt seine Onboard-E/A auf einem Cortex-M4-Koprozessor. Linux erreicht ihn über das Shared-Memory-Gerät `UIO_SHM` (Link `/dev/ONBOARD_IO`). Die Attraccess-Laufzeit steuert diesen gemeinsamen Speicher direkt an, mit demselben Protokoll wie die Firmware-Bibliothek von WAGO (Version 3, gleich in Firmware 31 und 32). Das Installationsprogramm reicht `/dev/ONBOARD_IO` in den Laufzeit-Container durch. Auf dem `751-9402` können Sie konfigurieren:

- X12 DI1 bis DI8 als Eingänge.
- X5 DIO1 bis DIO4 als digitale Ausgänge. Es sind dieselben vier Ausgangskanäle wie DO1 bis DO4 der anderen Varianten.
- Modbus RTU über RS-485 an X11.

Die Richtung einer DIO-Klemme lässt sich noch nicht wählen; DIO1–DIO4 sind nur Ausgänge. Das Shared-Memory-Layout des `751-9402` ist im Repository unter `apps/plugins/wago/cc100-runtime/HARDWARE.md` dokumentiert.

X5 DIO5 bis DIO8, die analogen Eingänge, AIO1 und AIO2, RTD/PT1 und PT2 sowie RS-485 an X8 erscheinen unter **Noch nicht unterstützt**.

> [!WARNING]
> Die X5-Ausgänge des `751-9402` schalten die 24-V-Feldversorgung an X5 Uin+ (Pin 1) und 0 V (Pin 2). Ohne diese Versorgung bleiben die Ausgänge aus; Controller und Eingänge funktionieren weiter. Der `751-9301` benötigt sie nicht.

Solange die Attraccess-Laufzeit die Schreibberechtigung des Koprozessors hält, kann die E/A-Prüfung von WAGO im WBM die Ausgänge nicht übernehmen. Das ist die eigene Exklusivitätsregel von WAGO. Wenn Sie den Controller aus Attraccess entfernen, wird die Berechtigung freigegeben.

## Voraussetzungen

- Bestätigen Sie, dass die Bestellnummer des Controllers `751-9301`, `751-9401`, `751-9402` oder `751-9403` lautet und er sich in einem privaten IPv4-Netzwerk befindet: `10.0.0.0/8`, `172.16.0.0/12` oder `192.168.0.0/16`.
- Geben Sie dem Controller eine feste IPv4-Adresse: eine statische Adresse im WBM oder eine DHCP-Reservierung für seine MAC-Adresse. Attraccess erreicht ihn immer unter der Adresse, die bei der Inbetriebnahme verwendet wurde. Vergibt DHCP nach einem Neustart eine andere Adresse, kann Managed SSH die Laufzeit nicht bestätigen, und die Live-Steuerung bleibt gesperrt.
- Bestätigen Sie die unterstützte Firmware in der Karte **Controller** eines vorhandenen Controllers (**Geräte → Alle Geräte →** der Controller **→ Einstellungen**) oder in der [Unterstützungsgrenze](plugins/wago/production-support.md). Jede unterstützte Variante muss die WAGO-CC100-Firmware `04.09.01(31)` oder `04.10.06(32)` ausführen; die BSP-Version `2024.12.0` allein identifiziert die Firmware nicht. Siehe [Unterstützungsgrenzen für FW31](plugins/wago/fw31-support.md) zur Quellkompatibilität.
- Wählen Sie den lokalen MQTT-Server, den der Controller verwenden soll. Die Inbetriebnahme folgt dem konfigurierten Transport dieses Servers, entweder einfaches MQTT oder TLS mit den konfigurierten Zertifikatsoptionen. Importieren Sie für eine private CA das PEM-Bundle der ausstellenden CA in den MQTT-Einstellungen.
- Der geführte Ablauf setzt die werkseitige SSH-Anmeldung (`root` / `wago`) voraus. Wurde diese Anmeldung geändert, wählen Sie für Installation, Prüfung oder Wiederherstellung **Andere SSH-Anmeldung verwenden**. Nicht-Root-Identitäten benötigen `sudo`-Zugriff. Eigene Passwörter werden nicht mit der Inbetriebnahmesitzung gespeichert.
- Die Laufzeit wird aus demselben Quellcode gebaut und automatisch mit jedem Produktions-Server-Image ausgeliefert. Der Dialog zeigt das mitgelieferte Release; eigene Laufzeit-Uploads werden nicht unterstützt. Führen Sie für die lokale Entwicklung zuerst `pnpm nx run plugin-wago:install-runtime-dev` aus und starten Sie eine laufende API anschließend mit `pnpm serve` neu. Dieses explizite Target baut die Laufzeit und kopiert sie in den lokalen Serverspeicher. Das Starten des Entwicklungsservers baut sie nicht.

Der Release-Packager akzeptiert über `--image-archive` ein unkomprimiertes Docker-Archiv und speichert gzip-Daten im Member `image.tar` des äußeren Tar-Archivs. Er erzeugt das äußere Tar-Archiv und die passende SHA-256-Prüfsumme nach der Kompression. Übergeben Sie kein bereits komprimiertes Archiv. Vergleichen Sie die **endgültige Größe des äußeren Tar-Archivs** mit der aktuellen Speicherprüfung des Controllers; die Größe des Datenstroms allein genügt nicht. Jeder Übertragungsversuch löst das aktuelle Release auf, auch Wiederholungen von Sitzungen, die vor einem Release-Wechsel erstellt wurden.

- Stellen Sie sicher, dass der Controller den ausgewählten lokalen MQTT-Broker erreichen kann. Es ist kein externer Registry-, DNS- oder Internetzugang erforderlich oder wird verwendet.

## Controller in Betrieb nehmen

1. Öffnen Sie **Geräte → Alle Geräte → Gerät hinzufügen → WAGO-CC100-Controller** (die Seite `/devices/new/wago`), wählen Sie **Neuen Controller in Betrieb nehmen**, geben Sie einen **Name der Steuerung** ein und wählen Sie **Weiter**.
2. Geben Sie die **IP-Adresse der Steuerung** ein. Ein einzelner MQTT-Server wird automatisch ausgewählt; wählen Sie nur dann einen Server, wenn mehrere verfügbar sind. Die mitgelieferte Laufzeit wird automatisch geprüft. Wählen Sie **Weiter**, sobald sie verfügbar ist.
3. Ist der Schlüssel des Controllers noch nicht vertrauenswürdig, vergleichen Sie ihn unter **Mit vertrauenswürdigem SSH-Fingerabdruck prüfen** mit einem vertrauenswürdigen Eintrag. Alternativ verbinden Sie ausschließlich diesen Controller mit einem isolierten Servicenetz, prüfen sein physisches CC100-Etikett und wählen **Diese Steuerung verwenden**. Dadurch wird der erste Schlüssel gepinnt; dies darf nicht in einem gemeinsam genutzten LAN erfolgen. Der Fingerabdruck nennt seinen Schlüsseltyp, zum Beispiel `ECDSA SHA256:…`; vergleichen Sie Typ und Wert. Attraccess pinnt einen Ed25519-, ECDSA- oder RSA-Schlüssel (mindestens 2048 Bit); siehe [Bedrohungsmodell](plugins/wago/threat-model.md#_7-inbetriebnahme-über-ssh). Bietet der Controller noch den öffentlichen Werks-Hostschlüssel von WAGO an, weist der Assistent darauf hin und bietet nur **Diese Steuerung verwenden** an; die Installation ersetzt den Schlüssel dann selbst (siehe [Werks-Hostschlüssel](#werks-hostschlüssel)).
4. Attraccess erstellt keine Sicherungskopie vorhandener Anwendungen und stellt sie nicht wieder her. Speichern Sie alles, was Sie noch brauchen, selbst, bringen Sie angeschlossene Anlagen in einen sicheren Zustand und wählen Sie **Laufzeitumgebung installieren**. Diese Aktion autorisiert diesen Installationsversuch einschließlich der Deaktivierung von CODESYS. Ein zusätzliches Bestätigungskästchen ist nicht erforderlich. Es wird die werkseitige SSH-Anmeldung verwendet, sofern Sie nicht **Andere SSH-Anmeldung verwenden** wählen. Eigene Passwörter werden nach dem Absenden oder Schließen gelöscht.
5. Verfolgen Sie den Installationsfortschritt oder kehren Sie später zurück: Eine nicht abgeschlossene Einrichtung steht auf derselben Seite unter **Laufende Einrichtungen und wartende Controller** (**Einrichtung fortsetzen**, **Details**) und, sobald der Controller registriert ist, in der Karte **Controller** auf seinem Tab **Einstellungen** (**Einrichtungsfortschritt**). **Technische Details und Aktivität** enthält optionale Prüfungen und gespeicherte Diagnosen. Sobald der Controller registriert ist, wählen Sie **Ein- und Ausgänge konfigurieren**, um die Geräteseite des Controllers auf dem Tab **Konfiguration · WAGO**, die Frontplatte **Ein- & Ausgänge**, zu öffnen. Sie zeigt die CC100-Klemmen und Modbus-Geräte mit ihren Live-Zuständen; dort benennen und konfigurieren Sie sie und wählen dann **Auf Controller anwenden**.
6. Prüfen Sie, dass jeder konfigurierte Ein- und Ausgang die erwartete Klemme ist, bevor Sie Geräte daran anschließen.

Bevor die Vorbereitung den Controller verändert, prüft Attraccess die verwalteten SSH-Voraussetzungen. Die CC100-Firmware 31 und 32 stellen `passwd`, `useradd`, `groupadd` und `sudo` bereit; `chpasswd`, `getent` oder `visudo` benötigt der verwaltete SSH-Zugang nicht. Die Bereitstellung verwendet lokale Kontodateien und prüft die eingeschränkte sudo-Richtlinie, bevor der Root-Zugang rotiert wird. Eine fehlgeschlagene Einrichtung hält eine feste Phase und eine Lösung fest, ohne rohe SSH-Ausgaben oder Zugangsdaten zu speichern.

Der gespeicherte Fortschritt beschreibt Identität, Paket- und Controller-Vorabprüfung, Übertragung, Registrierung, Konfiguration und Laufzeitinstallation. Die Registrierungs-Zugangsdaten werden erst ausgestellt, nachdem das Laufzeit-Image übertragen und geladen ist; ihre 15 Minuten gelten damit für Verbindung und Claim, nicht für die Übertragung. Fasst der Docker-Speicher nicht beide Images, wird das Image erst nach der Ausstellung geladen, also innerhalb dieser 15 Minuten. Ein Neustart von Attraccess wiederholt SSH nie automatisch.

Während der Übertragung prüft Attraccess den gepinnten SSH-Schlüssel erneut mit strikter Hostschlüssel-Prüfung und verifiziert die Prüfsumme des Laufzeit-Bundles auf dem lokalen Server. Installationsjournale schützen die Integrität von Vorgängen und die Bereinigung; sie sind kein Sicherungsdienst für vorhandene Workloads. Eine neue Registrierung erhält frischen Laufzeitspeicher, statt stillschweigend widerrufene Zugangsdaten wiederzuverwenden. Umgebungsdateien werden mit dem Modus `0600` bereitgestellt; das Vertrauen in eine private CA verwendet einen separaten schreibgeschützten Bind-Mount aus einem geschützten Host-Verzeichnis.

Die Deaktivierung von CODESYS ist so konfiguriert, dass sie einen Neustart überdauert. Die Host-Überwachung prüft vor jedem Start der Laufzeit, einschließlich begrenzter Absturzwiederholungen, erneut die Deaktivierung, den exklusiven Besitz und den eng begrenzten Registerzugriff. Der automatische Docker-Neustart ist deaktiviert. Fehlgeschlagene Prüfungen stoppen den Schreiber, behalten die Aktivierung bei und wiederholen nach verifizierter Eindämmung und einer Wartezeit von 30 Sekunden. Der letzte Fehler bleibt in `/etc/attraccess-wago/supervisor.last-error` erhalten. Ältere Hooks haben den Start der Laufzeit dauerhaft gesperrt; solche Installationen benötigen weiterhin eine [ausdrückliche Wiederherstellung](#wiederherstellung-nach-dauerhaft-gesperrter-eindämmung).

## MQTT-Claim und Zustand „Ready“

Nach der Übertragung der Laufzeit meldet sich der Controller mit einem eingeschränkten Registrierungs-Zugangsdatum über den ausgewählten lokalen MQTT-Broker. Attraccess sendet dauerhafte, controllerbezogene Zugangsdaten. Die Veröffentlichung dieses Claims ist kein Nachweis, dass sich die Laufzeit wieder verbunden hat oder dass das Registrierungs-Zugangsdatum widerrufen wurde.

Die Sitzung bleibt im Zustand **Einrichtung wird geprüft**. Die Oberfläche prüft getrennt einen frischen dauerhaften Heartbeat, den Widerruf der Registrierung, die angewendete gewünschte bzw. gemeldete Konfiguration und eine frische, passende Laufzeit-Prüfung `state.readiness`. Eine veraltete oder nicht passende Prüfung gilt nicht als bereit. Der Verwaltungsstatus wird aus der gespeicherten Sicherheitstransaktion gelesen.

Halten Sie die Uhren von Controller und Anwendung per NTP synchron. Eingehende Telemetrie,
Flow-Lesezugriffe und -Wartevorgänge, die Bereitschaft der Laufzeit und die Heartbeat-basierte
Rotation von Zugangsdaten erlauben bis zu fünf Sekunden positive Zeitabweichung der Controller-Uhr,
entsprechend der Uhrentoleranz der Inbetriebnahme. Quell-Zeitstempel bleiben erhalten; die Grenzen
für veraltete Daten sowie die Prüfungen von Sequenz, Wiedergabe und stillgelegten Datenströmen
bleiben unverändert. Zeitstempel jenseits dieser Toleranz werden abgelehnt, bevor der akzeptierte
Datenstrom aktualisiert wird. Ein mit dem Broker verbundener Controller kann daher weiterhin als
veraltet erscheinen, wenn seine Uhr erheblich falsch geht.

### Verwaltungssicherheit

Das Panel **Sicherheit des Verwaltungszugriffs** bietet Prüfung, Überprüfung, Anwendung und Wiederherstellung. Die Prüfung meldet Firmware, SSH-Implementierung und mögliche Verwaltungs-Listener, ohne den Zugang zu verändern. Der eingebaute Anbieter unterstützt die umkehrbare, additive Schlüsselregistrierung für ein vorhandenes Nicht-Root-OpenSSH-Konto oder ein erkanntes laufendes Dropbear-2025.88-Konto (Firmware 31) bzw. Dropbear-2025.89-Konto (Firmware 32). Er erzeugt einen eindeutigen Schlüssel mit deaktivierter Weiterleitung und deaktiviertem PTY, verschlüsselt dessen privates Material in Attraccess, aktiviert den Rollback und verifiziert eine separate Verbindung mit gepinntem, ausschließlich schlüsselbasiertem Zugang. Privates Schlüsselmaterial wird über einen dedizierten kurzlebigen Agenten übergeben und nicht in eine temporäre Schlüsseldatei geschrieben. Vorhandene Kontorechte und andere Anmeldemethoden bleiben aktiviert.

Das Hinzufügen eines Schlüssels lässt vorhandene Passwörter bzw. den Standardzugang unverändert und zählt **nicht** als Härtung. Verbleibende WBM-/Service-Exposition und Rechte sind ausdrücklich benannte Restrisiken. Eine vollständige Baseline kann nicht angewendet werden. Das Framework ordnet die Schlüsselverifizierung vor der Einschränkung ein und stellt den verifizierten Schlüssel für Prüfungen nach der Einschränkung bereit; es erfindet niemals Herstellerbefehle. Es wird keine verpflichtende WBM-Einrichtungsschranke eingeführt.

### Konfiguration über die API

Die folgenden Endpunkte sind **ausschließlich Referenzen für die Entwicklerintegration** und erfordern `resources.update`:

1. Speichern Sie die vollständige gewünschte Konfiguration mit `POST /api/wago/controllers/:id/configuration/draft` und `{ "snapshot": { ... } }`. Ein über die Oberfläche gespeicherter Entwurf ist ebenfalls gültige Eingabe für die folgenden Schritte.
2. Validieren Sie ihn mit `POST /api/wago/controllers/:id/configuration/validate`. Stoppen Sie und korrigieren Sie jeden zurückgegebenen Validierungsfehler.
3. Prüfen Sie die resultierenden Änderungen mit `POST /api/wago/controllers/:id/configuration/review`. Bestätigen Sie, dass das zurückgegebene `diff` beabsichtigt ist, und behalten Sie den zurückgegebenen `reviewedHash` des Entwurfs.
4. Veröffentlichen Sie den geprüften Entwurf mit `POST /api/wago/controllers/:id/configuration/publish`. Notieren Sie die zurückgegebenen Werte `revision` und `contentHash`; Attraccess veröffentlicht diese gewünschte Konfiguration an den Controller.
5. Fragen Sie `GET /api/wago/controllers/:id/configuration/revisions` ab, bis die notierte Revision `state: "applied"`, ein nicht leeres `reportedAt` und denselben `contentHash` wie beim Veröffentlichen hat. Lautet ihr Zustand `rejected`, stoppen Sie, korrigieren Sie die vollständige gewünschte Konfiguration und wiederholen Sie den Ablauf mit einer neuen Revision.

Bestätigen Sie außerdem einen aktuellen Heartbeat und die erwartete Laufzeitversion. Ein Bericht über eine angewendete Konfiguration belegt die Annahme dieser Revision, nicht die physische Hardware-Bereitschaft oder eine Rückmeldung der Ausgänge. Betreiben Sie Anlagen nicht allein aufgrund einer API-Antwort.

## Wiederherstellung

| Situation                                                        | Maßnahme des Betreibers                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IP wird abgelehnt                                                | Verwenden Sie eine gültige private IPv4-Adresse und bestätigen Sie, dass sie zum physisch ausgewählten CC100 gehört.                                                                                                                                                                                                                                                                                                                              |
| SSH-Schlüssel lässt sich nicht scannen oder stimmt nicht überein | Siehe die Scan-Meldungen unter [Fehlermeldungen](#fehlermeldungen). Stoppen Sie. Prüfen Sie Etikett, Adresse und vertrauenswürdigen Fingerabdruck des Controllers erneut. Ein geänderter Schlüssel darf nicht blind akzeptiert werden. Verwenden Sie die lokale USB-C-/WBM-Wiederherstellung nur, um den unterstützten SSH-Zugang des Controllers wiederherzustellen.                                                                             |
| SSH-Authentifizierung oder `sudo` schlägt fehl                   | Wurde die werkseitige Anmeldung geändert, wählen Sie **Andere SSH-Anmeldung verwenden**. Prüfen Sie Rechte und Erreichbarkeit, bevor Sie es erneut versuchen.                                                                                                                                                                                                                                                                                     |
| Modell oder Firmware wird nicht unterstützt                      | Fahren Sie nicht fort. Installieren Sie die Firmware `04.09.01(31)` oder `04.10.06(32)` über den vom Kunden betriebenen WAGO-Prozess, starten Sie den Controller neu und starten Sie dann eine neue Sitzung. Ein unbekanntes Modell lässt sich nicht in Betrieb nehmen.                                                                                                                                                                           |
| Docker-Aktivierung schlägt fehl                                  | Sammeln Sie den Sitzungsfehler und die Controller-Protokolle. Reparieren Sie Docker mit dem von WAGO unterstützten lokalen Verfahren; installieren Sie keine alternative Container-Engine.                                                                                                                                                                                                                                                        |
| Prüfsumme oder Manifest des Bundles schlägt fehl                 | Stoppen Sie. Ersetzen Sie das lokale Artefakt durch das erwartete Release. Umgehen Sie die Validierung nicht und kopieren Sie kein Image aus einer Registry.                                                                                                                                                                                                                                                                                      |
| Übertragung schlägt fehl                                         | Öffnen Sie **Einrichtung ansehen**, notieren Sie den angezeigten Fehlergrund, stellen Sie Erreichbarkeit oder Voraussetzungen wieder her und wählen Sie dann **Installation erneut versuchen**. Erfordert der Widerruf von Zugangsdaten Aufmerksamkeit, beheben Sie diesen Zustand vor einer Wiederholung.                                                                                                                                        |
| Controller verbindet sich nicht oder registriert sich nicht      | Prüfen Sie die lokale MQTT-Erreichbarkeit und die Broker-Auswahl und untersuchen Sie dann die Laufzeitprotokolle des Controllers über den gesicherten SSH-Weg. Das Registrierungs-Zugangsdatum läuft nach 15 Minuten ab. Der Fortschritt zeigt dann **Registrierung abgelaufen**; wählen Sie **Registrierung erneut starten**, um neue Zugangsdaten auszustellen und an die installierte Laufzeit zu senden, ohne das Image erneut zu übertragen. |
| Erstkonfiguration wird abgelehnt                                 | Korrigieren Sie die vollständige gewünschte Konfiguration, validieren und prüfen Sie sie und veröffentlichen Sie dann über die Konfigurations-API eine neue Revision. Bearbeiten Sie die Zustandsdatei des Controllers nicht von Hand.                                                                                                                                                                                                            |

Wählen Sie **Registrierung abbrechen** nur, um die Sitzung zu verwerfen. Dies widerruft das Registrierungs-Zugangsdatum und löscht die Attraccess-Inbetriebnahmesitzung. [Das Entfernen eines beanspruchten Controllers](plugins/wago/cc100-runtime.md#einen-controller-entfernen) schaltet alle Ausgänge unabhängig von ihrer Richtlinie bei Verbindungsverlust ab, entfernt die Laufzeitumgebung und den verwalteten SSH-Zugang vom CC100, stellt den Werks-Root-Login wieder her und löscht dann die Registrierung.

**Fehlgeschlagene Installation bereinigen** autorisiert einen Wiederherstellungsversuch ohne zusätzliches Bestätigungskästchen. Attraccess verwendet sein verschlüsseltes Wiederherstellungs-Zugangsdatum erst, nachdem es gegen den gepinnten Controller verifiziert wurde; andernfalls verwendet es die angegebene SSH-Anmeldung. Wählen Sie eine andere Anmeldung nur bei Bedarf. Eine beibehaltene Laufzeit- oder Vorbereitungstransaktion muss bereinigt werden, bevor die Installation wiederholt wird. Die Bereinigung unterbricht die Attraccess-Laufzeit und gleicht Installation, Vorbereitungsjournal und Zugangsdaten ab. Sie kann den brokerseitigen Widerruf von Zugangsdaten nicht rückgängig machen, vorhandene Anwendungen/Daten oder Host-Einstellungen nicht wiederherstellen und CODESYS nicht wieder aktivieren. Eine unvollständige oder unterbrochene Bereinigung behält ihren Integritätsdatensatz für einen weiteren ausdrücklichen Versuch. Die Bereinigung ist keine Voraussetzung dafür, die ursprüngliche Zustimmung zur destruktiven Installation zu erteilen, und kein Versprechen, Workloads wiederherzustellen.

Die Bereinigung bleibt fehlgeschlagen, wenn Attraccess nicht verifizieren kann, dass die eigene Laufzeit gestoppt oder entfernt wurde. Ein nicht erreichbarer Docker-Daemon beweist nicht, dass der Container gestoppt wurde. Stellen Sie die Beobachtbarkeit des unterstützten lokalen Dienstes wieder her und wiederholen Sie die ausdrückliche Bereinigung; behalten Sie den Fehlerdatensatz, bis die Verifizierung gelingt.

### Fehlermeldungen

Attraccess zeigt, protokolliert und liefert nie rohe Ausgaben von `ssh` oder `ssh-keyscan`. Ein fehlgeschlagener Schritt zeigt stattdessen eine dieser festen Meldungen.

**Controller scannen (Anlegen)**

| Meldung                                                                                                                                                                                                       | Was zu tun ist                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Die Steuerung unter `<IP>` hat auf SSH-Port 22 nicht geantwortet (keine Route oder Zeitüberschreitung). Prüfen Sie Stromversorgung, Kabel und IP-Adresse.                                                     | Prüfen Sie Stromversorgung, Verkabelung und Adresse und scannen Sie erneut.                                           |
| Die Steuerung unter `<IP>` hat die Verbindung auf Port 22 abgelehnt: SSH ist deaktiviert oder läuft nicht. Aktivieren Sie SSH auf der Steuerung (WBM › Ports and Services › SSH) und versuchen Sie es erneut. | Aktivieren Sie SSH im WBM (**Ports and Services › SSH**) und scannen Sie erneut.                                      |
| Unter `<IP>` hat etwas auf Port 22 geantwortet, aber es ist kein SSH-Server. Prüfen Sie die IP-Adresse der Steuerung.                                                                                         | Die Adresse gehört zu einem anderen Gerät. Korrigieren Sie sie.                                                       |
| Die Steuerung bietet keinen SSH-Hostschlüssel an, den Attraccess akzeptiert (angeboten: `<Typen>`). Unterstützt: Ed25519, ECDSA, RSA ab 2048 Bit.                                                             | Installieren Sie die Firmware `04.09.01(31)` oder `04.10.06(32)`; beide bieten Ed25519-, ECDSA- und RSA-Schlüssel an. |
| Auf dem Attraccess-Server fehlen die OpenSSH-Client-Werkzeuge (ssh-keyscan / ssh-keygen). Installieren Sie OpenSSH auf dem Server.                                                                            | Installieren Sie den OpenSSH-Client auf dem Attraccess-Server und scannen Sie erneut.                                 |

**Identität des Controllers prüfen (Übertragung)**

| Meldung                                                                                                                                                                                                                                  | Was zu tun ist                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auf diesem `<Modell>` wurde Firmware `<gefunden>` gefunden; benötigt wird 04.09.01(31) oder 04.10.06(32). Aktualisieren Sie die Firmware der Steuerung, starten Sie sie neu und beginnen Sie eine neue Inbetriebnahme.                   | Aktualisieren Sie die Firmware, starten Sie die Steuerung neu und beginnen Sie eine neue Sitzung.                                                                            |
| Das Steuerungsmodell wurde nicht erkannt (Modell `'<String>'`, compatible `'<Eintrag>'`). Attraccess nimmt nur WAGO CC100 751-9301, 751-9401, 751-9402 und 751-9403 in Betrieb.                                                          | Die Steuerung ist kein unterstützter CC100. Prüfen Sie die Bestellnummer auf ihrem Etikett.                                                                                  |
| Dieser `<Modell>` meldet Firmware `<Firmware>`, aber sein Systemstand passt nicht zu WAGOs Firmware-Abbild `<Firmware>`. Installieren Sie die Firmware der Steuerung neu, starten Sie sie neu und beginnen Sie eine neue Inbetriebnahme. | Installieren Sie die gemeldete Firmware neu, starten Sie die Steuerung neu und beginnen Sie eine neue Sitzung.                                                               |
| Dieser Server ist für eine andere CC100-Firmware-Basisversion als 31 konfiguriert (WAGO_CC100_FIRMWARE_BASELINE). Bitten Sie die Administration, sie auf 31 zu setzen.                                                                   | Setzen Sie `WAGO_CC100_FIRMWARE_BASELINE` auf dem Attraccess-Server auf `31` oder entfernen Sie die Variable, starten Sie den Server neu und beginnen Sie eine neue Sitzung. |
| Modell und Firmware der Steuerung konnten nach der Anmeldung nicht gelesen werden. Prüfen Sie, ob es sich um einen WAGO CC100 handelt, und versuchen Sie es erneut; besteht das Problem weiter, starten Sie die Steuerung neu.           | Versuchen Sie es erneut; besteht das Problem weiter, starten Sie die Steuerung neu.                                                                                          |
| Die mitgelieferte CC100-Laufzeit unterstützt den `<Modell>` nicht. Aktualisieren Sie Attraccess auf eine Version, deren Laufzeit dieses Modell unterstützt.                                                                              | Aktualisieren Sie Attraccess. Die mitgelieferte Laufzeit nennt die Varianten, die sie unterstützt.                                                                           |

Außer bei nicht lesbarem Modell und nicht lesbarer Firmware bricht jede Meldung dieser Tabelle die Übertragung ab, bevor sich am Controller etwas ändert. Der Assistent bietet dann keinen erneuten Versuch an: Beheben Sie die Ursache und beginnen Sie eine neue Inbetriebnahme.

**Werks-Hostschlüssel ersetzen (Übertragung)**

| Meldung                                                                                                                                                                                                                                                           | Was zu tun ist                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Der SSH-Werksschlüssel der Steuerung konnte nicht ersetzt werden. Prüfen Sie, ob die Steuerung eingeschaltet und erreichbar ist, und wiederholen Sie die Installation. Schlägt es weiterhin fehl, starten Sie die Steuerung neu und versuchen Sie es erneut.      | Prüfen Sie Stromversorgung und Netzwerk und wiederholen Sie den Vorgang. Schlägt er weiter fehl, starten Sie die Steuerung neu und wiederholen Sie ihn. |
| Nach dem Ersetzen des SSH-Schlüssels hat die Steuerung einen anderen Schlüssel angeboten als den, den sie erzeugt hat. Möglicherweise verwendet ein anderes Gerät ihre Adresse. Prüfen Sie das Netz und die IP-Adresse und wiederholen Sie dann die Installation. | Brechen Sie ab. Finden Sie heraus, welches Gerät unter der Adresse antwortet, und beheben Sie den Konflikt, bevor Sie es erneut versuchen.              |

**Jeder SSH-Schritt**

| Meldung                                                                                                                                                                                                                       | Was zu tun ist                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Die Steuerung hat den SSH-Benutzernamen oder das Passwort abgelehnt. Prüfen Sie die Zugangsdaten und versuchen Sie es erneut.                                                                                                 | Prüfen Sie die Anmeldung. Wurde die werkseitige Anmeldung geändert, wählen Sie **Andere SSH-Anmeldung verwenden**. |
| Das SSH-Konto konnte auf der Steuerung keine Befehle mit sudo ausführen (falsches Passwort, sudo nicht erlaubt oder nicht installiert). Verwenden Sie root oder ein Konto, das sudo nutzen darf, und versuchen Sie es erneut. | Verwenden Sie `root` oder ein Konto, das `sudo` nutzen darf.                                                       |
| Der SSH-Hostschlüssel der Steuerung hat sich seit dem Scan geändert. Fahren Sie erst fort, wenn Sie den Grund geprüft haben.                                                                                                  | Stoppen Sie. Klären Sie, warum sich der Schlüssel geändert hat, bevor Sie einem neuen vertrauen.                   |
| Die Steuerung hat auf SSH-Port 22 nicht geantwortet (keine Route oder Zeitüberschreitung). Prüfen Sie Stromversorgung, Kabel und IP-Adresse und versuchen Sie es dann erneut.                                                 | Prüfen Sie Stromversorgung, Verkabelung und Adresse und versuchen Sie es erneut.                                   |
| Die Steuerung hat die SSH-Verbindung auf Port 22 abgelehnt: SSH ist deaktiviert oder läuft nicht. Aktivieren Sie SSH auf der Steuerung (WBM › Ports and Services › SSH) und versuchen Sie es erneut.                          | Aktivieren Sie SSH im WBM (**Ports and Services › SSH**) und versuchen Sie es erneut.                              |
| Die SSH-Verbindung zur Steuerung ist während des Vorgangs abgebrochen. Prüfen Sie Stromversorgung und Netzwerk und versuchen Sie es dann erneut.                                                                              | Stellen Sie Stromversorgung und Netzwerk wieder her und versuchen Sie es erneut.                                   |

### Werks-Hostschlüssel

Die Firmware von WAGO liefert auf jedem Controller dieselben öffentlich bekannten Platzhalter-SSH-Hostschlüssel aus. Firmware `04.09.01(31)` ersetzt sie nie. Firmware `04.10.06(32)` ersetzt sie beim Start, außer beim ersten Start nach einem Firmware-Update. Attraccess pinnt nie einen dieser Schlüssel, weil sich jeder als ein Controller ausgeben kann, der sie verwendet.

Sie müssen dafür nichts tun. Bietet der Controller noch einen Werksschlüssel an, weist der Assistent im Identitätsschritt darauf hin und bietet nur **Diese Steuerung verwenden** an. Direkt nachdem der Controller erkannt wurde, zeigt die Installation **SSH-Werksschlüssel der Steuerung wird ersetzt** an und:

1. erzeugt mit `dropbearkey` neue Ed25519-, ECDSA- und RSA-Hostschlüssel auf dem Controller und ersetzt dabei nur Werksschlüssel,
2. startet den SSH-Server neu, oder den Controller, wenn der SSH-Server nicht zurückkommt,
3. pinnt den neuen Schlüssel, sobald er geschrieben ist, wartet, bis der Controller ihn und keinen Werksschlüssel mehr anbietet, und setzt die Installation über Verbindungen fort, die nur diesem Schlüssel vertrauen.

Bietet ein Controller mit Firmware 32 bereits einen echten Schlüssel neben einem übrig gebliebenen Werksschlüssel an, wie zwischen seinen beiden Neustarts nach einem Firmware-Update, bleibt der echte Schlüssel gepinnt. Dem übrig gebliebenen Werksschlüssel wird nie vertraut, und die Firmware ersetzt ihn beim nächsten Start.

**Verbleibendes Risiko:** Der Werksschlüssel ist öffentlich. Die erste Verbindung, die sich anmeldet, um ihn zu ersetzen, kann daher nicht beweisen, dass sie Ihren Controller erreicht. Wer sich während dieser Verbindung in Ihrem Netz als Controller ausgeben kann, erhielte die Anmeldedaten. Lassen Sie den Controller deshalb allein in einem isolierten Servicenetz, bis die Installation abgeschlossen ist, wie es der Identitätsschritt verlangt. Attraccess ersetzt den Schlüssel, bevor es den Controller vorbereitet oder die Laufzeit, Registrierungs-Zugangsdaten oder den verwalteten Zugang überträgt; die übrigen Controller-Aktionen werden bis dahin abgelehnt. Der neue Schlüssel wird über dieselbe erste Verbindung gelesen und trägt daher dasselbe Vertrauen beim ersten Kontakt: Die anschließende Prüfung beendet die Übertragung nur, wenn unter der Adresse des Controllers ein anderes Gerät antwortet.

### Wiederherstellung nach dauerhaft gesperrter Eindämmung

Aktuelle Hooks behalten die Aktivierung der Laufzeit nach fehlgeschlagenen Prüfungen bei
und wiederholen nach verifizierter Eindämmung über die Hardware-Schranke. Prüfen Sie
`supervisor.last-error` auf die letzte fehlgeschlagene Beobachtung. Ältere Hooks entfernten die
Aktivierung und sperrten den Start dauerhaft; ein Upgrade des Hooks stellt diese
fehlende Absicht nicht wieder her. Ein Offline-Heartbeat allein unterscheidet diese Zustände nicht.
Die folgende Wiederherstellungsroute gilt für jene älteren dauerhaft gesperrten oder ausdrücklich fehlgeschlagenen Installationen.

Verwenden Sie nach Behebung der Ursache die vorhandenen Assistenten-Steuerelemente für eine
aktuelle geführte Installation mit beibehaltenem Wiederherstellungsbesitz:

1. Wählen Sie beim Controller **Einrichtung ansehen** und dann **Fehlgeschlagene Installation bereinigen**
   mit frischen Zugangsdaten in **SSH-Benutzername zur Wiederherstellung** und **SSH-Passwort zur Wiederherstellung** und ausdrücklicher Freigabe der Bereinigung. Warten Sie auf
   **Laufzeitinstallation bereinigt** und den Abschluss der Bereinigung von Zugangsdaten und Vorbereitung.
   **Wiederherstellung erfordert Aufmerksamkeit** bedeutet, dass die Bereinigung noch geklärt werden muss.
2. Ist die Sitzung nicht registriert und bietet **Installation erneut versuchen** an, geben Sie frische
   temporäre SSH-Zugangsdaten ein, genehmigen Sie die destruktiven Folgen und versuchen Sie es erneut.
3. Wurde der Controller registriert, folgen Sie der Anweisung im Fortschritt, **Steuerung
   entfernen** zu wählen, wählen Sie dann **Neuen Controller in Betrieb nehmen** und schließen Sie eine neue Sitzung ab.
   Das Entfernen löscht auch die Konfigurationsrevisionen; notieren Sie die Konfiguration daher
   vorher; sie lässt sich nicht wiederherstellen. Es [räumt den CC100 auf](plugins/wago/cc100-runtime.md#einen-controller-entfernen); verwenden Sie danach den
   Werks-Login. Konfigurieren und verifizieren Sie die neue Installation vor der Verwendung.

Die Installation stellt die Aktivierung nur über den verifizierten Ablauf aus Vorbereitung und Übertragung
wieder her. Diese Route benötigt weder eine Shell noch ein Steuerelement zum erneuten Aktivieren. Die Bereinigung kann ohne
gültigen beibehaltenen Besitz und beobachtbares Stoppen/Entfernen des Containers nicht gelingen; ist das Bereinigungs-Steuerelement
nicht verfügbar oder bleibt die Wiederherstellung unverifiziert, halten Sie die Installation
blockiert und wenden Sie sich an den Support, statt die Sperre zu umgehen. Ein erfolgreicher Hook-Abschluss
ist kein Nachweis für eine laufende Laufzeit; prüfen Sie die frische Bereitschaft.

Wird Attraccess während der Veröffentlichung des Claims neu gestartet, belegt ein gespeicherter Controller-Datensatz mit `claimed` allein nicht, dass dauerhafte Zugangsdaten zugestellt wurden. **Claim-Wiederherstellung erforderlich** blockiert die automatische Neuinstallation und bewahrt den Verifizierer bis zur ausdrücklichen Wiederherstellung. Entfernen Sie nach der Wiederherstellung einer registrierten oder bei der Registrierung unterbrochenen Installation die vorhandene Controller-Registrierung und erstellen Sie eine neue Inbetriebnahmesitzung; die Oberfläche bietet keine unbrauchbare Wiederholung mit gelöschtem Verifizierer an.

**Steuerungsvorbereitung bereinigen** behandelt Fehler, die nur die Vorbereitung betreffen, mit frischen Zugangsdaten und ausdrücklicher Freigabe. Hat die Laufzeitinstallation begonnen, verwenden Sie zuerst **Fehlgeschlagene Installation bereinigen**. Die Bereinigung macht Änderungen an Docker-Netzwerk/-Speicher des Herstellers nicht rückgängig und stellt frühere Workloads nicht wieder her. Historische Journale erfordern weiterhin gültige Besitz- und Integritätsprüfungen; fehlende oder inkonsistente Datensätze beweisen nicht, dass die Bereinigung erfolgreich war. **Gespeicherten Zugriff wiederherstellen** bleibt die getrennte Aktion zur Wiederherstellung des Verwaltungsschlüssels. Das Entfernen der Registrierung wird mit diesen Vorgängen serialisiert und behält ungelöste Datensätze. Das bloße Prüfen der Verwaltung macht einen Abbruch nie rollback-pflichtig.

Eine unterbrochene Installation wird nach einem Neustart als fehlgeschlagene Übertragung angezeigt. Verwenden Sie die vorhandene Bereinigungsaktion, falls ein Installations- oder Vorbereitungsjournal verbleibt, und versuchen Sie es dann erneut. Es gibt keine separate Koordinator-Wiederherstellungsaktion. Bis zu etwa 31 Minuten nach dem Neustart kann die Installation noch als **Software wird installiert** angezeigt werden, und die Bereinigung wird abgelehnt; danach wechselt die Anzeige von selbst auf eine fehlgeschlagene Übertragung.

Nach einem Neustart hält ein Controller, der beschäftigt ist oder eine nicht abgeschlossene Netzwerkänderung hat, die automatische Registrierung der anderen nicht auf. Attraccess wiederholt seine Start-Wiederherstellung im Hintergrund; ein zweiter Neustart ist nicht nötig.

Die Bereinigung wartet bis zu 310 Sekunden, bis der laufende Laufzeit-Monitor seine
Sicherheitsprüfung abgeschlossen und die Transaktionssperre des Controllers freigegeben hat. Eine
funktionierende SSH-Anmeldung bedeutet nicht, dass diese Sperre verfügbar ist. Lassen Sie den Bereinigungsdialog geöffnet,
während er wartet; löschen Sie niemals `install.lock`, um einen aktiven Vorgang zu umgehen. Zeitüberschreitung der Sperre,
SSH-Authentifizierung, beibehaltener Besitz und Fehler der Laufzeitbereinigung haben getrennte
Diagnosen. Die Bereinigung verifiziert zuerst die verschlüsselte Root-Wiederherstellungsanmeldung und
verwendet die angegebene werkseitige oder eigene Anmeldung, falls die Passwortrotation nie abgeschlossen wurde.

## Aktuelle Einschränkungen des Releases

### Integrationsvertrag

- Installations- und Wiederherstellungs-Endpunkte erfordern ausschließlich für diese ausdrückliche Anfrage `{ confirmInstall: true, temporarySsh: { username, password } }`. Der Wiederherstellungs-Endpunkt ist `POST /api/wago/commissioning/sessions/:id/recover`.
- `GET /api/wago/commissioning/sessions/:id/verification` liefert nicht geheime Felder `controllerId`, `permanentConnection`, `enrollmentRevoked`, `configurationApplied`, `managementHardening`, `hardwareReadiness`, `softwareReady`, `physicalQualification` und `ready`. Die angewendete Konfiguration allein ist keine Hardware-Bereitschaft. `physicalQualification` ist immer `required` und `ready` immer `false`.
- Die Laufzeit verwendet pro Registrierung ein frisches `/var/lib/attraccess-wago`. Das Vertrauen in die private CA verwendet `NODE_EXTRA_CA_CERTS=/var/lib/attraccess-wago/mqtt-ca.pem` mit einem zusätzlichen schreibgeschützten Bind-Mount; Laufzeitcode darf dieses Vertrauen weder ersetzen noch umgehen. Bereinigungsjournale versprechen keine Erhaltung früherer Workloads.
- Die Inbetriebnahme weist keine physische Bereitschaft aus. Das Installationsprogramm erfindet keine GPIO-Zuordnungen und fügt keinen privilegierten Hardwarezugriff hinzu.
- Prozessinterne Vorgänge werden pro Controller sequenziert, und ein controllerseitiges `flock` umfasst Übertragung, Bereitstellung und Ersetzung. Installationsjournale behalten unterbrochene Arbeit für die ausdrückliche Bereinigung.
- Binden Sie die gemeinsame `context.audit`-Brücke von ATT-983 / PR #1802 ein; dieser Code liefert keine zweite Audit-Senke. Der automatische Claim übernimmt den gespeicherten authentifizierten Initiator. Das HTTP-Unclaim hat einen einzigen Audit-Wrapper in der Controller-Route um den gesamten Aufruf `removeControllerSafely(...)`, einschließlich des Aufräumens des CC100: `unclaim` beim normalen Entfernen, `forced_unclaim` beim erzwungenen Löschen. Die Verfügbarkeit der Audit-Quittung ist unabhängig vom Erfolg des Vorgangs; es wird kein dauerhafter Speicher erfunden, wenn der Host „nicht verfügbar“ meldet.

Aktuelles Verhalten und Grenzen:

- Die additive, verifizierte Schlüsselregistrierung für ein vorhandenes Nicht-Root-OpenSSH- oder ein erkanntes Dropbear-2025.88/2025.89-Konto ist implementiert. Die SSH-Passwortrotation bzw. das Entfernen der Standard-Zugangsdaten ist noch nicht implementiert; ändern Sie den werkseitigen Zugang separat, bevor Sie über ein isoliertes Servicenetz hinaus produktiv gehen.
- Der komprimierende Packager und der serverseitige Laufzeitkatalog verifizieren vor der Übertragung Bundle-Prüfsumme, Build-Deskriptor, Manifest und Hardwareprofil. Die Inbetriebnahme-API akzeptiert weder eigene Laufzeit-Uploads noch ältere, per Umgebungsvariable konfigurierte Bundles.
- Erhaltung und Wiederherstellung vorhandener CODESYS-Anwendungen/Workloads liegen außerhalb des Produktumfangs. Eindeutiger SSH-Verwaltungszugang mit minimalen Rechten und die verbleibende Baseline der Verwaltungsdienste erfordern weiterhin eine Implementierung; ihr Status darf nicht als pauschales Docker-/E/A-Hindernis dargestellt werden.
- Ein Containerstart allein bedeutet keinen Erfolg. Erforderlich sind ein frischer dauerhafter Heartbeat sowie passende Prüfungen von Laufzeitbereitschaft und Konfiguration.

Verwenden Sie diese Lücken nicht als Grund, Prüfungen von Hostschlüssel, Bundle-Prüfsumme/Manifest oder MQTT-Identität/Zugangsdaten zu umgehen.
