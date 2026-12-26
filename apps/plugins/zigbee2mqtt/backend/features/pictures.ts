// The product pictures zigbee2mqtt.io has for the models Zigbee2MQTT supports. The model comes from MQTT and is not
// trusted: it only ever becomes one segment of the path on the one host, and nothing else is sent with the request.
const IMAGES = 'https://www.zigbee2mqtt.io/images/devices/';
/** A few models only exist as `.jpg`. */
const EXTENSIONS = ['.png', '.jpg'] as const;
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_MODEL_LENGTH = 100;

/** The file name of a model's picture, as Zigbee2MQTT's own frontend builds it; null for one that cannot be asked. */
export function pictureName(model: string): string | null {
  const name = model.replace(/[:\s/]/g, '-');
  if (name === '' || name === '.' || name === '..' || name.length > MAX_MODEL_LENGTH) return null;
  try {
    return encodeURIComponent(name);
  } catch {
    return null;
  }
}

async function bounded(response: Response): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Null when there is no picture of the model; throws when it cannot be found out. */
export async function zigbee2mqttPicture(model: string, signal: AbortSignal): Promise<Buffer | null> {
  const name = pictureName(model);
  if (!name) return null;
  for (const extension of EXTENSIONS) {
    const response = await fetch(`${IMAGES}${name}${extension}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      redirect: 'error',
      // No `User-Agent` of our own: the site does not need to know who asks.
    });
    if (response.status === 200) return bounded(response);
    await response.body?.cancel();
    if (response.status !== 404) throw new Error(`zigbee2mqtt.io answered ${response.status}`);
  }
  return null;
}
