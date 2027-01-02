import type { ReaderServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';
import type { ReaderFinding, SiteFinding } from './findings';

const IPV4 = /\d{1,3}([.-]\d{1,3}){3}/g;

/** A host name as `URL` writes it, without an IP address in it; a name stays. */
function withoutIp(host: string): string {
  return host.startsWith('[') ? '(IP address)' : host.replace(IPV4, '(IP address)');
}

function address(url: string | null | undefined): string {
  if (!url || !URL.canParse(url)) return '(not set)';
  const { protocol, hostname, port } = new URL(url);
  return `${protocol}//${withoutIp(hostname)}${port ? `:${port}` : ''}`;
}

/** The host is what somebody typed on the reader, so it can hold anything; what is no host name is left out. */
function readerAddress({ hostname, port, useSSL }: ReaderServer): string {
  if (!hostname) return '(not set)';
  const url = `${useSSL ? 'https' : 'http'}://${hostname}`;
  if (!URL.canParse(url)) return '(not a valid address)';
  const { protocol, hostname: host } = new URL(url);
  return `${protocol}//${withoutIp(host)}:${port}`;
}

const hex = (value: number) => `0x${value.toString(16)}`;

function siteLines({ browserWebSocket, server }: SiteFinding): string[] {
  return [
    `Application URL: ${address(server?.applicationUrl)}`,
    `Site test, browser: websocket=${browserWebSocket ? 'ok' : 'failed'}`,
    `Site test, server: ${
      server?.checks
        .map(({ check, status, finding, httpStatus }) =>
          [`${check}=${status}`, finding, httpStatus && `HTTP ${httpStatus}`].filter(Boolean).join(' '),
        )
        .join(', ') ?? 'could not run'
    }`,
  ];
}

function readerLines(reader: ReaderFinding): string[] {
  if (reader.source === 'manual') return [`Reader shows: ${reader.sign} (${reader.kind})`];
  const { status } = reader;
  const { diagnosis } = status;
  return [
    `Reader: ${status.firmwareName ?? 'unknown model'}, firmware ${status.firmwareVersion ?? 'without diagnosis'}`,
    `Reader's server address: ${readerAddress(status)}`,
    `Reader status: ${status.status}`,
    ...(diagnosis
      ? [
          `Reader diagnosis: cause=${diagnosis.cause} last=${diagnosis.lastCause} module-missing=${diagnosis.readerModuleMissing}`,
          `Codes: http=${diagnosis.httpStatus} transport=${hex(diagnosis.transportError)} tls=${hex(diagnosis.tlsError)} ` +
            `certificate=${hex(diagnosis.certificateFlags)} socket=${diagnosis.socketError}`,
        ]
      : []),
  ];
}

interface SupportReportInput {
  baseUrl: string;
  version: string | undefined;
  site: SiteFinding | null;
  reader: ReaderFinding | null;
  result: string;
}

/**
 * The text behind "Copy result for support". In English for the support team. It is put together from single fields, so
 * it never holds a Wi-Fi name or password, PIN, token, key, pairing code or IP address.
 */
export function supportReport({ baseUrl, version, site, reader, result }: SupportReportInput): string {
  return [
    'Attractap connection help',
    `Opened at: ${address(baseUrl)}`,
    `Attraccess version: ${version ?? 'unknown'}`,
    ...(site ? siteLines(site) : ['Site test: not run']),
    ...(reader ? readerLines(reader) : ['Reader: not checked']),
    `Result: ${result}`,
  ].join('\n');
}
