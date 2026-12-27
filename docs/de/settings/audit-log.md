# Audit-Protokoll

<!-- llms-description: Wie Sie herausfinden, wer in Attraccess wann was geändert hat, Ereignisse exportieren, was protokolliert wird und wie Sie Aufzeichnung und Aufbewahrung einstellen. -->

Eine Einstellung ist plötzlich anders, oder jemand hat Rechte, die er nicht haben sollte: Das Audit-Protokoll beantwortet die Frage „Wer hat das geändert?“. Es hält Anmeldungen, Änderungen an Ressourcen, Benutzern, Einstellungen und mehr fest, mit Person und Zeit.

![Das Audit-Protokoll mit Filtern und einer Liste von Ereignissen](../../_media/app/de/settings-audit-log.webp)

## Ein Ereignis finden

1. Öffnen Sie **Einstellungen → Auditprotokoll**. Die neuesten Ereignisse stehen oben.
2. Wählen Sie einen **Bereich**, zum Beispiel **Ressourcen**, und mit **Von** und **Bis** eine Zeit.
3. Reicht das nicht? **Weitere Filter** grenzt die Liste auf eine Person, ein Ziel oder ein Ergebnis ein.
4. Klicken Sie auf **Filter anwenden**. Auf dem Smartphone öffnen Sie zuerst **Filter**.
5. Klicken Sie auf ein Ereignis, um die Details zu sehen.

![Details eines Ereignisses mit Person, Zeit und Änderungen](../../_media/app/de/settings-audit-event.webp)

**Änderungen** zeigt den Wert vorher und nachher. Mit **aktuell** markierte Namen werden jetzt nachgeschlagen und können sich seitdem geändert haben; als erfasst markierte Namen wurden mit dem Ereignis gespeichert. So sehen Sie auch nach dem Löschen eines Benutzers oder einer Ressource, um wen es ging.

Ein Eintrag ohne Person stammt vom System oder von einem Gerät. Wurde etwas nicht festgehalten, steht dort **Nicht erfasst**.

## Exportieren

**CSV exportieren** speichert alle Ereignisse, die zu den angewendeten Filtern passen, nicht nur die sichtbare Seite. Ein Filter zählt erst nach **Filter anwenden**.

## Protokollierung einstellen

Wechseln Sie zum Reiter **Protokollierung**:

| Einstellung                    | Was sie bewirkt                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| **Aktivitäten protokollieren** | Aus: Es wird nichts Neues festgehalten. Was schon da ist, bleibt.                               |
| **Aktivitätsbereiche**         | Einzelne Bereiche ein- oder ausschalten. Installierte Plugins haben hier ihren eigenen Bereich. |
| **Aufbewahrungsfrist (Tage)**  | 1 bis 3.650 Tage, am Anfang 90. Ältere Ereignisse werden endgültig gelöscht.                    |

Klicken Sie auf **Speichern**. Was passiert, während die Protokollierung aus ist, lässt sich nicht nachtragen.

> [!NOTE]
> Niemand kann einzelne Ereignisse ändern oder löschen, auch kein Administrator und kein Plugin.

## Berechtigungen

| Sie möchten                      | Berechtigung                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------- |
| Ereignisse lesen und exportieren | **Read audit log** (Audit-Protokoll lesen). Die Rolle Administrator hat sie. |
| Die Protokollierung einstellen   | **Systemeinstellungen verwalten**                                            |

Ein [API-Token](developer/api-reference.md) braucht die Berechtigung selbst, und sein Besitzer auch.

## Was protokolliert wird

Das Protokoll enthält Änderungen und Entscheidungen. Es enthält keine Messwerte von Geräten, keine Passwörter und nicht alles, was eingetippt wurde.

### Flow-Änderungen

Im Bereich **Ressourcen** sehen Sie, wer einen [Flow](flows/overview.md) erstellt, geändert oder gelöscht, ein- oder ausgeschaltet oder eine Flow-Variable gesetzt hat.

- Speichert jemand einen geänderten Flow, nennen die Details die hinzugefügten, entfernten und geänderten Knoten. Reines Verschieben von Knoten wird nicht festgehalten.
- **Vorheriger Flow (JSON)** enthält den Flow, wie er vorher war. Damit können Sie einen verlorenen Flow von Hand wiederherstellen. Bei sehr großen Flows fallen zuerst die Positionen, dann die Einstellungen und schließlich die ganze Kopie weg; die Details nennen, wie vollständig sie ist.
- Beim Löschen eines Flows wird er mit allen Knoten festgehalten. Beim Löschen einer Ressource wird die Zahl der Knoten und Verbindungen ihrer Flows festgehalten.
- Werte, die ein laufender Flow in seine Variablen schreibt, werden nicht festgehalten.

> [!WARNING]
> Passwörter und Schlüssel in Flows werden durch `[redacted]` ersetzt, wo Attraccess sie erkennt: in Headern, in Adressen und in Feldern mit Namen wie „password“ oder „token“. In freiem Text, etwa dem Inhalt einer Anfrage oder einer MQTT-Nachricht, geht das nicht. Alle, die das Audit-Protokoll lesen dürfen, sehen diesen Text. Schreiben Sie dort keine Geheimnisse hinein.

### Sitzungen

Im Bereich **Ressourcen** sagt das Ereignis **Nutzung beendet** auch, wenn eine Sitzung nicht auf dem normalen Weg endete:

| Detail                         | Bedeutung                                                                                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Trotz Gerätefehler beendet** | Ein [Gerät hat nicht reagiert](resources/usage-tracking.md#wenn-sich-eine-sitzung-nicht-beenden-lässt). Jemand hat das Beenden erzwungen, oder es war der zweite Fehlversuch, mit seinem Ergebnis |
| **Formular übersprungen**      | Jemand hat die Sitzung einer anderen Person ohne das verlangte Formular beendet                                                                                                                   |

### Kontoänderungen und Zwei-Faktor-Richtlinie

Im Bereich **Identität und Zugang**:

| Ereignis                                      | Festgehalten, wenn                                                                                                                                                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Benutzer geändert**                         | Ein Passwort oder eine E-Mail-Adresse geändert wurde. Der Eintrag nennt das Feld, nie den Wert.                                                                                                                                  |
| **Benutzer entsperrt**                        | Ein Administrator [ein Konto entsperrt hat](settings/security.md#drosselung-und-kontosperre), das nach zu vielen falschen Passwörtern gesperrt war.                                                                              |
| **Identitätsprüfung vor einer Kontoänderung** | Eine Person [nicht zeigen konnte, wer sie ist](settings/security.md#identitaetspruefung-bei-kontoaenderungen). Der Eintrag nennt den Grund.                                                                                      |
| **Zwei-Faktor-Richtlinie geändert**           | Die Zwei-Faktor-Anforderung geändert wurde, mit altem und neuem Wert.                                                                                                                                                            |
| **Benutzer von SSO getrennt**                 | Eine Administratorin oder ein Administrator [eine Person](user-management/sso-overview.md#eine-person-trennen) von Single Sign-on getrennt hat. Der Eintrag enthält die ID des Anbieters und was mit den Rollen von ihm geschah. |

### Geräte aller Herkünfte

Im Bereich **Administration** sehen Sie, was jemand auf einer [Geräteseite](devices/overview.md#die-seite-eines-geräts) getan hat, egal ob das Gerät Ihr eigenes ist oder aus einem Plugin stammt:

| Ereignis                                                  | Details                                                                                                                                                                     |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gerät umbenannt**                                       | Alter und neuer Name                                                                                                                                                        |
| **Gerät gelöscht**                                        | Name des Geräts                                                                                                                                                             |
| **Gerätebild hochgeladen**                                | Name des Geräts, dessen [eigenes Bild](devices/overview.md#bilder-der-geräte) hinzugefügt oder ersetzt wurde                                                                |
| **Gerätebild entfernt**                                   | Name des Geräts                                                                                                                                                             |
| **Aktion eines Geräts ausprobiert**                       | Die Aktion und ob sie geklappt hat. Eingetippter Text, etwa ein Türcode, wird nie festgehalten.                                                                             |
| **Geräteeinstellung „Nach einer Unterbrechung“ geändert** | Die neue und die bisherige Auswahl                                                                                                                                          |
| **Gerät nach einer Unterbrechung wiederhergestellt**      | Der Teil, die Aktion und was daraus wurde. Der Eintrag nennt das System. Festgehalten wird nur, was Attraccess gesendet hat, kein Versuch, der das Gerät nicht erreicht hat |

Bei [HTTP-](devices/http-devices.md) und [MQTT-Geräten](devices/mqtt-devices.md) wird auch das Anlegen und Ändern festgehalten, ohne Zugangsdaten. Was Flows mit Geräten tun, steht im [Protokoll des Flows](flows/flow-editor.md#ausführungsprotokolle).

### Einträge von Plugins

Manche Plugins halten auch fest, was ein Gerät von selbst gemeldet hat. Das Matter-Plugin zum Beispiel erfasst Schlossvorgänge und Türzustände in seinem [Verlauf](plugins/matter/data-model.md#verlauf). Solche Einträge nennen das System, und die Details sagen, woher die Aktion kam, zum Beispiel vom Tastenfeld. Solange die Protokollierung aus ist, hat dieser Verlauf eine Lücke.

## Für Skripte und Exporte

Jedes Ereignis hat einen festen Namen. Seinen Anfang können Sie unter **Ereignispräfix** eingeben, und er steht in der CSV-Datei.

| Namen                                                                                                                                                | Bedeutung                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `resource_flow.created`, `.details_updated`, `.updated`, `.deleted`                                                                                  | Flow einer Ressource; `.updated` ist eine Änderung der Knoten |
| `flow.created`, `.updated`, `.canvas_updated`, `.deleted`                                                                                            | Globaler Flow; `.canvas_updated` ist eine Änderung der Knoten |
| `flow_variable.set`, `.deleted`                                                                                                                      | Flow-Variable                                                 |
| `identity.user_updated`, `identity.user_unlocked`, `identity.identity_check`, `identity.two_factor_policy_updated`, `identity.user_sso_disconnected` | Konten und Zwei-Faktor-Anforderung                            |
| `custom_device.created`, `.updated`, `.deleted`, `.action_tested`                                                                                    | HTTP- und MQTT-Geräte                                         |
| `device.renamed`, `.deleted`, `.picture_uploaded`, `.picture_removed`, `.action_tested`, `.interruption_updated`, `.state_restored`                  | Geräte aller Herkünfte                                        |
| `settings.updated`                                                                                                                                   | Einstellungen, zum Beispiel `app.defaultLanguage`             |

## Weitere Informationen

- [Berechtigungen](user-management/permissions.md)
- [Sicherheit](settings/security.md)
- [Format des Anmelde-Logs für fail2ban](settings/security.md#format-des-anmelde-audit-logs)
