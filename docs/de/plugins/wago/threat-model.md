# Bedrohungsmodell der WAGO-Integration

<!-- llms-description: Bedrohungsmodell für die WAGO-CC100-Integration mit Akteuren, Vertrauensgrenzen und Angriffsflächen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Diese Seite ist das Bedrohungsmodell der WAGO-CC100-Integration (ATT-988). Sie listet auf, was die Integration
schützt, wo sich das Vertrauen ändert, was schiefgehen kann, welcher Code es heute verhindert und welche Lücken bleiben.
Sie ist weder eine Security- noch eine Safety-Zertifizierung.

Jede Lücke trägt genau eine Markierung:

- **hier behoben**: durch den ATT-988-Änderungssatz geschlossen, der diese Seite eingeführt hat.
- **für ATT-1057 gemeldet**: an [ATT-1057](https://linear.app/attraccess/issue/ATT-1057) gemeldet (Grundabsicherung des Controllers, TLS/Vertrauen, sichere Inbetriebnahme, Wiederherstellung). Hier nicht behoben.
- **akzeptiertes Risiko**: bekannt, keine Änderung geplant, mit Begründung.

Codeverweise nennen eine Datei und ein Symbol, damit sie Zeilenverschiebungen überstehen. Pfade sind relativ zu
`apps/plugins/wago/`, sofern sie nicht mit `apps/` beginnen.

## Akteure und Vertrauensgrenzen

| Grenze                         | Vertrauenswürdige Seite                                                | Weniger vertrauenswürdige Seite                       |
| ------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------- |
| B1 Browser zur API             | Attraccess-Sitzung mit Plugin-Berechtigungen                           | Jeder Netzwerk-Client                                 |
| B2 API zum Broker              | Attraccess-Host und der darin konfigurierte MQTT-Servereintrag         | Der Broker und alles, was darauf veröffentlichen kann |
| B3 Broker zum Controller       | Broker-Konto pro Controller mit einer Topic-Richtlinie                 | Die Controller-Laufzeit und alles in deren LAN        |
| B4 Host zum Plugin             | Plugin-Code innerhalb seiner deklarierten Berechtigungen               | Andere Plugins                                        |
| B5 API zum Controller über SSH | Anmeldung der Einrichtung, danach ein Root-SSH-Schlüssel je Controller | Das Host-Betriebssystem des Controllers               |

Nachrichten vom Controller (B3) sind **nicht vertrauenswürdige Eingaben**, auch nach der Authentifizierung: Ein
Zugangsdaten-Leck oder ein Laufzeitfehler darf die Serverressourcen nicht erschöpfen können.

## 1. Registrierung

**Schutzgüter:** die Identität des Controllers (`hardwareId`), der Kopplungscode und der Fingerabdruck, das
einmalige Registrierungsgeheimnis, die Broker-Zugangsdaten pro Controller, die beim Beanspruchen übergeben werden.

**Vertrauensgrenzen:** B2, B3. Die Erkennungs-Zugangsdaten werden mit einem noch nicht beanspruchten Controller
geteilt und dürfen nur dessen eigene Ankündigung und Beanspruchungsbestätigung veröffentlichen sowie dessen eigenes
Beanspruchungs-Topic abonnieren.

**Bedrohungen:** Ein unerwünschtes Gerät kündigt die `hardwareId` eines Opfers an; ein Angreifer spielt einen
Kopplungscode erneut ein oder errät ihn; eine Beanspruchung wird abgefangen und wiederverwendet; eine alte
Beanspruchung überschreibt neuere Zugangsdaten; eine überdimensionierte Ankündigung erschöpft die Serverressourcen.

**Aktuelle Schutzmaßnahmen**

- Nur die Einrichtung beansprucht einen Controller; keine API-Route nimmt einen Kopplungscode an. Die Einrichtung erzeugt für jeden Versuch einen zufälligen 256-Bit-Code und übergibt ihn der Laufzeit über die gepinnte SSH-Verbindung (`backend/setup/attempt.ts`). Er muss zum gespeicherten Hash des Kopplungscodes passen und wird in konstanter Zeit verglichen (`backend/controllers/claims.ts` `matchesVerifier`, `backend/controllers/model.ts` `safeEqual`).
- Registrierungsgeheimnisse werden als Hashes gespeichert, an Server und `hardwareId` gebunden, laufen ab und sind nur einmal verwendbar (`backend/controllers/enrollment.ts` `validEnrollment`, `backend/controllers/enrollment.entity.ts` `isActiveEnrollment`).
- Das Erkennungskonto ist auf die eigenen Erkennungs-Topics des Controllers beschränkt (`backend/controllers/enrollment.ts` `topicPolicy`).
- Die Beanspruchung trägt ein Bestätigungs-Token, das der Server in konstanter Zeit vergleicht (`backend/controllers/model.ts` `isClaimAcknowledgement`).
- Eine beanspruchte Registrierung hat eine `credentialEpoch`; eine Beanspruchung ohne oder mit abweichender Epoche kann neuere Zugangsdaten nicht überschreiben (`cc100-runtime/src/runtime/identity/discovery.ts` `receiveDiscoveryClaim`).
- Ankündigungen und Beanspruchungsbestätigungen werden vor dem Parsen auf Größe und Tiefe geprüft (`backend/protocol/index.ts` `parseControllerJson`).

**Lücken**

| Lücke                                                                                                                                                                                              | Markierung                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Ankündigungen wurden in beliebiger Größe geparst.                                                                                                                                                  | hier behoben                                |
| Das Beanspruchungs-Topic auf dem Controller akzeptierte vor dem Dekodieren unbegrenzte Payloads.                                                                                                   | hier behoben (Verwerfen ab 64 KiB, gezählt) |
| Erkennung und Beanspruchung laufen über den Transport, den der in Attraccess konfigurierte MQTT-Servereintrag verwendet; ohne TLS läuft das Beanspruchungs-Passwort unverschlüsselt durch das LAN. | für ATT-1057 gemeldet                       |

## 2. MQTT-Autorisierung

**Schutzgüter:** Befehlsgewalt über physische Ausgänge, Integrität der Telemetrie, Verfügbarkeit des Brokers.

**Vertrauensgrenzen:** B2, B3.

**Bedrohungen:** Ein Controller-Konto veröffentlicht oder abonniert außerhalb seines Namensraums; ein Controller gibt
sich als ein anderer aus; ein geleaktes Controller-Zugangsdatum wird verwendet, um diesen Controller zu steuern oder
seine Konfiguration zu ersetzen; ein geleaktes Zugangsdatum funktioniert nach seinem Ersatz weiter; ein Client
überflutet den Broker, das Wildcard-Abonnement des Servers oder die eigenen Abonnements eines Controllers.

**Aktuelle Schutzmaßnahmen**

- Jeder Controller erhält ein eigenes Konto. Es darf nur seine eigenen Topics für gewünschte Konfiguration und Befehle abonnieren und nur unter seinem eigenen `<namespace>/v1/controllers/<hardwareId>/#` veröffentlichen (`backend/controllers/enrollment.ts` `topicPolicy`). Das Konto eines Controllers kann auf den Topics eines anderen Controllers weder veröffentlichen noch abonnieren.
- Die Veröffentlichungsberechtigung ist eine mehrstufige Wildcard. Der RabbitMQ-Provider macht aus `#` ein Muster, das jede tiefere Ebene abdeckt (`apps/plugins/rabbitmq/backend/credentials/provider.ts` `mqttFilterToRegex`). Sie deckt daher auch die **eigenen** Topics `commands` und `configuration/desired` des Controllers ab, nicht nur seine Meldungen. Siehe die erste Lücke unten.
- Der Server prüft vor der Verwendung den ursprünglichen Server und das genaue Topic jeder Nachricht (`backend/controllers/subscriptions.ts`).
- Ein neues MQTT-Passwort oder der Umzug auf einen anderen MQTT-Server läuft über SSH, und das alte Login wird gelöscht; gelingt das nicht, erfährt der Benutzer, welches Login zu löschen ist ([Zugangsdaten der Controller](plugins/wago/credential-rotation.md)).
- Die Broker-ACL wird vom Broker durchgesetzt, nicht von diesem Plugin.

**Lücken**

| Lücke                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Markierung                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Das eigene Konto eines Controllers darf auf seinen eigenen Topics für Befehle und gewünschte Konfiguration veröffentlichen, weil seine Veröffentlichungsberechtigung `<namespace>/v1/controllers/<hardwareId>/#` lautet. Wer dieses eine Zugangsdatum besitzt, kann Befehle an diesen Controller senden, eine retained gewünschte Konfiguration mit einem selbst berechneten Hash veröffentlichen (der Hash belegt die Integrität, nicht die Herkunft) und das Befehls-Abonnement des Controllers überfluten, sodass echte Serverbefehle, einschließlich Ausgang-aus, als Überlast verworfen werden. Die Auswirkung ist auf diesen Controller begrenzt. Die Berechtigung auf die Meldungs-Topics einzuengen gehört zur Arbeit an der Basis-ACL. | für ATT-1057 gemeldet                                                                                                                            |
| Ein altes MQTT-Login, das Attraccess nicht löschen konnte, bleibt auf dem MQTT-Server nutzbar, bis jemand es löscht.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | akzeptiertes Risiko (der Hinweis nennt das Login)                                                                                                |
| Die MQTT-Schicht des Hosts hat keine Obergrenze für die Nachrichtengröße; eine einzige überdimensionierte Veröffentlichung wird an jeden Abonnenten zugestellt. Nur durch das empfohlene Broker-Limit (2 MiB, siehe [Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md)) abgemildert.                                                                                                                                                                                                                                                                                                                                                                                                                                     | akzeptiertes Risiko (eine hostweite Obergrenze ist ein festgehaltenes Nicht-Ziel)                                                                |
| Das Plugin kann nicht prüfen, ob der Broker die angeforderte Topic-Richtlinie tatsächlich durchsetzt.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | akzeptiertes Risiko (der Betreiber prüft die Richtlinie am Broker)                                                                               |
| Transportsicherheit und Verifizierung der Broker-Identität.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | für ATT-1057 gemeldet                                                                                                                            |
| Controller-Nachrichten sind nicht signiert; jeder mit dem eigenen Zugangsdatum des Controllers kann als dieser sprechen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | akzeptiertes Risiko (begrenzt durch die ACL pro Controller; was dieses Zugangsdatum mit seinem eigenen Controller tun kann, ist die erste Lücke) |

## 3. Protokoll-Parsing

**Schutzgüter:** Serverspeicher und Event-Loop-Zeit, der Speicher für Live-Werte, die Integrität des gespeicherten
Controller-Zustands.

**Vertrauensgrenzen:** B3 in den Server (Heartbeats, Zustand, Messwerte, Fehler, Bestätigungen, Konfigurationsmeldungen,
Beanspruchungsbestätigungen) und B2 in den Controller (Befehle, gewünschte Konfiguration,
Beanspruchungen).

**Bedrohungen:** überdimensioniertes oder tief verschachteltes JSON; eine Flut kleiner Nachrichten; fehlerhafte
Umschläge; Sequenztricks, um Zustand zu verbergen oder erneut einzuspielen; Fehlertext, der Geheimnisse oder
Log-Injection enthält.

**Aktuelle Schutzmaßnahmen**

- Jede Controller-Payload, die der Server liest, wird durch eine einzige Funktion dekodiert (`backend/protocol/index.ts` `parseControllerJson`). Sie weist eine Payload über 64 KiB vor `toString` ab, sodass eine überdimensionierte Nachricht nie dekodiert wird. Danach weist sie eine Verschachtelung tiefer als 8 Ebenen ab, indem sie den dekodierten Text vor `JSON.parse` durchsucht. Die Einstiegspunkte sind Ankündigung, Heartbeat, Betriebsnachrichten, Befehlsbestätigungen, Beanspruchungsbestätigungen, Konfigurationsmeldungen und Last Will.
- Zeitstempel, Sequenzen und Stream-Kennungen werden validiert, und Streams werden verfolgt, damit Wiedereinspielungen und Proben in falscher Reihenfolge nicht als aktuell angezeigt werden (`backend/protocol/index.ts` `parseOperationalMessage`, `backend/devices/live/store.ts`).
- Der Speicher der Live-Werte ist in Kanälen je Controller und in abgelösten Streams begrenzt (`backend/devices/live/store.ts`).
- Auf dem Controller hat jedes Abonnement eine Byte-Obergrenze, die vor dem Dekodieren geprüft wird, und höchstens 100 wartende Nachrichten. Nachrichten werden pro Abonnement bis zu 100 gleichzeitig verarbeitet. Gewünschte Konfigurationen werden nur innerhalb der Sperre für Konfigurationsaktualisierungen dekodiert, sodass höchstens eine dekodierte Konfiguration gehalten wird; die übrigen warten als rohe Payloads (im ungünstigsten Fall bis zu etwa 200 MiB, was Veröffentlichungsrechte auf dem Desired-Topic erfordert). Verworfene Nachrichten werden nach Grund gezählt (`oversized`, `overload`) und nie beantwortet (`cc100-runtime/src/transport/admission.ts` `SubscriptionAdmission`, `cc100-runtime/src/transport/mqtt.ts`).
- Controller-Meldungen sind begrenzt: Ablehnungsmeldungen auf 50 Fehler und 64 KiB, Bereitschaftsfehler auf 8 KiB, Fehlertext auf 1 KiB (`cc100-runtime/src/runtime/bounded.ts`).

**Lücken**

| Lücke                                                                                                                                                                                                                                                                                                                       | Markierung                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Server-Einstiegspunkte lasen Payloads beliebiger Größe.                                                                                                                                                                                                                                                                     | hier behoben                                                                                                                             |
| Der Controller verarbeitete unbegrenzt viele gleichzeitige Nachrichten und Meldungen.                                                                                                                                                                                                                                       | hier behoben                                                                                                                             |
| Die Ratenbegrenzung von Nachrichten pro Controller auf dem Server beschränkt sich auf das, was der Speicher für Live-Werte begrenzt.                                                                                                                                                                                        | akzeptiertes Risiko (eine Flut kostet begrenzten Speicher; Ratenlimits auf Broker-Ebene liegen in der Hand des Betreibers)               |
| Die Zulassungslimits gelten pro Abonnement, nicht pro Client.                                                                                                                                                                                                                                                               | akzeptiertes Risiko                                                                                                                      |
| Laufzeiten älter als `0.3.0` veröffentlichen Ablehnungsmeldungen beliebiger Größe. Der Server ignoriert jede Controller-Nachricht über 64 KiB oder tiefer als 8 Ebenen verschachtelt, sodass eine sehr große Ablehnung einer alten Laufzeit dazu führt, dass die Revision als veröffentlicht ohne Ablehnung angezeigt wird. | akzeptiertes Risiko (zuerst die Laufzeit aktualisieren, [Runbook 5](plugins/wago/recovery-runbooks.md#_5-laufzeit-upgrade-und-rollback)) |

## 4. Konfiguration

**Schutzgüter:** die Kanalzuordnung, die entscheidet, welchen physischen Ausgang ein Befehl bewegt und was der sichere
Zustand bedeutet.

**Vertrauensgrenzen:** B1 (Editor), B2 (Veröffentlichung), B3 (Annahme durch den Controller).

**Bedrohungen:** Eine manipulierte oder versehentliche Konfiguration ordnet Ausgänge neu zu; ein Hash oder eine
Revision wird gefälscht; eine Konfiguration ist so groß oder so tief, dass der Controller sie nicht melden kann; das
Wiederherstellen einer früheren Version führt eine gefährliche Zuordnung wieder ein.

**Aktuelle Schutzmaßnahmen**

- Konfigurationen sind versioniert, kanonisiert und gehasht; der Controller weist einen Hash-Konflikt, ein unbekanntes Feld, eine veraltete Revision oder eine ungültige Freigabebedingung, Rückmeldung, Pulsvorgabe, Trennungsrichtlinie oder Messung ab (`cc100-runtime/src/runtime/configuration/validation.ts`, `cc100-runtime/src/runtime/configuration/configuration.ts`).
- Die Ausgangsführung kann sich nicht ändern, solange ein Ausgang eingeschaltet ist (`cc100-runtime/src/outputs/controller.ts` `assertConfigurationSafe`).
- Der Editor validiert vor dem Anwenden dieselben Regeln (`backend/configuration/editor.ts` `validateEditorSnapshot`).
- Neue Limits weisen Konfigurationen ab, die größer als 1 MiB sind, tiefer als 16 Ebenen verschachtelt sind, IDs über 256 Zeichen oder mit Steuerzeichen enthalten, mehr als 2048 Kanäle oder Punkte haben, mehr als 256 aktivierte Kanäle haben oder deren Statusmeldung im ungünstigsten Fall über 64 KiB liegt (`shared/configuration-limits.ts`). Sie gelten für neue Revisionen im Editor, in der API und in der Laufzeit. Die Laufzeit überspringt sie nur, wenn Revision und Hash der eingehenden Konfiguration ihrer gespeicherten akzeptierten Konfiguration entsprechen, sodass eine laufende oder erneut zugestellte Konfiguration deswegen nie abgewiesen wird (`cc100-runtime/src/runtime/configuration/configuration.ts`).

**Lücken**

| Lücke                                                                                                                                                                                                                                                                                                                                                                             | Markierung                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keine Limits für Größe, Tiefe, IDs oder Anzahl bei Konfigurationen.                                                                                                                                                                                                                                                                                                               | hier behoben                                                                                                                                         |
| Die Laufzeit akzeptiert jede gewünschte Konfiguration, deren Hash zu ihrem Inhalt passt; es gibt keine Signatur über eine Revision. Weil das eigene Konto des Controllers auf seinem Desired-Topic veröffentlichen darf (Abschnitt 2), genügt sein Zugangsdatum allein, um eine retained Konfiguration darauf zu installieren.                                                    | für ATT-1057 gemeldet                                                                                                                                |
| Ein ersetzter oder zurückgesetzter Controller hat keine gespeicherte akzeptierte Konfiguration. Eine vor diesen Limits veröffentlichte retained Revision, die sie überschreitet (zum Beispiel zwei eingebaute 879-3020-Zähler mit je 131 Punkten und 131 Kanälen), wird daher mit `configuration_limit_exceeded` abgewiesen. Controller, die sie bereits ausführen, behalten sie. | akzeptiertes Risiko (die Konfiguration verkleinern und erneut anwenden, [Runbook 4](plugins/wago/recovery-runbooks.md#_4-einen-controller-ersetzen)) |
| Das Anwenden einer wiederhergestellten Version veröffentlicht sie unverändert; ihre Prüfung liegt in der Verantwortung des Betreibers.                                                                                                                                                                                                                                            | akzeptiertes Risiko                                                                                                                                  |

## 5. Befehle

**Schutzgüter:** die physischen Ausgänge.

**Vertrauensgrenzen:** B1, B2, B3.

**Bedrohungen:** wiedereingespielte oder abgelaufene Befehle; Befehle gegen eine veraltete Konfiguration; Fluten, um die
Ausgangswarteschlange auszuhungern; ein langsamer Ausgang, der andere blockiert; Befehle, die Freigabebedingungen oder
die manuelle Bedienung an der Frontplatte umgehen.

**Aktuelle Schutzmaßnahmen**

- Befehle tragen eine `id`, ein `expiresAt` und die `expectedConfigurationRevision`; abgelaufene, doppelte und Befehle mit veralteter Revision werden abgewiesen und über Neustarts hinweg dedupliziert (`cc100-runtime/src/runtime/commands/commands.ts`).
- Freigabebedingungen, Rückmeldungen, Pulslimits und Trennungsrichtlinien werden auf dem Controller durchgesetzt, nicht nur in der Oberfläche.
- Schreibzugriffe werden pro Kanal mit einer begrenzten Warteschlange serialisiert (`queue_full`).
- Befehle über 64 KiB werden ungeparst verworfen; ein Befehl gibt seinen Verarbeitungsplatz frei, sobald er in die Warteschlange seines Kanals eintritt, sodass ein langsamer Ausgang nicht die anderen 99 Plätze blockieren kann (`cc100-runtime/src/runtime/commands/commands.ts`, `cc100-runtime/src/transport/admission.ts`).
- Ein verworfener Befehl erhält keine Antwort. Das Befehls-Zeitlimit des Servers greift genau wie bei einem Offline-Controller.

**Lücken**

| Lücke                                                                                                                                                                                                                                                                                                   | Markierung                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Unbegrenzte Befehls-Payloads und Nebenläufigkeit auf dem Controller.                                                                                                                                                                                                                                    | hier behoben                                                                                   |
| Jeder, der auf dem Befehls-Topic des Controllers veröffentlichen darf, kann ihn steuern: das Broker-Konto des Servers und, wegen seiner `#`-Veröffentlichungsberechtigung, das eigene Konto des Controllers (Abschnitt 2). Es gibt keine Signatur pro Befehl.                                           | für ATT-1057 gemeldet                                                                          |
| Die Zulassung in der Laufzeit folgt strikt dem Prinzip „wer zuerst kommt, mahlt zuerst“. Bei einer Flut werden Ausgang-aus-Befehle wie jede andere Nachricht verworfen.                                                                                                                                 | akzeptiertes Risiko (Rückfall: die Trennungsrichtlinien und Befehls-Zeitlimits)                |
| Verworfene Befehle sind für den Aufrufer nicht von einem Offline-Controller zu unterscheiden.                                                                                                                                                                                                           | akzeptiertes Risiko (Zähler sind in der Diagnose sichtbar)                                     |
| Software-Befehle sind keine Sicherheitsfunktion; es gibt keinen zertifizierten Pfad für sicher abgeschaltetes Moment (Safe Torque Off) oder Not-Halt.                                                                                                                                                   | akzeptiertes Risiko (dokumentiert in der [Sicherheitsgrenze](plugins/wago/safety-boundary.md)) |
| Auf dem 751-9402 kann der Host nicht erkennen, welche Prozesse den Onboard-E/A-Block geöffnet haben: WAGOs `pp_onboardio` hält ihn ständig offen. Die alleinige Steuerung der Ausgänge beruht auf dem Schreibrecht-Besitzerwort des Koprozessors, das nur Clients beachten, die WAGOs Protokoll folgen. | akzeptiertes Risiko (Herstellerprotokoll; siehe `cc100-runtime/HARDWARE.md`)                   |

## 6. Plugin-Grenzen

**Schutzgüter:** die Host-Datenbank und Geheimnisse, die Daten anderer Plugins, die gemeinsamen MQTT-Verbindungen.

**Vertrauensgrenzen:** B4.

**Bedrohungen:** Das Plugin liest die Geheimnisse eines anderen Plugins; das Plugin greift auf Host-Interna zu; ein
anderes Plugin liest WAGO-Geheimnisse; ein Plugin sendet mehr, als es deklariert hat.

**Aktuelle Schutzmaßnahmen**

- Deklarierte Berechtigungen (`plugin.json`: `PLUGIN_STORAGE`, `ACCESS_MQTT_SERVERS`, `TRIGGER_FLOWS`, `MANAGE_SECRETS`, `PUBLISH_SCADA_DATA`, `SEND_NOTIFICATIONS`, `READ_USERS`) werden vom abgesicherten Kontext des Hosts durchgesetzt.
- Plugin-Geheimnisse werden mit einem Schlüssel verschlüsselt, der pro Plugin-ID aus dem Server-Geheimnis abgeleitet wird (`apps/api/src/encryption/encryption.service.ts` `encryptForPlugin`).
- Eine Lint-Regel und ein Modulgrenzen-Skript verhindern, dass das Plugin Host-Interna oder andere Plugins importiert (`@nx/enforce-module-boundaries`, `scripts/lint-module-boundaries.mjs`).

**Lücken**

| Lücke                                                                                                                 | Markierung                                                              |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Der MQTT-Kontext wird von allen Plugins mit `ACCESS_MQTT_SERVERS` geteilt; es gibt keine Topic-Abgrenzung pro Plugin. | für ATT-1057 gemeldet                                                   |
| Eine hostweite Obergrenze für die Nachrichtengröße existiert nicht.                                                   | akzeptiertes Risiko (festgehaltenes Nicht-Ziel; Broker-Limit empfohlen) |

## 7. SSH-Zugang

**Schutzgüter:** die SSH-Host-Identität der Steuerung, die von der Einrichtung verwendete Anmeldung, der temporäre
Schlüssel, der Root-SSH-Schlüssel, den die Einrichtung auf der Steuerung hinterlässt, und ihr Root-Passwort.

**Vertrauensgrenzen:** B1, B5.

**Bedrohungen:** Ein Gerät im LAN gibt sich während der Einrichtung oder eines späteren Updates als
Steuerung aus; der SSH-Schlüssel oder das Root-Passwort gelangt vom Server nach außen; ein schwacher oder öffentlich bekannter Hostschlüssel erlaubt einem Angreifer im Pfad, die Sitzung
mitzulesen oder zu verändern; ein Downgrade auf einen schwachen Hostschlüssel-Algorithmus; rohe SSH-Ausgaben geben
Zugangsdaten oder interne Details an Browser oder Protokolle preis.

**Akzeptiertes Risiko: Die Einrichtung hat keine Identitätsprüfung.** Jemand im Netzwerk könnte sich während der
Einrichtung als Steuerung ausgeben und die Anmeldedaten erhalten, die Attraccess ihr sendet: die Werksanmeldung oder das
eingegebene Passwort und die für die Steuerung erzeugten MQTT-Zugangsdaten. Attraccess erkennt eine WAGO-Steuerung an
ihrer Webseite und sendet eine Anmeldung nur an ein Gerät, das es erkannt hat und das ausgewählt wurde. Das verhindert
Versehen, aber keinen gezielten Betrüger. Richten Sie Steuerungen in einem Netzwerk ein, dem Sie vertrauen.

**Aktuelle Schutzmaßnahmen**

- Der Server kontaktiert nur private IPv4-Adressen. Die Suche sendet einfache Web-Anfragen und keine Anmeldedaten.
- Der Scan akzeptiert einen Hostschlüssel in dieser Reihenfolge: Ed25519, dann ECDSA (nistp256, nistp384, nistp521),
  dann RSA mit mindestens 2048 Bit. RSA wird nur mit Signaturen `rsa-sha2-512` oder `rsa-sha2-256` verwendet, nie mit
  SHA-1 `ssh-rsa`. DSS wird nie verwendet (`backend/ssh/host-identity.ts`). CC100 FW28 (dropbear 2022.83) bietet nur
  RSA 4096 und ECDSA nistp521 an; FW30, FW31 und FW32 bieten zusätzlich Ed25519.
- Der erste gesehene Schlüssel wird über seinen SHA-256-Fingerabdruck gepinnt. Jede spätere Verbindung schreibt nur
  diesen Schlüssel in `known_hosts`, beschränkt `HostKeyAlgorithms` auf dessen Algorithmus und verwendet
  `StrictHostKeyChecking=yes` (`backend/ssh/`). Ein geänderter Schlüssel
  stoppt den Vorgang, auch wenn eine Steuerung eine neue IP-Adresse erhält.
- Das Firmware-Image von WAGO enthält öffentliche Platzhalter-Hostschlüssel, gleich in FW31 und FW32. Attraccess erkennt
  sie am Fingerabdruck (`backend/ssh/host-identity.ts` `WAGO_PLACEHOLDER_HOST_KEYS`) und lässt nie einen davon gepinnt:
  Die Einrichtung erzeugt neue Schlüssel auf der Steuerung und pinnt einen davon
  (`backend/ssh/host-key-replacement.ts`), bevor sie Laufzeit, Registrierungs-Zugangsdaten oder ihren SSH-Schlüssel
  überträgt.
- Die Einrichtung endet damit, dass sie einen Root-Schlüssel je Steuerung installiert, ein zufälliges Root-Passwort
  setzt und die SSH-Anmeldung mit Passwort für alle Konten abschaltet. Sie ersetzt die autorisierten Schlüssel von
  root (`backend/scripts/harden.sh`); danach öffnet nur der Schlüssel von Attraccess root über SSH. SSH-Schlüssel
  anderer Konten auf der Steuerung bleiben unverändert. Der private Schlüssel und das Passwort werden mit den
  Plugin-Secrets verschlüsselt gespeichert. Das Anzeigen des Passworts erfordert `resources.update`, fragt nach einer
  Bestätigung und wird im Audit-Protokoll vermerkt.
- SSH läuft mit einer minimalen Umgebung; ein Schlüssel wird für die Verbindung in eine private (`0600`) temporäre
  Datei geschrieben.
- Update- und Verbindungsskripte auf der Steuerung halten ihre Arbeitsdateien, einschließlich der
  Laufzeit-Umgebung mit dem MQTT-Login, im nur für root lesbaren Verzeichnis `/var/lib/attraccess-wago-switch`.
- Ein eingegebenes Passwort wird für genau eine Einrichtung verwendet und nie gespeichert, protokolliert oder auditiert.
  Ein temporärer, über die Plugin-Secrets verschlüsselter Schlüssel von Attraccess ersetzt es und wird am Ende entfernt.
- Rohe Ausgaben von `ssh-keyscan`, der Einrichtung und einer Verbindungsänderung werden nie angezeigt, protokolliert
  oder zurückgegeben; eine fehlgeschlagene Einrichtung wird als fester Fehlercode, Schritt und Exit-Code gemeldet (siehe
  [Fehlermeldungen](plugins/wago/cc100-commissioning.md#fehlermeldungen)).
- Schlägt die Vorbereitung eines Software-Updates fehl, speichert Attraccess die letzten Zeilen der Ausgabe der
  Steuerung (höchstens 1000 Zeichen) und zeigt sie unter **Details für den Support** Personen mit `resources.update`.
  Die Skripte dieses Schritts erhalten keine Geheimnisse. Die Ausgabe steht weder im Server-Log noch im Audit-Protokoll.
- Modell und Firmware der Steuerung werden nach der Anmeldung und vor jeder Änderung geprüft; ein unbekanntes Modell oder
  eine nicht unterstützte Firmware wird abgelehnt.

**Lücken**

| Lücke                                                                                                                                                                                                                                                                                                                                            | Markierung                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Der gespeicherte SSH-Schlüssel gibt vollen Root-Zugriff auf seine Steuerung. Der private Schlüssel allein genügt: Wer ihn hat, bekommt Root auf der Steuerung, ohne Passwort oder ein weiteres Geheimnis. Der Server speichert ihn verschlüsselt mit den Plugin-Geheimnissen; um ihn dort zu lesen, braucht man daher auch das Server-Geheimnis. | akzeptiertes Risiko (ein Schlüssel je Steuerung, verschlüsselt; der Server gilt als vertrauenswürdig) |
| Die Einrichtung hat keine Identitätsprüfung (oben).                                                                                                                                                                                                                                                                                              | akzeptiertes Risiko                                                                                   |
