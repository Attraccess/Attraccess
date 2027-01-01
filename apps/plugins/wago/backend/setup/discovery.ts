/** Which addresses the server looks at for new controllers, and which of them are WAGO devices. */
import { existsSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { isPrivateIpv4 } from '../../shared/private-address';
import { isWagoController, WAGO_WEB_PORTS } from './recognise';

const MIN_PREFIX = 22;
const MAX_ADDRESSES = 4096;
const PARALLEL = 64;
const CONNECT_TIMEOUT_MS = 800;

const toNumber = (address: string) => address.split('.').reduce((value, octet) => value * 256 + Number(octet), 0);
const toAddress = (value: number) => [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.');

/** The host addresses of `address/prefix`, never more than a /22. */
export function addressesOf(address: string, prefix: number): string[] {
  const size = 2 ** (32 - Math.max(MIN_PREFIX, Math.min(32, prefix)));
  const first = Math.floor(toNumber(address) / size) * size;
  const hosts = Array.from({ length: size }, (_, index) => toAddress(first + index));
  return size > 2 ? hosts.slice(1, -1) : hosts;
}

async function privateAddressOf(host: string | null | undefined): Promise<string | null> {
  if (!host || !/^[a-zA-Z0-9.-]{1,253}$/.test(host)) return null;
  try {
    const { address } = await lookup(host, { family: 4 });
    return isPrivateIpv4(address) ? address : null;
  } catch {
    return null;
  }
}

export interface SearchRange {
  addresses: string[];
  /** Nothing told where the controllers could be, so the person is asked for a range. */
  unknown: boolean;
}

export async function searchRange(options: {
  /** Host names the controller's network can be guessed from: the application's and the MQTT server's. */
  hosts: (string | null | undefined)[];
  /** A range the person entered, as `192.168.1.0/24`. */
  range?: string;
  interfaces?: ReturnType<typeof networkInterfaces>;
  /** Inside a container the server only sees its bridge network. */
  contained?: boolean;
}): Promise<SearchRange> {
  const entered = /^([\d.]+)\/(\d{1,2})$/.exec(options.range?.trim() ?? '');
  if (entered && isPrivateIpv4(entered[1]))
    return { addresses: addressesOf(entered[1], Number(entered[2])), unknown: false };
  const guessed = (await Promise.all(options.hosts.map(privateAddressOf))).filter((address) => !!address);
  const own = Object.values(options.interfaces ?? networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === 'IPv4' && !entry.internal && isPrivateIpv4(entry.address));
  const addresses = new Set<string>();
  for (const address of guessed) for (const host of addressesOf(address, 24)) addresses.add(host);
  for (const entry of own)
    for (const host of addressesOf(entry.address, Number(entry.cidr?.split('/')[1] ?? 24))) addresses.add(host);
  for (const entry of own) addresses.delete(entry.address);
  const contained = options.contained ?? existsSync('/.dockerenv');
  return { addresses: [...addresses].slice(0, MAX_ADDRESSES), unknown: !guessed.length && (contained || !own.length) };
}

const answersOn = (address: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host: address, port });
    const done = (value: boolean) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });

async function hasWebPage(address: string): Promise<boolean> {
  const answers = await Promise.all(WAGO_WEB_PORTS.map((port) => answersOn(address, port)));
  return answers.some(Boolean);
}

export async function findWagoControllers(
  addresses: string[],
  probe: (address: string) => Promise<boolean> = async (address) =>
    (await hasWebPage(address)) && isWagoController(address, 3_000),
): Promise<string[]> {
  const queue = [...addresses];
  const found: string[] = [];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let address = queue.shift(); address; address = queue.shift()) if (await probe(address)) found.push(address);
    }),
  );
  return found.sort((a, b) => toNumber(a) - toNumber(b));
}
