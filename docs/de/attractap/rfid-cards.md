# RFID-Karten

<!-- llms-description: RFID-Karten registrieren, aktivieren, deaktivieren und löschen, welche Kartentypen funktionieren, das Risiko von UID-only-Karten und welche Reader Karten beschreiben dürfen. -->

Ihre RFID-Karte ist Ihr Schlüssel für die Reader. Hier steht, wie Sie eine Karte registrieren, was bei Verlust zu tun ist und welche Karten funktionieren.

![Die Liste Ihrer RFID-Karten mit ihrem Status](../../_media/app/de/attractap-cards.webp)

## Eine Karte registrieren

Sie brauchen die Karte und einen eingeschalteten Reader mit Bildschirm.

1. Öffnen Sie **RFID-Karten** in der Seitenleiste.
2. Klicken Sie auf **RFID-Karte registrieren**.
3. Wählen Sie den Reader, an dem Sie stehen, und klicken Sie auf **Registrieren**.
4. Legen Sie die Karte auf den Reader, und halten Sie sie ruhig, bis der Reader fertig meldet.

![Die Auswahl des Readers für eine neue Karte](../../_media/app/de/attractap-enroll-card.webp)

> [!TIP]
> Haben Sie die Karte zu früh weggenommen, ist nichts kaputt. Beginnen Sie mit derselben Karte noch einmal.

## Eine Karte ist verloren

1. Öffnen Sie **RFID-Karten**.
2. Öffnen Sie das Menü **⋮** der Karte, und wählen Sie **Deaktivieren**.

Ab dann lehnen die Reader die Karte ab. Taucht sie wieder auf, wählen Sie **Aktivieren**.

> [!NOTE]
> Pro Person ist immer nur **eine** Karte aktiv. Wenn Sie eine aktivieren, werden Ihre anderen abgeschaltet.

## Eine Karte löschen

Beim Löschen wird die Karte geleert, damit jemand anderes sie nutzen kann. Sie brauchen dafür die Karte selbst und einen Reader.

1. Öffnen Sie das Menü **⋮** der Karte, und wählen Sie **Löschen**.
2. Wählen Sie den Reader, und bestätigen Sie.
3. Legen Sie die Karte auf den Reader, bis er fertig meldet.

Das lässt sich nicht rückgängig machen. Haben Sie die Karte nicht mehr, nutzen Sie **Deaktivieren**. Eine [UID-only-Karte](#uid-only-karten-unsicher) wird ohne Reader gelöscht.

## Karten anderer Personen

Mit der Berechtigung **RFID-Karten von Benutzern verwalten**: Öffnen Sie **Benutzer**, wählen Sie die Person, und klicken Sie bei **RFID-Karten** auf **Öffnen** (auf einem schmalen Bildschirm auf die Kachel **RFID-Karten**). Alles funktioniert wie bei Ihren eigenen Karten. Das [Audit-Protokoll](settings/audit-log.md) hält fest, wer es war.

## Kartentypen

| Karte                                                                                 | Geht das?                                                               |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **NTAG 424 DNA**                                                                      | Ja, gegen Kopieren geschützt                                            |
| **MIFARE DESFire EV2 und EV3**                                                        | Ja, gegen Kopieren geschützt                                            |
| MIFARE DESFire EV1, MIFARE Classic, Ultralight, NTAG213–216                           | Nur als [UID-only-Karte](#uid-only-karten-unsicher), leicht zu kopieren |
| Karten, die jedes Mal eine neue Nummer zeigen, zum Beispiel viele Handys und Ausweise | Nein                                                                    |

Eine DESFire-Karte, die schon andere Türen öffnet, können Sie hier zusätzlich verwenden. Attraccess legt einen eigenen Bereich an und rührt den Rest nicht an.

### Warum sich sichere Karten nicht kopieren lassen

```mermaid
sequenceDiagram
  accTitle: So beweist eine sichere Karte, dass sie echt ist
  participant K as Karte
  participant R as Reader
  participant S as Attraccess
  K->>R: Meine Nummer
  R->>S: Diese Karte ist da
  S->>K: Löse das mit dem geheimen Schlüssel
  K->>S: Lösung
  S-->>R: Echt, angemeldet
```

Die Nummer der Karte zu kennen, reicht nicht. Der geheime Schlüssel bleibt auf der Karte und auf dem Server; der Reader reicht nur Nachrichten weiter.

## UID-only-Karten (unsicher)

Einfache Karten sind günstig, und viele haben schon eine in der Tasche. Sie haben aber keinen geheimen Schlüssel, nur eine Nummer, die UID, und die lässt sich kopieren. [Wann sie ausreichen](best-practices/security.md#welche-karten)

Ein Administrator kann sie zulassen:

1. Öffnen Sie **Einstellungen** > **RFID-Kartenregistrierung**.
2. Schalten Sie **UID-only-Karten erlauben (unsicher)** ein, und bestätigen Sie.

> [!WARNING]
> **Eine solche Karte kann jeder mit billigem Werkzeug kopieren** und dann im Namen ihres Besitzers Maschinen starten und Türen öffnen. Erlauben Sie sie nur, wenn Sie damit leben können.

- Der Schalter gilt sofort für die ganze Installation und ist standardmäßig aus.
- Eine Karte, die mehr kann, wird immer als sichere Karte registriert.
- Schalten Sie ihn aus, bleiben diese Karten als **Nur UID, deaktiviert** in der Liste, und die Reader lehnen sie ab. Schalten Sie ihn wieder ein, funktionieren sie wieder.

## Welche Reader Karten registrieren und zurücksetzen dürfen

Während eine neue Karte beschrieben wird, könnte der Reader ihren geheimen Schlüssel erfahren. Hat jemand diesen Reader manipuliert, kann er die Karte kopieren. Registrieren Sie Karten deshalb am besten nur an einem Reader, den immer jemand sieht, zum Beispiel am Empfang. Die normale Nutzung einer Karte ist nicht betroffen.

Zuerst darf jeder Reader mit Bildschirm Karten beschreiben. Einschränken können Sie das unter **Einstellungen** > **RFID-Kartenregistrierung**:

![Die Einstellung, welche Reader Karten beschreiben dürfen](../../_media/app/de/attractap-card-enrollment.webp)

- **Allen Attractaps**
- **Ausgewählten Attractaps:** nur denen, die Sie auswählen
- **Nur gesicherten Attractaps:** nur Readern, die gerade [gesichert](attractap/reader-security.md#einen-reader-sichern) sind

Anmelden können sich alle weiterhin an jedem Reader.

Für beide Einstellungen brauchen Sie die Berechtigung **Systemeinstellungen verwalten**.
