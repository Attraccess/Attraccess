# 3D Models

<!-- llms-description: Printable parts for your workshop: a key fob for RFID stickers and a cover that protects a smart plug from tampering. -->

Attraccess creates two useful parts for your 3D printer: a labeled key fob for RFID stickers, and a cover that keeps people from pressing or unplugging a smart plug. Open **Docs & Tools** → **3D Models** in the sidebar. Everybody who is signed in can use the page.

![The 3D Models page with a preview of the key fob and its settings](../../_media/app/en/resources-3d-models.webp)

## RFID Keychain Card

A tag of 60 × 40 × 2 mm with a hole for a key ring and a pocket for a round 25 mm RFID sticker. It is only offered while the Attractap module is in use.

1. Enter a **Label**, for example a name. Long labels shrink to fit.
2. Choose a **Format**. **3MF** already contains both colors.
3. Click **Download** and open the file in your slicer.
4. Add a pause at a height of **1.125 mm**.
5. Start the print. When it pauses, put the sticker into the pocket and continue.

Then [register the tag as a card](attractap/rfid-cards.md).

> [!NOTE]
> If you choose **STL**, you get two parts, one per color. Import both together.

## Smart Plug Security Cover

A two-part cover around a smart plug. Nobody can press its button or pull it out. Two openings take security seals, so you can see if somebody opened it.

1. Choose your **Smart plug**: Nous A1T / A1Z, Shelly Plus Plug S / Plug S Gen3 or Shelly Plug S (legacy).
2. Choose the **Plugged-in cable**: straight or angled, Schuko or Euro plug.
3. Compare **Cable opening** and **Height above smart plug** with your plug. The page explains how to measure.
4. Click **Download** and print both parts.
5. Test the fit, close the cover around the smart plug and put the seals through the openings.

> [!TIP]
> The shapes for the Shelly plugs are estimated from published sizes. Print one and test it first. If it is too tight, raise the **Extra device clearance**.

## See Also

- [RFID cards](attractap/rfid-cards.md)
- [Devices](devices/overview.md): connect a smart plug
