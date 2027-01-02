import type { ReaderSiteTestDto } from '@attraccess/react-query-client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ApiStatusData } from '../HardwareSetup/SerialConfigurator/Auth/context';
import { currentServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';
import {
  conclude,
  deviceCause,
  siteCause,
  verdictWithoutCause,
  type ReaderFinding,
  type SiteFinding,
} from './findings';
import { HELP_CAUSES, SIGNS } from './helpCauses';
import { supportReport } from './supportReport';
import de from './de.json';
import en from './en.json';

const site = (cause: string | null, browserWebSocket = true): SiteFinding => ({
  browserWebSocket,
  server: { version: '9.9.9', applicationUrl: 'https://lab.example.test', cause, checks: [] } as ReaderSiteTestDto,
});
const diagnosis = {
  cause: 'none',
  lastCause: 'none',
  searchingCertificate: false,
  readerModuleMissing: false,
  httpStatus: 404,
  transportError: 0,
  tlsError: 0x2700,
  certificateFlags: 8,
  socketError: 11,
};
const status = (overrides: Partial<ApiStatusData> = {}): ApiStatusData => ({
  status: 'connecting_websocket',
  hostname: 'lab.example.test',
  port: 443,
  useSSL: true,
  deviceId: '7',
  ...overrides,
});
const manual = (sign: string): ReaderFinding => ({
  source: 'manual',
  kind: 'lite',
  sign,
  causes: [...SIGNS.touch, ...SIGNS.lite].find(({ id }) => id === sign)?.causes ?? [],
});

describe('siteCause', () => {
  it('believes the server first, then the browser', () => {
    expect(siteCause(site('certificate', false))).toBe('certificate');
    expect(siteCause(site(null, false))).toBe('proxy-websocket');
    expect(siteCause({ browserWebSocket: true, server: null })).toBeNull();
  });
});

describe('deviceCause', () => {
  it('reads the shown cause, then the last failed attempt', () => {
    expect(deviceCause(status({ diagnosis: { ...diagnosis, cause: 'address', lastCause: 'network' } }))).toBe(
      'address',
    );
    expect(deviceCause(status({ diagnosis: { ...diagnosis, lastCause: 'unreachable' } }))).toBe('unreachable');
  });

  it('names a missing card reader module, and no old fault, once connected', () => {
    const connected = { ...diagnosis, lastCause: 'unreachable', readerModuleMissing: true };
    expect(deviceCause(status({ status: 'authenticated', diagnosis: connected }))).toBe('reader-module');
  });

  it('knows nothing about older firmware', () => expect(deviceCause(status())).toBeNull());
});

describe('conclude', () => {
  it('lets the site test narrow down a sign with several meanings', () => {
    expect(conclude(null, manual('blink2'))).toHaveLength(5);
    expect(conclude(site('proxy-websocket'), manual('blink2'))).toEqual(['proxy-websocket']);
    expect(conclude(site('proxy-websocket'), manual('blink4'))).toEqual(['network']);
  });

  it('answers "searching for certificate" with the fault of the site', () => {
    expect(conclude(site('proxy-websocket'), manual('searching'))).toEqual(['proxy-websocket', 'older-firmware']);
  });

  it('finds nothing wrong with a connected reader, whatever the site test says', () => {
    const connected: ReaderFinding = { source: 'device', status: status(), connected: true, causes: [] };
    expect(conclude(site('certificate'), connected)).toEqual([]);
    expect(conclude(site('certificate'), null)).toEqual(['certificate']);
    expect(conclude(null, null)).toEqual([]);
  });
});

describe('verdictWithoutCause', () => {
  const device = (overrides: Partial<ApiStatusData>): ReaderFinding => ({
    source: 'device',
    status: status(overrides),
    connected: overrides.status === 'authenticated',
    causes: [],
  });
  const here = { ...currentServer(), status: 'authenticated' as const };

  it.each([
    ['readerFine', device(here)],
    ['connectedElsewhere', device({ ...here, hostname: 'other.example.test' })],
    ['waiting', device({ status: 'pending_approval' })],
    ['unclear', device({})],
    ['unchecked', null],
  ] as const)('is %s', (verdict, reader) => expect(verdictWithoutCause(null, reader)).toBe(verdict));

  it('calls the site fine only after a complete test', () => {
    expect(verdictWithoutCause(site(null), null)).toBe('siteFine');
    expect(verdictWithoutCause({ browserWebSocket: true, server: null }, null)).toBe('siteIncomplete');
    const partly = site(null);
    partly.server?.checks.push({ check: 'reachable', status: 'not_tested', finding: null, httpStatus: null } as never);
    expect(verdictWithoutCause(partly, null)).toBe('siteIncomplete');
  });
});

describe('the texts and the firmware', () => {
  const firmware = (path: string) =>
    readFileSync(resolve(__dirname, '../../../../../attractap/firmware/src', path), 'utf8');

  it('explain every cause and sign in both languages', () => {
    const signs = Object.values(SIGNS).flat();
    for (const texts of [de, en]) {
      expect(Object.keys(texts.causes).sort()).toEqual([...HELP_CAUSES].sort());
      for (const { id } of signs) expect(texts.signs.items).toHaveProperty([id]);
    }
  });

  it('use the codes of the firmware', () => {
    const codes = [...firmware('connection_help/cause.hpp').matchAll(/return "([a-z-]+)";/g)].map(([, code]) => code);
    const own = ['older-firmware', 'dark', 'restarting'];
    expect(codes.filter((code) => code !== 'none')).toEqual(HELP_CAUSES.filter((cause) => !own.includes(cause)));
  });

  it('count the blinks of the Lite as the firmware does', () => {
    const cases = firmware('connection_help/cause.hpp').split('blinkCount(')[1].split('default')[0];
    for (const [, labels, count] of cases.matchAll(/((?:\s*case Cause::\w+:)+) return (\d);/g)) {
      const causes = [...labels.matchAll(/Cause::(\w+)/g)].map(([, name]) =>
        name.replace(/(?<=[a-z])([A-Z])/g, '-$1').toLowerCase(),
      );
      const sign = SIGNS.lite.find(({ id }) => id === `blink${count}`);
      expect([...(sign?.causes ?? [])].sort()).toEqual(causes.sort());
    }
    expect(SIGNS.lite.filter(({ id }) => id.startsWith('blink'))).toHaveLength(
      [...cases.matchAll(/ return [1-9];/g)].length,
    );
  });

  it('quote the titles on the screen of the Touch', () => {
    const titles = [
      ...firmware('display/messages.catalog.connection-help.hpp').matchAll(
        /Message::Help\w+Title, "([^"]+)", "([^"]+)"/g,
      ),
    ];
    expect(titles).toHaveLength(10);
    const quoted = (texts: Record<string, string>) =>
      HELP_CAUSES.slice(0, titles.length).map((cause) => texts[cause].replace(/^["„]|["“]$/g, ''));
    expect(quoted(de.signs.items)).toEqual(titles.map(([, german]) => german));
    expect(quoted(en.signs.items)).toEqual(titles.map(([, , english]) => english));
  });
});

describe('supportReport', () => {
  const report = (input: Partial<Parameters<typeof supportReport>[0]>) =>
    supportReport({
      baseUrl: 'https://lab.example.test',
      version: '9.9.9',
      site: null,
      reader: null,
      result: 'no cause (unclear)',
      ...input,
    });

  it('says what was not checked, with the version all the same', () => {
    expect(report({})).toBe(
      [
        'Attractap connection help',
        'Opened at: https://lab.example.test',
        'Attraccess version: 9.9.9',
        'Site test: not run',
        'Reader: not checked',
        'Result: no cause (unclear)',
      ].join('\n'),
    );
  });

  it.each(['192.168.7.9/app', '192.168.7.9.', 'u@192.168.7.9', '192.168.7.9:3000', 'fd00::7', '192-168-7-9.nip.io'])(
    'hides the IP address in "%s", typed on the reader',
    (hostname) => {
      const reader: ReaderFinding = { source: 'device', connected: false, causes: [], status: status({ hostname }) };
      expect(report({ reader })).not.toMatch(/192|fd00/);
    },
  );

  it('holds what support needs', () => {
    const finding = site('proxy-websocket', false);
    finding.server?.checks.push({
      check: 'websocket',
      status: 'failed',
      finding: 'not_forwarded',
      httpStatus: 404,
    } as never);
    const reader: ReaderFinding = {
      source: 'device',
      connected: false,
      causes: ['proxy-websocket'],
      status: status({
        firmwareName: 'attractap_touch_v2',
        firmwareVersion: '2.35.0',
        diagnosis: { ...diagnosis, cause: 'proxy-websocket' },
      }),
    };
    expect(report({ site: finding, reader, result: 'proxy-websocket' })).toBe(
      [
        'Attractap connection help',
        'Opened at: https://lab.example.test',
        'Attraccess version: 9.9.9',
        'Application URL: https://lab.example.test',
        'Site test, browser: websocket=failed',
        'Site test, server: websocket=failed not_forwarded HTTP 404',
        'Reader: attractap_touch_v2, firmware 2.35.0',
        "Reader's server address: https://lab.example.test:443",
        'Reader status: connecting_websocket',
        'Reader diagnosis: cause=proxy-websocket last=none module-missing=false',
        'Codes: http=404 transport=0x0 tls=0x2700 certificate=0x8 socket=11',
        'Result: proxy-websocket',
      ].join('\n'),
    );
  });

  it('holds no IP address and no pairing code', () => {
    const reader: ReaderFinding = {
      source: 'device',
      connected: false,
      causes: [],
      status: status({ hostname: '192.168.7.9', enrollmentCode: '424242', deviceId: '99887' }),
    };
    const finding = site(null);
    if (finding.server) finding.server.applicationUrl = 'http://[fd00::7]:3000';
    const text = report({ baseUrl: 'http://192.168.7.9:3000', site: finding, reader });
    expect(text).toContain('Opened at: http://(IP address):3000');
    expect(text).toContain('Application URL: http://(IP address):3000');
    expect(text).not.toMatch(/192\.168|fd00|424242|99887/);
  });
});
