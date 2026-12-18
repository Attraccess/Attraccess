#!/usr/bin/env node
// Run: node scripts/generate-default-resource-picture.mjs [--check]
// The one default picture of a resource without an uploaded picture: the Attraccess logo mark (the keyhole with the
// raccoon) centred on a neutral square. The web app shows the PNG; the Touch reader embeds RGB565 renditions of the
// same composition (72 px list thumbnail, 136 px "usage started" badge). Edit LOGO / BACKGROUND / PADDING here and
// rerun; `--check` fails when the committed files differ (CI/test use). generate-brand-assets.mjs renders the same
// files from the logo it makes, so a new logo regenerates (and check-brand-assets checks) them too.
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

/** The default picture as raw RGB (no alpha), `size` square, from `logo` (a path or PNG bytes). */
export async function render(size, logo = LOGO) {
  const inner = Math.round(size * (1 - 2 * PADDING));
  const mark = await sharp(logo).trim().resize(inner, inner, { fit: 'inside', kernel: 'lanczos3' }).png().toBuffer();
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

/** Every file of the default picture (absolute path -> bytes), made from `logo` (a path or PNG bytes). */
export async function outputs(logo = LOGO) {
  const files = new Map();
  files.set(WEB_PICTURE, await (await render(WEB_SIZE, logo)).png({ compressionLevel: 9 }).toBuffer());
  for (const size of READER_SIZES) {
    const rgb = await (await render(size, logo)).raw().toBuffer();
    files.set(resolve(IMAGE_DIR, `resource_default_${size}.rgb565`), toRgb565(rgb));
  }
  return files;
}

/** Decoded pixels, as PNG bytes may differ between sharp builds. */
async function samePixels(a, b) {
  const [x, y] = await Promise.all([a, b].map((png) => sharp(png).raw().toBuffer({ resolveWithObject: true })));
  return x.info.width === y.info.width && x.info.height === y.info.height && x.data.equals(y.data);
}

async function isCurrent(path, data) {
  const current = await readFile(path).catch(() => null);
  if (!current) return false;
  return path.endsWith('.png') ? samePixels(current, data) : current.equals(data);
}

/** The files of `files` (path -> bytes) whose committed copy is missing or differs. */
export async function staleOutputs(files) {
  const stale = [];
  for (const [path, data] of files) if (!(await isCurrent(path, data))) stale.push(path);
  return stale;
}

async function writeOutputs(files) {
  for (const [path, data] of files) {
    await writeFile(path, data);
    console.log(`wrote ${path}`);
  }
}

function failOnStale(stale) {
  for (const path of stale) console.error(`${path} is out of date`);
  if (stale.length === 0) return;
  console.error('Run: node scripts/generate-default-resource-picture.mjs');
  process.exit(1);
}

async function main() {
  const files = await outputs();
  if (process.argv.includes('--check')) failOnStale(await staleOutputs(files));
  else await writeOutputs(files);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
