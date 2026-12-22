# Single Sign-On (SSO)

<!-- llms-description: Überblick über Single Sign-On mit OIDC und SAML: Voraussetzungen, Anbieter, automatische Erkennung, Berechtigungszuordnung und Kontoverknüpfung. -->

Attraccess unterstützt Single Sign-On (SSO) über zwei Protokolle: **OpenID Connect (OIDC)** und **SAML**. Damit können sich Ihre Benutzer mit ihrem bestehenden Organisationskonto anmelden.

## Voraussetzungen

- [HTTPS muss konfiguriert sein](installation/ssl-setup.md) (SSO-Anbieter erfordern sichere Verbindungen)
- SSO-Modul muss in Ihrer Lizenz enthalten sein
- Berechtigung **Systemkonfiguration verwalten**

## Unterstützte Protokolle

| Protokoll | Anwendungsfall                        | Beispiel-Anbieter                               |
| --------- | ------------------------------------- | ----------------------------------------------- |
| **OIDC**  | Moderne Webanwendungen                | Authentik, Keycloak, Azure AD, Google Workspace |
| **SAML**  | Unternehmen und Bildungseinrichtungen | Authentik, Keycloak, Azure AD, Shibboleth       |

## Anbieter konfigurieren

1. Öffnen Sie **Einstellungen** in der Seitenleiste und wählen Sie den Bereich **Single Sign-on**
2. Klicken Sie auf **Neuen Anbieter hinzufügen**
3. Wählen Sie den Typ (OIDC oder SAML)
4. Füllen Sie die Konfiguration aus

Detaillierte Anleitungen:

- [OIDC einrichten](user-management/sso-oidc.md)
- [SAML einrichten](user-management/sso-saml.md)

## Automatische Erkennung

Attraccess bietet automatische Erkennung für verbreitete OIDC-Anbieter:

- **Authentik** – Geben Sie Host und Anwendungsname ein
- **Keycloak** – Geben Sie Host und Realm ein
- **OpenID Configuration** – URL zur `.well-known/openid-configuration` eingeben

Die Erkennung füllt alle URL-Felder (Issuer, Authorization, Token, UserInfo) automatisch aus.

## Berechtigungszuordnung

SSO-Anbieter können Benutzerberechtigungen automatisch steuern. Wenn Ihr Anbieter Rollen oder Gruppen übergibt, können Sie diese den vier Attraccess-[Systemberechtigungen](user-management/permissions.md) zuordnen.

Beispiel: Die OIDC-Rolle `attraccess_admin` wird der Berechtigung **Benutzer verwalten** zugeordnet.

## Kontoverknüpfung

Wenn ein Benutzer bereits ein lokales Konto hat und sich erstmals über SSO anmeldet, kann das bestehende Konto mit dem SSO-Anbieter verknüpft werden. Dazu wird die E-Mail-Adresse und das lokale Passwort zur Bestätigung abgefragt.

Ein bestehendes Konto mit derselben E-Mail-Adresse wird nie automatisch verknüpft. Das gilt für jede SSO-Anmeldung ohne Bindung an den jeweiligen Anbieter, für OIDC und SAML, unabhängig vom Zustand des bestehenden Kontos. Der Benutzer muss die Verknüpfung immer mit dem lokalen Passwort des Kontos bestätigen. Die Abfrage erlaubt 3 Passwortversuche, und jede Verknüpfungsanfrage ist nur einmal verwendbar; danach, oder nach 10 Minuten, meldet sich der Benutzer erneut per SSO an, um eine neue zu erhalten. Wiederholt falsche Passwörter zählen außerdem zur normalen Kontosperre. Jeder Benutzer kann mit höchstens einem SSO-Anbieter verknüpft sein. OIDC-E-Mail-Adressen, die der Identity Provider als nicht verifiziert markiert (`email_verified=false`), werden nie zur Verknüpfung verwendet; gehört eine solche Adresse bereits zu einem Konto, wird die Anmeldung abgelehnt (siehe [OIDC](user-management/sso-oidc.md)).

## Kontoänderungen bestätigen

Ändert ein SSO-Benutzer seine E-Mail-Adresse oder fügt er einen Passkey hinzu, schickt Attraccess ihn für eine neue Anmeldung zu seinem Anbieter und akzeptiert nur die Identität, mit der sein Konto verknüpft ist. Dafür werden die bereits registrierten Anmelde- und Callback-URLs verwendet; es ist nichts einzurichten. Dabei entstehen weder Sitzung noch Konto noch Verknüpfung, und Namen und Rollen ändern sich nicht. Die Grenzen beschreibt [Identitätsprüfung bei Kontoänderungen](settings/security.md#identitaetspruefung-bei-kontoaenderungen).

## Mehrere Anbieter

Sie können mehrere SSO-Anbieter gleichzeitig konfigurieren. Benutzer sehen auf der Anmeldeseite Schaltflächen für jeden konfigurierten Anbieter.

## Siehe auch

- [OIDC einrichten](user-management/sso-oidc.md)
- [SAML einrichten](user-management/sso-saml.md)
- [Berechtigungen](user-management/permissions.md)
- [SSL einrichten](installation/ssl-setup.md)

## Lokale und zentrale Abmeldung

**Abmelden** beendet nur die aktuelle Attraccess-Sitzung. **Überall abmelden** fordert zusätzlich den SSO-Anbieter auf, seine Sitzung zu beenden und die Abmeldung an andere Anwendungen weiterzugeben. Der Anbieter entscheidet, welche Anwendungen teilnehmen. Ein Abbruch oder Fehler beim Anbieter stellt die Attraccess-Sitzung niemals wieder her und bestätigt keine Abmeldung von anderen Anwendungen.

Beide Aktionen stehen im Kontomenü und auf angemeldeten Kioskbildschirmen bereit. Bei lokalen Anmeldungen, älteren Sitzungen oder fehlender Abmeldekonfiguration ist die zentrale Abmeldung mit einer Erklärung deaktiviert. Melden Sie sich nach der Einrichtung erneut über SSO an. Die automatische Kioskabmeldung bei Inaktivität bleibt lokal.

Anbieternachrichten beenden nur passende SSO-Sitzungen. Eine sitzungsspezifische Nachricht erhält andere Geräte, lokale Sitzungen, API-Tokens und andere Anbieteridentitäten. Eine benutzerweite Nachricht beendet nur Sitzungen dieser Anbieteridentität. Die bestehenden Provisioning-Abmelde-APIs behalten ihr kontoweites Verhalten.

Die konfigurierte Anwendungs-URL bestimmt die öffentlichen API-Callbacks. Liegt das Frontend auf einem anderen Host, tragen Sie dessen vertrauenswürdige öffentliche URL unter **Einstellungen → Allgemein** als [separate Adresse der Weboberfläche](settings/overview.md#adresse-uploads-und-bild-cache) ein. Abgeschlossene Austauschvorgänge kehren zu dessen Startseite zurück. Registrieren Sie die exakten API-URLs aus dem Anbieterformular. Vom Client vorgegebene Rücksprungziele werden nicht akzeptiert.
