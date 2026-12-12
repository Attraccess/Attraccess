// Plugins compile this source too, some without these types for the `?url` import.
/// <reference types="vite/client" />
import type { FoundCode } from './types';

type Decoder = Pick<typeof import('zxing-wasm/reader'), 'readBarcodes'>;

let decoder: Promise<Decoder> | undefined;

/**
 * ZXing as WebAssembly, loaded on first use. The same decoder runs in every browser: the native `BarcodeDetector` is
 * missing in Firefox, Safari and Chrome on Windows and Linux. The `.wasm` file is part of the app, because the package
 * would otherwise fetch it from a public CDN, which an installation without internet access cannot reach.
 */
async function loadDecoder(): Promise<Decoder> {
  const [reader, { default: wasmUrl }] = await Promise.all([
    import('zxing-wasm/reader'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  await reader.prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  });
  return reader;
}

/** Loads ZXing once. Rejects when it cannot load; the next call then tries again. */
export function prepareDecoder(): Promise<Decoder> {
  decoder ??= loadDecoder().catch((error: unknown) => {
    decoder = undefined;
    throw error;
  });
  return decoder;
}

/** Every readable QR code in a picture. Runs in memory: nothing is recorded or sent. */
export async function decodeFrame(image: ImageData): Promise<FoundCode[]> {
  const { readBarcodes } = await prepareDecoder();
  const results = await readBarcodes(image, { formats: ['QRCode'] });
  return results
    .filter((result) => result.isValid && result.text !== '')
    .map(({ text, position }) => ({
      text,
      corners: [position.topLeft, position.topRight, position.bottomRight, position.bottomLeft],
    }));
}
