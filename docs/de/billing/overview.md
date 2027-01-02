# Abrechnung

<!-- llms-description: Wie das Bezahlen für Maschinen funktioniert: Guthaben und Preise, Aufladen mit SumUp, was Administratoren tun und welche Berechtigungen nötig sind. -->

Mit der Abrechnung bezahlt jede Person, was sie verbraucht, zum Beispiel Strom, Material und Verschleiß. Jede Person hat ein Guthaben in Attraccess: Man lädt es auf, und jede Sitzung zieht ihren Preis davon ab.

> [!NOTE]
> Die Abrechnung braucht das Modul **Zahlungen** (`billing`) in Ihrer Lizenz. Solange es fehlt oder [ausgeschaltet](settings/overview.md#module) ist, wird nichts berechnet, und Preise und Guthaben werden nicht angezeigt.

![Ihr Guthaben und Ihre Transaktionen](../../_media/app/de/billing-own.webp)

```mermaid
flowchart LR
  accTitle: Vom Aufladen zum Bezahlen
  topup[Guthaben aufladen] --> balance[Ihr Guthaben]
  balance --> session[Maschine nutzen]
  session --> charge[Preis wird am Ende abgezogen]
```

> [!NOTE]
> Die Abrechnung ist ein lizenziertes Modul. Ohne sie gibt es in der Seitenleiste kein **Zahlungen**. Siehe [Lizenz](settings/overview.md#lizenz).

## Für alle

- **Guthaben sehen:** Klicken Sie in der Seitenleiste auf **Zahlungen**. Darunter stehen Ihre Zahlungen; klicken Sie auf eine, um zu sehen, [woraus sie besteht](billing/transactions.md).
- **Preis einer Maschine sehen:** Schauen Sie auf die Kachel **Preise** auf der Seite der Maschine.
- **Starten:** Ihr Guthaben muss für die Gebühr pro Nutzung und eine Minute reichen. Sonst wird der Start abgelehnt, und Sie müssen erst aufladen.
- **Während eine Sitzung läuft**, kann das Guthaben unter null fallen. Laden Sie dann vor der nächsten Sitzung auf.

### Guthaben aufladen

![Die Karte zum Aufladen mit Lesegerät und Betrag](../../_media/app/de/billing-top-up.webp)

1. Klicken Sie in der Seitenleiste auf **Zahlungen**.
2. Wählen Sie das Geldkarten-Lesegerät, vor dem Sie stehen, und den Betrag.
3. Klicken Sie auf **Jetzt … aufladen**. Der Betrag erscheint auf dem Lesegerät.
4. Bezahlen Sie dort mit Ihrer Bankkarte. Es kann bis zu einer Minute dauern, bis das Geld auf Ihrem Guthaben ist.

Eine Aufladung, die niemand am Lesegerät abschließt, wird nach etwa einem Tag als **Fehlgeschlagen** markiert. Meldet SumUp die Zahlung später, wird das Geld trotzdem Ihrem Guthaben gutgeschrieben.

Sie können auch [an einem Attractap-Reader aufladen](attractap/using-the-reader.md#guthaben-aufladen). Steht dort **Aufladen nicht verfügbar**, ist kein Lesegerät eingerichtet; fragen Sie einen Administrator.

## Für Administratoren

| Sie möchten                                         | Wo                                                                |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| Festlegen, was eine Maschine kostet                 | [Preise einer Maschine](billing/configuration.md)                 |
| Bargeld auf ein Guthaben buchen oder es korrigieren | [Ein Guthaben von Hand ändern](#ein-guthaben-von-hand-ändern)     |
| Jemandem Rabatt geben                               | [Rabatte und kostenlose Nutzung](#rabatte-und-kostenlose-nutzung) |
| Eine Sitzung oder Aufladung erstatten               | [Erstatten](billing/transactions.md#eine-transaktion-erstatten)   |
| Kartenzahlung annehmen                              | [Kartenzahlung mit SumUp](#kartenzahlung-mit-sumup)               |
| Eine Liste aller Zahlungen bekommen                 | [Exportieren](billing/transactions.md#alle-zahlungen-als-liste)   |

Bis auf Preise und Liste finden Sie das unter **Zahlungen → Verwaltung**. Wählen Sie dort zuerst oben die Person.

![Die Zahlungsverwaltung mit einer gewählten Person](../../_media/app/de/billing-administration.webp)

### Ein Guthaben von Hand ändern

1. Öffnen Sie **Zahlungen → Verwaltung** und wählen Sie die Person.
2. Geben Sie unter **Manuelle Transaktionen** den **Betrag** ein. Ein Minus zieht Geld ab.
3. Klicken Sie auf **Transaktion erstellen**.

Sie können nicht mehr abziehen, als die Person hat.

### Rabatte und kostenlose Nutzung

Der **Zahlungsfaktor** sagt, wie viel Prozent des Preises eine Person bezahlt: 100 ist der volle Preis, 50 die Hälfte, 0 ist kostenlos. Ändern Sie ihn und klicken Sie auf **Aktualisieren**. Er gilt ab der nächsten Sitzung.

### Kartenzahlung mit SumUp

Sie brauchen ein SumUp-Konto und ein Karten-Lesegerät von SumUp.

1. Öffnen Sie **Zahlungen → Verwaltung** und klicken Sie auf **SumUp**.
2. Fügen Sie unter **Zugangsdaten** den **API-Schlüssel** aus der SumUp-Konsole ein und klicken Sie auf **Speichern**.
3. Wählen Sie unter **Konfiguration** die **Währung** und klicken Sie auf **Speichern**.
4. Klicken Sie auf **Karten-Lesegerät einrichten**, geben Sie den Pairing-Code vom Display des Lesegeräts ein und einen Namen, den man wiedererkennt, zum Beispiel „Theke“.

> [!WARNING]
> SumUp meldet über das Internet zurück, wenn eine Zahlung fertig ist. Unter [Einstellungen → Allgemein](settings/overview.md#anwendungseinstellungen) muss die **Öffentliche Internet-URL** deshalb eine Adresse sein, die mit `https://` beginnt und von außen erreichbar ist.

Wenn Sie eine Kartenzahlung bei SumUp zurückzahlen, ändert sich das Guthaben in Attraccess nicht. [Erstatten Sie die Aufladung auch in Attraccess](billing/transactions.md#eine-transaktion-erstatten), mit demselben Betrag. Bis dahin behält die Person das Guthaben.

## Erforderliche Berechtigung

| Berechtigung             | Was sie erlaubt                                                                   |
| ------------------------ | --------------------------------------------------------------------------------- |
| keine                    | Das eigene Guthaben und die eigenen Transaktionen sehen, aufladen                 |
| **Abrechnung verwalten** | Preise, Guthaben, Rabatte, Erstattungen und SumUp sehen und ändern                |
| **Abrechnung lesen**     | Zusammen mit **Ressourcen-Berichte exportieren**: die Zahlungen aller exportieren |

Die Rolle **Abrechnungs-Verwalter** hat beide. Siehe [Berechtigungen](user-management/permissions.md).

## Siehe auch

- [Preise einer Maschine](billing/configuration.md)
- [Transaktionen](billing/transactions.md)
- [Nutzungsverfolgung](resources/usage-tracking.md)
