import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import {
  IMAGE_DIR,
  READER_SIZES,
  WEB_PICTURE,
  WEB_SIZE,
  outputs,
  render,
  staleOutputs,
  toRgb565,
} from './generate-default-resource-picture.mjs';

test('the reader renditions are the committed RGB565 files, from the same source as the web picture', async () => {
  for (const size of READER_SIZES) {
    const committed = await readFile(resolve(IMAGE_DIR, `resource_default_${size}.rgb565`));
    assert.equal(committed.length, size * size * 2);
    const generated = [...(await outputs())].find(([path]) => path.endsWith(`resource_default_${size}.rgb565`))[1];
    assert.ok(
      committed.equals(generated),
      `resource_default_${size}.rgb565 is out of date; run scripts/generate-default-resource-picture.mjs`,
    );
  }
  const web = await sharp(WEB_PICTURE).metadata();
  assert.deepEqual([web.width, web.height], [WEB_SIZE, WEB_SIZE]);
});

test('the logo is centred on the neutral square and visible against it', async () => {
  const { data, info } = await (await render(72)).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
  assert.deepEqual(at(0, 0), at(info.width - 1, info.height - 1), 'the corners are the background');
  assert.notDeepEqual(at(36, 20), at(0, 0), 'the mark shows in the middle');
});

test('RGB565 packs little-endian with red in the high bits', () => {
  assert.deepEqual([...toRgb565(Buffer.from([255, 0, 0, 0, 0, 255]))], [0x00, 0xf8, 0x1f, 0x00]);
});

test('--check finds no drift in the committed files, and names a missing or changed file', async () => {
  const files = await outputs();
  assert.deepEqual(await staleOutputs(files), []);
  const [reader] = [...files.keys()].filter((path) => path.endsWith('.rgb565'));
  const changed = new Map(files).set(reader, Buffer.alloc(files.get(reader).length));
  const missing = new Map(changed).set(resolve(IMAGE_DIR, 'resource_default_missing.rgb565'), Buffer.alloc(2));
  assert.deepEqual(await staleOutputs(changed), [reader]);
  assert.equal((await staleOutputs(missing)).length, 2);
  const other = await sharp({ create: { width: WEB_SIZE, height: WEB_SIZE, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  assert.deepEqual(await staleOutputs(new Map([[WEB_PICTURE, other]])), [WEB_PICTURE]);
});

test('--check exits without an error while the committed files are current', () => {
  const result = spawnSync(process.execPath, ['scripts/generate-default-resource-picture.mjs', '--check'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});
