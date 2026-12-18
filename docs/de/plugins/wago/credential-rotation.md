# WAGO-Zugangsdaten-Rotation

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Die authentifizierte Operation für Ressourcenverwalter ändert das Broker-Passwort des Controllers,
speichert eine verschlüsselte Wiederherstellungskopie, übergibt sie an den laufenden Controller und wartet
bis zu 30 Sekunden darauf, dass sich der Controller mit den gespeicherten Zugangsdaten wieder verbindet.
Nur diese Bestätigung der Wiederverbindung schließt `wago.credential_rotation` ab. Die API
liefert eine Rotationsrevision und einen Zustand zurück, niemals das Passwort oder das Wiederherstellungs-Token.

Die Rotation über MQTT setzt die Laufzeitfähigkeit `credential-rotation-v1` voraus. Meldet eine beanspruchte Steuerung mit aktuellem Heartbeat und verwaltetem SSH-Zugang die Fähigkeit nicht, gleich aus welchem Grund, läuft die Rotation stattdessen über SSH (siehe unten). Die Topic-Richtlinie des Brokers
muss dem Controller erlauben, `<namespace>/v1/controllers/<hardwareId>/credentials/rotate` zu abonnieren und unter seinem
eigenen Controller-Namespace zu veröffentlichen. Die erstmalige Bereitstellung der Zugangsdaten muss dieses
Abonnement enthalten. Wird dieses optionale Abonnement bei einem Upgrade einer bestehenden Laufzeit verweigert, laufen
gewöhnliche Telemetrie und Befehlsstart weiter; die Laufzeit hält ihre Rotationsfähigkeit zurück und versucht das Abonnement
bei der Wiederverbindung erneut. Aktualisieren Sie die Broker-ACL und verbinden Sie neu, bevor Sie die Rotation aufrufen. Die Rotationsanfrage wird nie gehalten (retained); die Abschlussbestätigung
wird gehalten und enthält nur ihre Registrierungsepoche, Revision, das Korrelations-Token und den Status
`reconnected`. Ohne diesen SSH-Weg scheitern ältere Laufzeiten bei der Zulassung, bevor das Broker-Passwort geändert wird.

Die Laufzeit speichert die neuen Zugangsdaten und die Rotationsrevision, bevor sie
ihren bestehenden MQTT-Client neu verbindet. So bleibt die Ausgangsverwaltung auf derselben Laufzeitinstanz.
Sie bestätigt erst, wenn die MQTT-Authentifizierung mit Zugangsdaten gelingt, die dem
gespeicherten Zustand entsprechen. Ein Neustart veröffentlicht diese Bestätigung erneut; niedrigere Revisionen und
abweichende Tokens für eine bereits akzeptierte Revision werden abgelehnt. Jede Übergabe läuft
innerhalb von 30 Sekunden ab, und der Ablauf wird beim eingereihten Speichern der Zugangsdaten erneut geprüft.
Wiederholungen erhalten eine neue Übergabefrist, wobei Passwort und Token erhalten bleiben.

Jede beanspruchte Registrierung hat eine UUID `credentialEpoch`, die vor der Übergabe des Claims gespeichert und
in Rotationsanfragen und Bestätigungen zurückgegeben wird. Eine neue Enrollment-Epoche setzt die Rotationsrevision der Laufzeit zurück; abweichende Epochen können sie nicht rotieren.
Der Claim sendet die Epoche an die Laufzeit, die sie mit ihren Zugangsdaten speichert.
Steuerungen, die beansprucht wurden, bevor der Claim die Epoche enthielt, melden
`credential-rotation-v1` nicht. Mit verwaltetem SSH-Zugang schreibt ihre erste Rotation die
Epoche und neue Zugangsdaten über SSH, wie bei einem Wechsel des MQTT-Servers: Die Laufzeit
startet einmal neu, und ihre Ausgänge folgen währenddessen ihren Richtlinien bei
Verbindungsverlust. Spätere Rotationen laufen über MQTT. Für diese erste Rotation muss die Steuerung online sein; solange sie offline ist, fordert die Rotation Sie auf, es erneut zu versuchen, sobald sie online ist. Ohne verwalteten Zugang schlägt die Rotation mit der Aufforderung fehl, die Steuerung zu entfernen und erneut in Betrieb zu nehmen; bricht das Entfernen ab, weil der verwaltete Zugang fehlt, verwenden Sie **Löschen erzwingen** (der CC100 muss dann eventuell auf Werkseinstellungen zurückgesetzt werden).
Auch beim Neuverbinden während einer Rotation über MQTT greifen die Richtlinien bei Verbindungsverlust. Eine Laufzeitumgebung vor 0.3.14 beachtet sie nicht: Sie schaltet bei jedem Neustart und Neuverbinden alle Ausgänge aus, auch `hold`-Ausgänge.
Ein Claim mit derselben Epoche kann bereits rotierte Zugangsdaten nicht durch ein altes Passwort ersetzen.
Besitzer manueller Claims können zusätzlich `claim-expiry-v1` nutzen: `expiresAt` muss ein
kanonischer ISO-Zeitstempel in der Zukunft sein, höchstens 60 Sekunden entfernt.

## Wiederherstellung

Ein Timeout, eine verlorene Antwort oder eine unterbrochene Übergabe hinterlässt einen verschlüsselten ausstehenden Zustand.
Eine ausdrückliche Wiederholung verwendet das gespeicherte Passwort und Token; sie ruft die Rotationsoperation
des Brokers nicht erneut auf. Broker-Implementierungen, die bestehende Clients bei einer Passwortänderung
sofort trennen, können die Übergabe verhindern. Sie erfordern eine ausdrückliche
Wiederherstellung des Controllers statt der Behauptung einer erfolgreichen Rotation.

Eine Unterbrechung zwischen der Änderung am Broker und dem Speichern der zurückgegebenen Zugangsdaten
hinterlässt einen Wiederherstellungsdatensatz `provisioning`. Das Ergebnis am Broker ist ungewiss, und eine automatische
erneute Rotation wird abgelehnt. Das ausdrückliche Entfernen des Controllers kann diesen Zustand beheben: Validieren Sie den ursprünglichen Broker, widerrufen Sie seine
Zugangsdaten mit dem vorhandenen Entfernen-Ablauf und löschen Sie dann seine Registrierung.
Die Wiederherstellungszeile wird durch die Foreign-Key-Kaskade des Controllers gelöscht. Manuelle Broker-Anweisungen
allein zählen nie als abgeschlossener Widerruf oder abgeschlossene Rotation. Die einzige
Ausnahme ist das Entfernen eines Controllers: Dort wird die ausdrückliche Bestätigung des
Betreibers akzeptiert, die Zugangsdaten von Hand auf dem Broker widerrufen zu haben; das
Audit-Protokoll hält sie als `manual_revocation_confirmed` fest (siehe
[Einen Controller entfernen](plugins/wago/cc100-runtime.md#einen-controller-entfernen)).
Rotation, Ablauf-Timer und Neustarts der Inbetriebnahme akzeptieren sie nie.

Die Operationen verwenden die prozessinterne Controller-Warteschlange. Übergeben Sie deren Abbruchsignal und Frist an den Rotationsdienst.
Rufen Sie `assertRemovalBroker` auf, bevor das Entfernen Zugangsdaten widerruft. Registrieren Sie `WagoCredentialRotationEntity`,
`WagoCredentialRotationService` und `WagoCredentialRotation1780010610000` im
Plugin. Der HTTP-Eigentümer muss sich mit `resources.update` (Ressourcen bearbeiten) authentifizieren, den
Principal aus der authentifizierten Anfrage ableiten und eine ausdrückliche Rotations- bzw. Wiederholungsabsicht verlangen.

Abgeschlossene Zeilen behalten die monoton steigende Revision. Ein Downgrade weigert sich, die
Rotationshistorie zu löschen, solange die Registrierung des Controllers besteht. Wiederherstellungs-Zugangsdaten
nutzen die vorhandene Schnittstelle des Hosts für verschlüsselte Geheimnisse; Audit-Ereignisse enthalten nie
Zugangsdaten, Broker-Payloads oder manuelle Anweisungen.

Die Abnahme mit Software-Fixtures qualifiziert weder einen physischen Controller noch ein Broker-Deployment
oder ein unterstütztes Hardware-Release.
