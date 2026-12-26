# SAML einrichten

<!-- llms-description: Einen SAML-2.0-Anmeldedienst Schritt für Schritt verbinden, mit Attributen, Signaturen, zentraler Abmeldung und Hilfe, wenn die Anmeldung scheitert. -->

Diese Seite verbindet Attraccess mit einem Anmeldedienst, der SAML 2.0 unterstützt, zum Beispiel Shibboleth oder ADFS. Bietet Ihr Dienst auch OIDC an, nehmen Sie [das](user-management/sso-oidc.md): Es ist einfacher.

## Bevor Sie beginnen

- [HTTPS](installation/ssl-setup.md) ist eingerichtet, auch für Tests. Ohne HTTPS scheitert die Anmeldung mit SAML.
- Sie haben die Berechtigung **SSO verwalten**, und Ihre Lizenz enthält das Modul **SSO**.
- Sie können bei Ihrem Anmeldedienst eine Anwendung (einen „Service Provider“) eintragen.

## Ihren Dienst verbinden

```mermaid
flowchart LR
  accTitle: Reihenfolge der Einrichtung
  A["1. Dienst in Attraccess eintragen"] --> B["2. Attraccess beim Dienst eintragen"] --> C["3. Testen"]
```

### 1. Den Dienst in Attraccess eintragen

1. Öffnen Sie **Einstellungen** > **Single Sign-on** und klicken Sie auf **Anbieter hinzufügen**.
2. Geben Sie einen **Namen** ein. Er steht auf der Schaltfläche der Anmeldeseite.
3. Wählen Sie den Typ **SAML**. Er lässt sich später nicht ändern.
4. Füllen Sie diese Felder aus:

   | Feld                                  | Was Sie eintragen                                                                         |
   | ------------------------------------- | ----------------------------------------------------------------------------------------- |
   | **Entry Point**                       | Die Anmeldeadresse Ihres Dienstes                                                         |
   | **Aussteller**                        | Ein Name für Attraccess bei Ihrem Dienst, meist Ihre Attraccess-Adresse                   |
   | **Zertifikat**                        | Das Signaturzertifikat Ihres Dienstes, ohne die Zeilen BEGIN und END                      |
   | **Entity-ID des Identitätsanbieters** | Der Name Ihres Dienstes. Nötig für die [zentrale Abmeldung](#zentrale-abmeldung-mit-saml) |

5. Klicken Sie auf **Speichern**.

### 2. Attraccess beim Dienst eintragen

Öffnen Sie den gespeicherten Anbieter erneut und kopieren Sie die Adressen unter **Einrichtungsanleitung**.

| Einstellung bei Ihrem Dienst | Wert                                                                  |
| ---------------------------- | --------------------------------------------------------------------- |
| ACS-URL                      | `https://ihre-adresse/api/auth/sso/SAML/<Nummer>/callback`, HTTP-POST |
| Entity-ID / Audience         | Derselbe Text wie im Feld **Aussteller**                              |
| NameID                       | Eine dauerhafte (persistent), die für jede Person gleich bleibt       |
| Attribute                    | E-Mail-Adresse, möglichst auch Vorname, Nachname und Gruppen          |

### 3. Testen

1. Melden Sie sich ab, oder öffnen Sie ein privates Browserfenster.
2. Klicken Sie auf der Anmeldeseite auf **Anmelden mit ...**. Beginnen Sie immer in Attraccess: Der Start über eine App-Kachel Ihres Dienstes wird abgelehnt.
3. Melden Sie sich bei Ihrem Dienst an. Sie kommen angemeldet zu Attraccess zurück.

Als Nächstes [geben Sie Rollen über Gruppen](user-management/sso-overview.md#berechtigungszuordnung).

## Wenn etwas nicht klappt

| Was Sie sehen                                            | Was Sie tun                                                                                                                                                                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Jede Anmeldung scheitert direkt nach der Rückkehr        | Suchen Sie im Protokoll des Servers nach `Rejected SAML response`. Häufige Ursachen: falsches Zertifikat, kein HTTPS, oder der Dienst signiert nicht die ganze Antwort. Er muss `RelayState` unverändert zurückgeben und `InResponseTo` in den signierten Teil schreiben |
| Die Anmeldung scheitert nach einer langen Pause          | Eine begonnene Anmeldung gilt 10 Minuten. Beginnen Sie neu                                                                                                                                                                                                               |
| Die Anmeldung scheitert bei zwei offenen Tabs            | Nur der neueste zählt                                                                                                                                                                                                                                                    |
| Attraccess fragt nach einem Passwort                     | Es gibt schon ein Konto mit dieser E-Mail-Adresse: siehe [Kontoverknüpfung](user-management/sso-overview.md#kontoverknüpfung)                                                                                                                                            |
| Personen werden bei der nächsten Anmeldung nicht erkannt | Der Dienst sendet eine wechselnde NameID (transient). Stellen Sie auf persistent um                                                                                                                                                                                      |

## Alle Einstellungen

### Attribute

Attraccess kennt die üblichen Attributnamen. Füllen Sie diese Felder nur aus, wenn Ihr Dienst andere verwendet.

| Feld                                                          | Gilt, wenn das Feld leer ist                                                                                                            |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **E-Mail-Attributschlüssel**                                  | `email`, `mail` und die Standardnamen. Sie werden auch nach Ihren eigenen geprüft                                                       |
| **Vorname-Attributschlüssel**, **Nachname-Attributschlüssel** | `givenName`, `surname` und die Standardnamen                                                                                            |
| **Rollen-Attributschlüssel**                                  | `roles`, `role`, `groups`, `group`, `memberof` und die Microsoft-Namen                                                                  |
| **Audience (optional)**                                       | Der **Aussteller**. Nur ausfüllen, wenn Ihr Dienst eine andere Audience erwartet; leeren Sie das Feld, damit wieder der Aussteller gilt |

> [!WARNING]
> Eigene **Rollen-Attributschlüssel** ersetzen die Standardwerte. Rollen, die nur aus einem Standardattribut kamen, werden bei der nächsten Anmeldung entzogen. Für dieses Feld brauchen Sie zusätzlich die Berechtigung **Benutzerrollen verwalten**.

### Signaturen

| Schalter                              | Standard | Bedeutung                                                                                                                                                                                                   |
| ------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Signierte Antworten erforderlich**  | An       | Der Dienst muss seine ganze Antwort signieren                                                                                                                                                               |
| **Signierte Assertions erforderlich** | Aus      | Der Dienst muss auch den Teil mit den persönlichen Daten signieren                                                                                                                                          |
| **AuthnRequests signieren**           | Aus      | Attraccess signiert seine Anmeldeanfragen. Braucht **Service-Provider-Zertifikat** und **Service-Provider-Privatschlüssel**. Immer an, solange eine **Abmelde-URL des Identitätsanbieters** eingetragen ist |
| **Erneute Anmeldung erzwingen**       | Aus      | Personen müssen beim Dienst jedes Mal ihr Passwort eingeben                                                                                                                                                 |

Schalten Sie **AuthnRequests signieren** ein, wenn Ihr Dienst nur signierte Anfragen annimmt. Ein hinterlegtes Zertifikat mit Schlüssel allein reicht dafür nicht.

### Provisioning-Secret

Mit einem **SAML-Provisioning-Secret** kann Ihr Dienst über die [API](developer/api-reference.md) Personen abmelden oder löschen und ihre Berechtigungen ändern. Lassen Sie es leer, wenn Sie das nicht nutzen.

Rollen werden nur bei der Anmeldung aktualisiert. Ein Abgleich während der Sitzung ist mit [OIDC](user-management/sso-oidc.md#rollen-während-der-sitzung-abgleichen) möglich.

## Zentrale Abmeldung mit SAML

Für [Überall abmelden](user-management/sso-overview.md#auch-beim-dienst-abmelden):

1. Füllen Sie **Entity-ID des Identitätsanbieters** und **Abmelde-URL des Identitätsanbieters** aus.
2. Tragen Sie **Service-Provider-Zertifikat** und **Service-Provider-Privatschlüssel** ein. Alle Abmeldenachrichten müssen signiert sein. Attraccess signiert dann auch seine Anmeldeanfragen.
3. Speichern Sie, und kopieren Sie die **Single-Logout-Service-URL** aus der **Einrichtungsanleitung**.
4. Tragen Sie diese Adresse bei Ihrem Dienst für HTTP-Redirect und HTTP-POST ein, und lassen Sie den Dienst Ihrem Zertifikat vertrauen.

Wer schon angemeldet ist, muss sich einmal neu anmelden, bevor **Überall abmelden** funktioniert. Die Verfahren SOAP und Artifact werden nicht unterstützt.

## Siehe auch

- [SSO-Überblick](user-management/sso-overview.md)
- [OIDC einrichten](user-management/sso-oidc.md)
- [Rollen und Berechtigungen](user-management/permissions.md)
