# Audit-Integration der WAGO-Administration

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Der WAGO-HTTP-Controller und die sperrgeschützten Konfigurationsdienste geben über
`PluginContext.audit` Audit-Lebenszyklen auf einer Positivliste aus. Der Host bindet die Plugin-Identität aus seinem geladenen Manifest.
Der Controller bezieht die Benutzeridentität aus dem durch den Guard authentifizierten `request.user`
mittels `wagoAuditPrincipal`; Request-Bodys, JWT-Werte und Zugangsdaten werden nie
als Principal-Metadaten verwendet.

## Dauerhafte Speicherung

Das Core-`AuditModule` registriert den Plugin-Audit-Host unter
`PLUGIN_AUDIT_HOST_PROVIDER` (`Symbol.for('attraccess.plugin.auditHostProvider')`).
Der Host prüft das Ereignis gegen die vom Plugin registrierte Domäne, bildet es auf das
Core-Audit-Ereignis ab und schreibt es über denselben `AUDIT_RECORDER`-Port wie die Core-Dienste
in die gemeinsame Tabelle `audit_log`. Es gibt keine WAGO-eigene Tabelle und kein Inbetriebnahme-Fortschrittsprotokoll. Die vorhandene Authentifizierungsprotokollierung
und die Audit-Speicherung der Passwortrichtlinie bleiben getrennt; dies implementiert weder jede
Domäne noch die vollständige Administrationsoberfläche aus ATT-906 / ATT-917 / ATT-235.

Der exportierte Vertrag `PluginAuditHostProvider.record` lautet:

```ts
record(event: PluginAuditEvent & { pluginId: string }): Promise<PluginAuditReceipt>;
// PluginAuditReceipt = { status: 'recorded' } | { status: 'unavailable' }
```

`recorded` bedeutet ein abgeschlossenes Autocommit-Einfügen über einen separaten Verbindungspool zur
PostgreSQL-Datenbank des Hosts mit aktivem `synchronous_commit`. Zeilen enthalten Server-Zeitstempel, Akteurs- und
API-Token-IDs, Plugin-Identität, Vorgangs-UUID, Ergebnis, Ziel und sichere Details.
Historische Bezeichner haben keine kaskadierenden Fremdschlüssel: Das Löschen eines Controllers,
Principals, Tokens oder Plugins löscht dessen Historie nicht. Ein Datenbank-Trigger weist
Zeilenänderungen zurück; die Aufbewahrung ist der vorgesehene Löschpfad. Die Host-Bridge
überschreibt jede vom Aufrufer gelieferte Plugin-ID.

Plugin-Aufrufe tragen keine Host-Transaktion, daher wird die Zeile nicht gemeinsam mit der eigenen Änderung des Plugins
committet oder zurückgerollt. Jeder Aufruf wird auf der
separaten Audit-Verbindung geschrieben: Bis zu 1.000 können in der Warteschlange stehen, und ein Schreibvorgang, der
auf eine Datenbanksperre wartet, wird einige Male wiederholt, statt sofort aufzugeben.
Ein nicht gespeicherter Schreibvorgang liefert `unavailable`, protokolliert eine
`Audit record dropped`-Zeile im API-Log und erhöht
`attraccess_audit_records_dropped_total` (siehe den
[Audit-Alarm](monitoring/prometheus-grafana.md#audit-alarm)). Gründe sind ein
Speicherfehler, eine volle Warteschlange, nicht verfügbarer Audit-Speicher (Start fehlgeschlagen), Herunterfahren, nicht lesbare Audit-Einstellungen oder ein ungültiges
Ereignis. Schreibvorgänge, die beim Beginn des Herunterfahrens bereits in der Warteschlange stehen, werden noch bis zu 4 Sekunden lang gespeichert. Die Bridge
liefert außerdem `unavailable`, wenn kein Provider registriert ist oder der Provider
eine Ausnahme wirft; sie serialisiert Fehler nie als Ersatzeinträge. Deaktiviertes Audit oder eine
deaktivierte Plugin-Domäne liefert ebenfalls `unavailable`, zählt aber nicht als verworfen.
WAGO gibt bei jeder `unavailable`-Quittung nur die feste Warnung `WAGO audit storage unavailable` aus.
Abgewiesene Schreibvorgänge werden nicht wiederholt, und die Quittung kann das Domänenergebnis nicht ändern:
Domänenoperationen werden fortgesetzt.
Aktualisieren Sie das Host-SDK, bevor Sie ein
Plugin ausrollen, das diese Bridge erwartet. Ältere Kontexte ohne `audit` bleiben unterstützt.

### Migrations- und Abfragevertrag

Die Core-Migration `DurableAudit1783700000000` erstellt `audit_log`, seine Abfrageindizes,
den Trigger für unveränderliche Zeilen und `system.audit.read`. Die Berechtigung wird beim Upgrade nur
der integrierten Administratorrolle gewährt. Bestehende Rollen, Controller-Daten und
spezialisierte Audit-Tabellen bleiben unangetastet. Der normale Migrations-Runner des Hosts wendet sie
vor dem Modulstart an; es wird keine Schema-Synchronisierung zur Laufzeit verwendet. Ihre `down`-Migration
entfernt die Audit-Tabelle samt Historie und ihre Berechtigung; exportieren Sie daher
die Datenbank oder bewahren Sie sie auf, bevor Sie ein beabsichtigtes Downgrade durchführen, das diese Historie benötigt.

`GET /api/admin/audit-log` erfordert `system.audit.read`. Sitzungsberechtigungen und
Berechtigungsobergrenzen von API-Tokens nutzen die vorhandenen Authentifizierungs-/RBAC-Guards; allein
`system.settings.manage` gewährt keinen Zugriff auf die Audit-Historie.

Die Antwort lautet `{ items: AuditLog[], nextCursor: number | null }`. Die Zeilen sind
nach absteigender Zeilen-ID sortiert. Senden Sie `beforeId=nextCursor` für die nächste Seite. `limit` ist standardmäßig 50
und auf 1..100 begrenzt; ungültige oder unbekannte Abfragefelder werden abgelehnt.
Unterstützte Filter sind `domain=wago`, exaktes `action`, `eventPrefix` (zum Beispiel
`wago.commissioning.`), `outcome`, `operationId`, `actorId`, `subjectType`,
`subjectId` sowie inklusive ISO-Zeitstempelgrenzen `from`/`to`. Zieltypen sind
`wago.controller` und `wago.commissioning`. `GET /api/admin/audit-log/meta`
zählt die dem Host derzeit bekannten Domänen, Aktionen und Zieltypen auf —
Core-Werte plus die Beiträge geladener Plugins —, sodass Clients das WAGO-Vokabular nie
fest codieren. Daten werden als ISO-Zeitstempel zurückgegeben.
Zeilen behalten Bezeichner und ausdrücklich sichere Metadaten, nicht aber Akteursnamen, Befehls-
werte, Zugangsdaten, beliebige Fehlerzeichenfolgen oder rohe Konfigurations-Schnappschüsse.

`GET /api/settings/audit` und `PATCH /api/settings/audit` erfordern die vorhandene
Berechtigung `system.settings.manage`. Die Einstellungen verwenden `SettingsStoreService` mit
dem übergeordneten Schlüssel `audit` und den folgenden JSON-codierten Schlüsseln:

| Schlüssel                 | Standard     | Grenzen                                                                                                                                                                                             |
| ------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`                 | `true`       | Boolescher Hauptschalter.                                                                                                                                                                           |
| `domains`                 | Core-Domänen | Positivliste nur der Core-Domänen (im Besitz des Hosts).                                                                                                                                            |
| `plugin_domains_disabled` | `[]`         | Sperrliste von durch Plugins beigetragenen Domänen. Die Domäne `wago` wird aufgezeichnet, solange das Plugin geladen und nicht in dieser Liste enthalten ist; Administratoren schalten sie hier ab. |
| `retention_days`          | `90`         | Ganzzahl 1..3650.                                                                                                                                                                                   |

PATCH akzeptiert diese Felder, zum Beispiel `{ "retention_days": 30 }`. Ungültige
persistierte Einstellungen schlagen geschlossen fehl (fail closed), statt stillschweigend die Erfassung zu aktivieren oder
mit einer erfundenen Aufbewahrungsdauer zu löschen. Schreibvorgänge lesen die Einstellungen vor der Übergabe an den Speicher;
der vorhandene Einstellungs-Cache wird durch lokale PATCH-Aufrufe aktualisiert und kann in einem anderen Prozess bis zu einer
Minute bis zur Aktualisierung brauchen. Es wird kein zweiter, nur über Umgebungsvariablen gespeister Einstellungsspeicher
eingeführt.

Die Senke lässt höchstens acht ausstehende Schreibvorgänge zu und hält keine Wiederholungswarteschlange vor.
Details sind auf 4 KiB begrenzt und werden gegen Positivlisten je Aktion validiert, die das
Plugin selbst deklariert. Das WAGO-Backend-Modul exportiert seine Richtlinie als
`WAGO_AUDIT_DOMAIN` (`apps/plugins/wago/backend/audit/policy.ts`) über
`PluginBackendModule.auditDomains`; der Host registriert die Deklaration beim Laden des Plugins
und setzt sie bei jedem aufgezeichneten Ereignis durch. Die Core-Anwendung enthält keinen
WAGO-spezifischen Audit-Code: Ein Ereignis wird nur zugelassen, wenn sein Aktionspräfix
auf eine vom aufzeichnenden Plugin registrierte Domäne zeigt, Aktion und Zieltyp
deklariert sind und jedes Detailfeld seine deklarierte Feldrichtlinie erfüllt.
Aufrufer-Objekte werden einmal aus Dateneigenschaften als Schnappschuss übernommen; Accessoren, benutzerdefinierte
Prototypen, unbekannte Felder, fremde Plugin-Identitäten und nicht unterstützte Ereignisse werden
vor der Persistenz abgelehnt. Eine Erweiterung der Audit-Abdeckung erfordert eine ausdrückliche,
geprüfte Deklaration im Plugin, keine Erlaubnis, beliebiges JSON zu übermitteln. Insbesondere
werden Telemetrie-Ereignisse nicht akzeptiert.

Die Aufbewahrung läuft beim Start und stündlich, löscht abgelaufene Zeilen in Stapeln zu 1.000
und gibt zwischen den Stapeln die Kontrolle ab, bis der Rückstand abgebaut ist. Nur Löschzahlen
werden protokolliert. Abgelaufene Zeilen sind sofort von Abfragen ausgeschlossen, auch wenn
ein Bereinigungsversuch fehlschlägt. Das Deaktivieren der Erfassung deaktiviert weder die Aufbewahrung noch löscht es
die aktuell aufbewahrte Historie.

## Aufgezeichnete Aktionen

| Aktion                                                      | Wird aufgezeichnet, wenn                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `wago.commissioning.setup`, `wago.commissioning.setup_stop` | eine Einrichtung startet, gelingt oder fehlschlägt und wenn sie abgebrochen wird. Subjekttyp `wago.commissioning`, keine Details.                                                                                                                                                                                              |
| `wago.claim`                                                | die Einrichtung den Controller registriert, für die Person, die die Einrichtung gestartet hat. Es bedeutet, dass das dauerhafte MQTT-Login an den Controller gesendet wurde, nicht, dass der Controller es bestätigt hat.                                                                                                      |
| `wago.runtime_update`                                       | ein automatisches Software-Update eines Controllers läuft, für die Person, die seine Einrichtung gestartet hat.                                                                                                                                                                                                                |
| `wago.network_change`                                       | an einem Controller **Verbindung ändern** ausgeführt wird.                                                                                                                                                                                                                                                                     |
| `wago.commissioning.root_recovery`                          | **Root-Passwort anzeigen** verwendet wird.                                                                                                                                                                                                                                                                                     |
| `wago.publication`, `wago.forced_publication`               | **Auf Controller anwenden** ausgeführt wird. `forced_publication`, wenn der Benutzer bestätigt hat, dass Flows nicht mehr funktionieren. Detail `revision`. Es belegt nicht, dass der Controller die Konfiguration angewendet hat. Eine Antwort, die nur Validierungsfehler oder betroffene Flows meldet, zeichnet nichts auf. |
| `wago.profile_creation`, `wago.profile_change`              | ein eigenes Modbus-Profil in einem gespeicherten Entwurf angelegt oder geändert wird.                                                                                                                                                                                                                                          |
| `wago.manual_command`                                       | eine Testaktion auf der Frontplatte ausgeführt wird. Details: Kanal, Operation, Befehls-ID und Ergebnis. Flow-Befehle sind keine manuellen Befehle.                                                                                                                                                                            |
| `wago.unclaim`, `wago.forced_unclaim`                       | ein Controller entfernt oder sein Löschen erzwungen wird (`?force=true`).                                                                                                                                                                                                                                                      |

Operationen zeichnen unter einer Operations-ID `attempted` und danach `succeeded` oder `failed` auf. Fehler, Nachrichten und Werte gelangen nie in die Details. Das Wiederherstellen einer früheren Konfigurationsversion lädt sie nur in den Editor und zeichnet nichts auf; das Anwenden schon.

Ältere Einträge können außerdem die Aktionen `wago.credential_rotation`, `wago.network_credential_retirement`, `wago.manual_revocation_confirmed`, `wago.manual_credential_fallback`, `wago.rollback`, `wago.rejection_acknowledgement`, `wago.preset_application`, `wago.preset_reapplication` sowie `wago.commissioning.install`, `recover`, `security_*` und `platform_*` haben. Sie werden nicht mehr aufgezeichnet und bleiben deklariert, damit ältere Einträge lesbar bleiben.
