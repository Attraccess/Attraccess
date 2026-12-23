# Häufige Probleme

<!-- llms-description: Häufige Probleme und Lösungen, etwa SSO-Anmeldefehler, nicht versendete E-Mails, Ressourcenzugriff, RFID-Karten und Datenbankprobleme. -->

Diese Seite listet häufig auftretende Probleme und deren Lösungen auf.

## SSO-Anmeldung schlägt fehl

**Symptom:** Nach Klick auf die SSO-Schaltfläche werden Sie zum Anbieter weitergeleitet, aber nach der Anmeldung sind Sie nicht bei Attraccess eingeloggt, oder es erscheint eine Fehlermeldung.

**Mögliche Ursachen und Lösungen:**

| Ursache                                                         | Lösung                                                                                                                                                                                                                            |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTPS nicht konfiguriert                                        | SSO erfordert HTTPS. Richten Sie SSL/TLS für Ihre Attraccess-Instanz ein. Siehe [SSL einrichten](installation/ssl-setup.md).                                                                                                      |
| Falsche Callback-URL                                            | Die im SSO-Anbieter konfigurierte Callback-URL muss exakt mit Ihrer Attraccess-URL übereinstimmen. Prüfen Sie die Anbieter-Einstellungen.                                                                                         |
| Uhr nicht synchron                                              | OIDC- und SAML-Tokens sind zeitempfindlich. Stellen Sie sicher, dass die Serveruhr synchronisiert ist (NTP verwenden).                                                                                                            |
| Cookie-SameSite-Einstellung                                     | Bei der Einstellung "strict" können SSO-Weiterleitungen fehlschlagen. Ändern Sie die Cookie-SameSite-Einstellung in den Systemeinstellungen auf "lax".                                                                            |
| Nach SSO-Anmeldung keine Weiterleitung zur ursprünglichen Seite | Ihr Identity Provider gibt möglicherweise den OIDC-`state`-Parameter nicht unverändert zurück. Prüfen Sie die OIDC-/OAuth-Einstellungen Ihres IdP und stellen Sie sicher, dass der State-Parameter beim Callback erhalten bleibt. |

## E-Mails werden nicht gesendet

**Symptom:** Benutzer erhalten keine Passwort-Zurücksetzen-E-Mails, Bestätigungs-E-Mails oder andere Benachrichtigungen.

**Mögliche Ursachen und Lösungen:**

| Ursache                   | Lösung                                                                                                                                                                                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SMTP nicht konfiguriert   | Konfigurieren Sie Ihre SMTP-Einstellungen im Admin-Panel. Siehe [E-Mail / SMTP](setup/smtp-email.md).                                                                                                                                                                                                |
| Falsche SMTP-Zugangsdaten | Überprüfen Sie, ob SMTP-Host, Port, Benutzername und Passwort korrekt sind.                                                                                                                                                                                                                          |
| Firewall blockiert        | Stellen Sie sicher, dass Ihr Server den SMTP-Server auf dem konfigurierten Port erreichen kann (typischerweise 587 oder 465).                                                                                                                                                                        |
| E-Mails im Spam           | Prüfen Sie den Spam-/Junk-Ordner des Empfängers.                                                                                                                                                                                                                                                     |
| Zu oft angefordert        | Nach 5 E-Mails pro Stunde (10 in 24 Stunden) an eine Adresse werden eine Weile keine weiteren E-Mails zum Zurücksetzen oder Bestätigen gesendet. Der neueste Link bleibt gültig. Siehe [Grenzen für Anfragen, die E-Mails auslösen](settings/security.md#grenzen-für-anfragen-die-e-mails-auslösen). |
| Anmeldung über SSO        | SSO-Benutzer erhalten keine E-Mail zum Zurücksetzen des Passworts. Sie ändern ihr Passwort beim Identity Provider.                                                                                                                                                                                   |

> [!TIP]
> Zum Testen können Sie [Mailpit](https://mailpit.axllent.org/) als lokales E-Mail-Test-Tool verwenden, um zu überprüfen, ob Attraccess E-Mails korrekt versendet.

## Zugriff auf Ressource nicht möglich

**Symptom:** Sie sehen eine Ressource, können aber keine Nutzungssitzung starten.

**Mögliche Ursachen und Lösungen:**

| Ursache                 | Lösung                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keine Einweisung        | Sie benötigen eine Sicherheitseinweisung, bevor Sie die Ressource nutzen können. Fragen Sie einen autorisierten Einweiser für die Ressource.                                                                                                                                                                                                                      |
| Ressource in Wartung    | Die Ressource ist möglicherweise vorübergehend für Wartungsarbeiten nicht verfügbar. Prüfen Sie den Ressourcenstatus auf der Detailseite.                                                                                                                                                                                                                         |
| Ressource in Benutzung  | Eine andere Person nutzt möglicherweise die Ressource. Warten Sie, bis deren Sitzung beendet ist.                                                                                                                                                                                                                                                                 |
| „Maschine ist voll“     | Die Maschine erlaubt mehrere parallele Sitzungen und alle Plätze sind belegt. Warten Sie, bis jemand fertig ist, oder bitten Sie einen Ressourcenverwalter, **Maximale parallele Sitzungen** zu erhöhen. Bei Maschinen mit mehr als einer parallelen Sitzung wird keine Übernahme angeboten.                                                                      |
| „Sitzung bereits aktiv“ | Sie haben bereits eine aktive Sitzung an dieser Maschine; pro Maschine ist nur eine aktive Sitzung möglich. Beenden Sie zuerst Ihre bestehende Sitzung (auf der Detailseite oder am Leser).                                                                                                                                                                       |
| „Keine eigene Sitzung“  | Sie haben an einer gemeinsam genutzten Maschine auf Beenden getippt, ohne dort eine eigene Sitzung zu haben; es wurde nichts beendet. Um die Sitzung einer anderen Person zu beenden (als Ressourcenverwalter, Einweiser, Wartender oder Aufsicht dieser Sitzung), wählen Sie sie auf der Detailseite oder am Touchleser aus der Liste der aktiven Sitzungen aus. |

## Passwort vergessen

**Symptom:** Sie können sich nicht anmelden, weil Sie Ihr Passwort vergessen haben.

**Lösung:**

1. Klicken Sie auf der Anmeldeseite auf **Passwort vergessen**
2. Geben Sie Ihre E-Mail-Adresse ein
3. Prüfen Sie Ihre E-Mails auf einen Link zum Zurücksetzen
4. Legen Sie ein neues Passwort fest

Die Seite zeigt für jede Adresse dieselbe Meldung. Haben Sie mehrmals angefragt, werden eine Weile keine weiteren E-Mails gesendet; verwenden Sie den neuesten Link, den Sie erhalten haben. Wenn Sie sich über SSO anmelden, erhalten Sie keine E-Mail zum Zurücksetzen.

Wenn Sie die E-Mail zum Zurücksetzen nicht erhalten, wenden Sie sich an Ihren Administrator. Er kann ein neues Passwort für Sie setzen, wenn er mindestens dieselben Berechtigungen hat wie Sie. Sind Sie der einzige Administrator, muss der E-Mail-Versand funktionieren; siehe [E-Mails werden nicht gesendet](#e-mails-werden-nicht-gesendet).

## RFID-Karte wird nicht erkannt

**Symptom:** Das Halten Ihrer RFID-Karte an den Attractap-Leser funktioniert nicht.

**Mögliche Ursachen und Lösungen:**

| Ursache                 | Lösung                                                                                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Karte nicht registriert | Stellen Sie sicher, dass Ihre RFID-Karte in Attraccess registriert ist. Prüfen Sie unter **Mein Konto > RFID-Karten** oder fragen Sie Ihren Administrator. |
| Leser offline           | Der Attractap-Leser ist möglicherweise getrennt oder offline. Prüfen Sie, ob die Status-LED eine Verbindung anzeigt.                                       |
| Falscher Kartentyp      | Nur kompatible RFID-Karten funktionieren mit dem Attractap-Leser. Wenden Sie sich an Ihren Administrator für eine kompatible Karte.                        |
| Karte beschädigt        | Der RFID-Chip in der Karte könnte beschädigt sein. Versuchen Sie eine andere Karte oder bitten Sie um Ersatz.                                              |

## Datenbankprobleme

**Symptom:** Attraccess startet nicht oder zeigt Datenbankfehler an.

**Mögliche Ursachen und Lösungen:**

| Ursache                | Lösung                                                                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Speicherberechtigungen | Stellen Sie sicher, dass das Verzeichnis `storage/` (oder das Docker-Volume) die korrekten Lese-/Schreibberechtigungen hat. |
| Festplatte voll        | Prüfen Sie, ob der Server genügend freien Speicherplatz für das PostgreSQL-Datenvolume und das Storage-Volume hat.          |
| Beschädigte Datenbank  | Stellen Sie ein Backup wieder her. Siehe [Backup & Wiederherstellung](installation/backup-restore.md).                      |

## Siehe auch

- [Glossar](faq/glossary.md) – In Attraccess verwendete Begriffe
- [E-Mail / SMTP](setup/smtp-email.md) – E-Mail-Konfiguration
- [SSL einrichten](installation/ssl-setup.md) – HTTPS-Konfiguration
- [SSO-Überblick](user-management/sso-overview.md) – Single-Sign-On-Einrichtung
