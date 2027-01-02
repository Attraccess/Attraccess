# Set Up the Slicer

<!-- llms-description: Add the optional OrcaSlicer sidecar so members can slice models for the workshop's 3D printers in Attraccess, on Docker Compose, Coolify or another computer. -->

With the slicer, members slice a model for one of your printers in Attraccess, see [Slice a model](plugins/printers/overview.md#slice-a-model). The slicing is done by a separate container, the **slicer sidecar**, which runs [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer). Without it, the plugin works as before and members see nothing about slicing.

```mermaid
flowchart LR
  accTitle: The browser talks to Attraccess only, which sends each slice to the slicer sidecar
  browser[Browser] --> attraccess[Attraccess<br/>models, settings, files]
  attraccess -->|"model and settings"| sidecar[Slicer sidecar<br/>OrcaSlicer]
  sidecar -->|"G-code"| attraccess
```

The sidecar keeps nothing: every request carries the model and all settings, and temporary files are deleted afterwards. It needs no volume and no database, and it can be replaced or restarted at any time. A slice that was running then ends as failed and can be started again.

## Requirements

- An image for `amd64` and `arm64`: about 500 MB to download, 2 GB on disk.
- At least 2 GB of free memory; large models need more. The shipped files limit the container to 4 GB.
- The permission **Manage 3D printers** (`printers.manage`).

## Start the sidecar

| Installation   | What to do                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Docker Compose | Follow [Slicer](installation/docker-compose.md#slicer): switch on the profile `slicer` and set the address and token                    |
| Coolify        | Set `COMPOSE_PROFILES=slicer` and `SLICER_SIDECAR_URL=https://slicer-sidecar:8582` in the environment variables. The token is generated |
| balena         | The slicer is not part of the stack. Run it on another computer and enter its address                                                   |

On another computer, with a token from `openssl rand -base64 48`:

```bash
docker run -d --name slicer-sidecar --restart unless-stopped \
  -p 8582:8582 --read-only --tmpfs /tmp:exec,size=2g --memory 4g \
  --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 512 \
  -e SLICER_SIDECAR_AUTH_TOKEN='<token>' \
  -e SLICER_SIDECAR_ALLOWED_HOSTS='<name or address of that computer>' \
  ghcr.io/attraccess/slicer-sidecar:latest
```

The sidecar speaks HTTPS with a certificate made from the token, so there is nothing else to set up. Only Attraccess needs to reach the port; block it for the internet. With a nightly Attraccess use the tag `next`.

## Connect it

Open **Settings** and go to the card **3D Printers**, part **Slicer**. Enter the address, for example `https://slicer.lan:8582`, and the token, then press **Save**. The state shows **Connected** and the version of OrcaSlicer, or why it does not connect. An address and token from [environment variables](installation/environment-variables.md#slicer-sidecar) are shown locked. The stored token is encrypted and never shown again.

| Setting                               | Default | Meaning                                                |
| ------------------------------------- | ------- | ------------------------------------------------------ |
| **Slices at the same time**           | 1       | Further slices wait in a queue                         |
| **Time limit (minutes)**              | 10      | A slice that takes longer is stopped                   |
| **Largest model (MB)**                | 100     | Largest upload                                         |
| **Delete unused models after (days)** | 90      | Models nobody opened, sliced or printed; empty = never |

Fixed limits: a person keeps up to 100 files, over all printers, and has at most 3 slices at a time, including the running one.

## Set up each printer

Set up every printer members should slice for; each keeps its own settings. A printer can slice once you have chosen its profiles under **Settings** → **Printer settings** of the printer, or in the settings of its resource, part **Slicing**.

- **Vendor** and **Printer model**. Attraccess suggests them for a Bambu Lab printer. PrusaLink, OctoPrint and Klipper do not name the model, so there you choose it yourself. Printers with two nozzles are not offered.
- **Nozzles people may choose** and **Build plates people may choose**: select everything the workshop has for this printer, and the usual one of each, which is preselected. The nozzle decides which profiles, layer heights and limits apply.
- **Filaments:** **All that fit the printer** offers every filament profile of OrcaSlicer that fits printer and nozzle, and your imported ones. With **Only selected ones** you choose them, and a model is refused for a slot whose material is not among them.
- **Printing profiles for Fine, Standard and Fast**, for each nozzle. They are preselected with what OrcaSlicer proposes.
- **Members may slice** and **Members may choose any printing profile and change all settings**, both on. Slicing also needs the printer setting **Members may upload and start files**.

Offering something more never makes a finished slice outdated. If you take away a nozzle, plate or filament that a slice uses, that file has to be sliced again with another choice.

To use your own settings, export a printer, process or filament profile in OrcaSlicer as JSON and import it under **Settings** → **3D Printers** → **Imported profiles**. Members can never enter G-code or scripts, and none are taken from an uploaded 3MF. A profile a manager imports is used as it is, including its G-code, so import only profiles you trust. An imported printer profile is one more nozzle to choose. Behind Fine, Standard or Fast, a printing profile (in OrcaSlicer: process) gets its walls and infill from the strength the member chooses; chosen by name as **Printing profile**, it keeps its own.

> [!WARNING]
> A wrong profile can damage a printer. Choose the profile that matches the printer, nozzle and plate, and watch the first print.

> [!NOTE]
> When you update Attraccess, update the plugin and the sidecar image together. An older sidecar still slices, but does not name the filament ids Bambu printers report, so loaded filament is then matched by its type only.

## Backup

Profiles, printer settings, models and slice results are part of Attraccess: the [database and the storage volume](installation/backup-restore.md). The sidecar has nothing to back up.

## Licence

OrcaSlicer and its profiles are licensed under the [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html). The sidecar image contains OrcaSlicer unchanged, as a separate program, with its licence text and a link to the exact source in `/usr/share/doc/orcaslicer/`. The plugin contains nothing of OrcaSlicer.

## Problems

| Message                                                      | What to do                                                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **The slicer refused the token.**                            | Enter the token the container was started with                                       |
| **The slicer cannot be reached at this address.**            | Check the address, that the container runs, and the firewall                         |
| **The certificate of the slicer is not the expected one.**   | Something else answers at this address, or a proxy sits in between. Connect directly |
| **The slicer has a version this plugin does not work with.** | Update the plugin and the image to the same channel                                  |
| A slice fails after a long time                              | Raise the time limit, or give the container more memory                              |
