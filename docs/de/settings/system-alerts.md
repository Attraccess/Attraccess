# Systemwarnungen und Benachrichtigungszentrale

<!-- llms-description: Wie Attraccess die Personen, die es beheben können, über dauerhafte SSO-, E-Mail- und MQTT-Fehler informiert und wie die Benachrichtigungszentrale jede Benachrichtigung aufbewahrt. -->

Wenn im Hintergrund etwas dauerhaft fehlschlägt, zum Beispiel der E-Mail-Versand, sagt Attraccess es den Personen, die es beheben können. Eine **Systemwarnung** führt zu der Seite, auf der sich das Problem beheben lässt, und schließt sich von selbst, sobald es weg ist.

![Ein rotes Banner oben auf der Seite: E-Mails können nicht versendet werden, mit der Schaltfläche Jetzt beheben](../../_media/app/de/settings-system-alert-banner.webp)

```mermaid
flowchart LR
  accTitle: Leben einer Systemwarnung
  fail[Etwas schlägt dauerhaft fehl] --> open[Warnung: Banner, E-Mail, Push]
  open --> fix[Sie klicken auf Jetzt beheben]
  fix --> resolved[Es geht wieder: Behoben]
```

## Was Sie tun

1. Klicken Sie im Banner auf **Jetzt beheben**. Sie landen auf der richtigen Einstellungsseite.
2. Korrigieren Sie die Einstellung, oder reparieren Sie den Server, den die Warnung nennt.
3. Das Banner verschwindet von selbst, sobald es wieder funktioniert.

Gelb ist eine Warnung, Rot ist kritisch. Bei mehreren Warnungen zeigt es die wichtigste; **Alle anzeigen** öffnet die Benachrichtigungszentrale.

### Das Banner ausblenden

Sie können das Problem gerade nicht beheben? Klicken Sie rechts im Banner auf das **X**. An seine Stelle tritt ein kleines Warnsymbol neben der Glocke. Es ist rot, sobald eine offene Warnung kritisch ist; bei mehreren Warnungen zeigt es, wie viele offen sind. Ein Klick auf das Symbol holt das Banner zurück.

Das Banner kommt auch von selbst zurück, wenn Sie die Seite neu laden, sich neu anmelden oder ein neues Problem auftritt. Für andere Personen ändert das Ausblenden nichts, und Sie erhalten weiterhin E-Mails und Push-Benachrichtigungen.

## Wer wann informiert wird

Ein einzelner Fehler löst keine Warnung aus. Das Problem muss anhalten:

| Problem                                                              | Eine Warnung entsteht nach                              | Geht an alle mit                  | Sie schließt sich, wenn                                               |
| -------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------- |
| E-Mails können nicht versendet werden                                | 2 fehlgeschlagenen Versuchen                            | **Systemeinstellungen verwalten** | eine E-Mail gesendet wird oder Sie die E-Mail-Einstellungen speichern |
| Ein MQTT-Broker ist nicht erreichbar                                 | 5 Minuten ohne Verbindung                               | **Ressourcen bearbeiten**         | Attraccess wieder verbunden ist                                       |
| Rollen von einem SSO-Anbieter lassen sich nicht aktualisieren (OIDC) | 3 fehlgeschlagenen Versuchen über mindestens 10 Minuten | **SSO verwalten**                 | eine Aktualisierung klappt oder Sie den Anbieter löschen              |

Hat niemand die Berechtigung, werden alle Administratoren informiert. Wenn Sie einen MQTT-Server absichtlich löschen oder trennen, entsteht keine Warnung. Dasselbe gilt für einen einzelnen Empfänger, den der Mailserver ablehnt.

## Wie Sie informiert werden

Sie erhalten eine E-Mail, eine Push-Benachrichtigung und eine Meldung in der App. Jede davon schalten Sie unter **Mein Konto → Benachrichtigungen** in der Kategorie **Systemwarnungen** ein oder aus. Ist der E-Mail-Versand selbst gestört, kommt natürlich keine E-Mail.

Solange das Problem anhält, werden Sie höchstens alle 24 Stunden erinnert.

## Benachrichtigungszentrale

Die Glocke in der Seitenleiste (auf dem Smartphone: oben) öffnet die Benachrichtigungszentrale. Sie bewahrt alles, was Attraccess Ihnen mitgeteilt hat, 90 Tage lang auf, auch wenn Sie E-Mail und Push ausgeschaltet haben.

![Die Benachrichtigungszentrale mit einer offenen Systemwarnung ganz oben](../../_media/app/de/settings-system-alert-centre.webp)

- Offene Systemwarnungen stehen oben und zeigen, seit wann und wie oft das Problem auftritt.
- Klicken Sie auf einen Eintrag, um ihn als gelesen zu markieren und seine Seite zu öffnen. **Alle als gelesen markieren** leert die Zahl an der Glocke.

## Für die Überwachung

Auch Prometheus kann die Warnungen beobachten: `attraccess_operational_alerts_open` ist die Zahl der offenen Warnungen, `attraccess_operational_alerts_total` zählt entstandene, gemeldete und behobene. Siehe [Metriken-Referenz](monitoring/metrics-reference.md).

## Siehe auch

- [Mein Konto](end-user/account.md)
- [E-Mail / SMTP](setup/smtp-email.md)
- [MQTT-Server einrichten](mqtt/server-setup.md)
- [OIDC einrichten](user-management/sso-oidc.md)
