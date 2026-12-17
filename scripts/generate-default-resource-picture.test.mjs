import assert from 'node:assert/strict';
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
