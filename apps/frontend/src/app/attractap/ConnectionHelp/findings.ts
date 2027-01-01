import type { ReaderSiteTestDto } from '@attraccess/react-query-client';
import type { ApiStatusData } from '../HardwareSetup/SerialConfigurator/Auth/context';
import { toHelpCause, type HelpCause } from './helpCauses';

/** The outcome of "Test this site". */
export interface SiteFinding {
  /** Whether this browser could open the readers' WebSocket at the address it uses itself. */
  browserWebSocket: boolean;
  /** What the server found out about the Application URL; null when the test could not run. */
  server: ReaderSiteTestDto | null;
}

/** What is known about the reader: read from it over USB or Bluetooth, or chosen by hand. */
export type ReaderFinding =
  | { source: 'device'; status: ApiStatusData; connected: boolean; causes: readonly HelpCause[] }
  | { source: 'manual'; sign: string; causes: readonly HelpCause[] };

export function siteCause({ browserWebSocket, server }: SiteFinding): HelpCause | null {
  return toHelpCause(server?.cause) ?? (browserWebSocket ? null : 'proxy-websocket');
}

/** The cause a reader reports; null while it is connected, still trying, or runs firmware without a diagnosis. */
export function deviceCause({ status, diagnosis }: ApiStatusData): HelpCause | null {
  if (!diagnosis) return null;
  if (status !== 'authenticated') {
    const cause = toHelpCause(diagnosis.cause) ?? toHelpCause(diagnosis.lastCause);
    if (cause) return cause;
  }
  return diagnosis.readerModuleMissing ? 'reader-module' : null;
}

/** What to explain at the end. The reader knows best; the site test narrows down a sign with several meanings. */
export function conclude(site: SiteFinding | null, reader: ReaderFinding | null): readonly HelpCause[] {
  const fromSite = site ? siteCause(site) : null;
  if (!reader) return fromSite ? [fromSite] : [];
  if (reader.source === 'device' && reader.connected) return reader.causes;
  if (reader.causes.length === 0) return fromSite ? [fromSite] : [];
  if (fromSite && reader.causes.includes(fromSite)) return [fromSite];
  // Older firmware says "searching for certificate" for every fault, so a fault of the site is the answer.
  if (fromSite && reader.causes.includes('older-firmware')) return [fromSite, 'older-firmware'];
  return reader.causes;
}
