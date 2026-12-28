# OIDC einrichten

<!-- llms-description: Authentik, Keycloak oder einen anderen OpenID-Connect-Dienst Schritt für Schritt verbinden, mit Claims, Rollenabgleich, zentraler Abmeldung und Hilfe bei Fehlern. -->

Diese Seite verbindet Attraccess mit einem Anmeldedienst, der OpenID Connect (OIDC) unterstützt, zum Beispiel Authentik, Keycloak oder Microsoft Entra ID. Was Single Sign-on tut, steht im [Überblick](user-management/sso-overview.md).

## Bevor Sie beginnen

- [HTTPS](installation/ssl-setup.md) ist eingerichtet.
- Sie haben die Berechtigung **SSO verwalten**, und Ihre Lizenz enthält das Modul **SSO**.
- Sie können bei Ihrem Anmeldedienst eine Anwendung (einen „Client“) anlegen.

## Ihren Dienst verbinden

```mermaid
flowchart LR
  accTitle: Reihenfolge der Einrichtung
  A["1. Client beim Dienst anlegen"] --> B["2. In Attraccess eintragen"] --> C["3. Callback-URL zurückkopieren"] --> D["4. Testen"]
```

### 1. Den Client anlegen

Legen Sie bei Ihrem Dienst eine Anwendung oder einen Client für Attraccess an. Notieren Sie **Client-ID** und **Client-Secret**. Fragt der Dienst schon jetzt nach einer Redirect-URL, tragen Sie einen Platzhalter ein: Die richtige erhalten Sie in Schritt 3.

### 2. In Attraccess eintragen

1. Öffnen Sie **Einstellungen** > **Single Sign-on** und klicken Sie auf **Anbieter hinzufügen**.
2. Geben Sie einen **Namen** ein. Er steht auf der Schaltfläche der Anmeldeseite.
3. Lassen Sie den Typ auf **OIDC**. Er lässt sich später nicht ändern.
4. Tragen Sie die Adressen ein. Bei Authentik oder Keycloak klicken Sie auf **Auto-Entdeckung**, wählen den Dienst, geben den Host und den Applikationsnamen oder Realm ein und klicken auf **Entdecken**. Bei anderen Diensten übernehmen Sie die Adressen aus deren Dokumentation (siehe [Adressen](#adressen)).
5. Geben Sie **Client-ID** und **Client-Secret** ein.
6. Klicken Sie auf **Speichern**.

![Neuer Anbieter mit geöffnetem Menü Auto-Entdeckung](../../_media/app/de/sso-discovery.webp)

### 3. Die Callback-URL zurückkopieren

1. Öffnen Sie den gespeicherten Anbieter erneut.
2. Kopieren Sie unter **Einrichtungsanleitung** die **OIDC-Redirect-URI (Callback-URL)**.
3. Tragen Sie sie bei Ihrem Dienst als Redirect-URL ein, genau wie angezeigt.

Für Authentik können Sie stattdessen den **Authentik Redirect-URI Regex** kopieren und dort das Regex-Matching einschalten.

### 4. Testen

1. Melden Sie sich ab, oder öffnen Sie ein privates Browserfenster.
2. Klicken Sie auf der Anmeldeseite auf **Anmelden mit ...**.
3. Melden Sie sich bei Ihrem Dienst an. Sie kommen angemeldet zu Attraccess zurück.

Bestätigt der Dienst die Adresse eines verknüpften Kontos mit `email_verified=true`, markiert Attraccess sie bei der nächsten Anmeldung als bestätigt; die Anmeldung mit Passkey setzt das voraus.

Als Nächstes [geben Sie Rollen über Gruppen](user-management/sso-overview.md#berechtigungszuordnung).

## Wenn etwas nicht klappt

| Was Sie sehen                                         | Was Sie tun                                                                                                                                                                                                 |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Automatische Erkennung fehlgeschlagen, „status 404“   | Host, Applikationsname oder Realm ist falsch                                                                                                                                                                |
| Automatische Erkennung fehlgeschlagen, „status 5xx“   | Ihr Anmeldedienst hat eine Störung                                                                                                                                                                          |
| Automatische Erkennung fehlgeschlagen, TLS-Zertifikat | Das Zertifikat des Dienstes ist abgelaufen oder stammt von einer privaten Stelle. Machen Sie eine private Stelle dem Server mit der Umgebungsvariable `NODE_EXTRA_CA_CERTS` bekannt und starten Sie ihn neu |
| Automatische Erkennung fehlgeschlagen, Grund unklar   | Die Ursache steht im Protokoll des Servers. Ein Reverse Proxy kann sie in der Meldung verdecken                                                                                                             |
| Der Dienst beanstandet die Redirect-URL               | Sie muss genau der Callback-URL entsprechen, ohne Zusätze                                                                                                                                                   |
| Anmeldung abgelehnt, E-Mail nicht verifiziert         | Der Dienst meldet die Adresse als unbestätigt (`email_verified=false`), und es gibt schon ein Konto damit. Bestätigen Sie die Adresse beim Dienst                                                           |

## Alle Einstellungen

### Adressen

| Feld                              | Bedeutung                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------ |
| **Aussteller**                    | Die Kennung des Dienstes, meist seine Grundadresse                             |
| **Autorisierungs-URL**            | Wo sich Personen anmelden                                                      |
| **Token-URL**                     | Wo Attraccess die Anmeldung gegen ein Token tauscht                            |
| **Benutzerinformations-URL**      | Wo Attraccess Name und E-Mail abruft                                           |
| **End-Session-URL**, **JWKS-URL** | Freiwillig. Bleiben sie leer, findet Attraccess sie über den Aussteller        |
| **Erlaubte Signaturalgorithmen**  | `RS256`, sofern Ihr Dienst keinen anderen verwendet                            |
| **Scopes**                        | Leer bedeutet `openid`, `email` und `profile`. Eine eigene Liste ersetzt diese |

### Namen

Ein „Claim“ ist eine einzelne Angabe, die der Dienst sendet, zum Beispiel `email`. Attraccess kennt die üblichen Bezeichnungen. Ändern Sie sie nur, wenn Ihr Dienst andere verwendet. Die erste vorhandene zählt.

| Feld                         | Gilt, wenn das Feld leer ist                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| **Benutzername-Claim-Pfade** | `preferred_username`, `email`, `sub`                                                       |
| **E-Mail-Claim-Pfade**       | `email`, `emails[0].value`, `upn`                                                          |
| **Vorname-Claim-Pfad**       | `given_name`, `name.givenName`                                                             |
| **Nachname-Claim-Pfad**      | `family_name`, `name.familyName`                                                           |
| **Rollen-Claim-Pfade**       | `permissions`, `roles`, `groups`, `realm_access.roles`, `resource_access.<clientId>.roles` |

Sendet der Dienst keinen Namen, behält Attraccess den gespeicherten oder zeigt den Benutzernamen.

> [!WARNING]
> Eigene **Rollen-Claim-Pfade** ersetzen die Standardwerte. Rollen, die nur aus einem Standardpfad kamen, werden bei der nächsten Anmeldung entzogen. Für dieses Feld brauchen Sie zusätzlich die Berechtigung **Benutzerrollen verwalten**.

### Gruppen mit Keycloak

- Fügen Sie einen Mapper **Group Membership** hinzu, der `groups` in das ID-Token schreibt. Das Access-Token allein genügt nicht.
- Nehmen Sie alle Personen in eine Grundgruppe auf. Für Personen ohne Gruppe sendet Keycloak keine Gruppenliste, und Attraccess behält dann ihre alten Rollen.

## Rollen während der Sitzung abgleichen

Normalerweise ändern sich Rollen erst bei der nächsten Anmeldung. Wer heute bei Ihrem Dienst Rechte verliert, behält sie in Attraccess bis dahin. So prüfen Sie öfter:

1. Bearbeiten Sie den Anbieter und gehen Sie zu **Berechtigungsabgleich während der Sitzung**.
2. Lesen Sie die Voraussetzungen, die dort stehen. Ihr Dienst muss Refresh-Tokens ausstellen; manche brauchen dafür den Scope `offline_access`.
3. Schalten Sie **Berechtigungen während der Sitzung abgleichen** ein.
4. Legen Sie das **Abgleichsintervall (Minuten)** fest. Der Standard ist 60.
5. Klicken Sie auf **Speichern**.

Lehnt der Dienst ab, etwa weil die Person dort deaktiviert wurde, endet die Attraccess-Sitzung. Ist der Dienst nicht erreichbar, läuft die Sitzung weiter und Attraccess versucht es erneut. Schlägt es mehrfach fehl, erhalten alle mit **SSO verwalten** eine [Systemwarnung](settings/system-alerts.md).

> [!NOTE]
> Stellen Sie bei Keycloak die Leerlauf- und Höchstdauer der Sitzung länger ein als das Intervall. Sonst werden aktive Personen abgemeldet.

## Zentrale Abmeldung mit OIDC

Für [Überall abmelden](user-management/sso-overview.md#auch-beim-dienst-abmelden) tragen Sie diese Adressen bei Ihrem Dienst ein. Kopieren Sie sie aus der **Einrichtungsanleitung**:

| Adresse                               | Wozu                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------- |
| **Weiterleitungs-URI nach Abmeldung** | Wohin man nach der Abmeldung beim Dienst zurückkehrt                              |
| **Back-Channel-Abmelde-URI**          | Der Dienst meldet Attraccess direkt, dass sich jemand abgemeldet hat. Empfohlen   |
| **Front-Channel-Abmelde-URI**         | Dasselbe über den Browser. Weniger zuverlässig, weil Browser es blockieren können |

Eine solche Meldung beendet nur die Sitzungen dieser Person bei diesem Dienst. API-Tokens und andere Sitzungen bleiben.

Laufen die Webseite von Attraccess und die API unter verschiedenen Adressen, tragen Sie außerdem unter **Einstellungen → Allgemein** die [separate Adresse der Weboberfläche](settings/overview.md#adresse-uploads-und-bild-cache) ein.

## Siehe auch

- [SSO-Überblick](user-management/sso-overview.md)
- [SAML einrichten](user-management/sso-saml.md)
- [Rollen und Berechtigungen](user-management/permissions.md)
