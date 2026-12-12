// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import qrcode from 'qrcode-generator';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const WASM = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
vi.mock('zxing-wasm/reader/zxing_reader.wasm?url', () => ({ default: '/assets/zxing_reader.wasm' }));

/** A light picture with one QR code of `scale` pixels per module at each place. */
function picture(codes: Array<{ text: string; x: number; y: number }>, scale = 3) {
  const [width, height] = [640, 320];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const { text, x, y } of codes) {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const size = code.getModuleCount() * scale;
    for (let row = 0; row < size; row += 1)
      for (let column = 0; column < size; column += 1)
        if (code.isDark(Math.floor(row / scale), Math.floor(column / scale)))
          data.fill(0, ((y + row) * width + x + column) * 4, ((y + row) * width + x + column) * 4 + 3);
  }
  return { data, width, height } as unknown as ImageData;
}

describe('decodeFrame', () => {
  const fetched: string[] = [];
  beforeEach(() => {
    vi.resetModules();
    fetched.length = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(String(url));
      return new Response(readFileSync(WASM), { headers: { 'content-type': 'application/wasm' } });
    });
  });

  it('finds every code with its corners, clockwise from the top left, using the bundled decoder only', async () => {
    const { decodeFrame } = await import('./decodeFrame');
    const found = await decodeFrame(
      picture([
        { text: 'MT:Y.K9042C00KA0648G00', x: 40, y: 50 },
        { text: 'https://example.com/resources/4', x: 350, y: 120 },
      ]),
    );
    expect(found.map(({ text }) => text).sort()).toEqual(['MT:Y.K9042C00KA0648G00', 'https://example.com/resources/4']);
    const [topLeft, topRight, bottomRight, bottomLeft] =
      found.find(({ text }) => text.startsWith('MT:'))?.corners ?? [];
    expect(Math.abs(topLeft.x - 40) + Math.abs(topLeft.y - 50)).toBeLessThan(6);
    expect(topRight.x).toBeGreaterThan(topLeft.x + 50);
    expect(bottomRight.y).toBeGreaterThan(topRight.y + 50);
    expect(bottomLeft.x).toBeLessThan(bottomRight.x - 50);
    expect(fetched).toEqual(['/assets/zxing_reader.wasm']);
  });

  it('finds nothing in a picture without a code', async () => {
    const { decodeFrame } = await import('./decodeFrame');
    await expect(decodeFrame(picture([]))).resolves.toEqual([]);
  });
});
