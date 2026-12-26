# Den Slicer einrichten

<!-- llms-description: Den optionalen OrcaSlicer-Sidecar ergänzen, damit Mitglieder Modelle für die 3D-Drucker der Werkstatt in Attraccess slicen, mit Docker Compose, Coolify oder auf einem anderen Rechner. -->

Mit dem Slicer slicen Mitglieder ein Modell für einen Ihrer Drucker in Attraccess, siehe [Ein Modell slicen](plugins/printers/overview.md#ein-modell-slicen). Das Slicen übernimmt ein eigener Container, der **Slicer-Sidecar**, in dem [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer) läuft. Ohne ihn arbeitet das Plugin wie bisher, und Mitglieder sehen nichts vom Slicen.

```mermaid
flowchart LR
  accTitle: Der Browser spricht nur mit Attraccess, das jeden Slice-Auftrag an den Slicer-Sidecar schickt
  browser[Browser] --> attraccess[Attraccess<br/>Modelle, Einstellungen, Dateien]
  attraccess -->|"Modell und Einstellungen"| sidecar[Slicer-Sidecar<br/>OrcaSlicer]
  sidecar -->|"G-Code"| attraccess
```

Der Sidecar behält nichts: Jede Anfrage enthält das Modell und alle Einstellungen, temporäre Dateien werden danach gelöscht. Er braucht weder Volume noch Datenbank und kann jederzeit ersetzt oder neu gestartet werden. Ein dabei laufender Vorgang endet als fehlgeschlagen und kann neu gestartet werden.

## Voraussetzungen

- Ein Image für `amd64` und `arm64`: etwa 500 MB Download, 2 GB auf der Festplatte.
- Mindestens 2 GB freier Arbeitsspeicher; große Modelle brauchen mehr. Die mitgelieferten Dateien begrenzen den Container auf 4 GB.
- Die Berechtigung **3D-Drucker verwalten** (`printers.manage`).

## Den Sidecar starten

| Installation   | Was zu tun ist                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Docker Compose | Folgen Sie [Slicer](installation/docker-compose.md#slicer): Profil `slicer` einschalten, Adresse und Token setzen                           |
| Coolify        | Setzen Sie in den Umgebungsvariablen `COMPOSE_PROFILES=slicer` und `SLICER_SIDECAR_URL=https://slicer-sidecar:8582`. Das Token wird erzeugt |
| balena         | Der Slicer ist nicht Teil des Stacks. Betreiben Sie ihn auf einem anderen Rechner und tragen Sie dessen Adresse ein                         |

Auf einem anderen Rechner, mit einem Token aus `openssl rand -base64 48`:

```bash
docker run -d --name slicer-sidecar --restart unless-stopped \
  -p 8582:8582 --read-only --tmpfs /tmp:exec,size=2g --memory 4g \
  --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 512 \
  -e SLICER_SIDECAR_AUTH_TOKEN='<token>' \
  -e SLICER_SIDECAR_ALLOWED_HOSTS='<Name oder Adresse dieses Rechners>' \
  ghcr.io/attraccess/slicer-sidecar:latest
```

Der Sidecar spricht HTTPS mit einem aus dem Token erzeugten Zertifikat, mehr ist nicht einzurichten. Nur Attraccess muss den Port erreichen; sperren Sie ihn für das Internet. Bei einem Nightly-Attraccess verwenden Sie den Tag `next`.

## Verbinden

Öffnen Sie **Einstellungen**, Karte **3D-Drucker**, Teil **Slicer**. Tragen Sie die Adresse ein, zum Beispiel `https://slicer.lan:8582`, und das Token, dann **Speichern**. Der Zustand zeigt **Verbunden** mit der OrcaSlicer-Version oder den Grund, warum keine Verbindung besteht. Adresse und Token aus [Umgebungsvariablen](installation/environment-variables.md#slicer-sidecar) werden gesperrt angezeigt. Das gespeicherte Token ist verschlüsselt und wird nie wieder angezeigt.

| Einstellung                                 | Vorgabe | Bedeutung                                                             |
| ------------------------------------------- | ------- | --------------------------------------------------------------------- |
| **Gleichzeitige Slice-Vorgänge**            | 1       | Weitere warten in einer Warteschlange                                 |
| **Zeitlimit (Minuten)**                     | 10      | Ein Vorgang, der länger dauert, wird abgebrochen                      |
| **Größtes Modell (MB)**                     | 100     | Größter Upload                                                        |
| **Ungenutzte Modelle löschen nach (Tagen)** | 90      | Modelle, die niemand geöffnet, gesliced oder gedruckt hat; leer = nie |

Feste Grenzen: Eine Person behält bis zu 100 Dateien über alle Drucker und hat höchstens 3 Slice-Vorgänge gleichzeitig, den laufenden mitgezählt.

## Jeden Drucker einrichten

Richten Sie jeden Drucker ein, für den Mitglieder slicen sollen; jeder hat seine eigenen Einstellungen. Ein Drucker kann slicen, sobald Sie seine Profile gewählt haben, unter **Einstellungen** → **Druckereinstellungen** des Druckers oder in den Einstellungen seiner Ressource, Teil **Slicen**.

- **Drucker:** Hersteller, Modell und Düse. Attraccess schlägt sie für einen Bambu-Lab-Drucker vor. PrusaLink, OctoPrint und Klipper nennen das Modell nicht, dort wählen Sie den Drucker selbst. Drucker mit zwei Düsen werden nicht angeboten.
- **Druckplatte** und die **angebotenen Materialien**. Für einen Materialplatz, dessen Material nicht angeboten wird, wird ein Modell abgelehnt.
- Die Profile hinter **Fein**, **Standard** und **Schnell**.
- **Mitglieder dürfen slicen** und **Mitglieder sehen „Mehr Optionen“**, beide eingeschaltet. Zum Slicen braucht es außerdem die Druckereinstellung **Mitglieder dürfen Dateien hochladen und starten**.

Für eigene Einstellungen exportieren Sie in OrcaSlicer ein Drucker-, Prozess- oder Filamentprofil als JSON und importieren es unter **Einstellungen** → **3D-Drucker** → **Importierte Profile**. Mitglieder können nie G-Code oder Skripte eingeben, und aus einer hochgeladenen 3MF werden keine übernommen. Ein von einem Verwalter importiertes Profil wird so verwendet, wie es ist, einschließlich seines G-Codes; importieren Sie nur Profile, denen Sie vertrauen. Die Stabilität, die ein Mitglied wählt, legt Wände und Füllung fest und ersetzt damit die Werte eines importierten Prozessprofils.

> [!WARNING]
> Ein falsches Profil kann einen Drucker beschädigen. Wählen Sie das Profil, das zu Drucker, Düse und Platte passt, und beobachten Sie den ersten Druck.

## Sicherung

Profile, Druckereinstellungen, Modelle und Slice-Ergebnisse gehören zu Attraccess: zur [Datenbank und zum Storage-Volume](installation/backup-restore.md). Am Sidecar ist nichts zu sichern.

## Lizenz

OrcaSlicer und seine Profile stehen unter der [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html). Das Sidecar-Image enthält OrcaSlicer unverändert, als eigenes Programm, mit Lizenztext und einem Link zum genauen Quelltext unter `/usr/share/doc/orcaslicer/`. Das Plugin enthält nichts von OrcaSlicer.

## Probleme

| Meldung                                                                | Was zu tun ist                                                                                  |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Der Slicer hat das Token abgelehnt.**                                | Tragen Sie das Token ein, mit dem der Container gestartet wurde                                 |
| **Der Slicer ist unter dieser Adresse nicht erreichbar.**              | Adresse, laufenden Container und Firewall prüfen                                                |
| **Das Zertifikat des Slicers ist nicht das erwartete.**                | Unter dieser Adresse antwortet etwas anderes, oder ein Proxy sitzt dazwischen. Direkt verbinden |
| **Der Slicer hat eine Version, mit der dieses Plugin nicht arbeitet.** | Plugin und Image auf denselben Kanal aktualisieren                                              |
| Ein Vorgang scheitert nach langer Zeit                                 | Zeitlimit erhöhen oder dem Container mehr Arbeitsspeicher geben                                 |
