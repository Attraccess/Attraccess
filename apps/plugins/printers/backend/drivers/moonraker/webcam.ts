// The webcam's still picture. Only ever asks the printer's own host, and never sends it the API key.
import { MAX_CAMERA_BYTES, PrinterError, type CameraImage } from '../contract';
import { cameraImage } from '../shared/camera';
import { baseUrl, printerFetch, readLimited } from '../shared/http';
import { asText } from '../shared/values';
import type { WebcamEntry } from './api-types';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

const sameHost = (a: string, b: string) =>
  a.toLowerCase().replace(/^\[|\]$/g, '') === b.toLowerCase().replace(/^\[|\]$/g, '');

/**
 * Where to fetch a snapshot URL from: the URLs to try in order, empty when it points anywhere but to the printer.
 * A relative URL is served by the web server of the printer, which is Moonraker's port or port 80.
 */
export function snapshotUrls(value: unknown, host: string, port: number): URL[] {
  const text = asText(value, 2000);
  if (!text) return [];
  try {
    if (text.startsWith('/') && !text.startsWith('//')) {
      const api = new URL(text, baseUrl(host, port));
      return port === 80 ? [api] : [api, new URL(text, baseUrl(host, null))];
    }
    const url = new URL(text);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return [];
    if (!LOOPBACK.has(url.hostname)) return sameHost(url.hostname, host) ? [url] : [];
    url.hostname = new URL(baseUrl(host, null)).hostname;
    // A camera server that only listens on the printer itself is usually published under /webcam/.
    return url.pathname === '/' ? [url, new URL(`/webcam/${url.search}`, baseUrl(host, port))] : [url];
  } catch {
    return [];
  }
}

export function firstSnapshotUrls(webcams: WebcamEntry[], host: string, port: number): URL[] {
  for (const webcam of webcams) {
    if (webcam.enabled === false) continue;
    const urls = snapshotUrls(webcam.snapshot_url, host, port);
    if (urls.length) return urls;
  }
  return [];
}

export async function fetchSnapshot(urls: URL[], timeoutMs: number): Promise<CameraImage | null> {
  for (const url of urls) {
    try {
      const response = await printerFetch(url, { timeoutMs });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        continue;
      }
      const image = cameraImage(await readLimited(response, MAX_CAMERA_BYTES));
      if (image) return image;
    } catch (error) {
      if (!(error instanceof PrinterError) && !(error instanceof Error)) throw error;
    }
  }
  return null;
}
