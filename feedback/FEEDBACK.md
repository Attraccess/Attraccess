# Collected feedback

Raw feedback to turn into tickets later. Temporary branch: do not merge into `main`.

## Reservations plugin

### 1. Ask for the day before suggesting times
- **Today:** The reservation flow suggests times right away, starting from now.
- **Problem:** Hardly anyone wants a reservation for right now.
- **Wanted:** Ask for the day first, then suggest times on that day.

### 2. Per-resource reservation settings look out of place
- **Today:** The resource settings page is neatly grouped, then the reservation settings follow as one large form.
- **Wanted:** Fit the reservation settings into the same grouped layout as the rest of the page.

### 14. Reservations on the resource page are overwhelming
- **Today:** The reservations UI on the resource page is too much, feels overwhelming and does not match the rest of the page.
- **Wanted:** A smaller, simpler reservations section on the resource page that fits its style. Unlike item 2, this is the resource page users see, not the settings page.

### 16. Bug: an active maintenance blocks all reservations
- **Today:** While a maintenance is active on a resource, the reservation flow suggests no times and shows every date as blocked.
- **Wanted:** An active maintenance does not block creating reservations.
- **Open question:** Should times that overlap a maintenance with a known end still be blocked, or flagged with a warning?

## Attractap

### 3. Euro button ("my payments") belongs on the resource list
- **Today:** The euro button that opens my payments is on the resource details screen.
- **Wanted:** Put it on the resource list.

### 4. Pairing PIN input should look like a PIN input
- **Today:** The PIN for Attractap pairing is entered in a plain text field.
- **Wanted:** One box per character, like a 2FA code input.

### 7. Tapping a resource thumbnail should open the resource
- **Today:** In the Attractap resource list, tapping a resource's thumbnail does not open it.
- **Wanted:** Tapping the thumbnail opens the resource.
## Licensing

### 5. A new license should take effect right away
- **Today:** After a new license arrives from the license server, newly licensed features are not visible straight away.
- **Wanted:** Backend and frontend reload or update automatically so the new features show up immediately.

## Plugins / devices

### 6. One "add device" flow for all plugins
- **Today:** Several plugins provide devices, and each ships its own page and navigation item for setting up new devices.
- **Wanted:** Plugins provide the setup UI and details; core renders them in the devices list under the plus button, similar to Home Assistant's "add integration/device" flow.
- **Also editing:** Editing an existing device should happen in the same core device page(s), using UI and configuration that the plugin provides, not on a separate page per plugin.

### 12. Test buttons and live state in device details
- **Wanted:** The device details page shows live state values (for example on/off, readings) and offers test buttons (for example switch on/off) so admins can check a device works without leaving the page.

### 13. Overhaul the device pages and forms
- **Today:** Device pages and forms look ugly and lack structure.
- **Wanted:** Redesign and refactor the device pages and forms with a clear structure, consistent with the rest of the app (grouped sections, shared components).

### 17. MQTT device setup suggests topics, values and JSON paths from live messages
- **Today:** Topic, values and JSON paths are typed by hand when setting up an MQTT device.
- **Wanted:** While setting up or editing an MQTT device, listen for incoming messages and offer them as input/autocomplete suggestions in the editor fields: topics, values, JSON paths.

## General UI

### 8. Same default thumbnail everywhere instead of initials
- **Today:** A resource without its own image shows its initials as the thumbnail, for example in the Attractap resource list.
- **Wanted:** One shared default (fallback) thumbnail image instead of the initials, used everywhere resource thumbnails appear (Attractap and the web app alike).

### 11. Whole table row opens the item
- **Today:** In tables, you have to click the item's name to open it.
- **Wanted:** Every table row is clickable as a whole and opens the item wherever you click. Controls inside the row, such as the ⋮ actions menu, keep their own action.

## CI / build pipeline

### 9. Make nightly and release pipelines faster and more reliable
- **Today:** PR CI was recently sped up (#2451). The nightly pipeline breaks often and takes a long time, and the release pipeline (and similar ones) have the same problems.
- **Wanted:** Do the same kind of work for nightly, release and the other long pipelines: shorter run times and fewer breakages.

## Website / SEO

### 10. Rank for the access-control and locker keywords competitors show up for
- **Today:** A colleague keeps seeing search results from competitors such as Gantner for "Elektronische Zutrittssysteme" (electronic access systems), shown as "Verwalten Sie Schränke effizient mit smarten Schließsystemen und digitaler …" (manage lockers efficiently with smart locking systems and digital …). Our homepage does not show up for these searches.
- **Wanted:** Add these keywords to the homepage and docs (German and English): electronic access systems, smart locking systems, locker management, and similar. Optimize SEO for them.
- **Note:** The Gantner result in the screenshot is marked "Sponsored", so it is a paid ad. SEO improves organic ranking only; matching ad placement would need a paid campaign. Worth deciding whether that is in scope.

## Flows

### 15. New feature: simple flows
- **Today:** Every resource flow is built on the flow canvas. For most setups that is far more than needed: most flows only switch a device on and off and watch its health.
- **Wanted:** A simple mode, shown by default, that hides the canvas and replaces it with a short wizard or questionnaire for the basic cases (for example: which device to switch, on/off at usage start/end, health monitoring).
- **Storage:** The simple mode saves and runs a normal flow in the background; it is only a simpler view of it.
- **Advanced toggle:** Switching to advanced opens the canvas with everything already configured in simple mode.
- **Going back to simple:** Anything the simple mode cannot express is removed, after a warning that lists what will be lost.
