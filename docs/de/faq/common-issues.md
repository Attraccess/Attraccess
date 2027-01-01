# Häufige Probleme

<!-- llms-description: Schnelle Hilfe, wenn eine Maschine fehlt oder nicht startet, Karte oder Passwort nicht gehen, E-Mails ausbleiben, SSO scheitert oder der Server nicht startet. -->

Suchen Sie Ihr Problem in den Überschriften. Der erste Teil ist für alle, der zweite für Administratoren.

## Ich sehe keine Maschinen

Zuerst zeigt die Liste nur Maschinen, für die Sie schon eingewiesen sind. Steht dort **Sie sind noch in keine Maschine eingewiesen**, wählen Sie **Alle Maschinen anzeigen**. Sonst wählen Sie unter **Ressourcen** die Filter-Schaltfläche neben dem Suchfeld und schalten Sie **ich bin bereits Eingewiesen / Berechtigt** aus.

Steht dort weiterhin **Noch nichts zu sehen**, zeigt Ihre Werkstatt Maschinen erst nach einer Einweisung. Fragen Sie das Werkstattpersonal.

## Ich kann eine Maschine nicht starten

Die Seite der Maschine sagt, warum:

| Dort steht …                                     | Was Sie tun können                                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Sie brauchen zuerst eine Einweisung**          | Wählen Sie **… fragen** und vereinbaren Sie eine Einweisung. Siehe [Ressourcen nutzen](end-user/using-resources.md#einweisen-lassen) |
| **Zugriff gesperrt - Nachschulung erforderlich** | Lassen Sie sich die Maschine von einem Einweiser noch einmal zeigen                                                                  |
| **In Wartung**                                   | Warten Sie, bis die Maschine wieder freigegeben ist                                                                                  |
| **In Benutzung**                                 | Warten Sie oder schreiben Sie der Person über **Aktuellen Nutzer kontaktieren**                                                      |
| **Maschine ist voll**                            | Alle Plätze sind belegt. Warten Sie, bis jemand fertig ist                                                                           |
| **Sitzung bereits aktiv**                        | Sie haben schon eine Sitzung an dieser Maschine. Beenden Sie sie zuerst                                                              |
| **Nicht genügend Guthaben**                      | Laden Sie Ihr Guthaben auf oder fragen Sie das Werkstattpersonal                                                                     |
| **Aufsicht erforderlich**                        | Wählen Sie einen Einweiser, der bei Ihnen ist. Er muss innerhalb von 30 Sekunden zustimmen                                           |

## Beenden beendet nichts

**Keine eigene Sitzung** heißt: Jemand anderes arbeitet an der Maschine, nicht Sie. **Sitzung beenden** beendet an gemeinsam genutzten Maschinen immer nur Ihre eigene Sitzung. Einweiser, Wartende und Ressourcenverwalter beenden die Sitzung einer anderen Person in der Liste der aktiven Sitzungen.

## Ich kann mich nicht anmelden

- **Passwort vergessen?** Wählen Sie **Passwort vergessen?** auf der Anmeldeseite. Siehe [Anmeldung](end-user/login.md#passwort-vergessen)
- **Kein Smartphone für den Code?** Verwenden Sie einen [Wiederherstellungscode](end-user/login.md#mit-einem-wiederherstellungscode-anmelden)
- **E-Mail-Adresse nicht bestätigt?** Öffnen Sie den Link in der E-Mail von Attraccess oder wählen Sie **Verifizierungs-E-Mail erneut senden**
- **Zu viele Versuche?** Warten Sie einige Minuten und versuchen Sie es noch einmal, oder bitten Sie einen Administrator, Ihr Konto zu entsperren

Hilft das alles nicht, kann ein Administrator ein neues Passwort für Sie setzen.

## Meine Karte wird nicht erkannt

1. Öffnen Sie **RFID-Karten** in der Seitenleiste, auf dem Smartphone unter **Mehr**
2. Steht die Karte in der Liste? Wenn nicht, fügen Sie sie mit **RFID-Karte registrieren** hinzu
3. Ist sie ausgeschaltet? Wählen Sie **Aktivieren**. Es gilt immer nur eine Ihrer Karten

Geht es immer noch nicht, hat der Leser vielleicht keine Verbindung, oder die Karte ist beschädigt oder von der falschen Art. Fragen Sie das Werkstattpersonal. Siehe [RFID-Karten](attractap/rfid-cards.md).

## Ich bekomme keine Benachrichtigungen

Sehen Sie in Ihrem [Konto](end-user/messages.md#wählen-was-sie-erreicht) nach, ob sie eingeschaltet sind. Push müssen Sie auf jedem Gerät erlauben, und auf dem iPhone funktioniert es nur vom Home-Bildschirm aus.

## E-Mails kommen nicht an

_Für Administratoren._ Fordern Sie zum Prüfen mit **Passwort vergessen?** auf der Anmeldeseite eine E-Mail für sich selbst an.

| Ursache                            | Lösung                                                                                                                                                                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kein Mailserver eingerichtet       | Tragen Sie ihn unter [E-Mail / SMTP](setup/smtp-email.md) ein                                                                                                                                                                                 |
| Falsche Zugangsdaten               | Prüfen Sie Host, Port, Benutzername und Passwort                                                                                                                                                                                              |
| Von einer Firewall blockiert       | Der Server muss den Mailserver erreichen, meist über Port 587 oder 465                                                                                                                                                                        |
| Im Spam-Ordner                     | Bitten Sie die Person, dort nachzusehen                                                                                                                                                                                                       |
| Zu oft angefordert                 | Nach 5 E-Mails in einer Stunde (10 in 24 Stunden) an eine Adresse pausiert Attraccess E-Mails zu Passwort und Bestätigung. Der neueste Link bleibt gültig. Siehe [Sicherheit](settings/security.md#grenzen-für-anfragen-die-e-mails-auslösen) |
| Die Person meldet sich über SSO an | Sie erhält keine Passwort-E-Mail. Sie ändert das Passwort bei ihrer Organisation                                                                                                                                                              |
| Der Anmeldedienst wurde gelöscht   | [Trennen Sie die Person von SSO](user-management/sso-overview.md#eine-person-trennen). Sie erhält dann eine E-Mail mit einem Link, um ein Passwort festzulegen                                                                                |

> [!NOTE]
> Vergisst der einzige Administrator sein Passwort, muss der E-Mail-Versand funktionieren. Richten Sie ihn früh ein oder ernennen Sie einen zweiten Administrator.

## Die SSO-Anmeldung schlägt fehl

_Für Administratoren._ Die Person kommt von der Firmenanmeldung zurück und ist nicht angemeldet, oder sie sieht einen Fehler. Die Anmeldeseite sagt dann, dass die Anmeldung nicht abgeschlossen wurde, nicht verfügbar ist oder nicht funktioniert hat. Den Grund nennt das Serverprotokoll.

| Ursache                                          | Lösung                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Kein HTTPS                                       | SSO braucht es. Siehe [SSL einrichten](installation/ssl-setup.md)                      |
| Falsche Callback-URL                             | Die Adresse beim Identitätsanbieter muss genau der entsprechen, die Attraccess anzeigt |
| Uhr geht falsch                                  | Synchronisieren Sie die Uhr des Servers (NTP)                                          |
| Nach der Anmeldung öffnet sich die falsche Seite | Der Anbieter muss den Wert `state` unverändert zurückgeben                             |

Mehr dazu unter [OIDC einrichten](user-management/sso-oidc.md) und [SAML einrichten](user-management/sso-saml.md).

## Attraccess startet nicht

_Für Administratoren._

| Ursache                             | Lösung                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Kein Zugriff auf den Speicherordner | Der Ordner `storage/` oder das Docker-Volume muss les- und beschreibbar sein                                         |
| Festplatte ist voll                 | Schaffen Sie Platz für die Datenbank und das Storage-Volume                                                          |
| Datenbank ist beschädigt            | Stellen Sie ein [Backup](installation/backup-restore.md) wieder her                                                  |
| Die Lizenz ist abgelaufen           | Dann startet Attraccess nicht. Wenden Sie sich bitte an uns: [contact@attraccess.com](mailto:contact@attraccess.com) |

## Siehe auch

- [Glossar](faq/glossary.md)
- [Endbenutzer-Anleitung](end-user/overview.md)
