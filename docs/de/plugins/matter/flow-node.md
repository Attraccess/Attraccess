# Matter: Flow-Knoten

<!-- llms-description: Der Flow-Knoten Matter control: aus einem Flow einen Befehl an ein oder mehrere Teile eines Matter-Geräts senden und je nachdem weitermachen, ob das Gerät bestätigt, abgelehnt oder offengelassen hat. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Der Knoten **Matter control** sendet aus einem [Flow](flows/overview.md) einen Befehl an ein Matter-Gerät und macht
damit weiter, was das Gerät getan hat. Er funktioniert in Ressourcen-Flows und in [globalen Flows](flows/global-flows.md).
Damit schalten Sie zum Beispiel beim Start einer Nutzung die Absaugung einer Maschine ein, schließen abends ein Ventil
oder entriegeln eine Tür.

## Einstellungen

Sie richten den Knoten von oben nach unten ein. Jede Wahl schränkt die nächste ein:

| Einstellung    | Was Sie wählen                                                                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gerät**      | Ein Gerät der Fabric. Ist der Sidecar nicht erreichbar, bleibt die Liste leer und sagt das.                                                                          |
| **Teile**      | Ein oder mehrere Teile des Geräts, etwa die Steckdosen einer Steckdosenleiste. Jedes gewählte Teil erhält den Befehl.                                                |
| **Befehl**     | Ein Befehl, den **jedes** gewählte Teil anbietet, benannt nach Profil und Befehl (etwa „Schalter (Ein/Aus): Ein“). Gerade nicht erreichbare Teile zählen mit.        |
| Argumente      | Die Argumente des Befehls, falls er welche hat: dieselben Felder, Bereiche und Auswahlmöglichkeiten wie auf der [Geräteseite](plugins/matter/admin-ui.md#bedienung). |
| **Bei Fehler** | Was passiert, wenn der Knoten selbst scheitert: **Flow abbrechen** (Standard), **Fehlerausgang nutzen** oder **Protokollieren und weiter**.                          |

Der Knoten zeigt Gerät, Teile und Befehl auf der Arbeitsfläche. Mit dem Befehl zeigt er den Warnhinweis, den dessen
Profil nennt, denselben wie die Geräteseite: bei einem Schlossbefehl den Warnhinweis zur physischen Sicherheit (der Flow
gewährt Zutritt zu einer Tür, also prüfen Sie, wer ihn auslösen kann, und seine Bedingungen), bei einem Schalter, einer
Leuchte oder einem anderen Aktor den Hinweis, dass er keine Sicherheitsfunktion ist.

Der Flow lässt sich nicht speichern, solange Gerät, ein Teil oder der Befehl fehlen. Er meldet auch ein Gerät, das die
Fabric verlassen hat, ein Teil, das es nicht mehr gibt, und ein Teil, das den Befehl nicht mehr anbietet. Ist der
Sidecar nicht erreichbar, bleibt die gespeicherte Wahl stehen.

## Ausgänge

| Ausgang       | Wann                                                                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **confirmed** | Das Gerät hat den angeforderten Zustand gemeldet                                                                                                                                                                                                                               |
| **rejected**  | Das Gerät hat den Befehl abgelehnt oder meldet einen anderen Zustand                                                                                                                                                                                                           |
| **uncertain** | Keine klare Antwort: Das Gerät hat vielleicht gehandelt, vielleicht auch nicht. Dazu gehört ein Gerät, das am Ende des Bestätigungsfensters noch unterwegs ist, etwa ein Ventil, das noch meldet, dass es sich bewegt                                                          |
| **refused**   | Der Befehl wurde nicht gesendet: Attraccess hat ihn abgewiesen, etwa weil das Gerät nicht erreichbar ist, ein Schloss verklemmt ist (Grund `device_faulted`) oder eine PIN verlangt, oder er ließ sich nicht senden (der Sidecar ist nicht verbunden, keine Sitzung zum Gerät) |
| **failure**   | Der Knoten selbst ist gescheitert und **Bei Fehler** steht auf **Fehlerausgang nutzen**                                                                                                                                                                                        |

Bei mehreren Teilen folgt der Knoten dem **schlechtesten** Ergebnis: refused, dann rejected, dann uncertain. Mit
confirmed macht er nur weiter, wenn jedes Teil bestätigt hat. Die Teile werden gleichzeitig gesteuert.

Die Ergebnisse sind die eines [direkten Befehls](plugins/matter/data-model.md#phasen-und-ergebnisse), ebenso die
Wartezeiten: Ein Schloss kann bis zu 30 Sekunden für eine Antwort brauchen.

## Nie doppelt gesendet

Ein Befehl wird **nie wiederholt**: nicht nach einer Zeitüberschreitung, einem Verbindungsabbruch, einem Neustart oder
einer Wiederholung des Flow-Durchlaufs. Die Befehls-ID ergibt sich aus Flow-Durchlauf, Knoten und Teil, sodass ein
wiederholter Durchlauf den Befehl nicht noch einmal sendet. Läuft ein Knoten im selben Flow-Durchlauf zweimal, erhält er
für jedes Teil dieselbe Befehls-ID und sendet den Befehl deshalb nur einmal. Bauen Sie den Flow so, dass ein Ergebnis **uncertain**
behandelt wird, etwa indem jemand benachrichtigt wird.

## Berechtigungen

Der Knoten braucht keine Matter-Berechtigung. Er läuft als System: Wer den Flow bearbeiten darf, entscheidet, was er
sendet; es gelten die [Flow-Berechtigungen](flows/overview.md). Das ist `resources.update`, wie beim WAGO-Plugin: Wer
sie hat, sieht in den Einstellungen des Knotens alle Matter-Geräte der Fabric und kann jedes davon steuern, auch
Türschlösser, ohne einen Matter-Schlüssel (siehe [Matter: Berechtigungen](plugins/matter/permissions.md)). Es gibt keinen Bestätigungsschritt, Entriegeln und Tür
öffnen laufen also ohne Rückfrage. Denken Sie daran bei Flows, die eine Tür ver- oder entriegeln (siehe
[Matter: Türschlösser](plugins/matter/door-locks.md)).

Der Knoten verbindet auch ein Matter-Gerät mit einer Ressource: Die [Kachel Matter-Geräte](plugins/matter/overview.md#auf-der-ressourcenseite)
der Ressource listet die Geräte, die ihre Flows in diesem Knoten nennen. Das Plugin liest diese Knoten mit der
Host-Berechtigung `TRIGGER_FLOWS`, die eine Administratorin oder ein Administrator beim Update auf Version 0.5.3
bestätigt.

## Payload

Der Knoten fügt der Payload ein Objekt `matter` hinzu und gibt alles andere weiter:

```json
{
  "matter": {
    "outcome": "confirmed",
    "command": "onOff.on",
    "nodeId": "12",
    "endpoints": [{ "endpointId": 1, "commandId": "…", "outcome": "confirmed", "result": "confirmed", "reason": null }]
  }
}
```

`result` ist das Ergebnis des Befehls (siehe [Phasen und Ergebnisse](plugins/matter/data-model.md#phasen-und-ergebnisse)),
`reason` der Grund, aus dem ein Teil abgewiesen wurde, oder `unexpected_error`, wenn ein Teil unerwartet fehlgeschlagen
ist: Dieses Teil gilt als abgewiesen (refused), wenn sein Befehl nie gesendet wurde, und erhält sonst das Ergebnis seines
Befehls (uncertain, solange es keines gibt). Alle Teile eines Durchlaufs teilen eine Korrelations-ID, die sich
aus dem Flow-Durchlauf ergibt, und die Audit-Einträge des Befehls tragen den Flow-Durchlauf und den Knoten
(`flowRunId`, `flowNodeId`), sodass sich die Befehle eines Durchlaufs gemeinsam finden lassen.
