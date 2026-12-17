#!/usr/bin/env node
// Run: node scripts/generate-default-resource-picture.mjs [--check]
// The one default picture of a resource without an uploaded picture: the Attraccess logo mark (the keyhole with the
// raccoon) centred on a neutral square. The web app shows the PNG; the Touch reader embeds RGB565 renditions of the
// same composition (72 px list thumbnail, 136 px "usage started" badge). Edit LOGO / BACKGROUND / PADDING here and
// rerun; `--check` fails when the committed files differ (CI/test use).
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const LOGO = resolve(root, 'apps/frontend/public/logo.png'); // the logo mark, transparent
export const WEB_PICTURE = resolve(root, 'apps/frontend/public/resource-no-picture.png');
export const IMAGE_DIR = resolve(root, 'apps/attractap/firmware/src/display/images');
export const BACKGROUND = { r: 0xd4, g: 0xd7, b: 0xdc }; // neutral: reads on light and dark themes and the reader
export const PADDING = 0.1; // share of the square left free on each side of the mark
export const WEB_SIZE = 256;
export const READER_SIZES = [72, 136];

/** The default picture as raw RGB (no alpha), `size` square. */
export async function render(size) {
  const inner = Math.round(size * (1 - 2 * PADDING));
  const mark = await sharp(LOGO).trim().resize(inner, inner, { fit: 'inside', kernel: 'lanczos3' }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 3, background: BACKGROUND } })
    .composite([{ input: mark, gravity: 'centre' }])
    .removeAlpha();
}

/** Little-endian RGB565 as the reader's other `.rgb565` assets (LV_COLOR_FORMAT_RGB565). */
export function toRgb565(rgb) {
  const out = Buffer.alloc((rgb.length / 3) * 2);
  for (let i = 0, o = 0; i < rgb.length; i += 3, o += 2)
    out.writeUInt16LE(((rgb[i] >> 3) << 11) | ((rgb[i + 1] >> 2) << 5) | (rgb[i + 2] >> 3), o);
  return out;
}

export async function outputs() {
  const files = new Map();
  files.set(WEB_PICTURE, await (await render(WEB_SIZE)).png({ compressionLevel: 9 }).toBuffer());
  for (const size of READER_SIZES) {
    const rgb = await (await render(size)).raw().toBuffer();
    files.set(resolve(IMAGE_DIR, `resource_default_${size}.rgb565`), toRgb565(rgb));
  }
  return files;
}

async function main() {
  const check = process.argv.includes('--check');
  let stale = false;
  for (const [path, data] of await outputs()) {
    if (check) {
      const current = await readFile(path).catch(() => null);
      // PNG bytes may differ between sharp builds; compare decoded pixels.
      const same = current && (path.endsWith('.png') ? await samePixels(current, data) : current.equals(data));
      if (!same) {
        console.error(`${path} is out of date`);
        stale = true;
      }
    } else {
      await writeFile(path, data);
      console.log(`wrote ${path}`);
    }
  }
  if (stale) {
    console.error('Run: node scripts/generate-default-resource-picture.mjs');
    process.exit(1);
  }
}

async function samePixels(a, b) {
  const [x, y] = await Promise.all([a, b].map((png) => sharp(png).raw().toBuffer({ resolveWithObject: true })));
  return x.info.width === y.info.width && x.info.height === y.info.height && x.data.equals(y.data);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
