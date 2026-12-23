# Matter: Berechtigungen

<!-- llms-description: Welche Berechtigung zum Ansehen, Hinzufügen, Verwalten und Schalten von Matter-Geräten nötig ist, welche Rollen sie haben und warum Ressourcen bearbeiten auch Türen öffnet. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Matter hat eigene Berechtigungen. Sie finden sie in der Gruppe **Matter & Thread**, wenn Sie [eine Rolle bearbeiten](user-management/permissions.md) oder ein API-Token anlegen.

> [!WARNING]
> **Ressourcen bearbeiten** allein genügt, um jedes Matter-Gerät zu benutzen. Wer sie hat, sieht alle Geräte und ihre Werte, kann sie schalten und **jede Tür entriegeln**, mit einem Flow oder auf der Seite des Geräts. Geben Sie sie nur Personen, denen Sie auch die Schlüssel anvertrauen würden.

## Die Berechtigungen

| Berechtigung                        | Schlüssel                       | Erlaubt                                                      |
| ----------------------------------- | ------------------------------- | ------------------------------------------------------------ |
| **Matter-Geräte anzeigen**          | `matter.devices.read`           | Verbindung, Batterien, Details und Verlauf ansehen           |
| **Matter-Geräte verwalten**         | `matter.devices.manage`         | Matter einrichten, die Verbindung ändern, Geräte umbenennen  |
| **Matter-Geräte in Betrieb nehmen** | `matter.devices.commission`     | Geräte hinzufügen, teilen und entfernen                      |
| **Direkte Matter-Befehle senden**   | `matter.devices.command-direct` | Die Testbedienung unter **Teile · Matter** benutzen          |
| **Thread-Netzwerk anzeigen**        | `thread.network.read`           | Den Tab **Thread-Netzwerk** sehen                            |
| **Thread-Netzwerk verwalten**       | `thread.network.manage`         | Für Thread vorgesehen, das Attraccess noch nicht unterstützt |

**Administrator** und **Ressourcen-Verwalter** haben von Anfang an alle. **Systemadministrator** hat keine davon. Eigenen Rollen fügen Sie sie selbst hinzu.

## Was zusammengehört

| Damit jemand …                         | geben Sie der Rolle                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Geräte in Flows verwenden kann         | **Ressourcen bearbeiten**                                                                     |
| Geräte hinzufügen und entfernen kann   | **Ressourcen bearbeiten** und **Matter-Geräte in Betrieb nehmen**                             |
| Geräte umbenennen kann                 | **Ressourcen bearbeiten** und **Matter-Geräte verwalten**                                     |
| **Einstellungen → Matter** öffnen kann | **Systemeinstellungen verwalten** und **Matter-Geräte anzeigen**                              |
| die Verbindung zum Sidecar ändern kann | **Systemeinstellungen verwalten**, **Matter-Geräte anzeigen** und **Matter-Geräte verwalten** |

**Matter-Geräte verwalten** bedeutet volle Kontrolle: Damit lässt sich Attraccess mit einem anderen Sidecar verbinden. Geben Sie sie nur Personen, die auch jedes Gerät schalten dürften. Für eine neue Adresse oder ein neues Zertifikat verlangt Attraccess das Token noch einmal.

## Bestätigung für direkte Befehle

Vor dem ersten Test auf einer Geräteseite müssen Sie die Testbedienung entsperren. Das endet, wenn Sie die Seite verlassen. **Entriegeln** und **Tür öffnen (Falle ziehen)** fragen an einem Türschloss jedes Mal nach. Ein Flow fragt nie.

In der API braucht ein Befehl, der einschaltet, entriegelt oder die Falle zieht, `confirm: true`. Sonst lautet die Antwort `confirmation_required`.

## Wer was gemacht hat

Das [Audit-Log](settings/audit-log.md) zeigt, wer Matter eingerichtet, ein Gerät hinzugefügt, umbenannt, geteilt oder entfernt oder einen direkten Befehl gesendet hat. Abgelehnte Versuche stehen nicht darin. Es enthält nie Token, Schlüssel oder Einrichtungscodes.
