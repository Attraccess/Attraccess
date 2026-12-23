# Matter: Türschlösser

<!-- llms-description: Türen mit einem Matter-Schloss verriegeln, entriegeln und öffnen: was die Seite zeigt, Schlösser mit PIN, Änderungen von außen und der Verlauf. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Attraccess kann jedes Matter-Türschloss verriegeln und entriegeln, zum Beispiel damit eine Karte am Reader die Tür öffnet. Benutzer und PINs des Schlosses verwalten Sie in dessen eigener App.

> [!WARNING]
> Wer entriegeln darf, öffnet eine echte Tür. Dazu gehören alle, die Flows bearbeiten dürfen, und alle, die einen Flow starten können, der entriegelt. Prüfen Sie beides (siehe [Berechtigungen](plugins/matter/permissions.md)).

## Die Tür aus einem Flow öffnen

1. [Fügen Sie das Schloss](plugins/matter/commissioning.md) in Attraccess hinzu.
2. Öffnen Sie den Flow der Tür und fügen Sie **Gerät steuern** hinzu.
3. Wählen Sie das Schloss und **Entriegeln**, oder **Tür öffnen (Falle ziehen)**, um auch die Falle zurückzuziehen.
4. Verbinden Sie **Fehlgeschlagen**, zum Beispiel um jemanden zu benachrichtigen.

Ein Flow öffnet die Tür, **ohne noch einmal zu fragen**. Mehr dazu unter [Geräte in Flows](plugins/matter/flow-node.md#ein-gerät-steuern).

## Von Hand verriegeln, entriegeln und öffnen

[Entsperren Sie zuerst die Testbedienung](plugins/matter/admin-ui.md#ein-gerät-testen) auf der Seite des Schlosses.

| Befehl                        | Was er tut                                                 | Fragt nach |
| ----------------------------- | ---------------------------------------------------------- | ---------- |
| **Verriegeln**                | Verriegelt die Tür                                         | Nein       |
| **Entriegeln**                | Entriegelt die Tür                                         | Jedes Mal  |
| **Tür öffnen (Falle ziehen)** | Zieht auch die Falle zurück: Die Tür lässt sich aufdrücken | Jedes Mal  |

- Nicht jedes Schloss kann die Falle ziehen. Dann steht dort **Dieses Schloss kann die Tür nicht öffnen.**
- Ein Batterieschloss braucht bis zu 30 Sekunden. Kommt keine Antwort, hat es sich vielleicht bewegt, vielleicht auch nicht: Sehen Sie an der Tür nach. Der Befehl wird nie wiederholt.
- Klemmt der Riegel, funktioniert kein Befehl. Lösen Sie ihn zuerst an der Tür.

## Was die Seite zeigt

| Wert                               | Bedeutung                                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Schloss**                        | Verriegelt, entriegelt, Falle zurückgezogen oder nicht ganz verriegelt, so wie das Schloss es selbst meldet |
| **Zustand**                        | OK, verklemmt, schläft oder offline. Offline: Es kann gerade keinen Befehl annehmen.                        |
| **Tür**                            | Offen, geschlossen, angelehnt oder aufgebrochen. Nur mit Türsensor.                                         |
| **Letzter Alarm**                  | Zum Beispiel ein klemmender Riegel, eine aufgebrochene Tür oder zu viele falsche Codes                      |
| **Letzte Änderung**                | **Attraccess** oder **extern**: von Hand, am Tastenfeld oder mit einer anderen App                          |
| **PIN für Fernentriegelung nötig** | Ja: Attraccess kann es nicht entriegeln                                                                     |

Ein klemmendes Schloss ist ein Alarm und wird rot angezeigt. Eine aufgebrochene Tür erscheint gelb, ohne Alarm.

## Schlösser mit PIN

Manche Schlösser verlangen jedes Mal eine PIN, wenn sie aus der Ferne geöffnet werden. Attraccess speichert und sendet nie PINs. Ein solches Schloss kann es deshalb verriegeln, aber nicht entriegeln. Schalten Sie die PIN-Pflicht in der App des Schlosses aus, wenn es das erlaubt.

## Verlauf

**Verlauf · Matter** zeigt jeden Schließvorgang, jeden Fehler und jeden Alarm und woher er kam. Er bleibt auch im [Audit-Log](settings/audit-log.md), nachdem Sie das Schloss entfernt haben.
