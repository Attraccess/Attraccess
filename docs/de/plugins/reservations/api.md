# Reservierungs-API

<!-- llms-description: Referenz der API des Plugins Reservierungen, einschließlich Fehlercodes. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Reservierungen** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Alle Endpunkte liegen unter `/api/reservations` und akzeptieren ein Sitzungs-Cookie **oder** ein API-Token
(`Authorization: Bearer <token>`, siehe [API-Referenz](developer/api-reference.md)). Zeiten sind ISO 8601.
Ein API-Token handelt mit den Berechtigungen des Tokens: Verwalteraktionen (fremde Buchungen genehmigen, stornieren
oder vorzeitig beenden, die Verwalterliste, Ressourceneinstellungen, Buchen bei „nur Verwalter“) brauchen
`resources.update` am Token selbst. Wartungs- und Einweiserrechte aus Ihren Rollen gelten weiterhin.
Einen Kalender-Feed anlegen und seine URL neu erzeugen geht nur mit einer Browser-Sitzung (403 mit einem API-Token),
denn eine Feed-URL zeigt Ihre Buchungen mit allen Ihren Rechten, wie ein API-Token.
Ein Start mit einem API-Token läuft durch die Startprüfung des Kerns und die des Plugins, und beide wenden die
Berechtigungen des Tokens an: Ohne `resources.update` am Token (und ohne Wartungs- oder Einweiserrolle) erhalten Sie die
Sperre statt der Override-Bestätigung, und die Sperre nennt die buchende Person nur, wenn das Token sehen darf, wer die
Maschine nutzt.

| Methode und Pfad                                                      | Zweck                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /resources/:resourceId/availability?from=&to=`                   | Buchungen, Regeln und Ihre Buchungsberechtigung für einen Zeitraum (höchstens 62 Tage).                                                                                                                                                                                                                                                                                        |
| `GET /resources/:resourceId/booking/options?durationMinutes=&date=`   | Dauern, vorgeschlagene freie Zeiten und Ihre eigenen Buchungen einer Ressource. Mit `date` (`YYYY-MM-DD`) nur die Zeiten dieses Tages: die früheste und die erste ab 12:00, 15:00 und 18:00 Uhr. Der Tag gilt in der Zeitzone des Servers; ein ungültiger Wert ergibt `INVALID_RANGE` (400). Listet auch die kommenden `maintenance`-Fenster; sie blockieren nie eine Buchung. |
| `GET /resources/:resourceId/booking/month?month=&durationMinutes=`    | Wie viel an jedem Tag eines Monats (`YYYY-MM`) für eine Dauer noch frei ist.                                                                                                                                                                                                                                                                                                   |
| `GET /resources/:resourceId/booking/day?date=&durationMinutes=&near=` | Ein Tag: freie und belegte Zeiten, die möglichen Anfänge und der, der `near` (`HH:mm`) am nächsten liegt. Listet auch die `maintenance`-Fenster des Tages und einer dort beginnenden Buchung dieser Dauer.                                                                                                                                                                     |
| `GET /resources/:resourceId/pending-decision`                         | Ihre laufende Buchung, die auf „behalten/freigeben“ wartet, oder `null`.                                                                                                                                                                                                                                                                                                       |
| `POST /`                                                              | Buchen (`resourceId`, `startTime` und `endTime` oder `durationMinutes`, optional `note`).                                                                                                                                                                                                                                                                                      |
| `GET /mine?scope=upcoming\|past&status=`                              | Ihre Buchungen.                                                                                                                                                                                                                                                                                                                                                                |
| `GET /calendar?from=&to=&scope=mine\|all`                             | Buchungen jeden Status, die den Zeitraum (höchstens 62 Tage) überschneiden, die früheste zuerst, als `{ items, truncated }`. `mine` (Standard): Ihre eigenen; `all`: zusätzlich die der Ressourcen, die Sie verwalten (403, wenn Sie keine verwalten).                                                                                                                         |
| `GET /manage?resourceId=&status=&from=&to=&page=`                     | Buchungen der Ressourcen, die Sie verwalten (25 pro Seite); 403, wenn Sie keine verwalten.                                                                                                                                                                                                                                                                                     |
| `GET /manage/awaiting-decision`                                       | Ausstehende Buchungen und Buchungen mit angefragter neuer Zeit der Ressourcen, die Sie verwalten, die noch nicht begonnen haben, die früheste zuerst (höchstens 500); 403, wenn Sie keine verwalten.                                                                                                                                                                           |
| `GET /manage/access`                                                  | Ob Sie irgendeine Ressource verwalten.                                                                                                                                                                                                                                                                                                                                         |
| `GET /:id`                                                            | Eine Buchung (Buchende oder Verwaltende).                                                                                                                                                                                                                                                                                                                                      |
| `PATCH /:id`                                                          | Zeit oder Notiz ändern (Buchende oder Verwaltende; `startTime` sowie `endTime` oder `durationMinutes`, `note`).                                                                                                                                                                                                                                                                |
| `POST /:id/cancel`                                                    | Stornieren (optional `reason`, für Verwaltende, und `changeCount`).                                                                                                                                                                                                                                                                                                            |
| `POST /:id/end-early`                                                 | Eine laufende Buchung jetzt beenden (optional `changeCount`).                                                                                                                                                                                                                                                                                                                  |
| `POST /:id/keep`                                                      | Bestätigen, dass Sie die Buchung noch brauchen (nur Buchende): die Antwort auf die Erinnerung 48 Stunden vorher, und „Rest behalten“ nach dem Ende einer Sitzung. Eine Buchung, die auf diese Antwort wartet, hat `awaitsConfirmation: true`, bis Sie antworten, sie beginnt oder sich ihr Beginn ändert.                                                                      |
| `POST /:id/approve`, `POST /:id/reject`                               | Ausstehende Buchung entscheiden (Verwaltende, optional `reason` und `changeCount`).                                                                                                                                                                                                                                                                                            |
| `POST /:id/change/approve`, `POST /:id/change/reject`                 | Eine gewünschte neue Zeit entscheiden (Verwaltende, optional `reason` und `changeId`).                                                                                                                                                                                                                                                                                         |
| `POST /:id/change/withdraw`                                           | Die eigene gewünschte neue Zeit zurückziehen (nur Buchende, optional `changeId`).                                                                                                                                                                                                                                                                                              |
| `GET /resources/:resourceId/manager-access`                           | Ob Sie die Ressource verwalten.                                                                                                                                                                                                                                                                                                                                                |
| `GET` / `PUT /resources/:resourceId/settings`                         | Einstellungen der Ressource lesen oder ändern (Verwaltende). `PUT` ist eine Teiländerung.                                                                                                                                                                                                                                                                                      |
| `GET /resources/:resourceId/settings/future-bookings-count`           | Buchungen, die ein Deaktivieren stornieren würde.                                                                                                                                                                                                                                                                                                                              |
| `GET /settings/global`                                                | Plugin-weite Einstellungen, nur lesend: Die Zeitzone ist die des Servers (`TZ`). Es gibt kein `PUT`.                                                                                                                                                                                                                                                                           |
| `GET`, `POST /ical/feeds`                                             | Ihre Kalender-Feeds auflisten oder anlegen.                                                                                                                                                                                                                                                                                                                                    |
| `PATCH`, `DELETE /ical/feeds/:id`                                     | Einen Feed umbenennen oder neu auswählen, oder widerrufen.                                                                                                                                                                                                                                                                                                                     |
| `POST /ical/feeds/:id/regenerate`                                     | Eine neue geheime URL ausstellen.                                                                                                                                                                                                                                                                                                                                              |
| `GET /ical/<token>.ics`                                               | Der Kalender (ohne Sitzung; das Token ist die Zugangsberechtigung).                                                                                                                                                                                                                                                                                                            |

Beispiel: Eine Ressource für 60 Minuten mit einem API-Token buchen.

```bash
curl -X POST https://your-attraccess-instance/api/reservations \
  -H "Authorization: Bearer $ATTRACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "resourceId": 3, "startTime": "2026-12-01T14:00:00Z", "durationMinutes": 60 }'
```

Das Deaktivieren über `PUT /resources/:resourceId/settings` mit `"enabled": false` antwortet mit
`409 FUTURE_BOOKINGS_EXIST`, solange künftige Buchungen existieren, es sei denn, die Anfrage sendet zusätzlich
`"cancelFutureBookings": true` (storniert sie) oder `false` (behält sie).

### Eine Buchung ändern

`PATCH /:id` behält die Buchung und ihre ID; weggelassene Felder bleiben, wie sie sind, und eine
neue `startTime` allein behält die Dauer. Senden Sie `endTime` und `durationMinutes` zusammen, müssen sie zueinander
passen. Für die neue Zeit gelten die
Regeln einer neuen Buchung; bei einer laufenden Buchung lässt sich nur das Ende ändern. Die Antwort ist die Buchung, wie
sie danach ist. Braucht die Ressource eine Genehmigung und verschiebt oder verlängert die buchende Person eine
genehmigte Buchung, bleiben `startTime` und `endTime` unverändert, und `change` enthält die gewünschte Zeit, bis eine
verwaltende Person entscheidet. Bis dahin sind beide Zeiten belegt, und die Buchung zählt einmal. Wer die aktuelle Zeit
sendet, zieht die Anfrage zurück; senden Verwaltende sie, lehnen sie die Anfrage damit ab. Ändern Verwaltende die Buchung einer anderen Person, gilt das sofort.

Übergeben Sie beim Ändern einer Buchung `reservationId` an `booking/month` und `booking/day`, damit ihre eigene Zeit als
frei zählt.

```bash
curl -X PATCH https://your-attraccess-instance/api/reservations/42 \
  -H "Authorization: Bearer $ATTRACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "startTime": "2026-12-01T16:00:00Z", "durationMinutes": 90 }'
```

Damit Sie nur über das entscheiden, was Sie gesehen haben, senden Sie bei `approve` und `reject` den `changeCount` der
Buchung mit, bei `change/approve` und `change/reject` die ID aus `change` als `changeId`. Auch eine Änderung (`PATCH`)
nimmt `changeCount` an. Hat sich seitdem etwas geändert, lautet die Antwort `CHANGED_MEANWHILE`. Auch `cancel` und `end-early`
nehmen `changeCount` an.

## Fehlercodes

Regelverstöße antworten mit `{ "code": "...", "message": "..." }`. Ist die gewünschte Zeit einer neuen oder geänderten
Buchung nicht möglich, kann die Antwort zusätzlich `nearestFree` mit `startTime` und `endTime` der nächstgelegenen
freien Zeit enthalten. Bei einer laufenden Buchung, deren Beginn feststeht, ist das ihr spätestes noch mögliches Ende.
Gebucht wird dann nichts.

| Code                                                                   | Status | Bedeutung                                                                                                   |
| ---------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| `RESERVATIONS_DISABLED`                                                | 409    | Reservierungen sind für die Ressource nicht aktiviert.                                                      |
| `NOT_ALLOWED_TO_BOOK`                                                  | 409    | Durch die Einstellung „Wer buchen darf“ nicht erlaubt.                                                      |
| `IN_THE_PAST`                                                          | 409    | Die Buchung würde in der Vergangenheit beginnen.                                                            |
| `OFF_TIME_STEP`                                                        | 409    | Beginn oder Dauer liegt neben dem Zeitraster.                                                               |
| `DURATION_TOO_SHORT`, `DURATION_TOO_LONG`                              | 409    | Unter der Mindest- oder über der Höchstdauer.                                                               |
| `BEYOND_MAX_ADVANCE`                                                   | 409    | Weiter in der Zukunft als der maximale Vorlauf.                                                             |
| `LEAD_TIME_TOO_SHORT`                                                  | 409    | Zu spät für den Mindestvorlauf.                                                                             |
| `OUTSIDE_BOOKABLE_HOURS`                                               | 409    | Nicht vollständig innerhalb der buchbaren Zeiten.                                                           |
| `USER_BOOKING_LIMIT`                                                   | 409    | Höchstzahl aktiver Buchungen pro Person erreicht.                                                           |
| `OVERLAP`                                                              | 409    | Überschneidet eine andere ausstehende oder bestätigte Buchung (mit Puffern).                                |
| `OWN_OVERLAP`                                                          | 409    | Überschneidet eine andere Buchung derselben Person auf dieser Maschine.                                     |
| `MAINTENANCE`                                                          | 409    | Wird nicht mehr zurückgegeben: Wartung blockiert keine Buchungen. Bleibt, damit ältere Clients kompilieren. |
| `NOT_PENDING`, `NOT_ACTIVE`, `NOT_CANCELLABLE`                         | 409    | Die Buchung ist nicht in einem Zustand, der diese Aktion erlaubt.                                           |
| `NOT_CHANGEABLE`                                                       | 409    | Die Buchung ist vorbei oder storniert, oder ihre angefragte Zeit ist verstrichen.                           |
| `NO_OPEN_CHANGE`                                                       | 409    | Es wartet keine gewünschte neue Zeit auf eine Entscheidung.                                                 |
| `CHANGED_MEANWHILE`                                                    | 409    | Buchung oder gewünschte Zeit haben sich im selben Moment geändert; neu lesen und erneut versuchen.          |
| `ALREADY_STARTED`, `ALREADY_FINISHED`                                  | 409    | Die Buchung hat bereits begonnen oder ist beendet.                                                          |
| `FUTURE_BOOKINGS_EXIST`                                                | 409    | Das Deaktivieren würde künftige Buchungen stornieren; ausdrücklich bestätigen.                              |
| `FEED_LIMIT`                                                           | 409    | Höchstzahl an Kalender-Feeds erreicht.                                                                      |
| `INVALID_RANGE`, `INVALID_SETTINGS`, `RANGE_TOO_LARGE`, `INVALID_FEED` | 400    | Die Anfrage ist fehlerhaft oder ein Wert ist ungültig.                                                      |
| `FORBIDDEN`                                                            | 403    | Das dürfen Sie nicht.                                                                                       |
| `RESERVATION_NOT_FOUND`, `RESOURCE_NOT_FOUND`, `FEED_NOT_FOUND`        | 404    | Das Objekt existiert nicht (oder Sie dürfen es nicht sehen).                                                |

> [!NOTE]
> Plugin-Routen erscheinen in der **Laufzeit**-OpenAPI-Dokumentation einer laufenden Instanz unter `/api`. Sie sind
> **nicht** Teil der exportierten Swagger-Datei und des generierten API-Clients, die ohne Plugins gebaut werden.
