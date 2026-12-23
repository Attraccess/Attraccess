# Sicherheitseinstellungen

<!-- llms-description: Wer sich anmelden und registrieren darf, Zwei-Faktor- und Passwortregeln, Anmeldedrosselung, Netzwerkbeschränkung, Reverse Proxies, freigegebene Websites und fail2ban. -->

Unter **Einstellungen → Sicherheit** legen Sie fest, wer sich anmelden darf, wie stark Passwörter sein müssen und ob sich Maschinen von außerhalb Ihres lokalen Netzwerks starten lassen. Die zweite Hälfte dieser Seite ist für die Person, die den Server betreibt.

![Die Sicherheitseinstellungen mit Zwei-Faktor-Anforderung und Registrierung](../../_media/app/de/settings-security.webp)

Sie brauchen die Berechtigung **Systemeinstellungen verwalten**. Änderungen gelten, sobald Sie unten auf der Seite auf **Speichern** klicken.

## Die wichtigsten Schritte

1. Stellen Sie die **Zwei-Faktor-Anforderung** auf **Erforderlich für Admins**. Dann reicht ein gestohlenes Administrator-Passwort nicht aus.
2. Legen Sie unter **Erlaubte Registrierungs-Domains** fest, wer selbst ein Konto anlegen darf.
3. Sorgen Sie dafür, dass Attraccess mit `https://` geöffnet wird. Siehe [SSL einrichten](installation/ssl-setup.md).
4. Bewahren Sie [`AUTH_SESSION_SECRET`](#kartenschlüssel-kopplungsschlüssel-der-reader-und-auth_session_secret) zusammen mit Ihren Backups auf.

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
| **Erzwungene Rotation (Tage)**    | 0 (aus)   | Verlangt nach so vielen Tagen ein neues Passwort                                               |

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

Fehlversuche zählen pro Internetadresse und pro Konto. Das gilt auch für Registrierung, Zurücksetzen des Passworts, Verknüpfen eines SSO-Kontos und die [Identitätsprüfung](#identitaetspruefung-bei-kontoaenderungen).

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
> Setzen Sie hinter einem Reverse Proxy [`TRUST_PROXY`](#reverse-proxies-und-die-echte-client-ip). Sonst teilen sich alle Besucher eine Adresse und damit eine Grenze.

## Identitätsprüfung bei Kontoänderungen :id=identitaetspruefung-bei-kontoaenderungen

Vor diesen Änderungen am eigenen Konto muss eine angemeldete Person noch einmal zeigen, wer sie ist:

| Änderung            | Anerkannter Nachweis                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| Neues Passwort      | Das aktuelle Passwort, dazu der Authenticator-Code, wenn Zwei-Faktor an ist                           |
| Neue E-Mail-Adresse | Das aktuelle Passwort (plus Code), ein Passkey oder eine neue Anmeldung beim verknüpften SSO-Anbieter |
| Neuer Passkey       | Wie bei der E-Mail-Adresse                                                                            |

- Wer das Passwort ändert, wird auf allen anderen Geräten abgemeldet. Ein Zurücksetzen per Link oder durch einen Administrator meldet überall ab. API-Tokens bleiben gültig.
- **SSO:** Attraccess bittet den Anbieter um eine neue Anmeldung. Ob er seine Anmeldeseite wirklich zeigt, entscheidet der Anbieter. Richten Sie ihn so ein, dass er es tut.
- Wurde der SSO-Anbieter gelöscht oder ist SSO nicht lizenziert, wird ein Passkey verlangt. Wer keinen hat, kann die Änderung ohne Prüfung machen.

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

| Quelle                        | Wann Sie sie wählen                                                                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Client-Adresse** (Standard) | Fast immer. Setzen Sie hinter einem Reverse Proxy zusätzlich [`TRUST_PROXY`](#reverse-proxies-und-die-echte-client-ip). Sonst scheinen alle Besucher vom Proxy zu kommen und gelten als lokal.       |
| **Request-Header**            | Ihr Proxy schreibt die Adresse in einen Header, zum Beispiel `X-Real-Ip` (Traefik). Fehlt er oder enthält er keine Adresse, gilt die Person als außerhalb. Bei einer Liste zählt der letzte Eintrag. |

> [!WARNING]
> **Request-Header** ist nur sicher, wenn Attraccess ausschließlich über einen Proxy erreichbar ist, der diesen Header überschreibt. Sonst kann jeder eine falsche Adresse senden und lokal wirken.

**Beispiel mit Traefik:** Setzen Sie `TRUST_PROXY=1` für den Attraccess-Container, wählen Sie **Client-Adresse**, fügen Sie Ihre LAN- und VPN-Netzwerke hinzu und schalten Sie dann die Beschränkung ein.

---

Der Rest dieser Seite ist für die Person, die den Server betreibt. Diese Einstellungen sind [Umgebungsvariablen](installation/environment-variables.md) und gelten nach einem Neustart.

## Sitzungskonfiguration

| Variable                 | Standard    | Bedeutung                                                                                                                  |
| ------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SESSION_SECRET`    | keiner      | **Erforderlich.** Der Hauptschlüssel Ihrer Installation. Erzeugen Sie einen langen, zufälligen mit `openssl rand -hex 32`. |
| `SESSION_COOKIE_MAX_AGE` | `604800000` | Wie lange man angemeldet bleibt, in Millisekunden (7 Tage). Kürzer ist sicherer, aber man muss sich öfter anmelden.        |

Das Anmelde-Cookie wird nur an Attraccess selbst gesendet, nie mit Anfragen anderer Websites. Das lässt sich nicht ändern und stört SSO nicht.

## Kartenschlüssel, Kopplungsschlüssel der Reader und `AUTH_SESSION_SECRET`

`AUTH_SESSION_SECRET` verschließt alles Geheime in der Datenbank:

```mermaid
flowchart LR
  accTitle: Was AUTH_SESSION_SECRET schützt
  secret[AUTH_SESSION_SECRET] --> cards[Schlüssel der Karten]
  secret --> readers[Kopplung der Reader]
  secret --> other[Lizenzschlüssel, SSO, Zwei-Faktor, MQTT-, Zahlungs- und Gerätezugänge]
```

> [!WARNING]
> **Sichern Sie `AUTH_SESSION_SECRET` zusammen mit Ihrer Datenbank.** Ohne das Secret lassen sich registrierte Karten weder nutzen noch von Attraccess zurücksetzen, Reader müssen neu [gekoppelt](attractap/pairing.md#datensicherung) und alle gespeicherten Passwörter und Schlüssel neu eingegeben werden.

Ob Karten ohne Verschlüsselung angenommen werden, legen Sie unter **Einstellungen → RFID-Kartenregistrierung** fest. Siehe [UID-only-Karten](attractap/rfid-cards.md#uid-only-karten-unsicher).

### Das Secret ändern

Tun Sie das nur, wenn es sein muss, zum Beispiel weil es bekannt geworden ist. Alle werden dabei abgemeldet.

> [!WARNING]
> Der Befehl unten stellt **nur** Kartenschlüssel und Kopplungsschlüssel der Reader um. Lizenzschlüssel, Zugangsdaten von SSO-Anbietern, Zwei-Faktor-Geheimnisse, MQTT- und Zahlungs-Zugangsdaten sowie die Zugangsdaten der [HTTP-Geräte](devices/http-devices.md#was-geheim-bleibt) lassen sich danach nicht mehr lesen und müssen neu eingegeben werden. Attraccess startet dann unter Umständen nicht, weil der Lizenzschlüssel unlesbar ist.

1. Stoppen Sie Attraccess und [sichern Sie die Datenbank](installation/backup-restore.md). Mit Docker Compose: `docker compose stop attraccess`.
2. Laden Sie beide Secrets in Ihre Shell. Tippen Sie jedes ein und drücken Sie Enter. Es wird nichts angezeigt, und die Secrets stehen nicht im Verlauf Ihrer Shell.

   ```bash
   read -rs OLD_AUTH_SESSION_SECRET && export OLD_AUTH_SESSION_SECRET
   read -rs NEW_AUTH_SESSION_SECRET && export NEW_AUTH_SESSION_SECRET
   ```

3. Prüfen Sie, ob sich jeder Schlüssel mit dem alten Secret lesen lässt. `--dry-run` ändert nichts.

   ```bash
   docker compose run --rm --no-deps -e OLD_AUTH_SESSION_SECRET -e NEW_AUTH_SESSION_SECRET \
     attraccess node /app/dist/apps/api/scripts/reencrypt-card-keys.mjs --dry-run
   ```

4. Führen Sie denselben Befehl ohne `--dry-run` aus. Er stellt alle Schlüssel um, oder keinen, wenn sich einer nicht lesen lässt, und nennt die Anzahl.
5. Setzen Sie `AUTH_SESSION_SECRET` auf den neuen Wert, zum Beispiel in Ihrer Datei `.env`.
6. Räumen Sie die Shell auf und starten Sie Attraccess. Gekoppelte Reader verbinden sich von selbst wieder.

   ```bash
   unset OLD_AUTH_SESSION_SECRET NEW_AUTH_SESSION_SECRET
   docker compose up -d
   ```

Wenn Sie Attraccess aus dem Quellcode betreiben, nutzen Sie stattdessen im Repository `pnpm nx run api:reencrypt-card-keys -- --dry-run`. Der Befehl braucht dieselbe `DATABASE_URL` wie die API (und `DATABASE_SCHEMA` und `DATABASE_SSL`, wenn Sie sie setzen). Mit `--db <URL>` geben Sie eine andere PostgreSQL-Datenbank an.

## Reverse Proxies und die echte Client-IP

Hinter einem Reverse Proxy scheinen alle Besucher von der Adresse des Proxys zu kommen. Eine Person, die Passwörter rät, würde dann alle sperren, und die Protokolle zeigten für alle dieselbe Adresse.

```mermaid
flowchart LR
  accTitle: Wie Attraccess die echte Adresse erfährt
  browser[Browser 203.0.113.7] --> proxy[Reverse Proxy]
  proxy -- X-Forwarded-For: 203.0.113.7 --> app[Attraccess mit TRUST_PROXY=1]
```

Setzen Sie `TRUST_PROXY` auf die Anzahl der Proxys zwischen den Besuchern und Attraccess:

| Ihr Aufbau                                | `TRUST_PROXY`                                                                |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| Kein Reverse Proxy                        | nicht setzen                                                                 |
| Ein Reverse Proxy (nginx, Traefik, Caddy) | `1`                                                                          |
| Ein CDN vor einem Reverse Proxy           | `2`                                                                          |
| Nur bestimmte Proxys                      | deren Adressen, zum Beispiel `10.0.0.0/8, 172.16.0.0/12`, oder `uniquelocal` |

> [!WARNING]
> Geben Sie nicht mehr Proxys an, als Sie wirklich haben. Sonst können Besucher ihre Adresse fälschen und alle Grenzen umgehen.

Auch das [Koppeln von Readern](attractap/pairing.md) und [Companion-PCs](devices/companion.md) haben Grenzen pro Adresse. Der Proxy muss außerdem den Header `Sec-WebSocket-Protocol` weitergeben, den Reader für ihre verschlüsselte Verbindung brauchen.

## Freigegebene Websites

Nur freigegebene Websites dürfen Attraccess mit der Anmeldung eines Browsers nutzen. Alle anderen erhalten keine Antworten und können nichts ändern (`403`). Das gilt auch für andere Namen Ihrer eigenen Domain, etwa `help.example.com` neben `attraccess.example.com`.

Von selbst freigegeben sind:

- die Adresse, unter der Attraccess geöffnet wird
- **Anwendungs-URL** und **Öffentliche Internet-URL** unter **Einstellungen → Allgemein**
- `ATTRACCESS_URL`, `ATTRACCESS_FRONTEND_URL` und `ATTRACCESS_PUBLIC_INTERNET_URL`

Weitere fügen Sie mit `ATTRACCESS_TRUSTED_ORIGINS` hinzu, getrennt durch Kommas, mit `https://` und ohne Pfad oder `*`:

```bash
ATTRACCESS_TRUSTED_ORIGINS=https://portal.example.com,https://kiosk.example.com
```

> [!WARNING]
> **Die Anmeldung antwortet hinter Ihrem Reverse Proxy mit `403`?** Das passiert, wenn der Proxy den Hostnamen ändert oder mit dem Browser `https`, mit Attraccess aber `http` spricht. Tun Sie auf dem Server eines davon:
>
> - Setzen Sie `ATTRACCESS_URL` auf die öffentliche Adresse, zum Beispiel `https://attraccess.example.com`.
> - Setzen Sie `TRUST_PROXY`, und lassen Sie den Proxy `X-Forwarded-Proto` senden, dazu `X-Forwarded-Host`, wenn er den Hostnamen ändert (nginx sendet Letzteres nicht von selbst).

Eine abgelehnte Anfrage steht im Server-Log. `origin` ist die Website, `served-as` die Adresse, die Attraccess für seine eigene hält:

```text
Refused POST /api/auth/session/local: origin_not_approved (origin=https://attraccess.example.com, served-as=http://attraccess.example.com, sec-fetch-site=same-origin). To approve a website, set ATTRACCESS_URL or add it to ATTRACCESS_TRUSTED_ORIGINS; behind a reverse proxy, set TRUST_PROXY.
```

**Skripte und andere Programme** sind nicht betroffen, wenn sie ein [API-Token](developer/api-reference.md) als `Authorization: Bearer <token>` senden. Ein Skript mit dem Browser-Cookie oder eine Website, die nur einen `x-api-key`-Header nutzt, braucht eine freigegebene Adresse als `Origin`.

## SSO-Kontoverknüpfung und Provisionierung

- **Verknüpfung:** Passt eine SSO-Anmeldung zu einem bestehenden Konto, gibt die Person einmal dessen Passwort ein. Falsche Passwörter zählen zur selben Sperre wie fehlgeschlagene Anmeldungen. Nach 3 falschen Passwörtern muss die Person die SSO-Anmeldung neu beginnen.
- **Provisionierung:** Anfragen des SSO-Anbieters (abmelden, Benutzer löschen oder ändern) werden pro Adresse und Anbieter gedrosselt. Nur ein fehlendes oder falsches Secret zählt als Fehler; nach zu vielen erhält der Anbieter `429` statt `401`.

## Format des Anmelde-Audit-Logs

Jeder Anmeldeversuch schreibt eine Zeile in das Server-Log, damit Werkzeuge wie fail2ban sie lesen können. Passwörter und Tokens werden nie protokolliert.

```
auth.failed type=login outcome=invalid_credentials ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:34:56.000Z reason=bad_password
auth.success type=login outcome=success ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:35:01.000Z
```

| Feld       | Bedeutung                                                                                                                                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anfang     | `auth.success` oder `auth.failed`                                                                                                                                                                           |
| `type`     | `login`, `register`, `password_reset_request`, `verification_email_resend`, `unverified_email_change`, `password_reset_complete`, `sso_link_account`, `sso_provisioning`                                    |
| `outcome`  | `success`, `invalid_credentials`, `account_locked`, `rate_limited`, `two_factor_required`, `two_factor_invalid`, `email_not_verified`, `account_disabled`, `invalid_token`, `invalid_input`, `unknown_user` |
| `ip`       | Adresse des Besuchers oder `unknown`                                                                                                                                                                        |
| `user_id`  | Nummer des Benutzers oder `-`                                                                                                                                                                               |
| `username` | Name des Benutzers oder `-`. Leerzeichen und Anführungszeichen werden zu `_`.                                                                                                                               |
| `ts`       | Zeit in UTC                                                                                                                                                                                                 |
| `reason`   | Ein kurzer Grund, nur wenn es einen gibt                                                                                                                                                                    |

Anfragen, die an den [Grenzen für E-Mails](#grenzen-für-anfragen-die-e-mails-auslösen) scheitern, schreiben keine solche Zeile.

### fail2ban-Regex

fail2ban sperrt Adressen in der Firewall. So fügen Sie es Ihrem Docker-Compose-Aufbau hinzu: [Brute-Force-IP-Sperre](installation/docker-compose.md#brute-force-ip-sperre-mit-fail2ban). Für eine eigene Installation ist dies der Filter, zum Beispiel `/etc/fail2ban/filter.d/attraccess-auth.conf`:

```
failregex = ^.*auth\.failed type=(?:login|register|password_reset_request|verification_email_resend|unverified_email_change|password_reset_complete|sso_link_account) outcome=\S+ ip=<HOST> .*$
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
> Der Filter lässt `sso_provisioning` absichtlich aus. Würde die Adresse Ihres SSO-Anbieters gesperrt, kämen auch seine Abmeldungen nicht mehr an.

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
