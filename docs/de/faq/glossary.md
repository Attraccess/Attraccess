# Glossar

<!-- llms-description: Alle Begriffe, die Ihnen in Attraccess und seiner Dokumentation begegnen, in ein bis zwei einfachen Sätzen erklärt. -->

Alle Begriffe in ein bis zwei Sätzen.

## Maschinen und Personen

| Begriff                           | Bedeutung                                                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Ressource**                     | Eine Maschine, ein Werkzeug, ein Arbeitsplatz oder eine Tür in Attraccess                                               |
| **Ressourcengruppe**              | Mehrere Ressourcen, die zusammengehören. Eine Einweisung kann für die ganze Gruppe gelten                               |
| **Sitzung** (Nutzungssitzung)     | Die Zeit vom Starten bis zum Beenden einer Maschine. Attraccess hält sie fest                                           |
| **Einweisung**                    | Jemand hat Ihnen gezeigt, wie Sie eine Maschine sicher benutzen. Danach dürfen Sie sie starten                          |
| **Einweiser**                     | Gibt Einweisungen für eine Maschine, beaufsichtigt andere und darf sie in Wartung nehmen                                |
| **Wartender**                     | Kümmert sich um eine Maschine: darf sie benutzen, anhalten und in Wartung nehmen, gibt aber keine Einweisungen          |
| **Ressourcenverwalter**           | Administrator für Maschinen: legt sie an und ändert ihre Einstellungen                                                  |
| **Beaufsichtigung**, **Aufsicht** | Sie benutzen eine Maschine, während ein Einweiser bei Ihnen ist. Er ist dann Ihre Aufsicht                              |
| **Nachschulung**                  | Eine Einweisung, die wiederholt werden muss, weil sie zu alt ist oder Sie die Maschine lange nicht benutzt haben        |
| **Übernahme**                     | Sie beenden die laufende Sitzung einer anderen Person und starten Ihre eigene. Nur manche Maschinen erlauben das        |
| **Wartung**                       | Die Maschine wird gepflegt oder repariert. Solange kann niemand sie starten                                             |
| **Reservierung**                  | Sie buchen eine Maschine für eine bestimmte Zeit. Braucht das [Plugin Reservierungen](plugins/reservations/overview.md) |
| **Formular**                      | Fragen, die eine Maschine beim Starten oder Beenden einer Sitzung stellt                                                |
| **Projekt**                       | Arbeit, die zusammengehört, allein oder im Team. Sie können Sitzungen darauf buchen                                     |
| **Guthaben**                      | Ihr Geld in Attraccess. Kostenpflichtige Sitzungen werden davon abgezogen                                               |
| **Rolle**                         | Ein Bündel von Berechtigungen, zum Beispiel für Administratoren                                                         |

## Karten und Geräte

| Begriff                  | Bedeutung                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **RFID-Karte**           | Eine Karte, die ein Leser ohne Berührung erkennt, wenn Sie sie davorhalten                                                                    |
| **Leser**, **Attractap** | Das Gerät neben einer Maschine oder Tür, das Ihre Karte liest. Attractap heißen die Leser von Attraccess                                      |
| **Gerät**                | Alles, was Attraccess auslesen oder schalten kann: eine Steckdose, ein Schloss, ein Zähler, ein Computer. Siehe [Geräte](devices/overview.md) |
| **Flow**                 | Ein automatischer Ablauf, zum Beispiel „wenn eine Sitzung beginnt, schalte die Steckdose ein“. Siehe [Flows](flows/overview.md)               |
| **Steuerung (SPS)**      | Ein Industriecomputer, der Maschinen steuert, zum Beispiel von [WAGO](plugins/wago/overview.md)                                               |
| **MQTT**                 | Ein verbreiteter Weg, auf dem Geräte kurze Nachrichten austauschen                                                                            |

## Anmeldung

| Begriff                                 | Bedeutung                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Zwei-Faktor-Authentifizierung (2FA)** | Zum Anmelden brauchen Sie neben dem Passwort einen Code von Ihrem Smartphone                                       |
| **Authenticator-App**                   | Eine App auf Ihrem Smartphone, die diesen Code anzeigt, alle 30 Sekunden einen neuen. Das Verfahren heißt **TOTP** |
| **Wiederherstellungscode**              | Ein Code für den Notfall, der die App einmal ersetzt                                                               |
| **Passkey**                             | Anmelden mit Fingerabdruck, Gesicht oder Passwortmanager statt mit einem Passwort                                  |
| **SSO** (Single Sign-on)                | Sie melden sich mit dem Konto Ihrer Firma oder Hochschule an                                                       |
| **Identitätsanbieter**                  | Der Dienst, der diese Konten verwaltet, zum Beispiel Microsoft Entra ID oder Keycloak                              |
| **OIDC**, **SAML**                      | Die zwei Sprachen, in denen Attraccess mit einem Identitätsanbieter spricht                                        |

## Die App und ihr Betrieb

| Begriff             | Bedeutung                                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dashboard**       | Ihre persönliche Startseite aus Kacheln                                                                                                             |
| **Widget**          | Eine Kachel auf dem Dashboard, die etwas live zeigt, zum Beispiel Ihre Nachrichten                                                                  |
| **Push**            | Eine Mitteilung, die auf Ihrem Smartphone oder Computer erscheint, auch wenn Attraccess geschlossen ist                                             |
| **PWA**             | Eine Webseite, die Sie auf den Startbildschirm legen und wie eine App benutzen. Attraccess ist eine. Siehe [Mobile Nutzung](end-user/mobile-pwa.md) |
| **Plugin**          | Eine Erweiterung, die Attraccess neue Funktionen gibt                                                                                               |
| **Lizenzschlüssel** | Ein Text, der Funktionen von Attraccess freischaltet. Siehe [Lizenzierung](getting-started/overview.md#lizenzierung)                                |
| **Audit-Protokoll** | Eine Liste, wer wann welche wichtige Einstellung geändert hat                                                                                       |
| **Docker**          | Software, die fertige Programme in „Containern“ ausführt. Damit wird Attraccess installiert                                                         |
| **API**             | Der Weg, auf dem andere Programme mit Attraccess sprechen. **OpenAPI** ist das Format, in dem er beschrieben ist                                    |
| **MCP**             | Ein Standard, mit dem KI-Assistenten Attraccess für Sie bedienen können. Siehe [KI-Clients](developer/mcp.md)                                       |

## Siehe auch

- [Häufige Probleme](faq/common-issues.md)
- [Überblick](getting-started/overview.md)
