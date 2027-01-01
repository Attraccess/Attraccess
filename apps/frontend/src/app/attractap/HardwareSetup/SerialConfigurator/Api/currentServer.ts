import { getBaseUrl } from '../../../../../api/index';

/** A server as a reader stores it. */
export interface ReaderServer {
  hostname: string;
  port: number;
  useSSL: boolean;
}

/** The server this page was opened from. */
export function currentServer(): ReaderServer {
  const { hostname, port, protocol } = new URL(getBaseUrl());
  const useSSL = protocol === 'https:';
  return { hostname, port: Number(port) || (useSSL ? 443 : 80), useSSL };
}

export function isSameServer(a: ReaderServer, b: ReaderServer): boolean {
  return a.hostname === b.hostname && a.port === b.port && a.useSSL === b.useSSL;
}
