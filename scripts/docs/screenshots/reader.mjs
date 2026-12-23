// Takes the reader display pictures of the manual: docs/_media/attractap/<language>/<name>.webp. No reader, browser or
// server is needed: apps/attractap/desktop/tests/docs_pictures.cpp draws the firmware's own screens with made-up data.
//
//   node scripts/docs/screenshots/reader.mjs                    every picture
//   node scripts/docs/screenshots/reader.mjs manage top-up      only these
//
// Needs what the desktop reader needs (apps/attractap/desktop/README.md). LVGL_SOURCE_DIR names an LVGL 9.3.0 source
// tree to use instead of a download.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { machinePicture } from './demo.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const build = path.join(root, 'dist/apps/attractap-desktop');
const program = path.join(build, 'attractap-docs-pictures');
const SIZE = 480;

const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
const lvgl = process.env.LVGL_SOURCE_DIR;
run('cmake', [
  '-S',
  'apps/attractap/desktop',
  '-B',
  build,
  '-DCMAKE_BUILD_TYPE=Release',
  ...(lvgl ? [`-DLVGL_SOURCE_DIR=${lvgl}`] : []),
]);
console.log('Building the reader screens (a few minutes the first time) ...');
run('cmake', ['--build', build, '--parallel', '3', '--target', 'attractap-docs-pictures']);

/** The machines' pictures (lucide icons, ISC license) by the ids in docs_pictures.cpp, like in the web app's pictures. */
const PHOTOS = {
  1: ['zap', '#b4552d'],
  2: ['box', '#246e7b'],
  3: ['cog', '#4a5a8a'],
  4: ['axe', '#7a5a2f'],
  5: ['door-open', '#5b4a78'],
};
/** The sizes the server makes for a reader (apps/api/src/attractap/websockets/handlers/resource-images). */
const VARIANTS = { thumb: [72, 72], badge: [136, 136], banner: [480, 190], background: [480, 480] };

async function writePhotos(folder) {
  for (const [id, [icon, color]] of Object.entries(PHOTOS)) {
    const photo = machinePicture(icon, color);
    for (const [variant, [width, height]] of Object.entries(VARIANTS))
      await sharp(photo)
        .resize({ width, height, fit: 'cover' })
        .jpeg({ quality: 82, progressive: false, chromaSubsampling: '4:2:0' })
        .toFile(path.join(folder, `${id}-${variant}.jpg`));
  }
}

const known = execFileSync(program, { encoding: 'utf8' }).trim().split('\n');
const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !known.includes(name));
if (unknown.length > 0) {
  console.error(`No such picture: ${unknown.join(', ')}. There are: ${known.join(', ')}`);
  process.exit(1);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-pictures-'));
const failed = [];
try {
  await writePhotos(work);
  for (const language of ['en', 'de'])
    for (const name of wanted.length > 0 ? wanted : known) {
      try {
        execFileSync(program, [name, language, work, work], {
          env: { ...process.env, SDL_VIDEODRIVER: 'dummy', SDL_AUDIO_DRIVER: 'dummy', SDL_RENDER_DRIVER: 'software' },
          stdio: 'pipe',
          timeout: 60_000,
        });
      } catch (error) {
        failed.push(
          `${language}/${name}: ${
            String(error.stderr ?? '')
              .trim()
              .split('\n')
              .at(-1) || error.message
          }`,
        );
        continue;
      }
      const file = path.join(root, 'docs/_media/attractap', language, `${name}.webp`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await sharp(fs.readFileSync(path.join(work, `${name}.rgba`)), { raw: { width: SIZE, height: SIZE, channels: 4 } })
        .webp({ lossless: true, effort: 6 })
        .toFile(file);
      console.log(path.relative(root, file));
    }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
if (failed.length > 0) {
  console.error(`Not taken:\n${failed.join('\n')}`);
  process.exit(1);
}
