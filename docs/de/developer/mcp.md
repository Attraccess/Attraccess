# MCP-Server (KI-Clients)

<!-- llms-description: Erklärt, wie MCP-Clients per API-Token oder OAuth verbunden werden, wie Berechtigungen die Tools bestimmen und wie Sie eine App widerrufen. -->

Verbinden Sie einen KI-Assistenten wie Claude Code mit Attraccess und stellen Sie ihm Fragen wie „Welche Maschinen sind frei?“ oder Aufgaben wie „Setze den Lasercutter in Wartung“. Der Assistent arbeitet unter Ihrem Namen und kann nie mehr, als Sie selbst dürfen.

Die Verbindung nutzt das [Model Context Protocol](https://modelcontextprotocol.io/) (MCP), eine gemeinsame Sprache zwischen KI-Assistenten und anderen Programmen.

```mermaid
sequenceDiagram
  accTitle: Ein KI-Assistent beantwortet eine Frage mit Daten aus Attraccess
  participant Y as Sie
  participant K as KI-Assistent
  participant A as Attraccess
  Y->>K: Welche Maschinen sind frei?
  K->>A: ruft das Tool getAllResources auf
  A->>A: prüft Ihre Berechtigungen
  A-->>K: die Maschinen, die Sie sehen dürfen
  K-->>Y: Der 3D-Drucker und die Bandsäge
```

Es gibt zwei Wege:

| Weg                                         | Wählen Sie ihn, wenn                                                                        | Voraussetzung                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| [OAuth](#mit-oauth-verbinden)               | der Assistent eine Anmeldung anbietet. Sie stimmen im Browser zu und müssen nichts kopieren | eine `https`-Adresse (oder localhost)              |
| [API-Token](#mit-einem-api-token-verbinden) | der Assistent oder Ihr eigener Agent nur ein festes Token senden kann                       | die Berechtigung `users.api-tokens.manage`, Valkey |

Die Adresse Ihrer Instanz finden Sie mit Kopierschaltfläche und den dort möglichen Anmeldewegen unter **Konto → Erweitert → KI-Clients (MCP)**.

Gut zu wissen:

- **Endpunkt:** `https://<ihre-attraccess-adresse>/api/mcp` (Streamable HTTP, nur Tools).
- **Tools:** ein Tool pro REST-Operation. Der Tool-Name ist die Operation-ID aus dem OpenAPI-Dokument (zum Beispiel `getAllResources`). Die Tools werden aus der laufenden API erzeugt und passen deshalb immer zu ihr. Ein Client sieht nur die Tools, die seine Berechtigungen erlauben: Ein Tool, das er nicht nutzen könnte, erscheint nicht in der Liste, und sein Aufruf schlägt fehl wie der Aufruf eines unbekannten Tools.
- **Jeder Aufruf ist ein REST-Aufruf.** Validierung, Berechtigungsprüfung, Audit-Log-Einträge und Fehlermeldungen entsprechen genau dem REST-Endpunkt. Ein REST-Fehler (400, 403, 404, ...) kommt als Tool-Fehler mit HTTP-Status und Meldung zurück.

## Mit einem API-Token verbinden

1. Erstellen Sie unter **Konto → Erweitert → API-Tokens** einen Token (dafür brauchen Sie die Berechtigung `users.api-tokens.manage`) und geben Sie ihm nur die Berechtigungen, die der Client braucht ([API-Referenz](developer/api-reference.md#authentifizierung)).
2. Senden Sie ihn als `Authorization: Bearer <token>`.

```bash
claude mcp add --transport http attraccess https://ihre-attraccess-adresse/api/mcp \
  --header "Authorization: Bearer <token>"
```

API-Token (und damit der MCP-Zugriff mit ihnen) brauchen Valkey (`VALKEY_URL`) für ihr Anfragelimit.

Ein Token kann genau die Berechtigungen seiner Positivliste nutzen, die sein Besitzer noch hat. Verliert der Besitzer eine Berechtigung oder `users.api-tokens.manage`, wird der nächste Aufruf abgelehnt. Widerrufene und abgelaufene Token sowie Token gelöschter Besitzer erhalten `401`.

## Mit OAuth verbinden

MCP-Clients, die den MCP-Autorisierungsablauf unterstützen, brauchen keinen Token. Sie finden alles selbst:

1. Der Client ruft `/api/mcp` ohne Zugangsdaten auf und erhält `401` mit einem `WWW-Authenticate`-Header, der auf die Metadaten der geschützten Ressource zeigt (`/.well-known/oauth-protected-resource/api/mcp`).
2. Er liest `/.well-known/oauth-authorization-server` und registriert sich selbst (Dynamic Client Registration, RFC 7591). Unterstützt werden nur öffentliche Clients mit PKCE (`S256`). Weiterleitungs-URIs müssen `https` nutzen, oder `http` auf `localhost`, `127.0.0.1` oder `[::1]`, mit 1 bis 10 URIs und ohne Fragment. Der Client sendet bei der Autorisierungsanfrage und bei jeder Token-Anfrage, auch beim Erneuern, die URL des MCP-Endpunkts als `resource` (RFC 8707); alles andere wird mit `invalid_target` abgelehnt. `state` darf höchstens 1024 Zeichen lang sein.
3. Der Browser öffnet die Attraccess-Zustimmungsseite. Sind Sie nicht angemeldet, melden Sie sich zuerst an (auch mit Zwei-Faktor-Authentifizierung oder SSO) und kehren zur Seite zurück. Die Seite zeigt den Namen der App, wohin sie zurückkehrt und welche Berechtigungen sie anfragt. Hat sich die App selbst registriert, warnt die Seite, weil Attraccess ihren Namen nicht bestätigen kann. Innerhalb eines Frames funktioniert die Seite nicht.

   Sie wählen, was die App bekommt, wie bei einem API-Token: Die Berechtigungsauswahl startet mit dem, was die App angefragt hat (alles, was Sie dürfen, wenn sie nichts genannt hat), und listet nur Berechtigungen, die Sie jetzt haben. Sie können weniger oder mehr erlauben, als die App angefragt hat, aber nie mehr, als Sie selbst dürfen. Ein Bereich „N Tools aktiviert“ listet die Tools, die die aktuelle Auswahl der App gibt, und aktualisiert sich bei jeder Änderung. **Erlauben** bleibt gesperrt, solange nichts ausgewählt ist. Manche Tools brauchen keine bestimmte Berechtigung, weil sie den Zugriff pro Eintrag prüfen (zum Beispiel Ihre eigenen Ressourcen oder Türen); sie sind bei jeder Auswahl aktiviert. Jeder Aufruf wird trotzdem gegen Ihre Berechtigungen geprüft.

4. **Erlauben** sendet dem Client einen einmaligen Autorisierungscode (2 Minuten gültig), den er am Token-Endpunkt gegen Token eintauscht. **Ablehnen** sendet ihm `access_denied`. Eine unbeantwortete Zustimmungsanfrage läuft nach 10 Minuten ab.

Ist die App unbekannt oder möchte sie zu einer Adresse zurückkehren, die sie nicht registriert hat, zeigt Attraccess eine Fehlerseite und leitet den Browser nie an diese Adresse weiter. Fehler in der Anfrage einer selbst registrierten App mit `https`-Weiterleitungs-URI erscheinen ebenfalls auf dieser Seite. Vom Betreiber registrierte Apps und Apps auf diesem Gerät (`localhost`) erhalten den Fehler als OAuth-Fehlerweiterleitung zurück.

Zugriffstoken gelten 15 Minuten. Refresh-Token werden bei jeder Nutzung rotiert und enden nach insgesamt 7 Tagen. Wird ein bereits benutzter Refresh-Token erneut vorgelegt, wird die gesamte Verbindung widerrufen. Token werden nur als Hashes mit einem Schlüssel aus dem [Hauptgeheimnis](settings/security.md#hauptgeheimnis) gespeichert. [Ändern Sie es](settings/security.md#hauptgeheimnis-ändern), enden daher alle OAuth-Verbindungen, genau wie alle Anmeldesitzungen.

Ein Client kann die benötigten Berechtigungen als durch Leerzeichen getrennten `scope` nennen. Ohne Scope fragt er alle Ihre Berechtigungen an. Die Zustimmungsseite markiert Berechtigungen, die Sie nicht haben. Die ausgewählten Berechtigungen sind das, was die Verbindung bekommt; die Token-Antwort meldet sie als `scope`. Wird die Zustimmung ohne Auswahl gesendet (ein Aufruf ohne Body), gilt der angefragte Scope. Übersteigt er Ihre Berechtigungen oder haben Sie gar keine Berechtigungen, erhält der Client `invalid_scope` und keinen Zugriff. Bei jeder Anfrage hat der Client die Berechtigungen, die gewährt wurden **und** die Sie gerade haben. Entfernen Sie in Attraccess eine Rolle, entfällt der Zugriff beim nächsten Aufruf.

Ein OAuth-Zugriffstoken funktioniert nur unter `/api/mcp`. REST-Endpunkte lehnen ihn ab.

Pro IP-Adresse (bei IPv6 pro /64-Netz) erlauben die Endpunkte 600 Anfragen pro Minute unter `/api/mcp` (jede Nachricht eines JSON-RPC-Batches zählt), 60 pro Minute an den Discovery-, Autorisierungs-, Token- und Zustimmungsendpunkten und 20 Registrierungen pro Stunde. Mit einem API-Token zählt jeder Tool-Aufruf einmal gegen das eigene REST-Anfragelimit des Tokens, ebenso jede MCP-Anfrage ohne Tool-Aufruf.

```mermaid
sequenceDiagram
  accTitle: Wie eine App per OAuth Zugriff bekommt
  participant C as KI-App
  participant A as Attraccess
  participant Y as Sie
  C->>A: Aufruf ohne Zugangsdaten
  A-->>C: 401 mit der Adresse für die Anmeldung
  C->>A: registriert sich selbst
  C->>Y: öffnet die Zustimmungsseite im Browser
  Y->>A: meldet sich an, wählt Berechtigungen, Erlauben
  A-->>C: einmaliger Code
  C->>A: tauscht den Code ein
  A-->>C: Zugriffstoken und Refresh-Token
```

Gilt die [Netzwerkbeschränkung](settings/security.md#netzwerkbeschränkung) für eine Aktion, wird ein Tool-Aufruf von außerhalb Ihrer Netzwerke wie jede andere Anfrage mit `403` abgelehnt.

### Verbundene Apps

Unter **Konto → Erweitert → KI-Clients (MCP)** zeigt die Liste **Verbundene KI-Apps** jede App, der Sie den Zugriff per OAuth erlaubt haben, mit ihren Berechtigungen, dem Zeitpunkt Ihrer Zustimmung, der letzten Nutzung und dem Ablauf des Zugriffs. Selbst registrierte Apps sind als nicht verifiziert markiert. **Widerrufen** im Zeilenmenü beendet (nach einer Bestätigung) die Verbindung sofort: Zugriffs- und Refresh-Token funktionieren nicht mehr, und die App muss neu anfragen. Sie sehen und widerrufen nur Ihre eigenen Verbindungen, und nur in einer angemeldeten Browser-Sitzung; API-Token und MCP-Clients können das nicht.

### Statische Clients

Clients, die sich nicht selbst registrieren können, tragen Sie unter **Einstellungen → Sicherheit**, **MCP-OAuth-Clients**, als JSON-Array ein:

```json
[
  {
    "client_id": "mein-agent",
    "client_name": "Mein Agent",
    "redirect_uris": ["http://localhost:8123/callback"]
  }
]
```

`client_name` ist optional. Die Weiterleitungs-URIs müssen `https` verwenden, oder `http` auf diesem Gerät (`localhost`). Ein ungültiger Wert wird beim Speichern abgelehnt. Eine Änderung gilt ohne Neustart; entfernen Sie einen Client, enden seine Verbindungen.

### HTTPS-Voraussetzung

OAuth gibt es nur, wenn die öffentliche URL (**Anwendungs-URL** in den Einstellungen) `https` nutzt oder auf localhost zeigt. Bei einer reinen HTTP-Adresse im LAN startet Attraccess trotzdem, und `/api/mcp` funktioniert mit API-Token. Die OAuth-Endpunkte antworten dann mit `404` (Fehler `oauth_disabled`), und beim Start wird eine Warnung protokolliert.

Steht ein Reverse-Proxy vor Attraccess, muss er `/.well-known/*` und `/api/mcp` an die API weiterleiten und darf `/api/mcp` nicht puffern.

## Welche Operationen Tools sind

Tools entstehen nach Regeln, nicht aus einer Prüfliste. Eine Operation ist ein Tool, wenn alles Folgende gilt:

- Sie hat eine eindeutige Operation-ID und verlangt einen angemeldeten Nutzer (`@Auth` oder `@AuthAny`). Öffentliche Routen (Registrierung, Login, Status- und Einrichtungsseiten, öffentliche Informationen) und Routen mit eigener Token-Prüfung sind keine Tools.
- Sie braucht keine Browser-Sitzung. Routen nur für Sitzungen sind nie Tools: API-Token-Verwaltung, Zwei-Faktor, Passkeys, Anmeldesitzungen, das Konto des angemeldeten Nutzers, die OAuth-Zustimmungs- und Verbundene-Apps-Endpunkte.
- Sie ist nicht mit `@NotAnMcpTool` markiert. Entwickler setzen das auf Endpunkte, die Geheimnisse oder Schlüsselmaterial behandeln (zum Beispiel VAPID-, Secure-Boot-, Metrik- und Zahlungsschlüssel, Registry-Token), Zugangsdaten setzen, den Host neu starten oder herunterfahren, Firmware oder Plugin-Code ändern oder den Server beliebige URLs abrufen lassen (Identity-Provider-Erkennung).
- Sie besteht die technischen Prüfungen: JSON rein und JSON raus, kein Stream oder Live-Update, kein Datei- oder Binär-Download oder -Upload, kein Provider-Callback.

Plugin-Endpunkte folgen denselben Regeln, die Endpunkte installierter Plugins erscheinen also ebenfalls als Tools (ihre Namen lauten `ControllerName_method`, sofern das Plugin keine Operation-ID setzt). Die Erstanbieter-Plugins markieren ihre Zugangsdaten-, Schlüssel- und Firmware-Operationen als keine Tools. Die Liste wird einmal pro Serverprozess beim ersten Gebrauch aufgebaut, später installierte Plugins erscheinen daher nach einem Neustart.

> [!WARNING]
> **Für Plugin- und API-Entwickler:** Ein neuer JSON-Endpunkt mit einfachem `@Auth` wird ohne Prüfung zum Tool und ist nur durch seine Berechtigungsprüfung geschützt. Setzen Sie `@NotAnMcpTool('Grund')` aus `@attraccess/plugins-backend-sdk` auf jeden Endpunkt, den ein KI-Client nicht erreichen soll, und nutzen Sie `@SessionAuth` für Aktionen, die nur eine angemeldete Person im Browser ausführen darf. Details stehen in `apps/api/src/mcp/README.md`.
