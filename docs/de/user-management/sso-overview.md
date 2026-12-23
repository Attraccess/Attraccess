# Single Sign-on (SSO)

<!-- llms-description: Wie sich Personen per OIDC oder SAML mit dem Konto ihrer Organisation anmelden, Gruppen zu Rollen werden, bestehende Konten verknüpft und alle abgemeldet werden. -->

Mit Single Sign-on nutzen Personen das Konto, das sie bei Ihrer Organisation schon haben, etwa an der Hochschule oder im Unternehmen. Sie brauchen kein zusätzliches Passwort für Attraccess, und Sie müssen keine Konten von Hand anlegen.

Das lohnt sich, wenn Ihre Organisation schon so einen Anmeldedienst hat. Für einen Verein oder kleinen Makerspace machen [Einladungen](user-management/creating-users.md) viel weniger Arbeit.

![Anmeldeseite mit einer Schaltfläche für das Konto der Organisation](../../_media/app/de/sso-login.webp)

## So funktioniert es

```mermaid
sequenceDiagram
  accTitle: Anmeldung mit Single Sign-on
  participant P as Person
  participant A as Attraccess
  participant S as Anmeldedienst
  P->>A: Klickt auf „Anmelden mit ...“
  A->>S: Schickt die Person dorthin
  P->>S: Meldet sich wie gewohnt an
  S->>A: Bestätigt Name, E-Mail und Gruppen
  A->>P: Angemeldet, Rollen aktualisiert
```

Bei der ersten Anmeldung legt Attraccess das Konto an. Bei jeder Anmeldung aktualisiert es Namen und Rollen.

## Einrichten

Sie brauchen:

- eine Lizenz, die das Modul **SSO** enthält
- die Berechtigung **SSO verwalten**
- [HTTPS](installation/ssl-setup.md) für Ihre Attraccess-Adresse
- Zugang zu den Einstellungen Ihres Anmeldedienstes

Attraccess spricht dafür zwei Sprachen. Bietet Ihr Dienst beide an, nehmen Sie **OIDC**: Das ist einfacher einzurichten.

| Ihr Dienst                                       | Anleitung                                      |
| ------------------------------------------------ | ---------------------------------------------- |
| Authentik, Keycloak, Microsoft Entra ID, Google  | [OIDC einrichten](user-management/sso-oidc.md) |
| Shibboleth, ADFS und andere Dienste nur mit SAML | [SAML einrichten](user-management/sso-saml.md) |

Sie können mehrere Dienste hinzufügen. Jeder erhält auf der Anmeldeseite eine eigene Schaltfläche.

![Liste der Anmeldedienste in den Einstellungen](../../_media/app/de/sso-providers.webp)

> [!WARNING]
> Wenn Sie [einen Dienst löschen](user-management/sso-overview.md#einen-dienst-löschen), kann sich niemand mehr damit anmelden.

## Berechtigungszuordnung

Gruppen oder Rollen aus Ihrem Anmeldedienst können in Attraccess [Rollen](user-management/permissions.md) geben.

```mermaid
flowchart LR
  accTitle: Von der Gruppe zur Rolle
  G["Gruppe laser-team in Ihrem Anmeldedienst"] --> M["Rollenzuordnung"] --> R["Rolle Ressourcen-Verwalter in Attraccess"]
```

![Eine Rollenzuordnung hinzufügen](../../_media/app/de/sso-role-mapping.webp)

1. Öffnen Sie **Einstellungen** > **Single Sign-on** und bearbeiten Sie den Dienst.
2. Klicken Sie unter **Rollenzuordnungen** auf **Zuordnung hinzufügen**.
3. Wählen Sie die **Attraccess-Rolle** und geben Sie unter **IdP-Gruppe / -Rolle** die Gruppe oder Rolle genau so ein, wie Ihr Dienst sie sendet.
4. Klicken Sie auf **Zuordnung hinzufügen** und speichern Sie den Dienst.

Gut zu wissen:

- Personen erhalten die Rolle bei der nächsten Anmeldung und verlieren sie wieder, wenn sie nicht mehr in der Gruppe sind.
- Rollen, die Sie von Hand gegeben haben, bleiben unberührt.
- Groß- und Kleinschreibung und Sonderzeichen spielen keine Rolle: `Laser-Team` und `laserteam` sind dasselbe.

## Kontoverknüpfung

Jemand hat schon ein Attraccess-Konto und meldet sich zum ersten Mal per SSO mit derselben E-Mail-Adresse an. Attraccess fragt dann einmal nach dem **bisherigen Attraccess-Passwort**, damit niemand ein fremdes Konto übernehmen kann.

1. Geben Sie im Fenster **Kontoverknüpfung erforderlich** das Passwort ein.
2. Klicken Sie auf **Konto verknüpfen**.

Danach meldet sich die Person nur noch per SSO an; das alte Passwort wird entfernt.

- **Noch kein Passwort?** Legen Sie zuerst auf der Anmeldeseite über **Passwort vergessen?** eines fest.
- **Dreimal falsch oder zehn Minuten vorbei?** Melden Sie sich erneut per SSO an, dann öffnet sich ein neues Fenster.
- Ein Konto lässt sich nur mit einem Dienst verknüpfen.

## Einen Dienst löschen

1. Öffnen Sie **Einstellungen** > **Single Sign-on**.
2. Öffnen Sie das Menü des Dienstes und wählen Sie **Löschen**.
3. Haben Personen Rollen von diesem Dienst, wählen Sie, was damit geschieht, und klicken Sie auf **Löschen**.

| Auswahl                          | Was passiert                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Als manuelle Rollen behalten** | Niemand verliert Zugriff. Sie können die Rollen später von Hand entziehen.                     |
| **Rollen löschen**               | Die Personen verlieren diese Rollen sofort. Auf anderem Weg erhaltene Rollen bleiben bestehen. |

- Für **Rollen löschen** brauchen Sie zusätzlich die Berechtigung **Benutzerrollen verwalten** und alle Berechtigungen dieser Rollen.
- Der letzte Administrator behält die Rolle **Administrator**, als manuelle Rolle.
- Haben zwei Dienste jemandem dieselbe Rolle gegeben und Sie löschen den ersten samt Rollen, gibt der zweite sie bei der nächsten Synchronisierung wieder.

## Auch beim Dienst abmelden

**Abmelden** beendet nur die Sitzung in Attraccess. **Überall abmelden** meldet die Person auch beim Anmeldedienst ab, der sie dann von weiteren Anwendungen abmelden kann. Das ist an gemeinsam genutzten Computern wichtig: Sonst kann die nächste Person den Dienst mit dem fremden Konto weiter benutzen.

**Überall abmelden** ist ausgegraut, wenn sich die Person mit einem Passwort angemeldet hat oder der Dienst nicht dafür eingerichtet ist: siehe [OIDC](user-management/sso-oidc.md#zentrale-abmeldung-mit-oidc) und [SAML](user-management/sso-saml.md#zentrale-abmeldung-mit-saml). Nach dem Einrichten muss man sich einmal neu anmelden.

## Kontoänderungen bestätigen

Wer SSO nutzt und die eigene E-Mail-Adresse ändert oder einen Passkey hinzufügt, meldet sich zur Bestätigung erneut beim Dienst an. Dafür müssen Sie nichts einrichten.

## Siehe auch

- [Rollen und Berechtigungen](user-management/permissions.md)
- [Cookie-Einstellungen, die SSO beeinflussen](settings/security.md)
