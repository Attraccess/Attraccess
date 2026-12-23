# Matter: Geräte in Flows

<!-- llms-description: Wie Matter-Geräte in Flows verwendet werden: Teile, Werte, Schlossereignisse und Befehle, Abrechnung nach einem Energiezähler, schlafende Geräte und Schlösser. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Jedes Matter-Gerät der Fabric ist in Attraccess ein [Gerät](devices/overview.md). Sie finden es auf der Seite **Alle Geräte** und verwenden es in [Flows](flows/overview.md) mit den [Geräteknoten](flows/device-nodes.md): einen Flow damit starten, einen Wert lesen, darauf warten oder das Gerät steuern. Die Einstellungen, Ausgänge und Ergebnisse der Knoten stehen dort. Diese Seite beschreibt, was bei Matter besonders ist.

## Teile, Werte und Befehle

- Ein **Teil** ist ein Endpunkt des Matter-Geräts, zum Beispiel eine Steckdose einer Steckdosenleiste. Er erscheint mit seinem Namen oder seiner Art und seiner Nummer, etwa „Linke Steckdose (1)“. **Gesamtes Gerät (0)** hat, was das Gerät als Ganzes betrifft, zum Beispiel die Batterie.
- Die **Zustände** sind die Werte der [Profile](plugins/matter/profiles.md), benannt als „Profil: Wert“, zum Beispiel „Energie: Bezogene Energie“ in kWh. Eine Cluster- oder Attribut-ID brauchen Sie nie.
- Die **Aktionen** sind die Befehle der Profile, mit denselben Angaben und Grenzen wie auf der [Geräteseite](plugins/matter/admin-ui.md#bedienung). Ein Befehl, den das Gerät nicht hat, wird nicht angeboten.
- **Ereignisse** senden nur Türschlösser, siehe [unten](#ereignisse-eines-schlosses).
- Ein Gerät hinter einer **Bridge** ist ein Teil der Bridge. Erreicht die Bridge es nicht, sind seine Werte nicht verfügbar, auch wenn die Bridge noch mit einem alten antwortet.

Flows merken sich ein Gerät über seine Matter-Node-ID und ein Teil über seine Endpunkt-Nummer. Nach einem Zurücksetzen auf Werkseinstellungen oder einer neuen Inbetriebnahme hat das Gerät eine neue Node-ID. Wählen Sie es in den Flow-Knoten dann neu aus.

## Werte lesen

- **Gerät, jetzt** fragt das Gerät nach dem Wert. Verwenden Sie das für die Abrechnung.
- **Batteriegeräte, die schlafen, können nicht sofort antworten.** Nehmen Sie für sie **Letzter bekannter Wert**, aber nicht für die Abrechnung.
- Werte, die Attraccess selbst ermittelt, etwa der Zustand des Geräts oder eines Schlosses, sind immer die zuletzt bekannten.

## Ein Gerät steuern

- Eine Aktion gilt als **erledigt**, wenn das Gerät den gewünschten Zustand meldet. Bei einem Befehl, den kein Wert des Geräts zeigt, genügt es, dass das Gerät ihn angenommen hat.
- Ein Türschloss kann bis zu 30 Sekunden brauchen. Ohne klare Antwort ist die Aktion fehlgeschlagen, obwohl das Gerät **vielleicht geschaltet hat**. Verbinden Sie den Ausgang **Fehlgeschlagen**, zum Beispiel mit einer Benachrichtigung.
- Ein Befehl wird **nie zweimal gesendet**, auch nicht nach einer Zeitüberschreitung, einer verlorenen Verbindung oder einem Neustart.
- Solange ein Gerät nicht erreichbar ist, schlägt ein Knoten **Gerät steuern** fehl. Steht **Bei Fehler** auf **Flow abbrechen** (Standard, auch für die im einfachen Modus gewählten Geräte), [endet der Flow mit einem Fehler](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt): In einem Flow für den Nutzungsbeginn startet keine Sitzung; in einem Flow für das Nutzungsende **wird die Sitzung nicht beendet** und läuft weiter; versuchen Sie es erneut, sobald das Gerät erreichbar ist. Bei den anderen beiden Einstellungen startet oder endet die Sitzung trotzdem, obwohl das Gerät nicht geschaltet wurde. Nach einem Nutzungsende kann es noch eingeschaltet sein, wenn es wieder erreichbar ist.
- Ein verklemmtes Schloss (Grund `device_faulted`) und ein Schloss, das eine PIN verlangt (`pin_required`), lehnen den Befehl ab, bevor etwas gesendet wird.
- Die Befehle stehen im [Verlauf des Geräts](plugins/matter/data-model.md#verlauf).

> [!WARNING]
> Schalter, Leuchten und andere Aktoren dienen dem Komfort und sind **keine Sicherheitsfunktion**: Die Sicherheit von Personen und Maschinen darf nie von einem Flow abhängen. Ein Schlossbefehl öffnet eine Tür, und **ein Flow entriegelt ohne Rückfrage**. Prüfen Sie, wer den Flow starten und bearbeiten darf.

## Ereignisse eines Schlosses

Der Knoten [Geräteereignis](flows/device-nodes.md#geräteereignis) bietet diese Ereignisse eines Türschlosses an. Bis auf das letzte lassen sie sich einschränken, zum Beispiel auf eine Art von Alarm. Die Felder stehen unter `device.data`:

| Ereignis                     | Schlüssel                     | Felder in `device.data`                                                    |
| ---------------------------- | ----------------------------- | -------------------------------------------------------------------------- |
| **Alarm**                    | `doorLock.alarm`              | `alarm`                                                                    |
| **Türzustand geändert**      | `doorLock.doorStateChange`    | `doorState`                                                                |
| **Ver- oder entriegelt**     | `doorLock.lockOperation`      | `operationType`, `operationSource`, `userIndex`, `fabricIndex`             |
| **Vorgang fehlgeschlagen**   | `doorLock.lockOperationError` | dieselben und `operationError`                                             |
| **Schlossbenutzer geändert** | `doorLock.lockUserChange`     | `dataType`, `dataOperation`, `operationSource`, `userIndex`, `fabricIndex` |

`{{device.data.operationSource}}` ist zum Beispiel `keypad`, wenn jemand das Tastenfeld benutzt hat. PINs und andere Zugangsdaten gehören nie zu einem Ereignis.

Jedes Ereignis startet einen Flow höchstens einmal, auch wenn das Schloss es noch einmal sendet. Ein Schloss bewahrt seine Ereignisse eine Weile auf: Der Knoten kann auch für Ereignisse starten, die geschahen, während Attraccess nicht verbunden war.

## Wenn der Sidecar nicht verbunden ist

Ohne den [Sidecar](plugins/matter/operator.md) lässt sich kein Matter-Gerät lesen, schalten oder hören. Werte sind dann nicht verfügbar, Aktionen schlagen fehl, und nichts startet einen Flow. Ist er wieder verbunden, ist der erste Wert jedes Geräts ein neuer Ausgangswert; siehe [Nach einer Unterbrechung](flows/device-nodes.md#nach-einer-unterbrechung).

## Eine Sitzung nach einem Energiezähler abrechnen

Verwenden Sie „Energie: Bezogene Energie“ wie unter [Eine Sitzung nach dem Zähler eines Geräts abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen) beschrieben. Der Wert ist in kWh, legen Sie also den Preis pro kWh fest. Lassen Sie **Lesen von** auf **Gerät, jetzt**.

## Berechtigungen

Matter-Geräte in Flows zu verwenden, braucht **Ressourcen verwalten** (`resources.update`) und **keine Matter-Berechtigung**. Wer Flows bearbeiten darf, sieht jedes Matter-Gerät der Fabric, kann seine Werte lesen, sieht, wer oder was ein Schloss bedient hat (die Quelle und die Nummer des Benutzers im Schloss), und kann jedes Gerät steuern, auch Türschlösser. Siehe [Matter: Berechtigungen](plugins/matter/permissions.md) und [Matter: Türschlösser](plugins/matter/door-locks.md).
