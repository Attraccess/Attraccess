# SAML einrichten

<!-- llms-description: So legen Sie einen SAML-SSO-Anbieter an und konfigurieren ihn, inklusive Service-Provider-Metadaten und Test der Anmeldung. -->

SAML (Security Assertion Markup Language) wird häufig in Unternehmens- und Bildungsumgebungen eingesetzt.

## Voraussetzungen

- [HTTPS konfiguriert](installation/ssl-setup.md)
- Ein SAML-fähiger Identity Provider
- Berechtigung **Systemkonfiguration verwalten**

Attraccess muss über HTTPS erreichbar sein, auch bei lokalen Installationen. Eine
SAML-Anmeldung ist mit dem Cookie `__Host-saml-login` (`Secure`, `HttpOnly`,
`SameSite=None`, 10 Minuten gültig) an den Browser gebunden, der sie gestartet hat.
Browser behalten `Secure`-Cookies nur auf HTTPS-Seiten (und `localhost`), daher schlägt
die SAML-Anmeldung über unverschlüsseltes HTTP fehl.

## So funktioniert die Anmeldung

- **Die Anmeldung muss in Attraccess beginnen**, mit der Anbieter-Schaltfläche auf der
  Anmeldeseite. Attraccess akzeptiert eine Assertion nur als Antwort auf eine
  Anmeldeanfrage, die dieser Browser gestartet hat, und nur einmal. Eine beim Identity
  Provider gestartete Anmeldung (IdP-initiiertes SSO, zum Beispiel App-Kacheln oder
  „Meine Apps“-Portale) wird abgelehnt.
- **Eine offene Anmeldung läuft nach 10 Minuten ab.** Wer im selben Browser eine zweite
  SAML-Anmeldung startet, bricht die erste ab; schließen Sie die Anmeldung im neuesten Tab ab.
- **Der Identity Provider muss `RelayState` unverändert zurückgeben und mit
  `InResponseTo` antworten.** Standardkonforme SAML-2.0-Identity-Provider tun das bei einer vom
  Service Provider gestarteten Anmeldung. Attraccess sendet als `RelayState` einen
  Zufallswert, keine Adresse.
- Nach der Anmeldung kehren Sie zu der Seite zurück, auf der Sie die Anmeldung gestartet haben.

> [!NOTE]
> Schlägt jede SAML-Anmeldung direkt nach der Rückkehr vom Identity Provider fehl (die API
> protokolliert `Rejected SAML response: …`), prüfen Sie, ob der Identity Provider
> `InResponseTo` in die signierte Assertion (`SubjectConfirmationData`) schreibt oder die
> ganze Antwort signiert. Ein `InResponseTo`, das nur in einer unsignierten Antwort steht,
> wird nicht akzeptiert.

## Anbieter anlegen

1. Öffnen Sie **Einstellungen** in der Seitenleiste und wählen Sie den Bereich **Single Sign-on**
2. Klicken Sie auf **Neuen Anbieter hinzufügen**
3. Wählen Sie **SAML** als Typ
4. Geben Sie einen Namen für den Anbieter ein

## Konfiguration

| Feld            | Beschreibung                                                  |
| --------------- | ------------------------------------------------------------- |
| **Entry Point** | SSO-URL des Identity Providers                                |
| **Issuer**      | Service Provider Identifier (Ihre Attraccess-URL)             |
| **Zertifikat**  | Signaturzertifikat des Identity Providers (X.509, PEM-Format) |

### Signaturoptionen

| Option                            | Standard | Beschreibung                            |
| --------------------------------- | -------- | --------------------------------------- |
| **Request signieren**             | Aus      | AuthnRequest an den IdP signieren       |
| **Signierte Assertions erwarten** | Ein      | IdP muss Assertions signieren           |
| **Signierte Responses erwarten**  | Ein      | IdP muss die gesamte Response signieren |
| **Authentifizierung erzwingen**   | Aus      | Bei jedem Login erneut authentifizieren |

> [!NOTE]
> Wenn **Request signieren** aktiviert ist, müssen Sie zusätzlich ein SP-Signaturzertifikat und einen privaten Schlüssel angeben.

### E-Mail-Attribut

Geben Sie die SAML-Attributnamen an, die die E-Mail-Adresse enthalten. Mehrere Werte sind möglich (einer pro Zeile).

Häufige Attributnamen:

- `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress`
- `email`
- `mail`

### Provisioning-Secret

Optional können Sie ein Provisioning-Secret festlegen. Damit kann Ihr Identity Provider über die Provisioning-API Benutzer und Berechtigungen in Attraccess verwalten.

### Namensattribute

Optional legen Sie einen **Vorname-Claim-Pfad** und **Nachname-Claim-Pfad** mit den SAML-Attributnamen für Vor- und Nachnamen fest. Ohne Angabe liest Attraccess `givenName` / `surname` sowie die Claim-URIs `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname` und `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname`. Namen werden beim Anlegen des Kontos gesetzt und bei jeder Anmeldung synchronisiert; ein fehlendes oder leeres Attribut lässt den gespeicherten Namen unverändert. Die Namen von SSO-Benutzern sind in Attraccess schreibgeschützt.

### Rollen-Attributschlüssel

Standardmäßig liest Attraccess Rollen aus den Attributen `roles`, `role`, `groups`, `group`, `memberof` sowie den Microsoft/ADFS-Claim-URIs `http://schemas.microsoft.com/ws/2008/06/identity/claims/groups`, `http://schemas.microsoft.com/ws/2008/06/identity/claims/role` und `http://schemas.xmlsoap.org/claims/group`. Um andere Attribute zu lesen, fügen Sie sie unter **Rollen-Attributschlüssel** einzeln hinzu (höchstens 20, je bis zu 256 Zeichen, ohne Kommas; Groß-/Kleinschreibung wird ignoriert). Das Ändern dieser Einstellung erfordert die Berechtigung `users.roles.manage`.

> **Eigene Schlüssel ersetzen die Standardwerte.** Sobald Schlüssel gesetzt sind, werden nur diese Attribute gelesen. Ist eines davon in der Assertion vorhanden, werden Rollen, die nur aus einem Standardattribut stammten (z. B. `groups`), beim nächsten Login entfernt. Ist keines vorhanden, bleiben vorhandene Rollen erhalten; ist eines vorhanden, aber leer, werden die SSO-Rollen dieses Anbieters entfernt. Leeren Sie das Feld, um zu den Standardwerten zurückzukehren.

### Berechtigungszuordnung

Wie bei [OIDC](user-management/sso-oidc.md) können Sie SAML-Rollen den Attraccess-Berechtigungen zuordnen.

### Kontobindung

SAML-Identitäten sind pro Anbieter gebunden: Ein Benutzer wird über die Kombination aus SAML-Anbieter und NameID erkannt. Dieselbe NameID eines anderen SAML-Anbieters führt daher nie zur Anmeldung an diesem Konto. Konfigurieren Sie Ihren Identity Provider so, dass er eine persistente NameID sendet: Eine transiente NameID ändert sich bei jeder Anmeldung, sodass der Benutzer nicht wiedererkannt würde.

Gehört die E-Mail-Adresse einer SAML-Anmeldung zu einem bestehenden Konto, das nicht an diesen Anbieter gebunden ist, muss der Benutzer zuerst die [Kontoverknüpfung](user-management/sso-overview.md#kontoverknüpfung) mit dem lokalen Passwort des Kontos bestätigen. Das gilt auch für früher per SAML angelegte Konten, die beim Update nicht gebunden werden konnten. Die Verknüpfung entfernt das lokale Passwort; danach ist die Anmeldung nur noch über SSO möglich.

- Ein Konto kann nur mit einem SSO-Anbieter verknüpft werden. Ist das Konto bereits an einen anderen Anbieter gebunden, wird die Aufforderung zur Verknüpfung angezeigt, die Bestätigung schlägt aber fehl (`SSO_ALREADY_LINKED`).
- Konten ohne lokales Passwort (zum Beispiel früher per SAML angelegte Konten) können die Verknüpfung nicht bestätigen. Solange das Konto an keinen SSO-Anbieter gebunden ist, kann der Benutzer über „Passwort vergessen“ ein Passwort festlegen, oder ein Administrator legt eines fest.

> [!WARNING]
> **Hinweis zum Update:** Beim Update werden bestehende SAML-Benutzer automatisch an ihren Anbieter gebunden: anhand früherer SAML-Sitzungen oder, wenn es nur einen SAML-Anbieter gibt, an diesen. Benutzer, die sich nicht eindeutig zuordnen lassen (zum Beispiel mehrere SAML-Anbieter und keine Sitzungshistorie), werden nicht gebunden und sehen bei der nächsten SAML-Anmeldung die Aufforderung zur Kontoverknüpfung, die ein lokales Passwort voraussetzt (siehe oben). Konten, die eine frühere Version fälschlich an einen OIDC-Anbieter gebunden hat, werden nur umgestellt, wenn das nachweisbar ist; andernfalls sehen sie bei der SAML-Anmeldung die Aufforderung zur Verknüpfung, deren Bestätigung mit `SSO_ALREADY_LINKED` fehlschlägt. Ihre Bindung muss derzeit ein Administrator direkt in der Datenbank korrigieren.

## Service Provider Metadaten

Konfigurieren Sie Ihren SAML-Identity-Provider mit diesen Werten:

| Feld                   | Wert                                                           |
| ---------------------- | -------------------------------------------------------------- |
| **ACS URL (Callback)** | `https://ihre-url.de/api/auth/sso/SAML/{provider-id}/callback` |
| **Entity ID / Issuer** | Ihre Attraccess-URL                                            |
| **Binding**            | HTTP-POST                                                      |

## Testen

Starten Sie den Test in Attraccess: Eine Anmeldung aus dem Portal des Identity Providers wird abgelehnt.

1. Melden Sie sich ab
2. Klicken Sie auf der Anmeldeseite auf die SAML-Anbieter-Schaltfläche
3. Authentifizieren Sie sich beim Identity Provider
4. Sie werden automatisch zurück zu Attraccess geleitet

## Siehe auch

- [SSO Überblick](user-management/sso-overview.md)
- [OIDC einrichten](user-management/sso-oidc.md)
- [Berechtigungen](user-management/permissions.md)

## SAML Single Logout

Hinterlegen Sie die **Entity-ID des Identitätsanbieters** getrennt vom bisherigen **Service-Provider-Issuer**. Konfigurieren Sie die **Abmelde-URL** des Anbieters, dessen Signaturzertifikat sowie Signaturzertifikat und privaten Schlüssel von Attraccess. Der private Schlüssel wird verschlüsselt gespeichert. Jede Abmeldenachricht erfordert eine Signatur, auch wenn Signaturoptionen für die Anmeldung deaktiviert sind.

Registrieren Sie `API_ORIGIN/api/auth/sso/SAML/PROVIDER_ID/slo` als SP-SingleLogoutService-URL für **HTTP-Redirect** und **HTTP-POST**. Verwenden Sie die exakte API-URL aus dem Anbieterformular. Hinterlegen Sie das Attraccess-Signaturzertifikat als vertrauenswürdig beim Anbieter. Attraccess sendet signierte Redirect-Anfragen und -Antworten und akzeptiert signierte Redirect- und POST-Nachrichten. SOAP- und Artifact-Bindings werden nicht unterstützt.

**Überall abmelden** überträgt die ursprüngliche NameID mit Format und Qualifiern sowie alle erfassten SessionIndex-Werte. Ältere Sitzungen benötigen eine neue SSO-Anmeldung. Ohne Signaturmaterial oder nutzbare Sitzungszuordnung bleibt die zentrale Abmeldung deaktiviert; die lokale Abmeldung funktioniert weiterhin.

Eingehende Anfragen müssen zu IdP-Issuer und Zieladresse passen und aktuelle Zeitstempel enthalten. Sie beenden passende NameID-Identitäten einschließlich Qualifiern, begrenzt durch gegebenenfalls mitgelieferte SessionIndex-Werte. Ohne SessionIndex werden alle Sitzungen dieser Anbieteridentität beendet. Antworten müssen zu einer offenen, gültigen Anfrage passen und werden einmalig verbraucht. Wiederholte Anfragen, unsignierte Nachrichten, ungültige Signaturen und falsche Zieladressen werden abgelehnt. Teilweise oder fehlgeschlagene Anbieterabmeldungen werden angezeigt, ohne lokale Sitzungen wiederherzustellen oder eine Abmeldung von anderen Anwendungen zu behaupten.
