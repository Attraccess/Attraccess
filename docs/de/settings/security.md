# Sicherheitseinstellungen

<!-- llms-description: Wer sich anmelden und registrieren darf, Zwei-Faktor- und Passwortregeln, Anmeldedrosselung, Netzwerkbeschränkung, das Hauptgeheimnis, vertrauenswürdige Proxys, zugelassene Websites und fail2ban. -->

Unter **Einstellungen → Sicherheit** legen Sie fest, wer sich anmelden darf, wie stark Passwörter sein müssen und ob sich Maschinen von außerhalb Ihres lokalen Netzwerks starten lassen. Die zweite Hälfte dieser Seite ist für die Person, die den Server betreibt.

![Die Sicherheitseinstellungen mit Zwei-Faktor-Anforderung und Registrierung](../../_media/app/de/settings-security.webp)

Sie brauchen die Berechtigung **Systemeinstellungen verwalten**. Änderungen gelten, sobald Sie unten auf der Seite auf **Speichern** klicken.

## Die wichtigsten Schritte

1. Stellen Sie die **Zwei-Faktor-Anforderung** auf **Erforderlich für Admins**. Dann reicht ein gestohlenes Administrator-Passwort nicht aus.
2. Legen Sie unter **Erlaubte Registrierungs-Domains** fest, wer selbst ein Konto anlegen darf.
3. Sorgen Sie dafür, dass Attraccess mit `https://` geöffnet wird. Siehe [SSL einrichten](installation/ssl-setup.md).
4. Sichern Sie den Speicherordner mit dem [Hauptgeheimnis](#hauptgeheimnis) zusammen mit der Datenbank.

## Zwei-Faktor-Anforderung

| Option                           | Was passiert                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Optional**                     | Jede Person entscheidet selbst in ihrem Konto.                                                             |
| **Erforderlich für Admins**      | Personen mit erweiterten Berechtigungen müssen bei der nächsten Anmeldung einen zweiten Faktor einrichten. |
| **Erforderlich für alle Nutzer** | Alle müssen bei der nächsten Anmeldung einen zweiten Faktor einrichten.                                    |

Was ein zweiter Faktor ist und wie man ihn einrichtet: [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md).

## Wer sich registrieren darf

**Erlaubte Registrierungs-Domains** nennt die E-Mail-Domains, mit denen Personen selbst ein Konto anlegen dürfen, zum Beispiel `example.org`.

| Liste         | Wer sich registrieren darf                                                         |
| ------------- | ---------------------------------------------------------------------------------- |
| Leer          | Niemand. Administratoren [legen die Konten an](user-management/creating-users.md). |
| `example.org` | Personen mit einer Adresse, die auf `@example.org` endet                           |
| `*`           | Alle                                                                               |

## Passwortrichtlinie

Diese Regeln gelten, wenn jemand ein neues Passwort festlegt. Bestehende Passwörter bleiben gültig.

| Regel                             | Am Anfang | Bedeutung                                                                                      |
| --------------------------------- | --------- | ---------------------------------------------------------------------------------------------- |
| **Mindestlänge**                  | 12        | Mindestens 8                                                                                   |
| **Maximale Länge**                | 128       |                                                                                                |
| **Alle Unicode-Zeichen zulassen** | An        | Aus: nur einfache Buchstaben, Ziffern und Zeichen                                              |
| **… verlangen**                   | Aus       | Großbuchstaben, Kleinbuchstaben, Ziffer oder Sonderzeichen                                     |
| **Gegen HIBP-Datenbank prüfen**   | An        | Lehnt Passwörter ab, die aus Datenlecks bekannt sind. Das Passwort selbst wird nie verschickt. |
| **Häufige Passwörter ablehnen**   | An        | Lehnt Passwörter wie `password123` ab                                                          |
| **Minimaler zxcvbn-Score (0–4)**  | 3         | Wie schwer das Passwort zu erraten ist. 4 ist am strengsten.                                   |
| **Größe der Passwort-Historie**   | 0 (aus)   | Lehnt die letzten Passwörter der Person ab                                                     |

- Die **Live-Vorschau** neben den Regeln zeigt schon vor dem Speichern, ob ein Passwort angenommen würde.
- **Rollenspezifische Übersteuerungen** legen für eine Rolle andere Regeln fest, zum Beispiel längere Passwörter für Administratoren.

## Drosselung und Kontosperre

Wer immer wieder Passwörter rät, wird ausgebremst. Die Grenzen stellen Sie unter **Anmeldedrosselung** ein.

```mermaid
flowchart LR
  accTitle: Was nach falschen Passwörtern passiert
  wrong[Falsches Passwort] --> count{Zu viele im Zeitfenster?}
  count -- Nein --> again[Neuer Versuch]
  count -- Ja --> locked[Konto und Adresse eine Zeit lang gesperrt]
```

| Einstellung                     | Standard         | Bedeutung                                 |
| ------------------------------- | ---------------- | ----------------------------------------- |
| **Max. Versuche**               | 5                | Erlaubte Fehlversuche im Zeitfenster      |
| **Zeitfenster (Sekunden)**      | 900 (15 Minuten) | Wie lange Fehlversuche zählen             |
| **Sperrdauer (Sekunden)**       | 900 (15 Minuten) | Wie lange die Sperre dauert               |
| **Exponentielle Verlängerung**  | Aus              | Jede weitere Sperre dauert länger         |
| **Verlängerungs-Multiplikator** | 2                | Um wie viel länger: 2 verdoppelt die Zeit |

Fehlversuche zählen pro Internetadresse und pro Konto. Das gilt auch für Registrierung, Zurücksetzen des Passworts, Verknüpfen eines SSO-Kontos und die [Identitätsprüfung](#identitaetspruefung-bei-kontoaenderungen). IPv6-Adressen zählen pro /64-Netz, weil zu einem Anschluss meist ein ganzes Netz davon gehört.

Ein neues Passwort, das die [Passwortregeln](#passwortrichtlinie) ablehnen, zählt nicht. Auch ein Ausfall der Datenbank oder des Mailservers zählt nicht.

Mit **Exponentielle Verlängerung** merkt sich der Server frühere Sperren. Mit den Standardzeiten und dem Multiplikator 2 dauert die erste Sperre 15 Minuten, die zweite 30 und die dritte 60. Eine Sperre wird nie länger als 24 Stunden, außer Ihre Sperrdauer ist länger. Die nächste Sperre eines Kontos ist wieder kurz nach einer erfolgreichen Anmeldung, nach **Entsperren** oder wenn nach einer Sperre ein volles Zeitfenster ohne neuen Fehlversuch vergeht. Ein neuer Fehlversuch startet ein neues Zeitfenster: Endet es ohne Sperre, ist die nächste Sperre ebenfalls wieder kurz. Für eine Adresse mit Fehlversuchen unter vielen verschiedenen Namen zählen nur die Zeitfenster.

Eine Sperre endet von selbst, wenn die Sperrdauer vorbei ist. So lassen Sie eine Person früher wieder hinein:

1. Öffnen Sie die Person unter **Benutzer**. Solange das Konto gesperrt ist, steht unter **Sicherheit** **Gesperrt bis** mit der Uhrzeit.
2. Klicken Sie auf **Entsperren**. Die Person kann sich sofort wieder anmelden.

Sie brauchen **Benutzer bearbeiten** und können weder sich selbst entsperren noch jemanden, der [mehr Berechtigungen hat als Sie](user-management/overview.md#benutzer-mit-mehr-berechtigungen-als-sie). Ist eine Internetadresse wegen vieler Versuche mit verschiedenen Namen gesperrt, bleibt diese Sperre bestehen.

### Grenzen für Anfragen, die E-Mails auslösen

Manche Anfragen verschicken eine E-Mail, zum Beispiel **Passwort vergessen**. Damit niemand ein Postfach überflutet, haben sie feste Grenzen. Hier zählt jede Anfrage, nicht nur die fehlgeschlagene.

| Anfrage                                                                                                   | Grenze                         | Gezählt pro        |
| --------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------ |
| Passwort zurücksetzen, neue Bestätigungs-E-Mail, neue Adresse für ein unbestätigtes Konto (alle zusammen) | 30 in 15 Minuten               | Internetadresse    |
| Registrierung                                                                                             | 60 pro Stunde                  | Internetadresse    |
| Eigene E-Mail-Adresse ändern, E-Mail zum Löschen des Kontos anfordern (beide zusammen)                    | 10 pro Stunde                  | Person             |
| E-Mails zum Zurücksetzen des Passworts                                                                    | 5 pro Stunde, 10 in 24 Stunden | Postfach           |
| Bestätigungs-E-Mails                                                                                      | 5 pro Stunde, 10 in 24 Stunden | Postfach           |
| Projekteinladungen                                                                                        | 20 pro Stunde                  | einladende Person  |
| Projekteinladungen                                                                                        | 5 pro Stunde                   | eingeladene Person |

- **Es kommt keine E-Mail an, obwohl die Seite das sagt?** Vielleicht ist die Grenze des Postfachs erreicht; der neueste angekommene Link funktioniert dann noch. Die Seite antwortet außerdem immer gleich, ob es ein Konto gibt oder nicht, und SSO-Benutzer erhalten keine E-Mail zum Zurücksetzen. Prüfen Sie sonst die [E-Mail-Einstellungen](setup/smtp-email.md).
- Wer einen Link aus einer solchen E-Mail nutzt, setzt die Zählung für dieses Postfach zurück. Ein Neustart von Attraccess tut das auch.
- Wer andere bearbeiten darf (**Benutzer bearbeiten**), ist beim Ändern von Adressen von der Grenze des Postfachs ausgenommen. Einladungen von Benutzern durch Administratoren sind nicht begrenzt.

> [!WARNING]
> Stellen Sie hinter einem Reverse Proxy die [vertrauenswürdigen Proxys](#reverse-proxies-und-die-echte-client-ip) ein. Sonst teilen sich alle Besucher eine Adresse und damit eine Grenze.

## Identitätsprüfung bei Kontoänderungen :id=identitaetspruefung-bei-kontoaenderungen

Vor diesen Änderungen am eigenen Konto muss eine angemeldete Person noch einmal zeigen, wer sie ist:

| Änderung            | Anerkannter Nachweis                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| Neues Passwort      | Das aktuelle Passwort, dazu der Authenticator-Code, wenn Zwei-Faktor an ist                           |
| Neue E-Mail-Adresse | Das aktuelle Passwort (plus Code), ein Passkey oder eine neue Anmeldung beim verknüpften SSO-Anbieter |
| Neuer Passkey       | Wie bei der E-Mail-Adresse                                                                            |

- Wer das Passwort ändert, wird auf allen anderen Geräten abgemeldet. Ein Zurücksetzen per Link oder durch einen Administrator meldet überall ab. API-Tokens bleiben gültig.
- **SSO:** Attraccess bittet den Anbieter um eine neue Anmeldung. Ob er seine Anmeldeseite wirklich zeigt, entscheidet der Anbieter. Richten Sie ihn so ein, dass er es tut.
- Wurde der SSO-Anbieter gelöscht oder ist SSO nicht lizenziert, wird ein Passkey verlangt. Wer keinen hat, kann die Änderung ohne Prüfung machen. Eine Administratorin oder ein Administrator kann die Person [von SSO trennen](user-management/sso-overview.md#eine-person-trennen), damit sie wieder ein Passwort verwendet.

Fehlgeschlagene Prüfungen stehen im [Audit-Protokoll](settings/audit-log.md#kontoänderungen-und-zwei-faktor-richtlinie).

## Netzwerkbeschränkung

Die **Netzwerkbeschränkung** erlaubt Aktionen wie das Starten einer Sitzung oder das Öffnen einer Tür nur aus Ihrem lokalen Netzwerk. Dann kann niemand den Laser von zu Hause aus starten. Dafür werden auch Handys mit mobilen Daten abgelehnt, selbst direkt neben der Maschine. Sie ist standardmäßig aus. [Für wen sie sich lohnt](best-practices/security.md#von-außen-starten)

![Die Netzwerkbeschränkung mit erlaubten Netzwerken und der Tabelle der Rollen](../../_media/app/de/settings-network-restriction.webp)

```mermaid
flowchart LR
  accTitle: Wann eine Aktion erlaubt ist
  action[Sitzung starten, Tür öffnen] --> inside{In einem erlaubten Netzwerk?}
  inside -- Ja --> ok[Erlaubt]
  inside -- Nein --> role{Erlaubt eine Rolle es von außerhalb?}
  role -- Ja --> ok
  role -- Nein --> refused[Abgelehnt]
```

1. Gehen Sie zu **Einstellungen → Sicherheit → Netzwerkbeschränkung**.
2. Sehen Sie sich die Adresse an, die Attraccess für Sie anzeigt. Es muss die Adresse Ihres Geräts im lokalen Netzwerk sein. Wenn nicht, stellen Sie zuerst die [Adressquelle](#adressquelle) ein.
3. Fügen Sie unter **Erlaubte Netzwerke** Ihr Netzwerk hinzu, zum Beispiel `192.168.1.0/24`. Die Schaltflächen unter der Liste schlagen passende vor.
4. Setzen Sie in der Tabelle Haken für alles, was eine Rolle von außerhalb tun darf.
5. Schalten Sie **Aktionen auf das lokale Netzwerk beschränken** ein und klicken Sie auf **Speichern**.

> [!WARNING]
> Administratoren sind **nicht** ausgenommen. Setzen Sie auch in ihrer Zeile Haken, wenn sie den Zugriff von außerhalb behalten sollen. Die Einstellungen bleiben immer erreichbar, sodass Sie einen Fehler von überall beheben können.

| Aktion                                                                      | Was sie umfasst                                                                                                                      |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Sitzung starten**                                                         | Starten und [das Projekt einer laufenden Sitzung wechseln](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln) |
| **Sitzung übernehmen**                                                      | Starten, während jemand anderes die Maschine nutzt                                                                                   |
| **Sitzung beenden**                                                         | Die eigene Sitzung oder die einer anderen Person beenden                                                                             |
| **Tür öffnen**, **Tür aufschließen**, **Falle öffnen**, **Tür abschließen** | Die Türschaltflächen einer Ressource                                                                                                 |
| **Beaufsichtigung anfragen**                                                | Um einen beaufsichtigten Start bitten. Zusammen mit einer Übernahme ist auch **Sitzung übernehmen** nötig.                           |
| **Beaufsichtigung genehmigen**                                              | Eine solche Anfrage genehmigen. Ablehnen ist immer möglich.                                                                          |

**Nie eingeschränkt:** Kartenleser, Geräte-Plugins, Flows, Reservierungen und alles andere in der Web-App. Für API-Tokens und KI-Assistenten gilt die Beschränkung.

**Gut zu wissen bei den erlaubten Netzwerken:**

- Geben Sie einzelne Adressen oder Bereiche ein, IPv4 oder IPv6. Mehrere auf einmal sind möglich, getrennt durch Kommas oder Leerzeichen, insgesamt bis zu 200.
- Schalten Sie die Beschränkung bei leerer Liste ein, werden die üblichen privaten Netzwerke eingetragen. Entfernen Sie, was Sie nicht brauchen.
- Prüfen Sie Vorschläge, bevor Sie sie hinzufügen. Beim Netzwerk eines Reverse Proxys oder einem öffentlichen Netzwerk des Servers gälten alle darin als lokal.

### Adressquelle

Diese Einstellung legt fest, wie Attraccess herausfindet, woher jemand kommt.

| Quelle                        | Wann Sie sie wählen                                                                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Client-Adresse** (Standard) | Fast immer. Stellen Sie hinter einem Reverse Proxy zusätzlich die [vertrauenswürdigen Proxys](#reverse-proxies-und-die-echte-client-ip) ein. Sonst scheinen alle Besucher vom Proxy zu kommen und gelten als lokal. |
| **Request-Header**            | Ihr Proxy schreibt die Adresse in einen Header, zum Beispiel `X-Real-Ip` (Traefik). Fehlt er oder enthält er keine Adresse, gilt die Person als außerhalb. Bei einer Liste zählt der letzte Eintrag.                |

> [!WARNING]
> **Request-Header** ist nur sicher, wenn Attraccess ausschließlich über einen Proxy erreichbar ist, der diesen Header überschreibt. Sonst kann jeder eine falsche Adresse senden und lokal wirken.

**Beispiel mit Traefik:** Stellen Sie die vertrauenswürdigen Proxys auf `1`, wählen Sie **Client-Adresse**, fügen Sie Ihre LAN- und VPN-Netzwerke hinzu und schalten Sie dann die Beschränkung ein.

---

Der Rest dieser Seite ist für die Person, die den Server betreibt. Die Einstellungen stehen unter **Einstellungen → Sicherheit** in der Karte **Verbindungen** und gelten ohne Neustart, auf anderen Instanzen innerhalb von etwa einer Minute.

## Sitzungskonfiguration

**Lebensdauer des Anmelde-Cookies (Tage)** legt fest, wie lange ein Browser das Anmelde-Cookie behält: am Anfang 7 Tage, möglich sind 5 Minuten (0,004 Tage) bis 400 Tage. Kürzer ist sicherer, aber man muss sich öfter anmelden. Eine Änderung gilt für neue Anmeldungen.

Das Anmelde-Cookie wird nur an Attraccess selbst gesendet, nie mit Anfragen anderer Websites. Das lässt sich nicht ändern und stört SSO nicht.

## Hauptgeheimnis

Attraccess legt beim ersten Start ein zufälliges Geheimnis an, das **Hauptgeheimnis**. Alle anderen Schlüssel werden daraus abgeleitet: der Schlüssel, der gespeicherte Zugangsdaten verschlüsselt, die Schlüssel für Tokens und Anmelde-Cookies und je ein eigener Schlüssel für jedes Plugin. Sie müssen es nicht wählen, eintragen oder sich merken.

Es ist die Datei `main-secret` im Ordner `secrets` des Speicherverzeichnisses (im Docker-Image `/app/storage/secrets/`), nur für Attraccess lesbar. Mit `MAIN_SECRET_DIR` verlegen Sie den Ordner, siehe [Umgebungsvariablen](installation/environment-variables.md#speicher). In der Datenbank steht nur ein Prüfwert, der sagt, zu welchem Hauptgeheimnis sie gehört; das Geheimnis lässt sich daraus nicht lesen.

Damit verschlüsselt sind: Lizenzschlüssel, Zugangsdaten von SSO-Anbietern, Zwei-Faktor-Geheimnisse, MQTT-, E-Mail- und Zahlungs-Zugangsdaten, die Zugangsdaten der [HTTP-Geräte](devices/http-devices.md#was-geheim-bleibt), die Geheimnisse von Plugins, die Schlüssel der [Attractap-Karten](attractap/rfid-cards.md) und die privaten Schlüssel für die [Reader-Kopplung](attractap/pairing.md#datensicherung) und die [Reader-Firmware](attractap/reader-security.md#backup).

> [!WARNING]
> **Sichern Sie das Speicherverzeichnis zusammen mit der Datenbank.** Ohne das Hauptgeheimnis startet Attraccess mit einer bestehenden Datenbank nicht, und keiner der genannten Werte lässt sich lesen: Registrierte Karten können dann weder genutzt noch von Attraccess zurückgesetzt werden, Reader müssen neu gekoppelt und alle Zugangsdaten neu eingetragen werden. Siehe [Backup & Wiederherstellung](installation/backup-restore.md).

So zeigen Sie das Hauptgeheimnis an, zum Beispiel für eine Kopie im Passwortmanager:

```bash
docker compose exec attraccess node /app/dist/apps/api/scripts/main-secret.mjs show
```

Bei einer Installation aus dem Quellcode, im Wurzelverzeichnis des Repositorys: `node apps/api/scripts/main-secret.mjs show`. Wer das Hauptgeheimnis kennt und eine Kopie der Datenbank hat, kann alles darin Gespeicherte lesen. Behandeln Sie es wie ein Passwort.

### Hauptgeheimnis ändern

Das ist nur nötig, wenn jemand das Geheimnis gesehen haben könnte. Alle gespeicherten Werte werden in einer Transaktion neu verschlüsselt; gekoppelte Reader und registrierte Karten funktionieren weiter.

1. Stoppen Sie alle Attraccess-Instanzen und sichern Sie die Datenbank **und** das Speicherverzeichnis (siehe [Backup & Wiederherstellung](installation/backup-restore.md)). Mit Docker Compose: `docker compose stop attraccess`.
2. Prüfen Sie, ob sich alle gespeicherten Werte lesen lassen. Dabei wird nichts geändert:

   ```bash
   docker compose run --rm --no-deps attraccess \
     node /app/dist/apps/api/scripts/main-secret.mjs change --dry-run
   ```

3. Führen Sie denselben Befehl ohne `--dry-run` aus. Das neue Geheimnis erzeugt Attraccess selbst.
4. Starten Sie Attraccess (`docker compose up -d`) und erstellen Sie ein neues Backup der Datenbank und des Speicherverzeichnisses.

Bei einer Installation aus dem Quellcode führen Sie im Wurzelverzeichnis des Repositorys `pnpm nx run api:main-secret -- change --dry-run` aus, mit denselben Werten für `DATABASE_URL`, `STORAGE_ROOT` und `PLUGIN_DIR` wie die API, und danach denselben Befehl ohne `--dry-run`. Für ein balena-Gerät siehe [Hauptgeheimnis ändern](installation/balena-setup.md#hauptgeheimnis-ändern).

Der Befehl bricht ab, solange Attraccess mit dieser Datenbank läuft. Wird er unterbrochen, führt der nächste Start von Attraccess die Änderung zu Ende. Das ersetzte Geheimnis bleibt in `secrets/previous-secrets.json`, damit sich ältere Datenbank-Backups weiterhin wiederherstellen lassen.

> [!NOTE]
> Danach müssen sich alle neu anmelden. API-Tokens, verbundene MCP-Clients und Zwei-Faktor-Wiederherstellungscodes müssen neu angelegt werden.

## UID-only-Karten

Ob Karten ohne Verschlüsselung angenommen werden, legen Sie unter **Einstellungen → RFID-Kartenregistrierung** fest. Siehe [UID-only-Karten](attractap/rfid-cards.md#uid-only-karten-unsicher).

## Reverse Proxies und die echte Client-IP

Hinter einem Reverse Proxy scheinen alle Besucher von der Adresse des Proxys zu kommen. Eine Person, die Passwörter rät, würde dann alle sperren, und die Protokolle zeigten für alle dieselbe Adresse.

```mermaid
flowchart LR
  accTitle: Wie Attraccess die echte Adresse erfährt
  browser[Browser 203.0.113.7] --> proxy[Reverse Proxy]
  proxy -- X-Forwarded-For: 203.0.113.7 --> app[Attraccess mit 1 vertrauenswürdigen Proxy]
```

Geben Sie unter **Vertrauenswürdige Proxys** die Anzahl der Proxys zwischen den Besuchern und Attraccess ein:

| Ihr Aufbau                                | Vertrauenswürdige Proxys                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| Kein Reverse Proxy                        | leer lassen                                                                  |
| Ein Reverse Proxy (nginx, Traefik, Caddy) | `1`                                                                          |
| Ein CDN vor einem Reverse Proxy           | `2`                                                                          |
| Nur bestimmte Proxys                      | deren Adressen, zum Beispiel `10.0.0.0/8, 172.16.0.0/12`, oder `uniquelocal` |

> [!WARNING]
> Geben Sie nicht mehr Proxys an, als Sie wirklich haben, und nicht `true` (jedem Proxy vertrauen). Sonst können Besucher ihre Adresse fälschen und alle Grenzen umgehen.

Auch das [Koppeln von Readern](attractap/pairing.md) und [Companion-PCs](devices/companion.md) haben Grenzen pro Adresse. Der Proxy muss außerdem den Header `Sec-WebSocket-Protocol` weitergeben, den Reader für ihre verschlüsselte Verbindung brauchen.

## Zugelassene Websites

Nur zugelassene Websites dürfen Attraccess mit der Anmeldung eines Browsers nutzen. Alle anderen erhalten keine Antworten und können nichts ändern (`403`). Das gilt auch für andere Namen Ihrer eigenen Domain, etwa `help.example.com` neben `attraccess.example.com`.

Von selbst zugelassen sind:

- die Adresse, unter der Attraccess geöffnet wird
- **Anwendungs-URL** und **Öffentliche Internet-URL** unter **Einstellungen → Allgemein**
- die **Separate Adresse der Weboberfläche** unter **Einstellungen → Allgemein**, falls Sie eine eingetragen haben

Weitere fügen Sie unter **Zugelassene Websites** hinzu, mit `https://` und ohne Pfad oder `*`, zum Beispiel `https://portal.example.com`.

> [!WARNING]
> **Die Anmeldung antwortet hinter Ihrem Reverse Proxy mit `403`?** Das passiert, wenn der Proxy den Hostnamen ändert oder mit dem Browser `https`, mit Attraccess aber `http` spricht. Melden Sie sich unter einer Adresse an, die funktioniert, zum Beispiel direkt am Server, und stellen Sie beides ein:
>
> - die **Anwendungs-URL** unter **Einstellungen → Allgemein** auf die öffentliche Adresse, zum Beispiel `https://attraccess.example.com`
> - die [vertrauenswürdigen Proxys](#reverse-proxies-und-die-echte-client-ip); der Proxy muss `X-Forwarded-Proto` senden, dazu `X-Forwarded-Host`, wenn er den Hostnamen ändert (nginx sendet Letzteres nicht von selbst)
>
> Der Einrichtungsassistent funktioniert auch ohne das: Solange es keinen Benutzer gibt, nimmt Attraccess seinen eigenen Hostnamen mit `http` und `https` an.

Eine abgelehnte Anfrage steht im Server-Log. `origin` ist die Website, `served-as` die Adresse, die Attraccess für seine eigene hält:

```text
Refused POST /api/auth/session/local: origin_not_approved (origin=https://attraccess.example.com, served-as=http://attraccess.example.com, sec-fetch-site=same-origin). To approve a website, set it as the application URL (Settings → General) or add it to the approved websites (Settings → Security); behind a reverse proxy, set the trusted proxies there.
```

**Skripte und andere Programme** sind nicht betroffen, wenn sie ein [API-Token](developer/api-reference.md) als `Authorization: Bearer <token>` senden. Ein Skript mit dem Browser-Cookie oder eine Website, die nur einen `x-api-key`-Header nutzt, braucht eine zugelassene Adresse als `Origin`.

### Ausgesperrt nach einer Adressänderung

Ändert sich die Adresse von Attraccess, bevor Sie die neue in den Einstellungen eingetragen haben, ist die Anmeldung im Browser unter der neuen Adresse nicht mehr möglich. Melden Sie sich unter der alten Adresse an und ändern Sie die **Anwendungs-URL**. Gibt es die alte Adresse nicht mehr, ändern Sie sie in einem Terminal, das Attraccess erreicht, mit dem Konto eines Administrators:

```bash
# 1. Anmelden; die Antwort enthält "authToken". Mit Zwei-Faktor-Authentifizierung ergänzen Sie "twoFactorCode":"123456".
curl -s http://ihr-server:3000/api/auth/session/local -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"ihr-passwort","tokenLocation":"body"}'

# 2. Neue Adresse setzen
curl -s -X PATCH http://ihr-server:3000/api/settings -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <authToken>' -d '{"app":{"url":"https://neue-adresse.example.com"}}'
```

## SSO-Kontoverknüpfung und Provisionierung

- **Verknüpfung:** Passt eine SSO-Anmeldung zu einem bestehenden Konto, gibt die Person einmal dessen Passwort ein. Falsche Passwörter zählen zur selben Sperre wie fehlgeschlagene Anmeldungen. Nach 3 falschen Passwörtern muss die Person die SSO-Anmeldung neu beginnen.
- **Provisionierung:** Anfragen des SSO-Anbieters (abmelden, Benutzer löschen oder ändern) werden pro Adresse und Anbieter gedrosselt. Nur ein fehlendes oder falsches Secret zählt als Fehler; nach zu vielen erhält der Anbieter `429` statt `401`.

## Format des Anmelde-Audit-Logs

Jeder Anmeldeversuch schreibt eine Zeile in das Server-Log, damit Werkzeuge wie fail2ban sie lesen können. Passwörter und Tokens werden nie protokolliert.

```
auth.failed type=login outcome=invalid_credentials ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:34:56.000Z reason=bad_password
auth.success type=login outcome=success ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:35:01.000Z
```

| Feld       | Bedeutung                                                                                                                                                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anfang     | `auth.success` oder `auth.failed`                                                                                                                                                                                                                                               |
| `type`     | `login`, `register`, `password_reset_request`, `verification_email_resend`, `unverified_email_change`, `password_reset_complete`, `sso_link_account`, `sso_provisioning`, `link_check`                                                                                          |
| `outcome`  | `success`, `invalid_credentials`, `account_locked`, `rate_limited`, `two_factor_required`, `two_factor_invalid`, `email_not_verified`, `account_disabled`, `invalid_token`, `invalid_input`, `unknown_user`, `dependency_failure` (der Fehler lag am Server, nicht am Besucher) |
| `ip`       | Adresse des Besuchers oder `unknown`                                                                                                                                                                                                                                            |
| `user_id`  | Nummer des Benutzers oder `-`                                                                                                                                                                                                                                                   |
| `username` | Name des Benutzers oder `-`. Leerzeichen und Anführungszeichen werden zu `_`.                                                                                                                                                                                                   |
| `ts`       | Zeit in UTC                                                                                                                                                                                                                                                                     |
| `reason`   | Ein kurzer Grund, nur wenn es einen gibt                                                                                                                                                                                                                                        |

Anfragen, die an den [Grenzen für E-Mails](#grenzen-für-anfragen-die-e-mails-auslösen) scheitern, und neue Passwörter, die die Passwortregeln ablehnen, schreiben keine solche Zeile.

`link_check` ist die Prüfung eines Links zum Zurücksetzen des Passworts oder einer Einladung, wenn seine Seite geöffnet wird. Der Filter unten lässt sie aus, weil das Öffnen eines alten Links kein Angriff ist.

### fail2ban-Regex

fail2ban sperrt Adressen in der Firewall. So fügen Sie es Ihrem Docker-Compose-Aufbau hinzu: [Brute-Force-IP-Sperre](installation/docker-compose.md#brute-force-ip-sperre-mit-fail2ban). Für eine eigene Installation ist dies der Filter, zum Beispiel `/etc/fail2ban/filter.d/attraccess-auth.conf`:

```
failregex = ^.*auth\.failed type=(?:login|register|password_reset_request|verification_email_resend|unverified_email_change|password_reset_complete|sso_link_account) outcome=(?!dependency_failure )\S+ ip=<HOST> .*$
ignoreregex =
```

Und ein Jail, das das Log liest, zum Beispiel `/etc/fail2ban/jail.d/attraccess.local`:

```ini
[attraccess-auth]
enabled  = true
filter   = attraccess-auth
logpath  = /var/log/attraccess/api.log
maxretry = 5
findtime = 900
bantime  = 900
```

> [!NOTE]
> Der Filter lässt `sso_provisioning` absichtlich aus. Würde die Adresse Ihres SSO-Anbieters gesperrt, kämen auch seine Abmeldungen nicht mehr an. Er lässt auch `dependency_failure` aus, damit ein Ausfall des Servers niemanden sperrt. Haben Sie eine frühere Fassung dieses Filters kopiert, ersetzen Sie sie.

## fail2ban-Administration

Wenn der [fail2ban-Dienst](installation/docker-compose.md#brute-force-ip-sperre-mit-fail2ban) läuft:

| Sie möchten                 | Befehl                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------- |
| Gesperrte Adressen sehen    | `docker compose exec fail2ban fail2ban-client status attraccess-auth`              |
| Eine Adresse entsperren     | `docker compose exec fail2ban fail2ban-client set attraccess-auth unbanip 1.2.3.4` |
| Eine Adresse selbst sperren | `docker compose exec fail2ban fail2ban-client set attraccess-auth banip 1.2.3.4`   |
| Die Fehlversuche sehen      | `docker compose logs attraccess \| grep -E 'auth\.failed'`                         |

Um die Grenzen zu ändern, setzen Sie `F2B_ATTRACCESS_MAXRETRY`, `F2B_ATTRACCESS_FINDTIME` und `F2B_ATTRACCESS_BANTIME` (Zeiten in Sekunden) in Ihrer Umgebungsdatei und erstellen den Dienst neu:

```bash
docker compose up -d --force-recreate fail2ban
```

## Siehe auch

- [Wie viel Sicherheit brauche ich?](best-practices/security.md)
- [Umgebungsvariablen](installation/environment-variables.md)
- [SSL einrichten](installation/ssl-setup.md)
- [SSO-Übersicht](user-management/sso-overview.md)
- [Audit-Protokoll](settings/audit-log.md)
- [Reader-Sicherheit](attractap/reader-security.md)
