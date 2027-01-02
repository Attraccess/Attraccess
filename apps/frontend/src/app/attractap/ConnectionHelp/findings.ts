import type { ReaderSiteTestDto } from '@attraccess/react-query-client';
import type { ApiStatusData } from '../HardwareSetup/SerialConfigurator/Auth/context';
import { currentServer, isSameServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';
import { toHelpCause, type HelpCause, type ReaderKind } from './helpCauses';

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
  | { source: 'manual'; kind: ReaderKind; sign: string; causes: readonly HelpCause[] };

export function siteCause({ browserWebSocket, server }: SiteFinding): HelpCause | null {
  // Typed, not looked up: a cause the server adds must get its texts here.
  const fromServer: HelpCause | undefined = server?.cause ? (`${server.cause}` as const) : undefined;
  return fromServer ?? (browserWebSocket ? null : 'proxy-websocket');
}

/** Whether every part of the site test ran, so that "no fault found" holds for the whole site. */
export function isFullyTested({ server }: SiteFinding): boolean {
  return !!server?.applicationUrl && server.checks.every(({ status }) => status !== 'not_tested');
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

/** What to say at the end when there is no cause to explain. */
export type Verdict =
  'readerFine' | 'connectedElsewhere' | 'waiting' | 'unclear' | 'siteFine' | 'siteIncomplete' | 'unchecked';

export function verdictWithoutCause(site: SiteFinding | null, reader: ReaderFinding | null): Verdict {
  if (reader?.source === 'device') {
    if (reader.connected) return isSameServer(reader.status, currentServer()) ? 'readerFine' : 'connectedElsewhere';
    return reader.status.status === 'pending_approval' ? 'waiting' : 'unclear';
  }
  if (!site) return 'unchecked';
  return isFullyTested(site) ? 'siteFine' : 'siteIncomplete';
}
