# Zugangsdaten der WAGO-Controller

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Attraccess erzeugt und speichert diese Zugangsdaten für jeden Controller. Passwörter und Schlüssel sind verschlüsselt und werden nie in Logs oder das Audit-Protokoll geschrieben.

| Zugangsdaten                            | Wofür                                                      | So ersetzen Sie sie                                                                                                                                                                         |
| --------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MQTT-Login                              | Die Verbindung des Controllers zum MQTT-Server             | In der Karte **Controller** **Verbindung ändern** wählen und mit demselben Server und derselben Adresse speichern: Der Controller erhält ein neues Passwort und startet seine Software neu. |
| SSH-Schlüssel                           | Der Root-Zugriff von Attraccess für Updates und Änderungen | [Controller entfernen](plugins/wago/cc100-runtime.md#einen-controller-entfernen) und neu einrichten.                                                                                        |
| Root-Passwort                           | Lokaler Zugriff auf den Controller; SSH nimmt es nicht an  | **Erneut einrichten** setzt ein neues. **Root-Passwort anzeigen** zeigt es und vermerkt dies im [Audit-Protokoll](plugins/wago/audit-integration.md).                                       |
| Registrierung und Einrichtungsschlüssel | Die [Einrichtung](plugins/wago/cc100-commissioning.md)     | Einmalig und kurzlebig. **Einrichtung abbrechen** widerruft die Registrierung sofort.                                                                                                       |

**Zurückgebliebene MQTT-Logins.** Wenn Attraccess nach einem Wechsel des MQTT-Servers oder beim Entfernen ein altes MQTT-Login nicht löschen kann, nennt ein Hinweis das Login und den MQTT-Server. Dort funktioniert es weiter, bis Sie es löschen. Löschen Sie den Benutzer und seine Berechtigungen auf diesem Server.

Wenn Zugangsdaten bekannt geworden sein könnten, siehe die [Wiederherstellungs-Runbooks](plugins/wago/recovery-runbooks.md#_2-kompromittierte-zugangsdaten).
