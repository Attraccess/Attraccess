import type { ReaderFinding, SiteFinding } from './findings';

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** A server address without an IP address in it; a name stays. */
function withoutIp(host: string): string {
  return IPV4.test(host) || host.includes(':') ? '(IP address)' : host;
}

function address(url: string | null | undefined): string {
  if (!url || !URL.canParse(url)) return '(not set)';
  const { protocol, hostname, port } = new URL(url);
  return `${protocol}//${withoutIp(hostname)}${port ? `:${port}` : ''}`;
}

const hex = (value: number) => `0x${value.toString(16)}`;

function siteLines({ browserWebSocket, server }: SiteFinding): string[] {
  return [
    `Attraccess version: ${server?.version ?? 'unknown'}`,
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
  if (reader.source === 'manual') return [`Reader shows: ${reader.sign}`];
  const { status } = reader;
  const { diagnosis } = status;
  const url = `${status.useSSL ? 'https' : 'http'}://${withoutIp(status.hostname)}:${status.port}`;
  return [
    `Reader: ${status.firmwareName ?? 'unknown model'}, firmware ${status.firmwareVersion ?? 'without diagnosis'}`,
    `Reader's server address: ${url}`,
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

/**
 * The text behind "Copy result for support". In English for the support team. It is put together from single fields, so
 * it never holds a Wi-Fi name or password, PIN, token, key, pairing code or IP address.
 */
export function supportReport(
  baseUrl: string,
  site: SiteFinding | null,
  reader: ReaderFinding | null,
  causes: readonly string[],
): string {
  return [
    'Attractap connection help',
    `Opened at: ${address(baseUrl)}`,
    ...(site ? siteLines(site) : ['Site test: not run']),
    ...(reader ? readerLines(reader) : ['Reader: not checked']),
    `Result: ${causes.join(', ') || 'no fault found'}`,
  ].join('\n');
}
