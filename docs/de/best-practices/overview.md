# Empfehlungen

<!-- llms-description: Unser Rat für ein gutes Attraccess: wie Sie klein anfangen, was jede Werkstatt tun sollte und welche Funktionen sich nur für manche lohnen. -->

Attraccess kann viel, und Sie brauchen nicht alles davon. Diese Seiten sagen, was wir empfehlen, für wen es sich lohnt und was Sie sich damit einhandeln.

## Klein anfangen

```mermaid
flowchart LR
  accTitle: Von einer Maschine zur ganzen Werkstatt
  one[Eine Maschine, wenige Personen] --> weeks[Zwei Wochen benutzen]
  weeks --> fix[Ändern, was stört]
  fix --> all[Die anderen Maschinen dazunehmen]
```

1. Wählen Sie **eine** Maschine, die viele benutzen und die keinen großen Schaden anrichtet, zum Beispiel einen 3D-Drucker.
2. [Legen Sie sie an](resources/creating-resources.md), [weisen Sie](resources/introductions.md) ein paar Personen ein, und lassen Sie sie damit arbeiten.
3. Fragen Sie, was stört, und ändern Sie es.
4. Nehmen Sie dann die anderen Maschinen dazu, in [Gruppen](resources/resource-groups.md).
5. Abrechnung, Reservierungen, Formulare und Automatisierung kommen zuletzt, und nur dort, wo sie jemandem fehlen.

Alles, was Sie einschalten, müssen Sie erklären und pflegen. Lassen Sie weg, wonach niemand fragt.

## Was jede Werkstatt tun sollte

| Tun Sie das                                                                                     | Denn                                                                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Einen [zweiten Administrator](user-management/permissions.md#die-rolle-administrator) benennen  | Ist der einzige krank oder hat sein Handy verloren, kann sonst niemand helfen               |
| [Zwei-Faktor für Admins vorschreiben](settings/security.md#zwei-faktor-anforderung)             | Ein Administrator kann jede Tür öffnen. Ein gestohlenes Passwort allein darf nicht reichen  |
| [HTTPS einrichten](installation/ssl-setup.md)                                                   | Ohne HTTPS können andere im Netzwerk Passwörter mitlesen                                    |
| Jede Nacht ein [Backup](installation/backup-restore.md) machen, an einen anderen Ort            | Eine kaputte Festplatte nimmt sonst alle Einweisungen, Karten und Rechnungen mit            |
| Festlegen, [wer sich registrieren darf](settings/security.md#wer-sich-registrieren-darf)        | Am Anfang kann das jeder mit einer E-Mail-Adresse                                           |
| Not-Aus und Schutzschaltungen [unabhängig](best-practices/machines.md#sicherheit-zuerst) lassen | Attraccess entscheidet, wer eine Maschine benutzen darf. Es macht die Maschine nicht sicher |

## Was von Ihrer Werkstatt abhängt

Ein **kritischer Bereich** ist ein Raum oder eine Maschine, bei der die falsche Person großen Schaden anrichten könnte, zum Beispiel mit Gefahrstoffen.

| Funktion                                                                  | Kleiner Makerspace oder Verein       | Hochschule oder Unternehmen            | Kritischer Bereich |
| ------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------- | ------------------ |
| [Kartenleser](attractap/overview.md)                                      | Praktisch, das Handy geht auch       | Ja                                     | Ja                 |
| [Gesicherte Reader](attractap/reader-security.md#brauche-ich-das)         | Nein                                 | Nur wo niemand sie sieht               | Ja                 |
| [Karten, die man kopieren kann](best-practices/security.md#welche-karten) | Nur wenn Sie mit Kopien leben können | Nein                                   | Nein               |
| [Netzwerkbeschränkung](best-practices/security.md#von-außen-starten)      | Selten                               | Für gefährliche Maschinen              | Ja                 |
| [Single Sign-on](user-management/sso-overview.md)                         | Nein                                 | Ja, wenn Sie einen Anmeldedienst haben | Wenn vorhanden     |
| [Nachschulung](resources/introductions.md#nachschulung)                   | Selten                               | Für gefährliche Maschinen              | Ja                 |
| [Überwachung mit Grafana](monitoring/overview.md)                         | Nein                                 | Wenn Sie ein IT-Team haben             | Ja                 |

## Weiterlesen

- [Wie viel Sicherheit brauche ich?](best-practices/security.md)
- [Maschinen gut einrichten](best-practices/machines.md)
- [Zuverlässig betreiben](best-practices/operation.md)
