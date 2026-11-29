# Tap tile light test (prototype, temporary)

These are test prints for comparing how the tap tile's dot ring lights up. They are not parts of the case: print the
tile from [`case/cad/attractap-tile.3mf`](../../cad/attractap-tile.3mf). Delete this folder once transparent ABS has
been tried and the skin is chosen.

Each file is the tap tile from the case design, with the two rows of 2 mm dots on a 3 mm grid (92 dots). The only
difference between them is the skin over the dots. Notches in the tile's flange, cut from the back, tell the prints
apart once they are off the plate.

| File | Notches | Skin over the dots | Result in white ABS+ (29 Nov 2026) |
| --- | --- | --- | --- |
| `tile-pixels-open-3-notches.3mf` | 3 | none: the dots are open through the face | brightest; the holes are visible |
| `tile-pixels-skin0.2-6-notches.3mf` | 6 | 0.2 mm, printed as one 0.2 mm layer | sagged, gaps over the dots |
| `tile-pixels-skin0.4-4-notches.3mf` | 4 | 0.4 mm, printed as two 0.2 mm layers (the case design) | closed, but dim |

The next test is the same set in transparent ABS. A thinner skin may close there, or a 0.4 mm skin may be bright
enough. The skin is the design's `tile_skin_t` parameter.

## Printing

Print as the case's tile. Lay it on its back, black top and white body, with no brim.

- **Supports:** in the light channel only, from the build plate, normal (auto), snug. Top Z distance 0.2 mm, with
  2 interface layers. Block supports from z 4.35 mm up, so that none go into the dots.
- **Layers:** 0.1 mm up to z 4.9 mm. Then 0.2 mm layers over the dots up to z 5.3 mm, so that the skin prints as
  whole layers. Then 0.1 mm to the top.
- **Plates:** a prime tower makes every tile on a plate share its layer heights, so the layer heights above suit all
  three variants.
