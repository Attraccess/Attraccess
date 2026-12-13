export interface PixelImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Decodes the first QR code in an RGBA image. Runs in memory: the picture is never sent anywhere. jsQR is loaded on
 * first use, so it is not part of the page's main chunk. Light-on-dark codes are found too.
 */
export async function decodeQrFromPixels(image: PixelImage): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  return jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
}

/** The scanner and the image reader may hand over a text around the payload; only the setup code is kept. */
export function setupCodeFromScan(text: string): string {
  const match = /MT:[A-Z0-9.-]+/i.exec(text);
  return match ? match[0] : text.trim();
}
