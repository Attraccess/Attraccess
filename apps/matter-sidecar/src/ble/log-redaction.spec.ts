import { Bytes, Diagnostic, LogDestination, LogLevel, Logger } from '@matter/main';
import { redact, redactMatterLogs } from './log-redaction';

const SSID = 'Lab Wi-Fi 5G';
const PASSPHRASE = 'correct horse battery';
const hexOf = (text: string) => Bytes.toHex(Bytes.fromString(text));

describe('redactMatterLogs', () => {
  const written: { text: string; message: Diagnostic.Message }[] = [];
  const added: Diagnostic.Message[] = [];
  const logger = Logger.get('RedactionSpec');
  let forget: (() => void) | undefined;

  beforeEach(() => {
    written.length = 0;
    added.length = 0;
    // Nothing from this spec on the console.
    Logger.destinations.default.facilityLevels.RedactionSpec = LogLevel.FATAL;
    // One destination as matter.js builds it (formats, then writes), one that keeps the raw message itself.
    Logger.destinations.capture = LogDestination({
      name: 'capture',
      level: LogLevel.DEBUG,
      facilityLevels: {},
      write: (text: string, message: Diagnostic.Message) => void written.push({ text, message }),
    });
    Logger.destinations.raw = LogDestination({
      name: 'raw',
      level: LogLevel.DEBUG,
      facilityLevels: {},
      add: (message: Diagnostic.Message) => void added.push(message),
    });
    forget = redactMatterLogs([SSID, PASSPHRASE]);
  });

  afterEach(() => {
    forget?.();
    delete (Logger.destinations as Record<string, unknown>).capture;
    delete (Logger.destinations as Record<string, unknown>).raw;
    delete Logger.destinations.default.facilityLevels.RedactionSpec;
  });

  const everything = () =>
    JSON.stringify([
      written.map(({ text, message }) => [text, message.values.map(String)]),
      added.map((message) => message.values.map(String)),
    ]);

  it('keeps the SSID and the passphrase out of the formatted text and the message passed on', () => {
    // What matter.js's commissioning flow logs about the network, and the credentials as values.
    logger.info(`Commissionee failed to add WiFi network "${SSID}": bad credentials`);
    logger.info('credentials', PASSPHRASE, { network: { ssid: SSID } });
    logger.debug(`Commissionee is already connected to WiFi network ${SSID} (networkId ${hexOf(SSID)})`);
    logger.debug('networkId', Bytes.fromString(SSID), 'credentials', Bytes.fromString(PASSPHRASE));

    expect(written).toHaveLength(4);
    expect(added).toHaveLength(4);
    const output = everything();
    for (const secret of [SSID, PASSPHRASE, hexOf(SSID), hexOf(PASSPHRASE), hexOf(SSID).toUpperCase()]) {
      expect(output).not.toContain(secret);
    }
    expect(written[0].text).toContain('Commissionee failed to add WiFi network "[redacted]": bad credentials');
    expect(written[2].text).toContain('(networkId [redacted])');
    expect(added[1].values).toEqual(['credentials', '[redacted]', '[redacted]']);
  });

  it('passes a message without secrets on untouched, and forgets the secrets once the session ends', () => {
    const details = { node: 7 };
    logger.info('nothing secret here', details);
    expect(added[0].values[1]).toBe(details);

    forget?.();
    forget = undefined;
    logger.info(`network ${SSID}`);
    expect(written[1].text).toContain(SSID);
  });

  it('redacts an overlapping secret whole, longest first', () => {
    const stop = redactMatterLogs(['horse']);
    try {
      expect(redact(`${PASSPHRASE} and a horse`)).toBe('[redacted] and a [redacted]');
    } finally {
      stop();
    }
  });

  it('redacts even a one-letter secret, and redacting twice changes nothing', () => {
    const stop = redactMatterLogs(['e']);
    try {
      const once = redact('network e (networkId 65) here');
      expect(once).toBe('n[redacted]twork [redacted] (n[redacted]tworkId [redacted]) h[redacted]r[redacted]');
      expect(redact(once)).toBe(once);
    } finally {
      stop();
    }
  });
});
