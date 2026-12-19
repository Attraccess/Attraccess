# Systemwarnungen und Benachrichtigungszentrale

<!-- llms-description: Wie Attraccess die Personen, die es beheben können, über dauerhafte SSO-, E-Mail- und MQTT-Fehler informiert und wie die Benachrichtigungszentrale jede Benachrichtigung aufbewahrt. -->

Wenn im Hintergrund etwas dauerhaft fehlschlägt, etwa der Abgleich der Berechtigungen mit einem Identitätsanbieter, der E-Mail-Versand oder die Verbindung zu einem MQTT-Broker, erzeugt Attraccess eine **Systemwarnung**. Sie geht an die Personen, die das Problem beheben können, verlinkt die Seite, auf der es sich beheben lässt, und schließt sich von selbst, sobald das Problem behoben ist.

## Wer informiert wird

Eine Warnung erreicht alle aktiven Benutzer (nicht deaktiviert, nicht gelöscht) mit der Berechtigung, die zur Behebung nötig ist:

| Problem                                                                                      | Berechtigung             | Link                                                  |
| -------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------- |
| Der OIDC-Berechtigungsabgleich schlägt fehl                                                  | `system.sso.manage`      | Die Seite des Anbieters unter **Einstellungen → SSO** |
| E-Mails können nicht gesendet werden (SMTP-Server nicht erreichbar oder Anmeldung abgelehnt) | `system.settings.manage` | **Einstellungen → E-Mail**                            |
| Ein MQTT-Broker bleibt unerreichbar                                                          | `resources.update`       | Die Seite des Brokers unter **Geräte → MQTT**         |

Hat niemand die Berechtigung, werden stattdessen alle aktiven Administratoren informiert. Dieselbe Regel bestimmt, wer das Warnbanner sieht.

## Wann eine Warnung entsteht

Ein einzelner Fehler löst keine Warnung aus. Eine Warnung entsteht, wenn der Fehler anhält:

- **SSO-Abgleich**: mindestens 3 fehlgeschlagene Abgleiche des Anbieters über mindestens 10 Minuten. Eine Sitzung, die der Anbieter widerrufen hat, ist kein Fehler. Ein erfolgreicher Abgleich oder das Löschen des Anbieters schließt die Warnung.
- **E-Mail**: 2 fehlgeschlagene Versuche, den SMTP-Server zu erreichen oder zu nutzen. Ein vom Server abgelehnter Empfänger zählt nicht. Ein erfolgreicher Versand oder das Speichern der SMTP-Einstellungen schließt die Warnung.
- **MQTT**: Der Broker bleibt 5 Minuten lang getrennt. Die Warnung schließt sich, wenn Attraccess sich wieder verbindet. Das Löschen des Servers oder eine absichtliche Trennung löst nichts aus. Bei mehreren API-Instanzen bleibt die Warnung offen, bis jede Instanz, die den Fehler bemerkt hat, wieder verbunden ist; eine nicht mehr laufende Instanz zählt nicht mehr.

## Wie Sie informiert werden

Wenn eine Warnung entsteht, erhält jeder Empfänger eine Benachrichtigung der Kategorie **Systemwarnungen**: eine E-Mail, eine Push-Benachrichtigung und eine Meldung in der App. Jeden dieser Kanäle können Sie unter **Mein Konto → Benachrichtigungen** abschalten. Bei einer E-Mail-Warnung entfällt die E-Mail, da sie ohnehin nicht zugestellt werden könnte.

Solange die Warnung offen ist, wird höchstens alle 24 Stunden eine Erinnerung gesendet. Sie aktualisiert den vorhandenen Eintrag in der Benachrichtigungszentrale und markiert ihn wieder als ungelesen, statt einen neuen anzulegen. Schließt sich die Warnung, werden ihre Einträge als **Behoben** markiert; es wird keine weitere E-Mail oder Push-Benachrichtigung gesendet.

Warnungen und ihre E-Mails enthalten nie Passwörter, Token, URLs aus Fehlermeldungen oder rohe Serverantworten. Das Fehlerdetail ist auf einen kurzen Code wie `HTTP 401` oder `ECONNREFUSED` beschränkt.

## Warnbanner

Solange eine Warnung offen ist, zeigt ein Banner sie auf jeder Seite den Personen, die sie beheben können: gelb für eine Warnung, rot für ein kritisches Problem. Das Banner lässt sich nicht ausblenden. **Jetzt beheben** öffnet die Seite, auf der sich das Problem beheben lässt. Bei mehreren offenen Warnungen zeigt das Banner die wichtigste, und **Alle anzeigen** öffnet die Benachrichtigungszentrale.

## Benachrichtigungszentrale

Die Glocke in der Seitenleiste (auf Smartphones in der oberen Leiste) öffnet die Benachrichtigungszentrale. Sie bewahrt jede Benachrichtigung, die Attraccess Ihnen gesendet hat, 90 Tage lang auf, unabhängig davon, welche Kanäle Sie eingeschaltet haben. Offene Systemwarnungen stehen oben und zeigen, seit wann und wie oft der Fehler aufgetreten ist. Ein Klick auf einen Eintrag markiert ihn als gelesen und öffnet seine Seite, sofern er eine hat; **Alle als gelesen markieren** leert den Zähler.

## Überwachung

Zwei Metriken verfolgen die Warnungen (siehe [Metriken-Referenz](monitoring/metrics-reference.md)):

- `attraccess_operational_alerts_total{type,event}` zählt geöffnete, gemeldete (einschließlich Erinnerungen) und behobene Warnungen.
- `attraccess_operational_alerts_open{type}` ist die Zahl der offenen Warnungen je Typ.

## Siehe auch

- [Mein Konto](end-user/account.md)
- [OIDC einrichten](user-management/sso-oidc.md)
- [E-Mail / SMTP konfigurieren](setup/smtp-email.md)
- [MQTT-Server einrichten](mqtt/server-setup.md)
