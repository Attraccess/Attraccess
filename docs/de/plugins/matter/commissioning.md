# Matter: Inbetriebnahme, Teilen und Entfernen

<!-- llms-description: Ein per IP erreichbares oder per Bluetooth gekoppeltes Matter-Gerät in die Attraccess-Fabric aufnehmen, teilen und entfernen: Codes, Übertragungswege, WLAN-Zugangsdaten, Attestierung, Multi-Admin. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Diese Seite behandelt Geräte, die bereits in Ihrem Netzwerk sind (Ethernet oder WLAN), und reine Bluetooth-Geräte, die noch kein Netzwerk haben. Die [Inbetriebnahme über Bluetooth](#inbetriebnahme-über-bluetooth) erreicht ein solches Gerät über sein Einrichtungs-Bluetooth und bringt es ins WLAN. Die Thread-Inbetriebnahme gehört nicht dazu. Die Seite baut auf der [Verwaltungsseite](plugins/matter/admin-ui.md), der [Betriebsanleitung](plugins/matter/operator.md) und den [Berechtigungen](plugins/matter/permissions.md) auf.

## Ein Gerät in Betrieb nehmen

Schalten Sie das Gerät vor dem Start ein. Ein neues oder zurückgesetztes Gerät ist bereit zum Koppeln; ein Gerät, das schon eine andere App steuert, braucht einen Freigabecode aus dieser App (siehe [Multi-Admin](#multi-admin)). Ein neues WLAN-Gerät muss in Bluetooth-Reichweite des Browsers oder eines Readers sein.

Öffnen Sie **Geräte → Alle Geräte → Gerät hinzufügen → Matter-Gerät**. Der Eintrag wird nur Benutzern mit `matter.devices.commission` angezeigt. Die Seite (`/devices/new/matter`) öffnet direkt mit dem Code und hat drei Schritte:

1. **Code.** Scannen, als Foto hochladen oder eintippen (siehe [Eingabeformen](#eingabeformen)). Ein gescannter oder hochgeladener Code startet sofort, ein getippter mit **Gerät hinzufügen**. Attraccess erkennt am Code, wie es das Gerät erreicht (siehe [Das Gerät erreichen](#das-gerät-erreichen)); braucht es Bluetooth, folgt der [Bluetooth-Schritt](#inbetriebnahme-über-bluetooth) von selbst.
2. **Hinzufügen.** Jeder Schritt steht mit seinem Live-Zustand in der Liste: **Gerät finden**, **Einrichtungscode prüfen** (PASE), **Gerät auslesen**, **Prüfen, ob das Gerät echt ist** (Attestierung), **Zu Attraccess hinzufügen** (die Fabric), **Mit dem Gerät verbinden** (CASE) und **Seine Teile auslesen**. Über Bluetooth kommt **Verbindung über Bluetooth** vor die Code-Prüfung und **Mit dem WLAN verbinden** vor **Mit dem Gerät verbinden**. **Abbrechen** stoppt den Versuch nach einer Rückfrage.
3. **Benennen.** Die Überschrift lautet **Gerät hinzugefügt**. Vergeben Sie einen Namen und, wo Teile es erlauben, Namen für die Teile, dann **Speichern**. Auch **Überspringen** ist möglich; das Gerät ist bereits in der Fabric.

Nach einer erfolgreichen Inbetriebnahme steht das Gerät in der Geräteliste. Einen eigenen Schritt zum Hinzufügen gibt es nicht. **Gerät öffnen** im letzten Schritt öffnet seine Seite. Ein Benutzer mit nur `matter.devices.commission` kann das Gerät in Schritt 3 trotzdem benennen.

### Zuerst: eine Fabric

Die Inbetriebnahme fügt das Gerät der Matter-**Fabric** von Attraccess hinzu, also muss es zuerst eine geben. Bis dahin zeigt die Seite keine Code-Eingabe. Stattdessen erklärt sie den Grund und bietet **Matter einrichten** an, das den Einrichtungsdialog auf derselben Seite öffnet; danach zeigt die Seite die Schritte oben ohne Neuladen. Die Einrichtung braucht `matter.devices.manage`; andere Benutzer lesen, dass ein Administrator mit **Matter-Geräte verwalten** sie übernehmen muss. Ist der Sidecar nicht verbunden oder ist Matter pausiert, sagt die Seite das stattdessen. Siehe [Matter einrichten](plugins/matter/admin-ui.md#matter-einrichten).

### Eingabeformen

Der Code-Schritt bietet drei Wege. Alle führen zur selben Anfrage:

- **Scannen.** Halten Sie den QR-Code vor die Kamera. Ein Einrichtungscode bekommt einen grünen Rahmen, und die Inbetriebnahme startet; jeder andere Code bekommt einen roten Rahmen mit einem Hinweis. Bei mehreren Kameras wählen Sie unter dem Bild eine aus. Der Browser wertet das Bild selbst aus. Browser erlauben die Kamera nur in einem sicheren Kontext, also über HTTPS oder auf `localhost`. Sonst sagt die Seite, dass die Kamera hier nicht genutzt werden kann; laden Sie dann ein Foto hoch oder tippen Sie den Code.
- **Foto hochladen.** Wählen Sie ein Foto des QR-Codes (bis 20 MB). Es wird im Browser dekodiert, nie hochgeladen, und startet wie ein Scan.
- **Eingeben.** Fügen Sie die QR-Nutzdaten (`MT:…`) ein oder tippen Sie den manuellen Code: 11 oder 21 Ziffern. Leerzeichen und Bindestriche werden ignoriert. **Gerät hinzufügen** (oder Enter) startet.

Einen **Freigabecode** eines anderen Ökosystems (siehe [Multi-Admin](#multi-admin)) geben Sie genauso ein wie einen Einrichtungscode: gescannt, als Bild hochgeladen oder getippt.

Attraccess prüft den Code zuerst im Browser (Prüfziffer des manuellen Codes, Präfix `MT:`). Ein ungültiger Code wird sofort abgelehnt, bevor eine Anfrage entsteht. Der Server prüft ihn erneut.

Ein Einrichtungscode wird nie über unverschlüsseltes HTTP an einen anderen Rechner gesendet.

### Das Gerät erreichen

Einen Weg müssen Sie nicht wählen: Wie ein Smartphone entscheidet Attraccess anhand des Codes.

- **Ein QR-Code** sagt, wie sein Gerät zu finden ist. Nennt er nur Bluetooth, öffnet sich sofort der [Bluetooth-Schritt](#inbetriebnahme-über-bluetooth), ohne die Minute Netzwerksuche, und das Netzwerk wird nicht durchsucht, außer Sie wählen dort **Es ist schon in meinem Netzwerk** (für ein Gerät, das schon in Ihrem Netzwerk oder im Thread-Netz ist, obwohl sein Aufkleber nur Bluetooth nennt). Nennt er das IP-Netzwerk, beginnt die Inbetriebnahme im Netzwerk; nennt er zusätzlich Bluetooth, folgt Bluetooth, wenn das Gerät dort nicht gefunden wird. Ein QR-Code, der keins von beiden nennt (nur Soft-AP, Wi-Fi PAF oder NFC, oder gar nichts), wird wie ein manueller Code behandelt.
- **Ein manueller Code** (11 oder 21 Ziffern) sagt darüber nichts. Die Inbetriebnahme beginnt im Netzwerk. Antwortet das Gerät dort nicht (`device_not_found`, nach etwa einer Minute Suche), folgt statt des Fehlers von selbst, ohne Klick, der Bluetooth-Schritt, mit einem einzeiligen Hinweis, dass das Gerät im Netzwerk nicht geantwortet hat.

Solange ein Netzwerkversuch, der über Bluetooth weitergehen kann, das Gerät noch sucht, sagt der Fortschrittsschritt statt „Das kann einige Minuten dauern.“ „Wird das Gerät nicht innerhalb einer Minute gefunden, geht es über Bluetooth weiter.“ und bietet **Jetzt Bluetooth nutzen** an: Das bricht den Netzwerkversuch ab und öffnet sofort den Bluetooth-Schritt, mit demselben Code.

Jeder Versuch ist eigenständig: Der Netzwerkversuch endet und wird als `device_not_found` protokolliert (oder als `cancelled` nach **Jetzt Bluetooth nutzen**), danach hat der Bluetooth-Versuch, sobald er gestartet ist, ein eigenes Zeitlimit. Jeden anderen Fehler des Netzwerkversuchs zeigt die Fehleransicht.

Der Bluetooth-Weg behandelt nur WLAN-Geräte. Er wird angeboten, wenn der Server Bluetooth für Plugins hat und etwas auf der Seite es tragen kann: dieser Browser oder ein verfügbarer Reader. Sonst geht jeder Code den Netzwerkweg, und ein QR-Code, der nur Bluetooth nennt, öffnet einen Bluetooth-Schritt ohne Felder, der nur sagt, was fehlt: die Seite in Chrome oder Edge öffnen, oder ein Administrator schaltet an einem Reader **Bluetooth-Nutzung durch Plugins erlauben** ein. Ist die Seite nicht über HTTPS geöffnet, verlangt er stattdessen die sichere Adresse von Attraccess. Auch dort gibt es **Es ist schon in meinem Netzwerk**. Sind Reader eingerichtet, aber keiner erreichbar, sagt er zusätzlich „Gerade ist kein Reader erreichbar“; konnte der Server seine Readerliste nicht lesen, sagt er das, mit der Ursache.

Der Bluetooth-Ausweg lebt nur im Arbeitsspeicher der Seite. Wird die Seite während eines Netzwerkversuchs neu geladen, zeigt ein `device_not_found` die Fehleransicht; wo Bluetooth nutzbar ist, bietet sie **Bluetooth versuchen** an. Das führt zum Code-Schritt zurück: Geben Sie den Code erneut ein, geht er direkt zum Bluetooth-Schritt.

### Setup-Codes werden nie gespeichert

Setup- und Freigabecodes existieren nur im Arbeitsspeicher. Sie reisen im Body einer Anfrage, nie in einer URL, und werden weder in Datenbank, Audit-Log, Logs, Ereignissen, Browser-Speicher noch Fehlermeldungen abgelegt. Die Seite behält den Code nur so lange im Arbeitsspeicher, wie sie ihn noch brauchen kann (für den Bluetooth-Schritt, für einen Netzwerkversuch, der über Bluetooth weitergehen kann, oder für den Entwicklungs-Override der Attestierung), und löscht ihn, wenn die Sitzung anders endet oder Sie die Seite verlassen. Ein Neuladen verwirft ihn.

### Wenn etwas schiefgeht

Jeder Fehler hat eine eigene Ansicht mit einem kurzen Satz, was zu tun ist. Ein Fehler des Bluetooth-Trägers zeigt an dessen Stelle seinen [Grund](#träger-nicht-verfügbar). Die Ansichten bieten **Erneut versuchen**, das zum Code-Schritt zurückführt, und wo es hilft eine Schaltfläche zum Gerät oder zu **Geräte**. Befundtypen der Attestierung stehen nicht in der Ansicht; der Dialog des Entwicklungs-Overrides nennt sie.

| Fehlercode             | Ansicht                                            | Bedeutung                                                                                                                                                                | Was zu tun ist                                                                                                                                                                             |
| ---------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `invalid_code`         | Der Einrichtungscode ist ungültig                  | Der Sidecar konnte den Code nicht lesen                                                                                                                                  | Code prüfen und erneut eingeben                                                                                                                                                            |
| `network_unsupported`  | Dieses Gerät kann kein WLAN                        | Das Gerät hat weder WLAN noch Ethernet, zum Beispiel ein reines Thread-Gerät                                                                                             | Nehmen Sie es im Netzwerk in Betrieb, sobald es dort ist; Thread-Geräte nimmt Attraccess nicht in Betrieb                                                                                  |
| `device_not_found`     | Das Gerät wurde nicht gefunden                     | Im Netzwerk hat nichts geantwortet                                                                                                                                       | Gerät ins gleiche Netzwerk wie den Sidecar bringen, prüfen, ob sein Kopplungsfenster offen ist, neu starten; für ein neues WLAN-Gerät **Bluetooth versuchen** wählen, wo es angeboten wird |
| `wifi_failed`          | Das Gerät konnte sich nicht mit dem WLAN verbinden | Falsches Passwort, SSID nicht gefunden, oder das Gerät sieht nur ein 5-GHz-Netz, soweit es das meldet                                                                    | SSID und Passwort prüfen, bei Bedarf ein 2,4-GHz-Netz nutzen, neu starten                                                                                                                  |
| `ble_disconnected`     | Die Bluetooth-Verbindung ist abgebrochen           | Die Verbindung brach ab, bevor das Gerät im WLAN war: Das Gerät war außer Reichweite, oder der Browser-Tab, der sie trug, wurde geschlossen, neu geladen oder abgemeldet | Reader oder Bridge näher heranrücken, Signal prüfen, neu starten                                                                                                                           |
| `wrong_device`         | Das war ein anderes Gerät                          | Diskriminator, Hersteller oder Produkt des gewählten Geräts passen nicht zum Code                                                                                        | Das zum Einrichtungscode passende Gerät wählen und neu starten. Die Browser-Auswahl zeigt keinen Diskriminator, daher erscheint dies oft als `pase_failed`                                 |
| `pase_failed`          | Der Code wurde nicht akzeptiert                    | Das Gerät hat den Passcode abgelehnt, oder es wurde ein anderes Gerät gewählt                                                                                            | Code auf Tippfehler prüfen oder am Gerät ein neues Kopplungsfenster öffnen; ein verbrauchter Freigabecode braucht einen neuen                                                              |
| `carrier_unavailable`  | Bluetooth-Verbindung nicht möglich                 | Browser oder Reader konnten die Verbindung nicht aufbauen oder halten; die Ansicht nennt den Grund                                                                       | Siehe [die Gründe](#träger-nicht-verfügbar), dann neu starten                                                                                                                              |
| `attestation_failed`   | Das Gerät konnte nicht verifiziert werden          | Die Echtheit des Geräts ließ sich nicht belegen; der Override-Dialog nennt die Befundtypen                                                                               | Siehe [Attestierung](#attestierung). Am Gerät wurde nichts geändert                                                                                                                        |
| `already_commissioned` | Dieses Gerät ist schon hinzugefügt                 | Das Gerät trägt die Attraccess-Fabric bereits                                                                                                                            | Das vorhandene Gerät aus der Ansicht öffnen. Steht es nicht in der Liste, auf Werkseinstellungen zurücksetzen und neu hinzufügen                                                           |
| `fabric_full`          | Das Gerät hat keinen Platz für eine weitere App    | Das Gerät kann keine weitere Fabric aufnehmen                                                                                                                            | Das Gerät bei einem seiner anderen Controller entfernen oder zurücksetzen und neu starten                                                                                                  |
| `case_failed`          | Das Gerät antwortet nicht mehr                     | Das Gerät ist beigetreten, aber das sichere Wiederverbinden (CASE) ließ sich nicht abschließen                                                                           | Prüfen, ob das Gerät im Netzwerk ist, und neu starten                                                                                                                                      |
| `timeout`              | Das hat zu lange gedauert                          | Das Gerät wurde nicht rechtzeitig fertig                                                                                                                                 | Neu starten                                                                                                                                                                                |
| `cancelled`            | Abgebrochen                                        | Sie haben abgebrochen                                                                                                                                                    | Neu starten                                                                                                                                                                                |
| `interrupted`          | Das Hinzufügen wurde unterbrochen                  | Sidecar oder Plugin wurden neu gestartet, oder die Verbindung ist abgebrochen (siehe unten)                                                                              | Mit dem Code neu starten. War das Gerät schon beigetreten, steht es in der Geräteliste                                                                                                     |
| `internal`             | Hinzufügen fehlgeschlagen                          | Ein unerwarteter Fehler hat den Versuch gestoppt                                                                                                                         | Zuerst unter **Geräte** nachsehen: Das Gerät kann beigetreten sein. Sonst neu starten                                                                                                      |

Es läuft immer nur eine Inbetriebnahme, Entfernung, Freigabe oder Fabric-Anlage. Ein zweiter Start antwortet **busy**. Solange es keine Fabric gibt oder Matter pausiert, lässt sich nichts in Betrieb nehmen.

### Unterbrechung heißt Neustart

Ein Versuch wird nie fortgesetzt. Startet der Sidecar oder das Plugin neu, bricht das Netzwerk ab oder läuft die Zeit ab, endet er als **unterbrochen** und wird im Audit-Log festgehalten. Auf dem Bluetooth-Weg beendet ihn auch der Verlust des Trägers: Schließen oder Neuladen des Tabs, der die Verbindung trägt, eine Abmeldung oder ein Reader, der wegfällt. Der Tab sendet alle 5 Sekunden ein Lebenszeichen; bleibt es etwa 10 Sekunden aus, endet der Versuch. Die Bluetooth-Sitzung des Readers und sein temporärer Endpunkt enden mit dem Versuch. Das Gerät rollt eine teilweise Einrichtung selbst zurück. Wählen Sie **Erneut versuchen** und geben Sie den Code erneut ein. Ist das Gerät kurz vor der Unterbrechung noch beigetreten, steht es in der Geräteliste; sehen Sie also zuerst unter **Geräte** nach.

### Das Gerät benennen

Der letzte Schritt mit der Überschrift **Gerät hinzugefügt** ist freiwillig; **Überspringen** lässt das Gerät, wie es ist.

- **Name**: wie die Leute in Ihrem Space das Gerät nennen, zum Beispiel „Steckdose Lasercutter“. Attraccess
  schreibt ihn auf das Gerät (sein NodeLabel), sodass auch andere Controller des Geräts ihn sehen. Er hat höchstens
  32 Bytes: Umlaute und andere Sonderzeichen zählen als zwei oder mehr Bytes, ein Name mit Umlauten hat also weniger
  als 32 Buchstaben. Das Feld zeigt, wie viele Bytes der Name belegt.
- **Namen seiner Teile (optional)**: Ein Gerät kann mehrere Teile haben, die für sich arbeiten. Nur Teile, deren Namen das
  Gerät beschreiben lässt, typischerweise überbrückte Geräte, haben ein Namensfeld. Andere Teile zeigen ihre eigene
  Bezeichnung oder Typ und Nummer, etwa „Steckdose (Teil 1)“. Soweit bekannt, zeigt ein Namensfeld außerdem, was sein
  Teil ist und kann, etwa „Schalter (Ein/Aus) · Steckdose“, „Leistung“ oder „Energie“, mit denselben Bezeichnungen wie
  auf der Geräteseite. So lassen sich die Teile eines Geräts unterscheiden, bevor Sie sie benennen.

Umbenennen können Sie später auf der Geräteseite unter **Einstellungen** → **Allgemein** (braucht `matter.devices.manage`). Felder für Beschreibung oder Ort gibt
es nicht. Schlägt das Schreiben eines Namens fehl, bleibt der Schritt offen, sodass Sie es erneut versuchen können.

## Inbetriebnahme über Bluetooth

Ein reines Bluetooth-Gerät hat noch keine Netzwerkverbindung. Über Bluetooth spricht die Inbetriebnahmeseite über das Einrichtungs-Bluetooth mit dem Gerät, und das Gerät tritt während der Inbetriebnahme dem WLAN bei. Der Weg behandelt nur WLAN-Geräte; ein Gerät ohne WLAN und Ethernet endet mit `network_unsupported`.

### Ein Bildschirm

Der Bluetooth-Schritt mit der Überschrift **Über Bluetooth hinzufügen** ist ein einziger Bildschirm: das WLAN, dem das Gerät beitritt, dann eine Schaltfläche. Attraccess wählt, wer den Bluetooth-Verkehr trägt, und nennt es („Verbindung über diesen Browser.“ oder „Verbindung über einen Attractap-Reader.“):

- **Dieser Browser** wird genutzt, wo Web Bluetooth funktioniert. Er verbindet sich direkt mit dem Gerät.
- **Ein Attractap-Reader** (oder eine [BLE-Bridge](attractap/ble-bridge.md)) in der Nähe des Geräts wird sonst genutzt.

Nur wenn beides geht, bietet der Schritt einen Wechsel an: **Stattdessen einen Reader nutzen** oder **Stattdessen diesen Browser nutzen**. **Zurück** führt zum Code (er bleibt im Feld), und für einen QR-Code, der nur Bluetooth nennt, gibt es **Es ist schon in meinem Netzwerk**.

Beide übertragen dieselbe verschlüsselte Matter-Sitzung; nur der Träger unterscheidet sich. Die Inbetriebnahme führt immer der Sidecar aus. Der Browser reicht die verschlüsselten Bytes weiter und sieht keine Fabric-Zugangsdaten; auch der Reader sieht sie nie.

### Diesen Browser (Web Bluetooth)

| Browser                                                                              | Unterstützung                                                  |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Chromium: Chrome oder Edge am Desktop, Chrome unter Android                          | Offiziell unterstützt                                          |
| Ein Browser mit `navigator.bluetooth`, der nicht Chromium ist, etwa Bluefy unter iOS | Best Effort, nicht unterstützt; es kann trotzdem funktionieren |
| Ohne `navigator.bluetooth` oder außerhalb eines sicheren Kontexts                    | Nicht genutzt; ein Reader trägt die Verbindung                 |

Der Browser-Weg braucht einen sicheren Kontext; öffnen Sie die Seite daher über HTTPS oder auf `localhost`. Kann der Browser kein Web Bluetooth, wird ein Reader genutzt; gibt es auch keinen, sagt der Schritt, was zu tun ist (siehe [Das Gerät erreichen](#das-gerät-erreichen)). Ein Browser mit Web Bluetooth, der nicht Chromium ist, zeigt „Dieser Browser klappt vielleicht nicht. Am besten gehen Chrome oder Edge.“

Geben Sie das WLAN ein und wählen Sie **Gerät wählen und hinzufügen**. Das öffnet die Geräteauswahl des Browsers, gefiltert auf Matter-Geräte; dieser Klick ist der, den Chrome verlangt. Sobald Sie das Gerät wählen, startet die Inbetriebnahme. Kann der Browser die Werbedaten des gewählten Geräts lesen und nennen sie ein anderes Gerät als der Code, startet nichts: Der Schritt sagt, dass das Gerät nicht nach dem aussieht, zu dem der Code gehört, und dieselbe Schaltfläche wählt erneut. Eine geschlossene Auswahl oder eine blockierte Bluetooth-Berechtigung wird ebenso genannt.

### WLAN-Zugangsdaten

Der Bluetooth-Weg fragt nach dem WLAN, dem das Gerät beitreten soll: **WLAN-Name** (SSID) und **WLAN-Passwort**.

- Beide bleiben nur für diesen einen Versuch im Arbeitsspeicher. Den zuletzt genutzten WLAN-Namen behält die Seite im Arbeitsspeicher und füllt ihn beim nächsten Gerät vor, bis Sie die Seite verlassen (auch durch Neuladen oder Abmelden); das Passwort nie.
- Sie reisen nur im Body der Inbetriebnahme-Anfrage, nie in einer URL.
- Der Sidecar nutzt sie nur innerhalb der verschlüsselten PASE-Sitzung. Er speichert sie nie, schreibt sie nie ins Audit-Log oder in Logs, und sie erscheinen in keinem Ereignis, keiner Fehlermeldung und keinem Browser-Speicher.
- Das Passwortfeld ist maskiert und hat eine Anzeigen-Schaltfläche. Es wird nie vorausgefüllt. Die meisten Geräte brauchen ein 2,4-GHz-Netz.
- Lassen Sie das Passwort für ein offenes Netz leer.

### Attractap-Reader oder BLE-Bridge

Nur Reader und Bridges mit **Bluetooth-Nutzung durch Plugins erlauben** werden genutzt; ist der Schalter aus, erscheint ein Reader gar nicht. Eine [Bridge](attractap/ble-bridge.md) startet mit eingeschaltetem Schalter; an einem Reader schaltet ein Administrator ihn im Reader-Editor ein. Ein aufgeführter Reader, der offline ist oder dessen Firmware überhaupt kein Bluetooth für Plugins kann, ist deaktiviert, mit dem Hinweis „Offline oder braucht ein Update“; ist kein Reader verfügbar, sagt der Schritt „Gerade ist kein Reader erreichbar“. Ein Reader, dessen Firmware Bluetooth für Plugins kann, aber zu alt ist, um BLE-Service-Daten zu melden, steht als verfügbar in der Liste: Seine Suche schlägt fehl und fordert zum Firmware-Update per OTA auf (siehe [Firmware-Anforderungen](#firmware-anforderungen)).

1. Mit einem verfügbaren Reader oder einer Bridge wird dieser genutzt, im Schritt benannt („Verbindung über den Reader „Werkstatt“.“), und sucht sofort. Mit mehreren wählen Sie einen, und er sucht. Eine Suche dauert bis zu 10 Sekunden; **Erneut suchen** wiederholt sie.
2. Die gefundenen Geräte erscheinen als Raster von Karten, jede mit ihrem Signal (**Stark**, **Mittel** oder **Schwach**, oder **Unbekannt**, wenn der Reader es nicht messen konnte) und dem Reader, der sie gefunden hat, die stärkste zuerst; ein langes Raster scrollt. Geräte, deren Diskriminator zum Einrichtungscode passt, sind mit **Passt zum Code** markiert: Ein QR-Code nennt den vollen Diskriminator, ein manueller (numerischer) Code nur dessen obere 4 Bit, daher können bei einem manuellen Code mehrere Geräte passen. Passt genau ein Gerät, wird es vorausgewählt und seine Karte hervorgehoben.
3. Ein anderes Gerät wählen Sie, indem Sie auf seine Karte klicken; die gewählte Karte ist hervorgehoben. Geben Sie das WLAN ein und wählen Sie **Gerät hinzufügen**. Der Reader verbindet sich mit dem Gerät und trägt die Sitzung. Passt das gewählte Gerät nicht zum Code, bleibt **Gerät hinzufügen** gesperrt, und die Seite sagt, dass es nicht nach dem Gerät aussieht, zu dem der Code gehört, wie auf dem Browser-Weg.

Hat der Server Bluetooth für Plugins, konnte aber seine Reader-Liste nicht lesen, bietet die Seite Bluetooth trotzdem über diesen Browser an; einen Wechsel zu einem Reader bietet sie dann nicht an.

Die Platzierung zählt. Rücken Sie Reader oder Bridge näher an das Gerät und prüfen Sie sein Signal in der Liste; ein schwaches Signal verliert die Verbindung mitten in der Inbetriebnahme. Ein Reader erledigt eine Bluetooth-Aufgabe zur Zeit: Solange Ihre Inbetriebnahme ihn nutzt, können andere Plugins über ihn nicht scannen oder verbinden. Die Sperre endet mit der Sitzung.

### Sicherheit

Die Bluetooth-Verbindung zwischen Reader oder Bridge und Gerät hat keine Sicherheit auf Bluetooth-Ebene: Die Firmware koppelt nie (kein Pairing, kein Bonding), und jeder in Funkreichweite kann den Verkehr mitschneiden. Das ist vertretbar, weil PASE den Inbetriebnahmeverkehr ab der ersten Matter-Nachricht verschlüsselt, einschließlich der WLAN-Zugangsdaten. Über die Verbindung geht nichts Lesbares.

Der Browser überträgt nur die BTP-Bytes derselben verschlüsselten Sitzung. Einrichtungscodes bleiben wie auf dem Netzwerk-Weg im Arbeitsspeicher der Seite und in der Anfrage, und Fabric-Zugangsdaten verlassen den Sidecar nie.

### Träger nicht verfügbar

Ein Bluetooth-Versuch, dessen Träger das Gerät nicht erreicht, endet als `carrier_unavailable`; eine später verlorene Verbindung endet als `ble_disconnected`. Die Fehleransicht nennt den Grund:

| Grund                  | Bedeutung                                                                                 | Was zu tun ist                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `reader_busy`          | Der Reader führt eine Bluetooth-Aufgabe eines anderen Plugins aus; nichts wird eingereiht | Kurz warten, dann neu starten                                                            |
| `reader_offline`       | Reader oder Bridge sind nicht mit dem Server verbunden                                    | Netzwerk prüfen, dann neu starten                                                        |
| `reader_firmware`      | Die Firmware kann keine BLE-Service-Daten melden (`no-service-data`)                      | Attraccess aktualisieren; Reader oder Bridge aktualisieren sich dann selbst. Neu starten |
| `reader_access_denied` | **Bluetooth-Nutzung durch Plugins erlauben** ist aus oder wurde inzwischen ausgeschaltet  | Im Reader-Editor einschalten, dann neu starten                                           |
| `out_of_range`         | Das Gerät wurde nicht gefunden, oder die Verbindung schlug fehl                           | Reader, Bridge oder Computer näher heranrücken, Signal prüfen, dann neu starten          |
| `endpoint_conflict`    | Ein anderes Plugin nutzt die Adresse des Geräts an diesem Reader bereits                  | Dort entfernen, dann neu starten                                                         |
| `browser_failed`       | Der Browser konnte die GATT-Verbindung zum Gerät nicht öffnen                             | Prüfen, ob Bluetooth an ist und das Gerät im Kopplungsmodus, dann neu starten            |
| `browser_gone`         | Der Tab, der die Verbindung trug, wurde geschlossen, neu geladen oder abgemeldet          | Neu starten und den Tab offen lassen                                                     |
| jeder andere           | Der Träger hat das Gerät verloren                                                         | Gerät wieder in den Kopplungsmodus versetzen, nah halten, dann neu starten               |

Ein `wrong_device`-Fehler bedeutet, dass Diskriminator, Hersteller oder Produkt des gewählten Geräts nicht zum Einrichtungscode passen. Die Browser-Auswahl zeigt keinen Diskriminator; auf dem Browser-Weg fällt das daher oft erst bei PASE auf, als `pase_failed`.

### Firmware-Anforderungen

Der Weg über Reader und Bridge braucht Firmware, die BLE-Service-Daten meldet (`READER_FIRMWARE_INFO.capabilities.ble.serviceData`). Ein Matter-Gerät trägt Diskriminator, Hersteller und Produkt in den Service-Daten seines Advertisements, und der Reader filtert danach. Bis ein Reader oder eine Bridge per OTA aktualisiert ist, meldet er `READER_UNSUPPORTED` mit Detail `no-service-data`, hier als `carrier_unavailable` mit Grund `reader_firmware`.

Reader- und Bridge-Build teilen denselben Code, beide erhalten Service-Daten also mit demselben Release. Aktualisieren Sie Reader und Bridges per OTA (über das Netzwerk), wie unter [Firmware-Updates](attractap/firmware-updates.md) beschrieben. Der Browser-Weg braucht keine Reader-Firmware.

## Attestierung

Die Attestierung belegt, dass ein Gerät ein echtes, zertifiziertes Produkt ist. Attraccess ist **strikt**: Jeder Befund auf Fehlerstufe lässt den Versuch scheitern. Dazu zählen ein nicht vertrauenswürdiges Hersteller-Root (PAA), eine fehlerhafte Zertifikatskette, Signatur oder Nonce, ein widerrufenes Gerät, ein Testzertifikat und eine Certification Declaration vom Typ „Test“. Ist der Vertrauensspeicher nicht verfügbar und gibt es kein Seed, scheitert es ebenfalls. Warnungen sind erlaubt und werden nur nach Befundtyp festgehalten.

### Vertrauensspeicher

Der Sidecar bringt einen Schnappschuss der Produktions-Zertifikatswurzeln des CSA Distributed Compliance Ledger (DCL) mit. Damit funktioniert er offline. Ist das DCL erreichbar, aktualisiert der Sidecar die Daten (nur Produktionseinträge, Testzertifikate werden nie akzeptiert) und hält sie im Arbeitsspeicher. Nach einem Neustart beginnt er wieder beim Seed. Mit `MATTER_SIDECAR_DCL_REFRESH=false` schalten Sie die Aktualisierung ab. Widerrufsdaten sind nur so frisch wie die letzte Aktualisierung oder der Seed-Build. Siehe [Betriebsanleitung](plugins/matter/operator.md#vertrauensspeicher-für-die-attestierung).

### Entwicklungs-Override

Entwicklungsgeräte tragen meist Testzertifikate und scheitern an der Attestierung. Dafür kann ein Betreiber am Sidecar `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE=true` setzen. Standard ist aus, und der Sidecar schreibt beim Start eine Warnung ins Log, wenn es an ist. **Lassen Sie die Variable in Produktion ungesetzt.**

Bei gesetztem Flag bietet die Ansicht „Das Gerät konnte nicht verifiziert werden“ **Trotzdem hinzufügen (nur Entwicklung)** an. Das braucht:

- das Flag am Sidecar,
- `matter.devices.commission` **und** `matter.devices.manage`,
- eine ausdrückliche Risikobestätigung für jeden Versuch: **Ich verstehe das Risiko.** ankreuzen und **Ohne Verifizierung hinzufügen** wählen.

Ein fehlgeschlagener Versuch endet immer. Der Override startet einen **neuen** Versuch mit der Bestätigung. Sie geben den Code nicht erneut ein: Der Browser sendet den Code, den er vom gescheiterten Versuch noch im Arbeitsspeicher hält, erneut. Er speichert ihn nie. Das Gerät wird dann mit Attestierung **nicht verifiziert** hinzugefügt, und die Geräteseite weist auf den Override hin. Der Override wird als gefährliche Aktion mit den Befundtypen auditiert.

## Multi-Admin

Ein Matter-Gerät kann mehreren Fabrics gleichzeitig angehören, zum Beispiel Attraccess und einem Smartphone-Ökosystem.

- **Eingehend.** Um ein Gerät hinzuzufügen, das schon ein anderes Ökosystem (Apple Home, Google Home, SmartThings, Home Assistant, …) steuert, nutzen Sie dessen Funktion „Teilen“ bzw. „In weiterer App hinzufügen“. Sie zeigt einen Freigabecode. Geben Sie ihn wie jeden anderen Code ein; das Gerät muss noch in seinem Freigabefenster sein (wenige Minuten).
- **Ausgehend.** Auf dem Tab **Einstellungen** der Geräteseite öffnet in der Karte **Fabric und Freigabe** **Mit anderem Controller teilen** nach einer Rückfrage ein Kopplungsfenster und zeigt einen einmaligen manuellen Code und QR-Code mit Countdown. Die Seite öffnet das Fenster immer für 3 Minuten. Die API (`POST /api/matter/nodes/:id/share` mit `timeoutSec`) akzeptiert 180 bis 900 Sekunden, Standard ist ebenfalls 180. **Fenster schließen** beendet es vorzeitig; danach funktioniert der Code nicht mehr. Fügen Sie das Gerät im anderen Ökosystem gleich hinzu: Ist das noch nicht abgeschlossen, wenn das Fenster endet, und die andere App bricht ab, öffnen Sie ein neues Fenster; es spart Zeit, wenn die andere App schon bei der Codeeingabe ist, bevor Sie es öffnen. Apple Home erscheint als zwei weitere Administratoren. Der Code wird einmal angezeigt und weder gespeichert noch geloggt. Ein entferntes Gerät lässt sich nicht teilen. Braucht `matter.devices.commission`. Öffnen, Schließen und das Ende des Fensters werden ohne den Code auditiert.
- **Weitere Administratoren.** Der Tab **Details** der Geräteseite listet die anderen Fabrics des Geräts schreibgeschützt als **Außerhalb von Attraccess verwaltet** (Fabric-Index, Hersteller, Label). Attraccess ordnet nichts, was eine andere Fabric tut, einem Attraccess-Benutzer zu.

## Ein Gerät entfernen

Auf dem Tab **Einstellungen** der Geräteseite, in der Karte **Fabric und Freigabe**, mit `matter.devices.commission`:

| Aktion                                 | Was passiert                                                                                                                                                                                                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Aus der Fabric entfernen**           | Der Sidecar bittet das erreichbare Gerät, **nur die Attraccess-Fabric** zu entfernen, und vergisst dann das Gerät. Fabrics anderer Ökosysteme bleiben unberührt. Ist das Gerät nicht erreichbar, ändert sich nichts, und die Seite bietet das Erzwingen an. |
| **Entfernen aus der Fabric erzwingen** | Der Sidecar vergisst das Gerät, **ohne es zu kontaktieren**. Das Gerät kann weiterhin Attraccess-Zugangsdaten halten: Setzen Sie es auf Werkseinstellungen zurück oder entfernen Sie es in seinem anderen Controller.                                       |

Die API ist `POST /api/matter/nodes/:nodeId/remove` mit `{ "mode": "normal" | "force", "confirm": true }`.

Antwortet das Gerät nicht rechtzeitig (`timeout`), ist der Ausgang ungewiss: Das Gerät kann das Entfernen noch
abschließen, nachdem Attraccess nicht mehr gewartet hat. Sehen Sie in der Geräteliste nach, bevor Sie das Entfernen
erzwingen.

Das Entfernen setzt das Gerät nie zurück. Es verschwindet aus der Geräteliste; sein Verlauf bleibt im Audit-Log. Eine
erneute Inbetriebnahme fügt es mit neuer Node-ID hinzu.
