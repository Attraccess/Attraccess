# Reader koppeln

<!-- llms-description: Einen Attractap-Reader per Code oder Farben koppeln, austauschen oder entfernen, dazu Datensicherung, Reverse-Proxys und Hilfe bei abgelehntem Code. -->

Ein neuer Reader muss **einmal** von einem Administrator freigegeben werden. Danach findet er seinen Server von selbst und spricht verschlüsselt mit ihm. Ohne diese Freigabe kann niemand einen Reader hinzufügen.

```mermaid
sequenceDiagram
  accTitle: Einen Reader koppeln
  actor A as Sie
  participant R as Reader
  participant S as Attraccess
  R->>S: Ich bin neu hier
  R->>A: Zeigt einen Code
  A->>S: Code eingeben und freigeben
  S->>R: Willkommen, hier ist das Zertifikat
  Note over R,S: Ab jetzt nur noch verschlüsselt
```

## Neuen Reader koppeln

Sie brauchen die Berechtigung **Ressourcen bearbeiten**. Der Reader muss [sein Netzwerk und Ihren Server](attractap/setup.md#schritt-1-pin-netzwerk-und-server-einstellen) schon kennen.

1. **Scannen Sie den QR-Code** am Reader mit dem Handy, und melden Sie sich an. Oder öffnen Sie **Geräte** > **Attractap (RFID-Terminal)**, und klicken Sie unter **Nicht gekoppelt** neben dem Reader auf **Koppeln**.
2. Geben Sie den Code vom Reader ein, falls er noch nicht dasteht, und klicken Sie auf **Weiter**.
3. Wählen Sie, ob es **ein neuer Reader** ist oder ob er einen vorhandenen übernimmt.
4. Geben Sie ihm bei Bedarf einen Namen, und klicken Sie auf **Freigeben**.

Der Reader zeigt kurz einen grünen Haken. Danach öffnen sich seine Einstellungen, damit Sie [seine Maschinen auswählen](attractap/setup.md#schritt-3-ressourcen-dem-reader-zuweisen) können.

![Die Reader-Seite mit zwei neuen Readern unter „Nicht gekoppelt“](../../_media/app/de/attractap-readers-waiting.webp)

![Der Dialog mit Code, Art des Readers und Name](../../_media/app/de/attractap-pair-code.webp)

Der Code wechselt alle 30 Sekunden. Der vorige gilt noch kurze Zeit weiter. Gibt niemand den Reader innerhalb von 10 Minuten frei, beginnt er einfach mit einem neuen Code von vorn.

> [!WARNING]
> Wird ein richtig abgelesener Code **immer wieder** abgelehnt, könnte sich jemand in Ihr Netzwerk eingeschaltet haben. Geben Sie nichts frei, bevor Sie das geprüft haben.

### Lite-Reader: LED-Muster

Ein Lite hat keinen Bildschirm. Er zeigt **acht Farben** auf seinem Ring:

1. Klicken Sie neben dem Lite-Reader auf **Koppeln**.
2. Suchen Sie den **blinkenden** Teil des Rings. Das ist Nummer 1. Lesen Sie im Uhrzeigersinn weiter.
3. Vergleichen Sie alle acht Farben mit denen in Attraccess, und klicken Sie erst dann auf **Freigeben**.

![Die acht Farben zum Vergleichen mit dem Ring am Reader](../../_media/app/de/attractap-pair-lite.webp)

Leuchtet der ganze Ring langsam auf und ab in **Weiß**, gibt es noch keine Farben zu vergleichen. Warten Sie einen Moment. Nach der Freigabe blinkt er grün; rot heißt, dass es nicht geklappt hat. Alle Lichtsignale: [LED-Anleitung](attractap/led-guide.md).

Auch eine [BLE Bridge](attractap/ble-bridge.md) hat keinen Bildschirm. Ihr Code steht im Einrichtungsdialog im Tab **Server**.

## Kopplung entfernen, erneut koppeln

Öffnen Sie die Einstellungen des Readers (**⋮** > **Bearbeiten**) und dort den Tab **Kopplung**. Diese Schaltflächen wirken sofort, ohne Speichern.

![Der Tab Kopplung mit den Schaltflächen Erneut koppeln und Kopplung entfernen](../../_media/app/de/attractap-reader-pairing.webp)

| Das möchten Sie                                                      | So geht es                                                                                                                                               |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Einen defekten Reader austauschen oder einen zurückgesetzten koppeln | **Erneut koppeln**, dann den Code des neuen Readers eingeben. Name, Maschinen und Einstellungen bleiben. Der alte Reader funktioniert nicht mehr.        |
| Einen Reader sperren, zum Beispiel weil er gestohlen wurde           | **Kopplung entfernen**. Er wird innerhalb einer Sekunde getrennt und kommt nur mit einer neuen Freigabe zurück. Er steht dann unter **Nicht gekoppelt**. |
| Sehen, wer ihn wann gekoppelt oder entfernt hat                      | **Verlauf** im selben Tab                                                                                                                                |

## Sicherheit

### Einfaches HTTP

Öffnen Sie Attraccess zum Koppeln über HTTPS. Bei einfachem HTTP warnt Sie der Dialog: Jemand in Ihrem Netzwerk könnte Ihnen einen falschen Code zeigen und einen eigenen Reader unterschieben.

### Sichere Reader

Reader mit besonderem Schutz gegen Manipulation zeigen im Tab **Kopplung** **Gesichert** oder **Nicht gesichert** und alles, was nicht passt. Die meisten Werkstätten brauchen das nicht. Für wen es sich lohnt: [Reader-Sicherheit](attractap/reader-security.md#brauche-ich-das).

## Betrieb

Dieser Teil ist für die Person, die den Server betreibt.

### Datensicherung

**Sichern Sie die Datenbank und den Speicherordner immer zusammen.** Die Schlüssel Ihrer Installation sind mit einem Schlüssel aus dem [Hauptgeheimnis](settings/security.md#hauptgeheimnis) verschlüsselt, das im Speicherordner liegt. Geht es verloren, muss jeder Reader neu gekoppelt werden. [Ändern Sie das Hauptgeheimnis](settings/security.md#hauptgeheimnis-ändern), bleiben die Reader gekoppelt.

### Reverse-Proxys

- Der Proxy muss WebSocket-Verbindungen **samt dem Header `Sec-WebSocket-Protocol`** in beide Richtungen durchreichen. Sonst meldet der Reader **Proxy-Einstellung fehlt** oder **Sichere Verbindung scheitert**. Eine fertige Einstellung für nginx: [SSL-Einrichtung](installation/ssl-setup.md#nginx). Weitere Ursachen: [Verbindungshilfe](attractap/connection-help.md).
- Stellen Sie unter **Einstellungen → Sicherheit** die [vertrauenswürdigen Proxys](settings/security.md#reverse-proxies-und-die-echte-client-ip) ein. Kopplungsversuche sind pro Adresse begrenzt, und ohne diese Einstellung zählen alle Reader als einer.

### Mehrere Server-Instanzen

Betreiben Sie mehr als eine Instanz der API, setzen Sie für alle [`VALKEY_URL`](installation/environment-variables.md). Nur dann kann ein Reader an einer Instanz warten, während Sie ihn an einer anderen freigeben.

### Nach dem Upgrade: jeder Reader koppelt neu

Aktualisieren Sie von einer sehr alten Version, deren Reader sich noch mit einem Token angemeldet haben, ist die Liste der Reader danach leer. Karten, Benutzer und Maschinen sind noch da.

1. Warten Sie einige Minuten. Die Reader laden zuerst von selbst ihre neue Firmware.
2. Koppeln Sie jeden Reader wie oben beschrieben.
3. Weisen Sie ihm seine [Maschinen und Türen](attractap/setup.md#schritt-3-ressourcen-dem-reader-zuweisen) wieder zu, und prüfen Sie, [welche Reader Karten beschreiben dürfen](attractap/rfid-cards.md#welche-reader-karten-registrieren-und-zurücksetzen-dürfen).

Zeigt ein Reader nie einen Code, [installieren Sie seine Firmware per USB](attractap/setup.md#schritt-1-pin-netzwerk-und-server-einstellen).

Technische Einzelheiten zu Codes, Grenzen und Verbindung stehen unter [Attractap-Interna](developer/attractap-internals.md).
