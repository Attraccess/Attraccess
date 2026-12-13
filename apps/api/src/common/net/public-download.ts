import axios, { type AxiosResponse } from 'axios';
import { lookup } from 'dns/promises';
import ipaddr from 'ipaddr.js';

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

/** Why a URL was not fetched; `message` says it in words. */
export class PublicDownloadError extends Error {}

function isPublic(address: string): boolean {
  const parsed = ipaddr.parse(address);
  // "::a.b.c.d", the old way to write an IPv4 address as IPv6: `range()` takes it for a public one.
  const embedsIpv4 = parsed.kind() === 'ipv6' && (parsed as ipaddr.IPv6).match(ipaddr.IPv6.parse('::'), 96);
  return !embedsIpv4 && parsed.range() === 'unicast';
}

/** The addresses of a host, when every one of them is public. Private, loopback, link-local and mapped ones throw. */
export async function resolvePublicAddresses(hostname: string): Promise<ResolvedAddress[]> {
  // A literal IPv6 host carries brackets in a URL.
  const addresses = await lookup(hostname.replace(/^\[(.*)\]$/, '$1'), { all: true, verbatim: true });
  if (addresses.length === 0 || !addresses.every(({ address }) => isPublic(address))) {
    throw new PublicDownloadError('The host does not resolve to public addresses only');
  }
  return addresses.map(({ address, family }) => ({ address, family: family as 4 | 6 }));
}

export interface PinnedDownloadOptions {
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
  headers?: Record<string, string>;
  /** Checks one hop (the first URL and every redirect target) and returns the addresses it may connect to. */
  resolve: (url: URL) => Promise<ResolvedAddress[]>;
}

/**
 * Downloads a URL without trusting DNS twice: every hop is resolved and checked once, and the connection goes to one of the
 * addresses that were checked. The time limit covers the whole download, redirects included.
 */
export async function downloadPinned(url: string, options: PinnedDownloadOptions): Promise<Buffer> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  let target = new URL(url);
  for (let redirects = 0; redirects <= options.maxRedirects; redirects += 1) {
    const pinned = await options.resolve(target);
    signal.throwIfAborted();
    const response: AxiosResponse<ArrayBuffer> = await axios.get<ArrayBuffer>(target.toString(), {
      responseType: 'arraybuffer',
      timeout: options.timeoutMs,
      signal,
      maxContentLength: options.maxBytes,
      maxRedirects: 0,
      // A proxy would resolve the host itself, past the check above.
      proxy: false,
      validateStatus: (status) => status >= 200 && status < 400,
      headers: options.headers,
      lookup: (hostname, _options, callback) => {
        if (hostname !== target.hostname) return callback(new PublicDownloadError('Unexpected host'), '', 4);
        // All of them: Node goes on to the next one when a server cannot reach the first, e.g. without IPv6.
        callback(null, pinned);
      },
    });
    if (response.status < 300) return Buffer.from(response.data);
    const location = response.headers.location;
    if (!location) throw new PublicDownloadError('The redirect has no destination');
    target = new URL(location, target);
  }
  throw new PublicDownloadError('The redirect limit was exceeded');
}

/** Downloads from any public http(s) address, e.g. a picture somebody linked. */
export function downloadFromPublicInternet(
  url: string,
  limits: Pick<PinnedDownloadOptions, 'maxBytes' | 'timeoutMs' | 'maxRedirects'>,
): Promise<Buffer> {
  return downloadPinned(url, {
    ...limits,
    resolve: (target) => {
      if (target.protocol !== 'https:' && target.protocol !== 'http:') {
        throw new PublicDownloadError('Only http and https addresses are fetched');
      }
      if (target.username || target.password)
        throw new PublicDownloadError('Addresses with credentials are not fetched');
      return resolvePublicAddresses(target.hostname);
    },
  });
}
