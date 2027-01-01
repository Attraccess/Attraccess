# 3D Printers

<!-- llms-description: Connect Bambu Lab, Prusa, OctoPrint and Klipper printers: live progress, pause and cancel, filament and heating, own files, print history, material billing, flows and the reader. -->

With the **3D Printers** plugin members see their print on the page of the resource and at the reader, pause or cancel it, change the filament, move and heat the printer and start their own sliced files. Managers get the history of all prints, the material they used and messages when something goes wrong. Everything stays in your local network: no vendor cloud is used.

```mermaid
flowchart LR
  accTitle: Attraccess reads the printer and passes commands of allowed people on to it
  member[Member<br/>web or reader] --> attraccess[Attraccess]
  attraccess -->|"start, pause, cancel,<br/>filament, move, heat"| printer[3D printer]
  printer -->|"state, progress,<br/>temperatures"| attraccess
```

> [!NOTE]
> Only available when the **3D Printers** plugin is installed, see [Installing Plugins](plugins/installing-plugins.md). Adding and configuring printers needs the permission **Manage 3D printers** (`printers.manage`); resource managers and administrators have it.

> [!WARNING]
> A remote start moves a real machine, and so do the buttons for filament, movement and heating. Somebody has to be at the printer and check that nothing is in the way and that the print bed is empty and clean. **Attraccess does not switch heaters off by itself**, not even when the session ends. Attraccess is **not a safety function**: it does not replace supervision or fire protection.

## Add a printer

1. Open **Devices** → **All devices** → **Add device** → **3D printer**.
2. Choose your printer under **Found on your network**. Is it missing, press **My printer is not listed**, choose the brand and enter the address.
3. Enter what the brand asks for, see below, and press **Test connection**.
4. Press **Add printer**.

Nothing is found when Attraccess runs in a container or the printer is in another network. That is normal: enter the address yourself.

![The page Add 3D printer with the brands that can be chosen](../../../_media/app/en/printers-add.webp)

| Test result                                | What to do                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| **Connected**                              | Status and control work                                                  |
| **Connected, but control is not possible** | The printer only reports. The text says what to switch on at the printer |
| **Credentials refused**                    | Check the key, password or access code on the printer                    |
| **Not reachable**                          | Check the address, that the printer is on, and the network               |
| **Wrong kind of device**                   | Something else answers at this address                                   |

The same printer cannot be added twice. A new IP address is entered under **Settings** → **Connection** of the printer; it stays the same device.

### Bambu Lab (X1, P1, P2, A1 and H2 series)

1. On the printer, switch on **LAN Only** and **Developer Mode**. Without them the printer may only report its status.
2. Enter the IP address, the serial number (on the printer under **Device**) and the access code.

Attraccess remembers the certificate of the printer. If it changes, for example after a firmware update, Attraccess does not connect until a manager presses **Show the new certificate** in the settings of the printer, compares the two fingerprints and accepts the new one.

A Bambu printer reports errors as numbers. To show what they mean, Attraccess downloads Bambu's public list of error texts in English and German from `e.bambulab.com` once a week, as soon as a Bambu printer is added. The request names no printer, serial number or error. Without internet access Attraccess shows the number and a link to Bambu's help instead.

### Prusa (PrusaLink)

Switch on PrusaLink on the printer. Enter the address, the user name (usually `maker`) and the password shown in the network settings of the printer. Older firmware uses an API key instead.

### OctoPrint

Enter the address of OctoPrint. Press **Ask OctoPrint for a key** and confirm the request in OctoPrint, or paste an API key from its settings. Moving, extruding and heating need a key whose user has the permission **Control** in OctoPrint.

### Klipper (Moonraker)

Enter the address of the Klipper computer. The port is 7125 unless you changed it. A key is only needed when Moonraker asks for one; instead you can add the Attraccess server to the trusted clients of Moonraker.

## What each brand can do

| Feature                           | Bambu Lab                                          | PrusaLink           | OctoPrint        | Klipper                                                                            |
| --------------------------------- | -------------------------------------------------- | ------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| Pause, resume, cancel             | Yes, in Developer Mode                             | Yes                 | Yes              | Yes                                                                                |
| Upload and start files            | `.gcode.3mf`, `.3mf`, `.gcode`                     | `.bgcode`, `.gcode` | `.gcode`, `.gco` | `.gcode`                                                                           |
| Camera (still pictures)           | A1 and P1 series                                   | If it has one       | If set up        | If set up                                                                          |
| Light                             | Yes                                                | No                  | No               | A power device or output pin named light                                           |
| Choose materials (slots)          | With an AMS                                        | No                  | No               | With Happy Hare or AFC                                                             |
| Show the loaded slots             | AMS, AMS lite, AMS 2 Pro, AMS HT, external spool   | No                  | No               | Gates of Happy Hare, lanes of AFC                                                  |
| Load and unload filament          | Yes, not with two nozzles                          | No                  | No               | With Happy Hare or AFC, else with the macros `LOAD_FILAMENT` and `UNLOAD_FILAMENT` |
| Set material and colour of a slot | Yes, not for spools the printer knows by their tag | No                  | No               | With Happy Hare or AFC                                                             |
| Read a spool again                | Slots of an AMS                                    | No                  | No               | No                                                                                 |
| Dry filament                      | AMS 2 Pro and AMS HT                               | No                  | No               | No                                                                                 |
| Extrude and retract               | Yes, not with two nozzles                          | No                  | Yes              | Yes                                                                                |
| Home and move the axes            | Yes                                                | No                  | Yes              | Yes                                                                                |
| Temperature of the nozzle         | Yes, not with two nozzles                          | No                  | Yes, active tool | Yes                                                                                |
| Temperature of the bed            | Yes                                                | No                  | Yes              | Yes                                                                                |
| Layers                            | Yes                                                | No                  | No               | If the slicer writes them                                                          |

Buttons a printer cannot do are not shown. The Bambu printers with two nozzles are the H2D, H2D Pro, H2C and X2D: use their own screen for what the table leaves out.

## Put a printer on a resource

Each printer belongs to at most one [resource](resources/creating-resources.md). Press **Choose resource** under **Settings** → **Printer settings** of the printer, or choose the printer in the settings of the resource under **3D printer**.

| Setting                                                        | Meaning                                                                                   | Default    |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------- |
| **Members may control the printer**                            | Pause, resume, cancel, light, filament, movement and temperatures, with a running session | On         |
| **Members may upload and start files**                         | Start needs a running session                                                             | On         |
| **Members see the camera**                                     | With a running session                                                                    | On         |
| **A print without a session**                                  | **Do nothing**, **Tell the managers** or **Pause the print**, after 5 minutes             | Do nothing |
| **Block the resource while the printer has a serious error**   | The resource needs attention until the printer recovers                                   | On         |
| **Also block the resource while the printer is not reachable** | The same when the printer does not answer                                                 | Off        |

> [!NOTE]
> **Members may control the printer** was called **Members may pause, resume and cancel** before. Where it is on, members can now also change filament, move and heat the printer. Switch it off if you do not want that; they then cannot pause or cancel either.

**Leave the last setting off when a session on the resource switches the printer's power.** Members cannot start a blocked resource, so the printer would stay switched off. The checkbox **Mark the resource unhealthy while a device is unreachable or faulted** of [simple mode](flows/simple-mode.md#watch-the-health-of-the-devices) has the same effect when the printer is one of the devices there.

The block for a serious error is lifted when nobody has a session on the resource and the printer has not been reachable for a minute, for example because its power was switched off. If the error is still there when the printer comes back, the resource is blocked again. Whoever gets messages about the state of the resource is told that it has recovered when the block is lifted.

A cancelled or simply failed print does not block the resource, and neither does a change of filament that waits for an answer. OctoPrint and Klipper run on their own computer: when that answers but the printer is switched off, the printer counts as not reachable, not as an error.

## Use the printer

Open the resource. The card **3D printer** lies below the one for your session. At the top it names the printer, its state and the temperatures, and switches the light. Below are up to four screens: **Print**, **Filament**, **Heat** and **Move**. You see only what your printer and your rights allow. **Print** shows the progress, the time left, the material used so far and the camera.

![The card 3D printer on the page of a resource while a print is running](../../../_media/app/en/printers-machine.webp)

- Without a running session you see only the state, the progress and the time left.
- With a session you can pause, resume and cancel, change the filament, move and heat, if the printer settings allow it.
- Managers, that is people with **Manage 3D printers** or who maintain the resource, can do everything without a session except start a print: to **start** one, they need a running session like everybody else.

### Print your own file

A printer prints sliced files: from your own slicer, or made in Attraccess from a 3D model, see [Slice a model](#slice-a-model).

1. Press **Print a file**. **Ready for** the printer lists your files that fit it, with print time and material as far as the file says.
2. Choose one, or press **Upload file**.
3. With several material slots, choose the slot for each colour of the file. On a Klipper printer Attraccess tells Happy Hare or AFC your choice before the print starts; it takes effect when the G-code of the file selects its tools (`T0`, `T1`), as files sliced for a changer do.
4. Check the print bed and tick **The print bed is empty and clean**. For a file sliced in Attraccess the text also names the build plate that has to be on it. If the printer says that it has another nozzle than the file was sliced for, a warning appears.
5. Press **Start print**.

If the printer refuses, the dialog says why, with the error number of the printer where there is one.

If the printer does not confirm the start, look at it before you try again: it may be printing. Until it reports a print, or for three minutes, Attraccess starts nothing else on it.

A large file takes minutes to reach the printer. You can leave the page meanwhile: the print starts by itself, unless your session has ended by then. You get a message if it could not be started.

A warning appears when the print takes longer than your session lasts before it [ends automatically](resources/creating-resources.md).

People who may start the resource can also upload and look at their files **without** a session, under **My files**, for example at home, and [slice models](#slice-a-model). This includes people who may start it only with a supervisor. Starting a print needs a session. Members see only their own files. Whoever maintains the resource also sees what others keep for its printer; deleting such a file there leaves it on the other printers.

A sliced file is made for one printer model and cannot be converted for another, and it is offered only on the printers it was sliced for. Uploaded from the page of a resource, it belongs to that printer. Uploaded on the page **3D printing**, it is given to the only printer that can print it; if several can, Attraccess asks for which printers it was sliced. The printer named in the file is preselected there, and printers that cannot print it are greyed out with the reason. You can change the printers later on the page **3D printing**, with **Printers** in the menu of the file. To print on a different printer, upload the 3D model and slice it.

### Change the filament

Open **Filament**. Every spool is drawn where it is in the printer, with its material, its colour and, if the printer reports it, how much is left. Slots are called as on the printer: **A1** to **A4** for the first AMS, **B1** to **B4** for the second, **Ext** for the external spool. A line leads from each filled slot to the bar below, and the one in use has the colour of its filament. The bar is always about the filament that is loaded now.

![The screen Filament with four spools, lines from the spools and the loaded filament in the bar below](../../../_media/app/en/printers-filament.webp)

- **Load** under a spool and **Unload** in the bar heat the nozzle, move the filament and clean the nozzle. That takes minutes. The bar shows the steps; you can leave the page meanwhile.
- The **pencil** at a spool sets its material and colour, so that Attraccess suggests the right slot for a file. If a Bambu printer knows a spool by its tag, it sets both by itself and they cannot be changed. **Read tag again** makes an AMS read the tag once more.
- With several material changers, choose one at the top. A dot marks the one in use.
- **Dry** is offered for the AMS 2 Pro and AMS HT. Temperature and hours are suggested for the material. While it dries, no filament can be loaded or pushed and the axes do not move; **Stop drying** always works.
- If the printer stops because of a filament problem, the bar says what to do, for example to push the filament into the print head. A Bambu printer without an AMS always asks for your hands like this. Do it and press **Try again**, or **Done, continue** if you are asked whether filament has come out. **Cancel** ends the change and switches the nozzle off. If the bar says so, answer on the screen of the printer instead. Klipper and OctoPrint printers go on with **Resume**.

Printers that cannot load by themselves show how to do it by hand with **Heat**. Printers with two nozzles show their spools, but load and unload on their own screen.

Filament that is loaded, purged or extruded outside of a print is not counted and not billed.

### Heat and push filament

![The screen Heat with the temperatures of nozzle and bed and the buttons to push filament](../../../_media/app/en/printers-heat.webp)

> [!WARNING]
> Only heat and move a printer you stand next to. The heaters **stay on until somebody switches them off**, also when your session ends. Press **Off** before you leave.

- **Temperatures:** choose a material, change the degrees with **-** and **+** or type them. During a change of filament the printer sets them itself. The nozzle takes 150 to 300 °C and the bed 30 to 110 °C, or less if the printer allows less. A number outside of that is not sent.
- **Push filament:** push 10 or 50 mm of filament forward or pull it back. The nozzle has to be at least 170 °C hot.

### Move the axes

![The screen Move with the round pad for the print head and the buttons for the bed](../../../_media/app/en/printers-move.webp)

1. Look whether the build space is clear and press **Yes, unlock movement**.
2. Press the house in the middle to home the printer.
3. Press a part of the pad: the inner ring moves 1 mm, the outer one 10 mm. The buttons beside it change the distance between nozzle and bed. They name what moves and where to as you see it from the front of the printer. If Attraccess does not know whether the bed or the head moves, up means further apart.

Movement locks itself again when the printer starts something else or you leave the screen. **Lock** does it at once.

Filament, movement and heating work while the printer is ready, or after a print has finished, failed or been cancelled. While a print is **paused**, everything works except moving the axes and drying. A paused print can go on once the change of filament is done. While the printer prints, only **Stop drying** works.

### Slice a model

Where a [slicer is set up](plugins/printers/slicer.md), the sidebar has the page **3D printing**. It lists your files and names for each the printers it has something for: ready, to be sliced again, waiting, being sliced or failed. Printers that need your attention come first; after three, the rest is a number such as **+2**. A file that was never sliced says **Not sliced yet**. The filter **Sliced for** leaves only the files that have something for one printer. A file is yours and works for every printer, so you upload it once.

The entry appears when you may slice for at least one printer or have files of your own; people with **Manage 3D printers** also see it while no printer is set up for slicing. On the page of a resource, **Slice a model** opens it with that printer chosen.

![The page 3D printing with models and sliced files](../../../_media/app/en/printers-slicer-page.webp)

1. **Upload** a model as `.stl`, `.obj` or `.3mf` with **Upload file**, or open a file of yours. A file that already contains G-code (`.gcode.3mf`) is kept as a sliced file.
2. **Printer:** the box **Printer** names the printer you slice for. Press **Change** to pick another one; each card shows the build volume and whether the file is ready there. A printer on which the model does not fit cannot be chosen, unless it fits none: then open the file on any of them and make it smaller.
3. **Prepare:** the plate has the size of the printer. The tools beside it add a model and **Move**, **Rotate**, **Size**, **Lay flat**, arrange, copy or delete the selected one. Drag the handles on the object, or type exact values. An object that does not fit is red. **Undo** and **Redo** (Ctrl+Z and Shift+Ctrl+Z, on a Mac with Cmd) take back every change since you opened the file on this printer.
4. **Choose** in the settings: build plate, nozzle, quality (**Fine**, **Standard**, **Fast**), strength (**Light**, **Normal**, **Strong**), supports and filament. With several material slots the colours, and the filament profile of each slot, are preselected from what is loaded. **Printing profile** and **All settings** hold every profile that fits and layer height, walls, infill, temperatures, speeds and more, with a search; a manager can switch these two off. **All settings** apply to the file on every printer. Choosing a printing profile sets the walls and infill changed there back.
5. Press **Slice**. You can leave the page; the slice goes on.
6. **Check** the result under **Preview**: drag the slider to look into the layers. With **Colour by** you colour the lines by **Line type** or **Filament**, and the eye hides a line type. Print time and material are beside it.
7. Press **Print**. Without a session of your own, the dialog starts one first, with the same questions as on the page of the resource. Then check slots and bed and press **Start print**. If you stop after the session has started, the session keeps running. The result also stays in **My files** of that printer.

On a phone the settings are a sheet at the bottom: tap an object to select it, drag to move it, and open the sheet for the settings.

![Choosing the printer to slice for](../../../_media/app/en/printers-slicer-chooser.webp)

![The slicer with the tools on the plate and the settings beside it](../../../_media/app/en/printers-slicer-prepare.webp)

![The preview of the sliced layers, with print time, material and Print](../../../_media/app/en/printers-slicer-check.webp)

![Checking slots and print bed right before the start](../../../_media/app/en/printers-slicer-print.webp)

If the nozzle you choose is not the one the printer reports, the page warns you: change the nozzle at the printer before you print. Changing the nozzle resets only what does not fit the new one, and the page says so.

What describes the model (objects, their size and rotation, quality, strength, supports and the other shape settings) is the same on every printer. What belongs to a printer (where the objects stand, material slots, nozzle, plate, filament and printing profile, material and speed settings) is kept for each printer by itself. A change to the model means that every printer has to slice again; a change for one printer only affects that one. Two printers with the same setup share one slice, as long as nothing of the file was changed for the second one. If a printer cannot use a setting of the file, the page names it, and it is not used there.

Colours painted onto a 3MF in Bambu Studio or OrcaSlicer are kept, and every object can get its own slot. Without a material changer a coloured model prints in one colour. When colours of a file cannot be taken over, or several of them print in the same colour, the page says so.

What cannot be printed together is refused before slicing: materials that do not go together, such as PLA and ABS, and on a Bambu printer the external spool together with the AMS. The same goes for a loaded material the manager does not offer; load another one or choose the filament yourself.

You see only your own files. People with **Manage 3D printers** can also look at everybody's, with the filter **Person**.

### Files and limits

You can keep up to 100 files: models and uploaded sliced files, results do not count towards this number. All your files together, results included, can take at most ten times the **Largest file to upload** set for the printers (200 MB unless changed, so 2 GB). Models nobody opened, sliced or printed for a while are deleted with their results (90 days, unless the manager changed it). Uploaded sliced files stay until you delete them. When a person is deleted, their files are deleted too.

### At the reader

Readers show the progress and the time left of a print on the resource. While a session is running, the reader shows who is using the resource instead. Nothing the plugin shows to a signed-out person names a file or a person.

Touch readers with [plugin screens](plugins/plugin-readers.md) have the tile **3D printer**. From firmware 2.33.0 it opens the same four screens as the web app, kept up to date by themselves:

| **Print**                                                                                                    | **Filament**                                                                                               |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| ![A running print with progress, time left and two buttons](../../../_media/attractap/en/printer-print.webp) | ![Four spools with lines to the loaded filament below](../../../_media/attractap/en/printer-filament.webp) |

- **Print:** the progress, **Pause**, **Resume** and **Cancel print** with a second question, and **Choose a file** for your files that are ready for that printer. If Attraccess cannot tell which material slot fits, the reader asks for the slot of each colour. If the file has several plates, start it in the web app.
- **Filament:** **Load**, **Unload**, drying and the answers when the printer needs help. Tap a spool to change its material and colour.
- **Heat** and **Move** work as in the web app; the lamp at the top switches the light.

The reader has no camera picture. Managers need a running session here too. Older touch readers show the same functions as plain lists of buttons, as they were when the screen was opened; **Refresh** shows how far the printer is, and drying uses the suggested temperature and time. Attractap Lite shows nothing extra.

## History and messages

The tab **Prints** of a printer lists every print Attraccess saw, with person, result, duration (the time it was printing, without pauses) and material.

A print belongs to the person who started it in Attraccess. A print started at the printer belongs to the only running session of the resource; if nobody has one, the first session started within 5 minutes takes it over. Otherwise it is **Without a session**.

The person gets a message when the print is finished, could not be started after the page was left, or failed or was paused by the printer; a print that somebody paused causes no message. If you choose that, people with **Manage 3D printers** and the introducers of the resource are told about prints without a session. They are also told when such a print should have been paused but the printer did not do it. Everybody sets the channels under their [notification settings](end-user/messages.md#choose-what-reaches-you); administrators can edit the [email texts](settings/overview.md).

The [dashboard](end-user/dashboard.md) has a widget **3D printers**.

## Material

The material is a value in grams that only goes up. Depending on the printer and file it is **measured** (Klipper) or **estimated** from the weight in the file and the progress. The percentage of a Bambu printer also counts heating and calibrating, so for it the estimate only counts from the moment the printer begins to print. Do not treat it like a calibrated scale.

When the material of a print cannot be determined, the value is not available while that print belongs to a running session. It is never counted as 0, and it does not stop the next person from starting a session.

Deleting a printer also deletes its print history, the results sliced for it and the sliced files that are only for this printer. Models, and sliced files that are also for another printer, stay.

History older than 365 days is deleted. Change this, or the largest file that may be uploaded (200 MB), at the end of the **Settings** page, in the card **3D Printers**, see [system settings](settings/overview.md).

## Flows

A printer is a [device](devices/overview.md), so the [device nodes](flows/device-nodes.md) work with it. It offers:

- **States:** print state, progress, time left, finish time, layer, file name, temperatures, light, material used, print hours, error
- **Events:** print started, finished, failed, cancelled, paused, resumed, error raised
- **Actions:** pause, resume, cancel, light on or off, start a file stored on the printer

The action that starts a file works without a running session, because here a flow decides and not a person. Make sure that the print bed is empty before such a flow runs.

The print state is one of `idle`, `preparing`, `printing`, `paused`, `finished`, `cancelled`, `failed`, `error`.

Build these recipes on the resource of the printer, under its flows.

### End the session when the print is finished

People forget to end their session. This does it for them.

**Device event** (print finished) → **End active session** (all sessions)

### Keep the session while the printer prints

**Usage stopped** → **Read device state** (print state, result name `printer`) → **If** → **Error**

1. In the first **If** compare `printer.value` with `printing`. Connect **true** to **Error** with a message such as "The printer is still printing."
2. Connect **false** to a second **If** that compares `printer.value` with `paused`, and its **true** to the same **Error**. A third one for `preparing` also covers the time the printer heats up.

> [!WARNING]
> An **Error** node at **Usage stopped** also stops **Force end** and the automatic end of sessions. While the flow is switched on and the printer prints, nobody can end the session, not even an administrator. Only taking it over still works, where the resource allows that. To end it anyway, switch the flow off.

#### A printer on a switched plug

If the session switches the printer's plug, the recipe above does not protect the print by itself. All **Usage stopped** triggers run side by side. With the plug's "off" in another flow or branch, which is what [simple mode](flows/simple-mode.md) builds, the session end is refused, but the plug is switched off all the same and the print is lost.

Build one flow with a single chain from **Usage stopped** instead. Set up **Read device state** and each **If** as in the recipe above: result name `printer`, comparing `printer.value`.

```mermaid
flowchart TD
  accTitle: The session start switches the plug on. The session end reads the print state and switches the plug off only if the printer is not preparing, printing or paused, or is not available
  A["Usage started"] --> B["Control device<br/>plug: on"]
  C["Usage stopped"] --> D["Read device state<br/>print state"]
  D -- Output --> E{"If<br/>printing?"} -- False --> F{"If<br/>paused?"} -- False --> G{"If<br/>preparing?"} -- False --> H["Control device<br/>plug: off"]
  E -- True --> X["Error"]
  F -- True --> X
  G -- True --> X
  D -- Unavailable --> H
```

The **Unavailable** output is for a printer that is switched off already. Without it the plug would stay on.

> [!WARNING]
> No other flow may switch this plug off at the end of usage, simple mode included.

If several people use the resource at once, the plug goes off when the first of them leaves and nothing is printing. [Check first who is still there](flows/recipes.md#for-a-machine-several-people-use-at-once).

Attraccess cannot tell a switched off printer from one it cannot reach. If the connection to a printer is lost while it prints, ending the session switches its plug off.

#### Let the nozzle cool first

Switching the plug off right after a print also stops the cooling fan. To wait for the nozzle without making the person wait, change the flow like this:

1. Between **Usage started** and **Control device**, add **Set variables**: key `printer_in_use`, scope **Resource**, value `true`.
2. Behind the **false** output of the last **If**, replace **Control device** with **Set variables**: the same key and scope, value `false`. The **Unavailable** output still leads to **Control device** (plug: off).
3. In the same flow add a second chain: **Variable changed** (`printer_in_use`, **Resource**) → **If** `change.newValue` is equal to `false` → **Wait for device** (the printer's nozzle temperature **Below** 50, **Timeout** 30 minutes) → **Get variables** (`printer_in_use`, name in the data `in_use_now`) → **If** `in_use_now` is equal to `false` → **Control device** (plug: off).

Connect **Output** and **Time is over** of **Wait for device** to **Get variables**, so that the plug also goes off when the temperature does not arrive. The session ends at once, and a new session within the wait keeps the plug on. If Attraccess restarts during the wait, the plug stays on until the next session ends.

> [!WARNING]
> A print that somebody starts at the printer without a session while the nozzle cools is not protected: the plug goes off when the time is over.

### Bill the material by gram

Create a [meter](flows/energy-metering.md) named "Filament (g)", give it a price per gram, and build both branches:

- **Metering start** → **Read device state** (material used) → **Metering ready** with the baseline `{{device.value}}`
- **Metering collection** → **Read device state** (material used) → **Report meter**, **Cumulative total**, value `{{device.value}}`

A cancelled print costs its share. If a print goes on after its session has ended, what it uses from then on is charged to nobody, or to the next session once that has started. The recipe above prevents this. While the material is unknown, the cost of the meter stays pending instead of being 0; you can waive it. Leave the **Unavailable** output of both **Read device state** nodes without a connection. While the meter has a price, nobody can take over a session whose print has unknown material. The refused attempt also ends the measurement of the running session, so its charge for this meter can only be waived.

### Record the operating time

**Device state changed** (print state, any change) → **If** `device.value` = `printing` → **true:** [**Record operation started**](flows/node-types.md), **false:** **Record operation stopped**

With this, [billing per operating minute](billing/configuration.md) counts only the time the printer really prints.

## Limits

- Slicing needs the [slicer](plugins/printers/slicer.md) and does not replace a desktop slicer: no painting of colours or supports, no STEP files, one plate per model.
- No print queue, no spool stock, no firmware updates, no fans, print speed or calibration, no G-code of your own.
- Temperatures cannot be changed while the printer prints.
- Files sliced in Attraccess for a Klipper printer have one colour, also with Happy Hare or AFC. Slice files with several colours in your own slicer.
- No live video. Printers whose camera only delivers video (Bambu X1, P2 and H2) show no picture.
- No Bambu Cloud and no Prusa Connect.
- PrusaLink is asked every few seconds. A print that ends between two questions counts as finished from 99 %, otherwise as cancelled. When the connection was lost in between, for example after a power cut, the end is unknown.
- Print hours count only the time in which Attraccess had a connection to the printer.
- An upload to Attraccess that takes longer than 5 minutes is cut off.
- With several API instances every instance connects to each printer. A changed setting reaches the other instances within half a minute. Bambu printers allow only a few connections at once. Uploaded files need storage all instances share.
