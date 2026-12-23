# WAGO-Wiederherstellungs-Runbooks

<!-- llms-description: Sechs Runbooks für den Betrieb der WAGO-CC100-Integration, etwa bei Zugangsdaten-Kompromittierung, Broker-Ausfall und Controller-Austausch. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Sechs Szenarien für den Betrieb der WAGO-CC100-Integration. Sie verweisen auf die vorhandenen Verfahren, statt sie zu
wiederholen.

**Die Inbetriebnahme ist destruktiv, und es gibt kein Backup der Workloads.** Die Installation der Laufzeit ersetzt, was auf dem
Controller liegt, und deaktiviert CODESYS dauerhaft. Weder ein Runbook hier noch irgendetwas in Attraccess erstellt eine Sicherungskopie früherer
Anwendungen oder Daten eines Controllers oder stellt sie wieder her. Speichern Sie vor der Inbetriebnahme selbst, was Sie benötigen.

## 1. Attraccess-Konfiguration und Laufzeit wiederherstellen

**Wann:** Der Attraccess-Server wurde aus einem Backup wiederhergestellt, umgezogen oder neu installiert, und die Controller sollen weiter funktionieren.

**Bevor Sie beginnen:** Die Wiederherstellung des Servers benötigt dasselbe **`AUTH_SESSION_SECRET`** wie das Original. Das Plugin verschlüsselt
seine gespeicherten Geheimnisse (verwalteter SSH-Zugang, Netzwerkänderungs-Payloads, Wiederherstellungskopien der Zugangsdaten-Rotation) mit einem Schlüssel,
der aus diesem Wert und der Plugin-ID abgeleitet wird (`apps/api/src/encryption/encryption.service.ts`,
`getPluginEncryptionKey`). Mit einem anderen Secret lassen sich diese Zeilen nicht entschlüsseln, und die betroffenen Controller müssen
neu registriert werden. Andere Server-Secrets sind zum Lesen der WAGO-Daten nicht nötig.

1. Stellen Sie die Attraccess-Datenbank und die Dateien wieder her und starten Sie den Server mit dem ursprünglichen `AUTH_SESSION_SECRET`.
2. Lassen Sie den in Attraccess konfigurierten MQTT-Servereintrag unverändert. Die Controller verbinden sich mit ihren gespeicherten Zugangsdaten wieder mit demselben Broker.
3. Warten Sie auf Heartbeats. Der Server baut sein Bild aus Heartbeats und gehaltenem (retained) Zustand neu auf; die Controller behalten ihre akzeptierte Konfiguration, solange der Server ausfällt. Messwerte werden nicht gehalten: Ein unveränderter Messwert hat keinen Wert, bis der Controller ihn erneut veröffentlicht, innerhalb von etwa 30 s plus dem Abfrageintervall des Geräts ([Veröffentlichungstakt](plugins/wago/measurement-contract.md#veröffentlichungsrhythmus)).
4. Vergleichen Sie unter **Konfiguration · WAGO** die angewendete Revision jedes Controllers mit der veröffentlichten. Veröffentlichen Sie nichts, solange sie nicht abweichen.
5. Ein Controller, dessen verwalteter Zugang sich nicht entschlüsseln lässt: Das normale Entfernen bricht ab, verwenden Sie daher **Löschen erzwingen**. Der CC100 behält das erzeugte Root-Passwort, das Attraccess nicht mehr anzeigen kann: Setzen Sie ihn vor der erneuten Inbetriebnahme auf Werkseinstellungen zurück, siehe [Szenario 4](#_4-einen-controller-ersetzen).
6. Prüfen Sie nach der Wiederherstellung in der [Diagnose](plugins/wago/diagnostics.md) auf veraltete Controller und auf die Zähler verworfener Nachrichten.

Vorhandenes Verfahren: [Wiederherstellung der Laufzeit](plugins/wago/cc100-runtime.md#wiederherstellung) (Container-Absturz, Neustart, ungültige Konfiguration).

## 2. Kompromittierte Zugangsdaten

**Wann:** Das Broker-Passwort, das Enrollment-Secret oder der SSH-Schlüssel eines Controllers ist möglicherweise offengelegt worden.

1. Rotieren Sie die Broker-Zugangsdaten des Controllers. Dafür gibt es in der Oberfläche keine Schaltfläche: Ein Ressourcenverwalter mit `resources.update` (Ressourcen bearbeiten) ruft `POST /api/wago/controllers/<id>/credentials/rotate` auf (`<id>` ist die numerische Attraccess-ID des Controllers) und übergibt den Body `{"confirm": true}` als ausdrückliche Zustimmung. Die Laufzeit muss `credential-rotation-v1` melden. Details: [Zugangsdaten-Rotation](plugins/wago/credential-rotation.md). Solange die ACL des Controllers nicht eingeschränkt ist (ATT-1057), können die offengelegten Zugangsdaten diesen Controller steuern und seine Konfiguration ersetzen ([Bedrohungsmodell](plugins/wago/threat-model.md#_2-mqtt-autorisierung)); rotieren Sie daher zuerst.
2. Läuft die Rotation in ein Timeout, wiederholen Sie sie mit `{"confirm": true, "retry": true}`: Die gespeicherten Zugangsdaten und das Token werden wiederverwendet, der Broker wird nicht erneut rotiert.
3. Meldet die Laufzeit die Fähigkeit nicht, aktualisieren Sie sie zuerst (Szenario 5). Eine von einer älteren Version beanspruchte Steuerung erhält das Nötige bei ihrer ersten Rotation über den verwalteten SSH-Zugang; dabei startet die Laufzeit einmal neu. Ohne verwalteten Zugang entfernen Sie die Steuerung und nehmen sie erneut in Betrieb; bricht das Entfernen ab, weil der verwaltete Zugang fehlt, verwenden Sie **Löschen erzwingen** (der CC100 muss dann eventuell auf Werkseinstellungen zurückgesetzt werden).
4. Widerrufen Sie ein kompromittiertes, nicht beanspruchtes Enrollment, indem Sie die Sitzung abbrechen. Die Enrollment-Zugangsdaten laufen außerdem nach 15 Minuten ab; **Registrierung erneut starten** stellt neue für eine installierte, noch nicht verbundene Laufzeit aus.
5. Ein offengelegter SSH-Verwaltungsschlüssel lässt sich nicht einzeln ersetzen: [Entfernen Sie den Controller](plugins/wago/cc100-runtime.md#einen-controller-entfernen) und nehmen Sie ihn erneut in Betrieb; dabei entsteht ein neuer Schlüssel. Bei einer Sitzung ohne registrierten Controller verwenden Sie **Vorherigen SSH-Zugang wiederherstellen (protokolliert)** und nehmen ihn erneut in Betrieb.
6. Rotieren Sie die Administrator-Zugangsdaten des Brokers selbst. Attraccess kann das nicht.
7. Prüfen Sie den Audit-Verlauf: [Audit-Integration](plugins/wago/audit-integration.md).

Das Bedrohungsmodell listet auf, was ein Angreifer mit den Zugangsdaten eines Controllers tun kann und was nicht:
[Bedrohungsmodell](plugins/wago/threat-model.md#_2-mqtt-autorisierung).

## 3. Broker-Ausfall

**Wann:** Der MQTT-Broker ist ausgefallen, nicht erreichbar oder wurde ersetzt.

1. Rechnen Sie damit, dass Befehle wie bei einem Offline-Controller in ein Timeout laufen, und dass jeder Ausgang seiner Trennungsrichtlinie folgt (`hold`, `immediate`, `watchdog`). Das sind Betriebskontrollen, keine Sicherheitskontrollen.
2. Stellen Sie den Broker mit den **gleichen Konten und Topic-Richtlinien** wieder her. Controller und Server verbinden sich von selbst neu.
3. Prüfen Sie die physischen Ausgänge, bevor Sie den normalen Betrieb wieder aufnehmen.
4. Prüfen Sie den gehaltenen (retained) Zustand und den letzten Heartbeat in der [Diagnose](plugins/wago/diagnostics.md).
5. Wurde der Broker ersetzt und seine Konten sind weg, können sich die Controller nicht authentifizieren. Registrieren Sie jeden neu (Szenario 4).
6. Setzen Sie die maximale Nachrichtengröße des Brokers auf 2 MiB. Siehe [Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md#broker-einstellungen).

Vorhandenes Verfahren: [Broker-Verlust](plugins/wago/cc100-runtime.md#brokerverlust).

## 4. Einen Controller ersetzen

**Wann:** Ein CC100 ist ausgefallen oder wird gegen ein anderes Gerät getauscht.

1. Notieren Sie Namen, Kanalzuordnung und Konfiguration des alten Controllers, **bevor** Sie ihn entfernen. Das Entfernen löscht seine Konfigurationsrevisionen.
2. Sichern Sie angeschlossene Anlagen ab und [entfernen Sie dann den alten Controller](plugins/wago/cc100-runtime.md#einen-controller-entfernen). Ein erreichbares Gerät wird aufgeräumt: Laufzeitumgebung, Image, Zugangsdaten und verwalteter SSH-Zugang werden entfernt und das Werks-Root-Passwort wird wiederhergestellt; IP-Adresse und Docker bleiben. Ist das Gerät defekt oder nicht erreichbar, bricht das Entfernen ab; nutzen Sie dann **Löschen erzwingen**. Das widerruft seinen MQTT-Zugang und lässt das Gerät unangetastet (vor einer Wiederverwendung kann ein Zurücksetzen auf Werkseinstellungen nötig sein).
3. Nehmen Sie den neuen CC100 mit dem geführten Ablauf in Betrieb. Das ist **destruktiv**: Es ersetzt die Software und deaktiviert CODESYS, und Attraccess erstellt keine Sicherungskopie von dem, was auf dem Gerät ist.
4. Kopieren Sie die bisherige Kanalkonfiguration auf den neuen Controller und veröffentlichen Sie sie als neue Revision. Prüfen Sie vorher die Auswirkungen auf Flows.
5. Lehnt der neue Controller die Konfiguration mit `configuration_limit_exceeded` ab, verkleinern Sie sie und veröffentlichen Sie eine neue Revision. Ein neuer oder zurückgesetzter Controller hat keine gespeicherte akzeptierte Konfiguration und prüft deshalb bei jeder empfangenen Revision die Konfigurationsgrenzen, auch bei einer gehaltenen (retained) Revision, die vor Einführung dieser Grenzen veröffentlicht wurde. Ein Controller, der diese Revision bereits ausführt, überspringt die Prüfung nur, weil Revision und Hash der gespeicherten entsprechen. Beispiel: Zwei eingebaute 879-3020-Zähler mit allen 131 aktivierten Messwerten überschreiten die Grenze von 256 aktivierten Kanälen; klicken Sie in den Einstellungen jedes Zählers auf **Nur empfohlene Messwerte** und veröffentlichen Sie erneut.
6. Aktualisieren Sie Flows, die auf den alten Controller verweisen.
7. Prüfen Sie die physischen Ausgänge, bevor Sie den Controller wieder in Betrieb nehmen.

## 5. Laufzeit-Upgrade und Rollback

**Wann:** Eine neue Laufzeitversion erscheint oder ein Controller meldet eine Software-Abweichung.

**Nach einem Server-Update, das eine neue Laufzeit mitbringt:** Verwaltete CC100 aktualisieren sich einmal automatisch. Die
installierte Laufzeit arbeitet bis zur Umschaltung weiter; danach folgen die Ausgänge ihren Trennungsrichtlinien, bis die
neue Laufzeit bestätigt ist (`runtime-update-gate-v1`). **Nicht verwaltete CC100** (von Hand installiert oder vor den
verwalteten Updates registriert) werden erst aktualisiert, wenn jemand sie von Hand aktualisiert.

1. Verwalteter Controller: Lassen Sie den Abgleich laufen oder beobachten Sie den Status **Software-Update**. Höchstens zwei Updates laufen gleichzeitig.
2. Ein fehlgeschlagenes Update wird auf den aufbewahrten Vorgänger zurückgesetzt. Prüfen Sie die Karte **Controller** auf dem Tab **Einstellungen** des Controllers auf den klassifizierten Grund.
3. Von der Umschaltung bis zur Bestätigung des neuen Images durch den Server werden Befehle abgelehnt, und die Ausgänge folgen ihren Trennungsrichtlinien; fehlgeschlagene Abschaltungen halten die Bereitschaft auf „false“ und werden wiederholt.
4. Nicht verwalteter Controller: Entfernen Sie ihn und nehmen Sie ihn mit dem geführten Ablauf erneut in Betrieb (er wird nicht automatisch migriert), oder folgen Sie den manuellen Image-Schritten unter [Laufzeit: ein Image zurücksetzen](plugins/wago/cc100-runtime.md#image-oder-konfiguration-zurücksetzen) mit dem neuen Digest. Behalten Sie den bisherigen Digest und das State-Volume, bis das neue Image akzeptiert ist.
5. Setzen Sie eine Konfiguration zurück, indem Sie den vorherigen Snapshot als neue Revision veröffentlichen. Bearbeiten Sie niemals `state.json`.
6. Gemischte Versionen: Eine ältere Laufzeit arbeitet weiter mit einem neueren Server und umgekehrt; Verwerfungszähler erscheinen nur für Laufzeiten, die `bounded-messages-v1` melden.
7. Aktualisieren Sie Laufzeiten älter als `0.3.0`, bevor Sie sich auf Ablehnungsberichte verlassen. Sie veröffentlichen Ablehnungsberichte beliebiger Größe, und der Server ignoriert jede Controller-Nachricht über 64 KiB oder mit mehr als 8 Verschachtelungsebenen. Eine sehr große Ablehnung einer solchen Laufzeit führt dazu, dass die Revision als veröffentlicht ohne Ablehnung angezeigt wird.
8. Führen Sie kein Downgrade von Server oder Laufzeit auf eine Version ohne Unterstützung für deaktivierte Kanäle (`enabled`) durch, solange ein Kanal deaktiviert ist: Diese lehnt die gespeicherte Konfiguration ab („persisted configuration is invalid“). Veröffentlichen Sie vor einem Downgrade eine Revision, in der alle Kanäle aktiviert sind, zum Beispiel indem Sie auf eine Revision von vor der Deaktivierung von Messwerten zurücksetzen.

## 6. Disaster Recovery

**Wann:** Server, Broker und möglicherweise Controller gehen gemeinsam verloren.

1. Bauen Sie in dieser Reihenfolge neu auf: Broker, Attraccess-Server (Datenbank und ursprüngliches `AUTH_SESSION_SECRET` wiederherstellen), dann Controller.
2. Legen Sie die Broker-Konten und Topic-Richtlinien neu an. Ohne sie können sich Controller nicht authentifizieren; legen Sie sie über die Zugangsdaten-Rotation neu an, wenn der Controller erreichbar ist, andernfalls registrieren Sie ihn neu.
3. Controller, die noch laufen, behalten ihre akzeptierte Konfiguration und wenden ihre Trennungsrichtlinie an, solange der Broker fehlt.
4. Ersetzen Sie einen verlorenen Controller (Szenario 4). Seine bisherige Workload lässt sich nicht wiederherstellen.
5. Prüfen Sie vor der Wiederaufnahme des Betriebs jeden Ausgang und die angeschlossenen Anlagen.
