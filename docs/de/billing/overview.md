# Abrechnung

<!-- llms-description: Stellt die Abrechnung vor: Credits werden bei Ressourcennutzung abgezogen; Credit-System, Zahlungsintegration und nötige Berechtigung. -->

Attraccess verfuegt ueber ein Abrechnungssystem, mit dem Sie die Nutzung von Ressourcen berechnen koennen. Credits werden automatisch vom Konto der Benutzer abgezogen, wenn diese Ressourcen verwenden.

## Wie die Abrechnung funktioniert

Das Abrechnungssystem basiert auf **Credits**. Jeder Benutzer hat ein Credit-Guthaben. Wenn ein Benutzer eine Nutzungssitzung an einer Ressource mit aktivierter Abrechnung beendet, werden Credits automatisch von seinem Guthaben abgezogen.

Es gibt zwei Abrechnungsmodelle:

| Abrechnungsmodell | Funktionsweise                                                                    |
| ----------------- | --------------------------------------------------------------------------------- |
| **Pro Nutzung**   | Ein Pauschalbetrag wird pro Nutzungssitzung berechnet, unabhaengig von der Dauer. |
| **Pro Minute**    | Credits werden basierend auf der Nutzungsdauer der Ressource berechnet.           |

Sie koennen beide Modelle fuer dieselbe Ressource konfigurieren. In diesem Fall wird dem Benutzer die Pauschalgebuehr **plus** die zeitbasierte Gebuehr berechnet.

## Credit-System

- Jeder Benutzer hat ein **Credit-Guthaben**, das in seinem Konto angezeigt wird
- Credits werden automatisch abgezogen, wenn eine Nutzungssitzung endet
- Wenn ein Benutzer nicht genuegend Credits hat, kann die Sitzung dennoch aufgezeichnet werden (je nach Konfiguration)
- Administratoren koennen Credit-Guthaben manuell anpassen

<!-- TODO: Screenshot des Benutzer-Credit-Guthabens -->

## Zahlungsintegration

Attraccess unterstuetzt **SumUp** als Zahlungsanbieter. Wenn SumUp konfiguriert ist, koennen Benutzer Credits ueber die Anwendung kaufen.

Ist ein SumUp-Zahlungsterminal eingerichtet, koennen Benutzer auch [am Attractap-Leser aufladen](attractap/using-the-reader.md#guthaben-aufladen). Attraccess waehlt das Terminal automatisch; es gilt fuer alle Leser.

> [!NOTE]
> SumUp sendet seine Zahlungs-Callbacks an die **Oeffentliche Internet-URL** unter [Einstellungen → Anwendungseinstellungen](settings/overview.md#anwendungseinstellungen); SumUp erhält nur dann eine Callback-Adresse, wenn diese URL mit `https://` beginnt.

## Erforderliche Berechtigung

Um die Abrechnung zu konfigurieren und alle Transaktionen einzusehen, benoetigt ein Benutzer die Berechtigung **Abrechnung verwalten**. Siehe [Berechtigungen](user-management/permissions.md) fuer Details.

> [!TIP]
> Regulaere Benutzer koennen ihr eigenes Credit-Guthaben und ihre Transaktionshistorie jederzeit einsehen, auch ohne die Berechtigung "Abrechnung verwalten".

## Siehe auch

- [Abrechnungskonfiguration](billing/configuration.md) -- Abrechnung fuer Ressourcen einrichten
- [Transaktionen](billing/transactions.md) -- Abrechnungshistorie einsehen
- [Nutzungsverfolgung](resources/usage-tracking.md) -- Wie Sitzungen erfasst werden
- [Berechtigungen](user-management/permissions.md) -- Systemberechtigungen
