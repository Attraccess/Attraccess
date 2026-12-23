# Matter: Batterien und Alarme

<!-- llms-description: Die Batterien aller Matter-Geräte an einem Ort sehen, rechtzeitig vor leeren Batterien gewarnt werden und Alarme von Rauch-, Wasser- und anderen Sensoren sehen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Sensoren, Türschlösser und Rauchmelder laufen oft mit Batterien. Attraccess zeigt sie alle an einem Ort und meldet sich, bevor eine leer ist. Außerdem sehen Sie jeden Alarm, den Ihre Geräte melden.

![Der Tab Batterien: jedes Gerät mit Ladung, Stufe, Batterietyp und dem Datum des letzten Tauschs](../../../_media/app/de/matter-batteries.webp)

## Wo Sie Batterien sehen

- **Alle Batterien**: **Einstellungen → Matter → Batterien**, die leerste zuerst.
- **Ein Gerät**: auf seiner Seite, mit Batterietyp und ob es gerade lädt.
- **Eine schwache Batterie**: ein Hinweis oben auf der Geräteseite, gelb für niedrig und rot für kritisch.

Manche Geräte melden keine Prozentzahl, sondern nur **OK**, **Niedrig** oder **Kritisch**. Ein Wert, den das Gerät nicht meldet, heißt **unbekannt**, nie 0.

## Benachrichtigungen

Alle, die [Matter-Geräte anzeigen oder verwalten](plugins/matter/permissions.md) dürfen, erhalten einen Hinweis in der App und per E-Mail:

| Hinweis               | Wann                                                  |
| --------------------- | ----------------------------------------------------- |
| **Batterie schwach**  | 20 % oder weniger, oder das Gerät meldet **Niedrig**  |
| **Batterie kritisch** | 10 % oder weniger, oder das Gerät meldet **Kritisch** |
| **Batterie tauschen** | Das Gerät verlangt eine neue Batterie                 |
| **Ladefehler**        | Das Gerät meldet ein Problem beim Laden               |

Jeden Hinweis erhalten Sie einmal. Er kommt erst wieder, wenn sich die Batterie zwischendurch erholt hat. Ein Gerät, das nicht erreichbar ist, löst keinen Hinweis aus.

So ändern Sie die beiden Schwellen (dafür brauchen Sie die Berechtigung **Matter-Geräte verwalten**):

1. Öffnen Sie **Einstellungen → Matter → Infrastruktur**.
2. Tragen Sie unter **Batterie-Benachrichtigungen** die Werte **Schwach bei (%) oder weniger** und **Kritisch bei (%) oder weniger** ein.
3. Wählen Sie **Schwellen speichern**.

Die Texte der E-Mails ändern Sie unter [E-Mail-Vorlagen](setup/email-templates.md).

## Nach dem Batteriewechsel

Sie müssen nichts tun. Springt die Ladung um 30 Punkte oder mehr nach oben, trägt Attraccess den Tag unter **Zuletzt getauscht** ein. Bis dahin steht dort **unbekannt**.

## Alarme

Solange ein Gerät einen Alarm meldet, zeigt seine Seite oben einen roten Hinweis, zum Beispiel **Rauch: Kritisch**. Werte, die nur Aufmerksamkeit brauchen, sind gelb.

| Farbe | Beispiele                                                                                     |
| ----- | --------------------------------------------------------------------------------------------- |
| Rot   | Rauch oder Kohlenmonoxid, Wasser, Regen, Frost, ein klemmendes Schloss, ein Ventilfehler      |
| Gelb  | Ein Sensor am Ende seiner Lebensdauer, eine angelehnte oder aufgebrochene Tür, schlechte Luft |

> [!WARNING]
> Zu diesen Alarmen verschickt Attraccess von selbst keine Nachricht. Wenn Sie benachrichtigt werden möchten, starten Sie mit dem Wert einen [Flow](plugins/matter/flow-node.md), zum Beispiel mit **Gerätezustand geändert**. Eine Brandmeldeanlage ersetzt das nicht.
