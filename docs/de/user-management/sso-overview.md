# Single Sign-on (SSO)

<!-- llms-description: Wie sich Personen per OIDC oder SAML mit dem Konto ihrer Organisation anmelden, Gruppen zu Rollen werden, bestehende Konten verknüpft und alle abgemeldet werden. -->

Mit Single Sign-on nutzen Personen das Konto, das sie bei Ihrer Organisation schon haben, etwa an der Hochschule oder im Unternehmen. Sie brauchen kein zusätzliches Passwort für Attraccess, und Sie müssen keine Konten von Hand anlegen.

> [!NOTE]
> Single Sign-on braucht das Modul **SSO** (`sso`) in Ihrer Lizenz. Solange es fehlt oder [ausgeschaltet](settings/overview.md#module) ist, kann sich niemand damit anmelden, und verknüpfte Personen nutzen **Passwort vergessen?** und ihr Passwort.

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
> Wenn Sie [einen Dienst löschen](user-management/sso-overview.md#einen-dienst-löschen), wählen Sie, was mit den Personen geschieht, die sich damit anmelden.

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
- Sendet Ihr Dienst eine leere Gruppenliste, verliert die Person alle Rollen, die sie über diesen Dienst erhalten hat. Sendet er gar keine Gruppenliste, ändert sich nichts.
- Rollen, die Sie von Hand gegeben haben, bleiben unberührt.
- Groß- und Kleinschreibung und Sonderzeichen spielen keine Rolle: `Laser-Team` und `laserteam` sind dasselbe.

## Kontoverknüpfung

Jemand hat schon ein Attraccess-Konto und meldet sich zum ersten Mal per SSO mit derselben E-Mail-Adresse an. Attraccess fragt dann einmal nach dem **bisherigen Attraccess-Passwort**, damit niemand ein fremdes Konto übernehmen kann.

1. Geben Sie im Fenster **Kontoverknüpfung erforderlich** das Passwort ein.
2. Klicken Sie auf **Konto verknüpfen**.

Danach meldet sich die Person nur noch per SSO an; das alte Passwort wird entfernt.

- **Noch kein Passwort?** Legen Sie zuerst auf der Anmeldeseite über **Passwort vergessen?** eines fest.
- **Dreimal falsch oder zehn Minuten vorbei?** Melden Sie sich erneut per SSO an, dann öffnet sich ein neues Fenster.
- Ein Konto lässt sich nur mit einem Dienst verknüpfen. Ist es schon verknüpft, muss es eine Administratorin oder ein Administrator zuerst [von SSO trennen](user-management/sso-overview.md#eine-person-trennen).
- Standardmäßig verknüpft Attraccess ein Konto nie allein über die E-Mail-Adresse mit einem neuen Dienst. Für OIDC-Dienste können Sie es [erlauben](user-management/sso-overview.md#Über-bestätigte-e-mail-verknüpfen).

### Über bestätigte E-Mail verknüpfen

Für einen OIDC-Anbieter können Sie **Bestehende Konten über bestätigte E-Mail verknüpfen** einschalten (Anbieter bearbeiten, Abschnitt **Bestehende Konten verknüpfen**). Ein Konto wird dann bei der ersten SSO-Anmeldung ohne Passwort verknüpft, wenn der Anbieter für dessen E-Mail-Adresse `email_verified=true` sendet. Das gilt auch für eingeladene oder importierte Personen, die ihre Einladung nie angenommen haben. Sie können deren Zugänge also schon vor der ersten Anmeldung vorbereiten. Danach wird das Konto an der Benutzer-ID des Anbieters erkannt; eine spätere Änderung der E-Mail-Adresse spielt keine Rolle.

- Schalten Sie es nur ein, wenn der Anbieter `email_verified=true` ausschließlich für Adressen sendet, die der Person nachweislich gehören. Wer die Adresse beim Anbieter kontrolliert, erhält das Konto.
- Nicht so verknüpft werden deaktivierte Konten, Konten mit Zwei-Faktor-Authentifizierung, Konten mit einer Berechtigung zum Verwalten von Benutzern oder System und Konten, deren E-Mail-Adresse nie bestätigt wurde, die aber ein Passwort, einen Passkey oder ein API-Token haben. Sie brauchen weiterhin das Passwort.
- Das lokale Passwort wird entfernt, offene Einladungs- und Rücksetzlinks werden ungültig, und offene Sitzungen enden.
- Das Audit-Protokoll hält jede Verknüpfung fest.

**Identitätsanbieter wechseln:** Schalten Sie zusätzlich **Auch Konten übernehmen, die mit einer anderen SSO-Identität verknüpft sind** ein. Konten des bisherigen Anbieters ziehen dann bei der ersten Anmeldung mit dem neuen um. Sie verlieren die Rollen, die der bisherige Anbieter vergeben hat; richten Sie deshalb zuerst die Rollenzuordnungen des neuen Anbieters ein. Dessen Issuer muss vom Server aus über HTTPS erreichbar sein; sonst klappt die Anmeldung zwar, aber Gruppen im ID-Token werden ignoriert. Behalten Sie ein Administratorkonto mit Passwort: Administratoren werden nicht übernommen. Um eines umzuziehen, lassen Sie einen anderen Administrator die Verwaltungsrollen entziehen, melden Sie sich mit dem neuen Anbieter an und lassen Sie sich die Rollen wieder geben. Schalten Sie die Option aus, wenn alle umgezogen sind; sonst könnte jemand, der die E-Mail-Adresse eines früheren Mitglieds erhält, dessen Konto übernehmen.

## Einen Dienst löschen

1. Öffnen Sie **Einstellungen** > **Single Sign-on**.
2. Öffnen Sie das Menü des Dienstes und wählen Sie **Löschen**.
3. Melden sich Personen damit an, wählen Sie, was mit ihnen geschieht.
4. Haben Personen, die bleiben, Rollen von diesem Dienst, wählen Sie, was damit geschieht.
5. Klicken Sie auf **Löschen**.

Für die Personen:

- **Benutzer behalten**: Die Konten werden vom Dienst getrennt. Alle erhalten eine E-Mail mit einem Link, um ein Passwort festzulegen. Der Link gilt 24 Stunden; danach schickt **Passwort vergessen?** auf der Anmeldeseite einen neuen. Deaktivierte Konten erhalten keine E-Mail.
- **Benutzer löschen**: Die Konten werden wie [jedes andere Konto](user-management/overview.md#benutzer-löschen) gelöscht. Das lässt sich nicht rückgängig machen. Sie brauchen zusätzlich die Berechtigung **Benutzer löschen**.
  - Manche Konten bleiben erhalten und werden stattdessen getrennt: Ihr eigenes, der letzte Administrator, Personen mit Berechtigungen, die Ihnen fehlen, und Personen mit einer laufenden Sitzung an einer Maschine. Das Fenster nennt die Anzahl, bevor Sie löschen; danach sagt eine Meldung, wie viele behalten wurden und warum.

Ist [E-Mail](setup/smtp-email.md) nicht eingerichtet, werden keine E-Mails versendet und eine Administratorin oder ein Administrator muss die Passwörter setzen. Einen Dienst, mit dem sich Ihr eigenes Konto anmeldet, können Sie dann nicht löschen: Richten Sie zuerst E-Mail ein oder verwenden Sie ein anderes Administratorkonto.

Für die Rollen:

- **Als manuelle Rollen behalten**: Die Personen behalten diese Rollen. Sie können sie später von Hand entziehen, außer **Benutzer** und **Administrator**.
- **Rollen löschen**: Die Personen verlieren diese Rollen sofort. Von Hand erhaltene Rollen bleiben bestehen.
  - Sie brauchen zusätzlich die Berechtigung **Benutzerrollen verwalten** und alle Berechtigungen dieser Rollen.
  - Der letzte Administrator behält die Rolle **Administrator**, als manuelle Rolle.
  - Haben zwei Dienste jemandem dieselbe Rolle gegeben und Sie löschen den ersten samt Rollen, gibt der zweite sie bei der nächsten Anmeldung darüber wieder.

## Eine Person trennen

Um eine Person von Single Sign-on auf ein Passwort umzustellen, öffnen Sie sie unter **Benutzer** und klicken bei **SSO** auf **Trennen** (auf einem schmalen Bildschirm öffnen Sie die Kachel **SSO** und klicken auf **SSO trennen**). Das geht bei bestehenden und bei gelöschten Diensten. Solange das Modul SSO fehlt oder ausgeschaltet ist, wird die Verknüpfung nicht angezeigt: Die Person meldet sich dann ohnehin mit einem Passwort an, und die Verknüpfung gilt wieder, sobald das Modul zurück ist.

- Sie brauchen die Berechtigung **Benutzer bearbeiten** und alle Berechtigungen der Person.
- Hat der Dienst ihr Rollen gegeben, wählen Sie, ob sie bleiben oder entfernt werden. Zum Entfernen gelten dieselben Bedingungen wie beim Löschen eines Dienstes.
- Die Person erhält eine E-Mail mit einem Link, um ein Passwort festzulegen; ein deaktiviertes Konto erhält keine. Ist E-Mail nicht eingerichtet, setzen Sie das Passwort für sie.
- Solange der Dienst besteht, wird sie abgemeldet. Danach klappt die Anmeldung über den Dienst erst wieder, wenn sie das Konto neu verknüpft.
- Das eigene Konto können Sie nur trennen, wenn E-Mail eingerichtet ist.

## Auch beim Dienst abmelden

**Abmelden** beendet nur die Sitzung in Attraccess. **Überall abmelden** meldet die Person auch beim Anmeldedienst ab, der sie dann von weiteren Anwendungen abmelden kann. Das ist an gemeinsam genutzten Computern wichtig: Sonst kann die nächste Person den Dienst mit dem fremden Konto weiter benutzen.

**Überall abmelden** ist ausgegraut, wenn sich die Person mit einem Passwort angemeldet hat oder der Dienst nicht dafür eingerichtet ist: siehe [OIDC](user-management/sso-oidc.md#zentrale-abmeldung-mit-oidc) und [SAML](user-management/sso-saml.md#zentrale-abmeldung-mit-saml). Nach dem Einrichten muss man sich einmal neu anmelden.

## Kontoänderungen bestätigen

Wer SSO nutzt und die eigene E-Mail-Adresse ändert oder einen Passkey hinzufügt, meldet sich zur Bestätigung erneut beim Dienst an. Dafür müssen Sie nichts einrichten.

## Siehe auch

- [Rollen und Berechtigungen](user-management/permissions.md)
- [Cookie-Einstellungen, die SSO beeinflussen](settings/security.md)
