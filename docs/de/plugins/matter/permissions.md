# Matter: Berechtigungen

<!-- llms-description: Matter- und Thread-Berechtigungsschlüssel mit Standardrollen, welcher Schlüssel für welche Aktion nötig ist, Bestätigungsregel für direkte Befehle, Audit und Upgrade-Hinweise. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Das Matter-Plugin deklariert eigene Berechtigungsschlüssel, statt die breite Berechtigung `system.plugins.manage` zu
verwenden. Sie finden sie im Rollen-Editor und in der Auswahl für API-Tokens in der Gruppe **Matter & Thread**. Wie
Plugin-Berechtigungen allgemein funktionieren, auch während das Plugin deinstalliert ist, beschreibt
[Berechtigungen](user-management/permissions.md#plugin-berechtigungen).

## Berechtigungsschlüssel

| Schlüssel                       | Erlaubt                                                                                | Standardrollen                      |
| ------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------- |
| `matter.devices.read`           | Verbindungsstatus, Fabric, Geräte, deren Zustand und Verlauf anzeigen                  | `administrator`, `resource-manager` |
| `matter.devices.manage`         | Verbindungseinstellungen ändern, die Fabric anlegen und Geräte umbenennen              | `administrator`, `resource-manager` |
| `matter.devices.commission`     | Geräte in Betrieb nehmen, mit einer anderen Fabric teilen und aus der Fabric entfernen | `administrator`, `resource-manager` |
| `matter.devices.command-direct` | Direkte Testbefehle an ein Gerät senden, außerhalb von Flows                           | `administrator`, `resource-manager` |
| `thread.network.read`           | Status des Thread-Netzwerks und nicht geheime Dataset-Metadaten anzeigen               | `administrator`, `resource-manager` |
| `thread.network.manage`         | Thread-Dataset setzen, Border-Router verwalten und das Dataset-Geheimnis exportieren   | `administrator`, `resource-manager` |

Die Standardrollen erhalten die Schlüssel einmal, wenn das Plugin zum ersten Mal auf einem Host lädt.
**Systemadministrator** (`system-admin`) erhält keinen davon. **Administrator** hält immer alle. Eigene Rollen
erhalten sie nur, wenn Sie sie hinzufügen.

Der Bereich **Matter** unter **Einstellungen** und die Matter-Tabs einer Geräteseite (**Teile**, **Details**, **Verlauf**)
erscheinen für Benutzer mit `matter.devices.read` oder `thread.network.read`; **Gerät hinzufügen** → **Matter-Gerät** und
die Karte **Fabric und Freigabe** brauchen `matter.devices.commission`. Die Seite Einstellungen selbst braucht
`system.settings.manage`, und Geräte aufzulisten und zu öffnen braucht `resources.update`, wie bei jedem Gerät. Ein
Benutzer mit nur `matter.devices.read` sieht die Statusansichten, aber kein Einstellungsformular und keine
Verwaltungs-Bedienelemente. Vergeben Sie `matter.devices.manage` zusammen mit `matter.devices.read`: Die Seiten zeigen die
Verwaltungs-Bedienelemente nur Benutzern, die beide Schlüssel halten.

`matter.devices.manage` bedeutet volle Kontrolle über die Fabric: Damit lässt sich Attraccess auf einen anderen Sidecar
lenken und die Fabric anlegen. Vergeben Sie den Schlüssel nur an Personen, denen Sie auch direkte Befehle anvertrauen
würden. Wer die Verbindungs-URL oder das CA-Zertifikat ändert, muss das Service-Token erneut eingeben, sodass das
gespeicherte Token nie an einen neuen Endpunkt gesendet wird.

## Welcher Schlüssel für welche Aktion

Jede Route antwortet ohne ihren Schlüssel mit `403`, bevor sie die Datenbank liest oder den Sidecar aufruft, und die
Antwort enthält keine Gerätedaten, keinen Zustand, keine Zugangsdaten, Einrichtungsdaten oder Thread-Geheimnisse.
API-Tokens funktionieren, wenn Token und Besitzer den Schlüssel halten.

### Bereits verfügbar

| Aktion                                                                                                      | Schlüssel                                                   |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `GET connection/status`, `GET fabric`                                                                       | `matter.devices.read`                                       |
| `GET nodes`, `GET nodes/:nodeId`, `…/health`, `…/history`, `…/endpoints/:endpointId/state`, `GET profiles`  | `matter.devices.read`                                       |
| `GET overview` (alle Batterien und alle aktiven Alarme der Fabric)                                          | `matter.devices.read`                                       |
| `GET commands/:commandId` (Ergebnis eines Befehls), `POST …/endpoints/:endpointId/read` („Jetzt auslesen“)  | `matter.devices.read`                                       |
| `POST …/endpoints/:endpointId/commands` (direkte Befehle)                                                   | `matter.devices.command-direct`                             |
| `GET commissioning/readiness` (nur, ob eine Fabric bereit ist: keine Kennungen)                             | `matter.devices.commission`                                 |
| Inbetriebnahme starten, lesen, abbrechen und abschließen (benennen), Gerät teilen, aus der Fabric entfernen | `matter.devices.commission`                                 |
| Fehlgeschlagene Attestierung bei der Inbetriebnahme übergehen                                               | `matter.devices.commission` **und** `matter.devices.manage` |
| `GET connection` (das Einstellungsformular mit URL und CA; das Service-Token wird nie zurückgegeben)        | `matter.devices.manage`                                     |
| `PUT connection`, `DELETE connection`, `POST connection/reconnect`                                          | `matter.devices.manage`                                     |
| `POST fabric/create`                                                                                        | `matter.devices.manage`                                     |
| `GET battery-settings`, `PUT battery-settings` (Schwellen für Batterie-Benachrichtigungen)                  | `matter.devices.manage`                                     |
| `PUT nodes/:nodeId/label` (Gerät oder Teil umbenennen)                                                      | `matter.devices.manage`                                     |

Alle Pfade liegen unter `/api/matter/`.

### Geplante Aktionen

Diese Aktionen gibt es noch nicht. Ihre Schlüssel stehen schon fest, sodass Sie Ihre Rollen vorbereiten können.

| Aktion                                             | Schlüssel                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------- |
| Status von OTA-Updates                             | `matter.devices.read`                                               |
| OTA-Update freigeben und anwenden                  | `matter.devices.manage`                                             |
| Thread-Status und Dataset-Metadaten (nicht geheim) | `thread.network.read`                                               |
| Thread-Dataset setzen, Border-Router verwalten     | `thread.network.manage`                                             |
| Thread-Dataset-Geheimnis exportieren               | `thread.network.manage`, nur in einer Websitzung (keine API-Tokens) |
| Entwicklungs-Overrides                             | `matter.devices.manage`                                             |
| Live-Updates zum Thread-Netzwerk                   | `thread.network.read`                                               |

Was Matter-Geräte in [Flows](plugins/matter/flow-node.md) tun, also einen Befehl ausführen oder einen Wert liefern,
braucht keinen Matter-Schlüssel: Es gelten die Flow-Berechtigungen. Denselben Befehl direkt zu senden, erfordert
`matter.devices.command-direct`. Auch die [Geräteseite](devices/overview.md) unter **Alle Geräte** zeigt und testet
Matter-Geräte allein mit `resources.update`. Zum Umbenennen eines Geräts braucht es außerdem `matter.devices.manage`, zum Löschen `matter.devices.commission`.

> [!WARNING]
> Flows und die Seite **Alle Geräte** schützt allein `resources.update`. Wer diese Berechtigung hat, sieht jedes
> Matter-Gerät der Fabric, kann die Werte jedes Geräts lesen, sieht über die Ereignisse eines Schlosses, wer oder was es
> bedient hat (die Quelle und die Nummer des Benutzers im Schloss), und kann jedes Türschloss ver- oder entriegeln, mit
> einem Flow oder einem Test auf der Geräteseite, ohne einen Matter-Schlüssel zu haben. Vergeben Sie `resources.update`
> nur an Personen, denen Sie auch die Türen anvertrauen würden.

### Bestätigung für direkte Befehle

Direkte Befehle, die ein Gerät **entriegeln**, **den Riegel zurückziehen** oder **einschalten**, brauchen eine
ausdrückliche Bestätigung. In der API muss der Body `confirm: true` enthalten, sonst wird der Befehl mit
`confirmation_required` abgelehnt. Einschalten sind `on`, `toggle` und eine Dimmstufe über 0; `off` und Stufe 0 brauchen
keine Bestätigung. Entriegeln und Riegelzurückziehen sind `unlock` und `unbolt` eines Türschlosses (siehe
[Matter: Türschlösser](plugins/matter/door-locks.md)).

Die Geräteseite fragt nicht vor jedem Befehl. Ihre Bedienung ist **gesperrt**, bis Sie sie in einem Dialog mit
Pflicht-Kontrollkästchen entsperren; das Entsperren ist die Bestätigung für das Einschalten und endet, wenn Sie die
Seite verlassen. **Entriegeln** und **Tür öffnen (Falle ziehen)** an einem Türschloss fragen bei jedem Druck erneut in
einem Dialog nach. Ein Flow hat keinen Bestätigungsschritt: Es entscheidet, wer den Flow bearbeiten oder auslösen darf.

## Audit

Matter-Aktionen werden im [Audit-Protokoll](settings/audit-log.md) festgehalten, mit Akteur, betroffenem Gerät oder
Fabric, Aktion, Ergebnis und einer Korrelations-ID, die zusammengehörige Einträge teilen. Einträge enthalten nie das
Service-Token, Fabric-Schlüssel, Einrichtungscodes oder Thread-Datasets. Die
[Liste der Aktionen](plugins/matter/data-model.md#audit) steht im Datenmodell.

- Zustandsänderungen, die Geräte von sich aus melden, werden nicht auditiert, ausgenommen die Sicherheits- und
  Zustandseinträge des [Verlaufs](plugins/matter/data-model.md#verlauf). Diese haben das System als Akteur.
- Ein [direkter Befehl](plugins/matter/data-model.md#direkte-befehle) wird als `matter.command_outcome` festgehalten:
  die Anforderung mit dem Benutzer, der ihn gesendet hat, sein Ergebnis als System mit dem Anforderer als Detail.
- Abgelehnte Versuche (`403`) und Befehle, die abgewiesen wurden, bevor etwas gesendet wurde, werden nicht
  protokolliert.

## Hinweise zum Upgrade

Das Plugin braucht die Host-Berechtigung `TRIGGER_FLOWS` nicht mehr: Attraccess startet die Flows der Geräte selbst.

Bevor das Matter-Plugin eigene Schlüssel hatte, brauchten alle Matter-Funktionen `system.plugins.manage`. Nach dem
Upgrade gilt:

- **Administrator** und **Ressourcen-Verwalter** haben vollen Matter- und Thread-Zugriff.
- Benutzer, die Matter nur über **Systemadministrator** oder über eine eigene Rolle mit `system.plugins.manage`
  erreichten, **verlieren den Zugriff** auf die Matter-Seiten und ihre API.

Um den Zugriff wiederherzustellen, legen Sie eine eigene Rolle an oder bearbeiten eine, fügen die nötigen
Matter-Schlüssel hinzu (zum Beispiel `matter.devices.read` und `matter.devices.manage`) und weisen sie den Benutzern
zu. Für ein API-Token, das `system.plugins.manage` für Matter nutzte, legen Sie in Ihren Kontoeinstellungen ein neues
Token mit den neuen Schlüsseln an und widerrufen das alte; die Kontoeinstellungen ändern die Schlüssel eines
bestehenden Tokens nicht.
