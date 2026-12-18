import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  cc100DeviceTrees,
  cc100IdentityOutput,
  fw28Revisions,
  fw31Compatible,
  fw31IdentityOutput,
  fw31Model,
  fw31OsRelease,
  fw31Revisions,
} from '../fixtures/fw31-identity';
import { fw31MinimalOd } from '../fixtures/fw31-minimal-od';
import {
  wagoFw31IdentityCheck,
  wagoFw31IdentityRead,
  isCc100Fw31Identity,
  readCc100Identity,
} from './firmware-identity';

const shellIdentity = (input: string) =>
  spawnSync('/bin/sh', ['-c', wagoFw31IdentityCheck().replace(wagoFw31IdentityRead(), 'cat')], {
    input,
    encoding: 'utf8',
  });
const agree = (input: string, supported: boolean) => {
  expect(isCc100Fw31Identity(input)).toBe(supported);
  const result = shellIdentity(input);
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe('');
  expect(result.status).toBe(supported ? 0 : 1);
};

describe('source-backed CC100 FW31 identity, not live qualification', () => {
  it('matches the owner capture model hash including the terminal NUL', () => {
    expect(createHash('sha256').update(fw31Model).digest('hex')).toBe(
      '728889ca9b67dac65330484dfa962d63dbdb709897d69f17bc6e0243497d80fa',
    );
  });
  it('accepts the real capture in host and POSIX shell', () => agree(fw31IdentityOutput(), true));
  it.each(['31', '4.9.1(31)', '04.09.01(30)', '04.09.01(32)', '$(printf 04.09.01(31))', ''])(
    'rejects unproven or wrong firmware %s',
    (version) => agree(fw31IdentityOutput(fw31OsRelease, `FIRMWARE=${version}\n`), false),
  );
  it.each([
    '',
    'FIRMWARE',
    fw31Revisions + fw31Revisions,
    fw31Revisions + 'FIRMWARE=04.09.01(30)\n',
    'FIRMWARE="04.09.01(31)\n',
    'FIRMWARE=04.09.01(31) # guessed\n',
    fw31Revisions + 'VERSION=31\n',
    fw31Revisions + 'malformed\n',
  ])('rejects absent, malformed, duplicate or misplaced revision metadata %s', (revisions) =>
    agree(fw31IdentityOutput(fw31OsRelease, revisions), false),
  );
  it.each([
    '',
    'CC100',
    '751-9301',
    'CC100-751-9302\0',
    'CC100-751-9301\n',
    'CC100-751-9301',
    fw31Model + '\0',
    fw31Model + 'other',
  ])('requires exact model %s', (model) => agree(fw31IdentityOutput(fw31OsRelease, fw31Revisions, model), false));
  it.each([
    '',
    fw31OsRelease + 'VERSION=2024.12.0\n',
    fw31OsRelease + 'FIRMWARE=04.09.01(31)\n',
    fw31OsRelease.replace('cc100', 'other'),
    fw31OsRelease.replace('VERSION="2024.12.0"', 'VERSION="31"'),
    fw31OsRelease + 'BROKEN\n',
    fw31OsRelease + 'NAME=duplicate\n',
  ])('rejects absent or conflicting os-release metadata %s', (osRelease) =>
    agree(fw31IdentityOutput(osRelease), false),
  );
  it('supports quoted assignment syntax, not release aliases', () =>
    agree(fw31IdentityOutput(fw31OsRelease, 'FIRMWARE="04.09.01(31)"'), true));
  it.each([0, 1, 9, 11, 13, 31, 127, 128, 255])('rejects control/non-ASCII byte %s', (byte) => {
    agree(fw31IdentityOutput(fw31OsRelease + '# ' + String.fromCharCode(byte)), false);
    agree(fw31IdentityOutput(fw31OsRelease, fw31Revisions + '# ' + String.fromCharCode(byte)), false);
  });
  it.each([8192, 8193, 17000])('bounds total source bytes at %s', (bytes) => {
    const prefix = fw31OsRelease + '#';
    const osRelease =
      prefix + 'x'.repeat(bytes - Buffer.byteLength(prefix + fw31Revisions + fw31Model + fw31Compatible));
    agree(fw31IdentityOutput(osRelease), bytes <= 8192);
  });
  it.each([
    (s: string) => s.replace('complete\n', ''),
    (s: string) => s + 'complete\n',
    (s: string) => s.replace('source1', 'source0'),
    (s: string) => s.replace('source1', 'source3'),
    (s: string) => s.replace(/source3\n[^\n]*\n/, ''),
    (s: string) => s.replace('complete\n', 'source4\n1\ncomplete\n'),
    (s: string) => s.replace('source0\n', 'source0\n' + ' '.repeat(50001) + '\n'),
  ])('rejects incomplete or corrupt framing', (change) => agree(change(fw31IdentityOutput()), false));
  it('executes bounded reads against isolated files and fails on a missing source', () => {
    const root = mkdtempSync(join(process.cwd(), '.wago-identity-'));
    try {
      mkdirSync(join(root, 'etc'));
      mkdirSync(join(root, 'bin'));
      writeFileSync(join(root, 'bin/od'), fw31MinimalOd, { mode: 0o700 });
      mkdirSync(join(root, 'sys/firmware/devicetree/base'), { recursive: true });
      writeFileSync(join(root, 'etc/os-release'), fw31OsRelease);
      writeFileSync(join(root, 'etc/REVISIONS'), fw31Revisions);
      writeFileSync(join(root, 'sys/firmware/devicetree/base/model'), fw31Model);
      writeFileSync(join(root, 'sys/firmware/devicetree/base/compatible'), fw31Compatible);
      const run = (script: string) =>
        spawnSync('/bin/sh', ['-c', script], {
          env: { ...process.env, root, PATH: `${root}/bin:/usr/bin:/bin` },
          encoding: 'utf8',
          timeout: 5000,
        });
      const read = run(wagoFw31IdentityRead(true));
      expect(read.status).toBe(0);
      agree(read.stdout, true);
      expect(run(wagoFw31IdentityCheck(true)).status).toBe(0);
      for (const fault of [
        'truncated',
        'bad-offset',
        'bad-byte',
        'bad-octal',
        'short-row',
        'extra-terminal',
        'wrong-terminal',
        'repeat-marker',
        'failed',
      ]) {
        const failed = run(`export OD_FAULT=${fault}; ${wagoFw31IdentityRead(true)}`);
        expect(failed.status).not.toBe(0);
        agree(failed.stdout, false);
        expect(run(`export OD_FAULT=${fault}; ${wagoFw31IdentityCheck(true)}`).status).toBe(1);
      }
      writeFileSync(join(root, 'bin/dd'), '#!/bin/sh\n/bin/dd "$@"\nexit 1\n', { mode: 0o700 });
      const failedProducer = run(wagoFw31IdentityRead(true));
      expect(failedProducer.status).not.toBe(0);
      agree(failedProducer.stdout, false);
      expect(run(wagoFw31IdentityCheck(true)).status).toBe(1);
      rmSync(join(root, 'bin/dd'));
      const padding = 8192 - Buffer.byteLength(fw31OsRelease + '#' + fw31Revisions + fw31Model + fw31Compatible);
      writeFileSync(join(root, 'etc/os-release'), fw31OsRelease + '#' + 'x'.repeat(padding));
      const boundary = run(wagoFw31IdentityRead(true));
      expect(Buffer.byteLength(boundary.stdout)).toBeLessThan(50000);
      agree(boundary.stdout, true);
      expect(run(wagoFw31IdentityCheck(true)).status).toBe(0);
      writeFileSync(join(root, 'etc/os-release'), fw31OsRelease + '#' + 'x'.repeat(20000));
      expect(run(wagoFw31IdentityCheck(true)).status).toBe(1);
      writeFileSync(join(root, 'etc/os-release'), fw31OsRelease);
      rmSync(join(root, 'sys/firmware/devicetree/base/compatible'));
      expect(readCc100Identity(run(wagoFw31IdentityRead(true)).stdout)).toEqual({ status: 'unreadable' });
      expect(run(wagoFw31IdentityCheck(true)).status).toBe(1);
      writeFileSync(join(root, 'sys/firmware/devicetree/base/compatible'), fw31Compatible);
      rmSync(join(root, 'etc/REVISIONS'));
      expect(isCc100Fw31Identity(run(wagoFw31IdentityRead(true)).stdout)).toBe(false);
      expect(run(wagoFw31IdentityCheck(true)).status).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('CC100 variant identity (TypeScript and on-device awk agree)', () => {
  it.each(['751-9301', '751-9401', '751-9403'] as const)('accepts %s on FW31 as that variant', (model) => {
    expect(readCc100Identity(cc100IdentityOutput(model))).toEqual({
      status: 'supported',
      model,
      firmware: '04.09.01(31)',
    });
    agree(cc100IdentityOutput(model), true);
  });

  it('keeps accepting the exact 751-9301 FW31 capture (regression for installed controllers)', () => {
    expect(readCc100Identity(fw31IdentityOutput())).toMatchObject({ status: 'supported', model: '751-9301' });
    agree(fw31IdentityOutput(), true);
  });

  it('detects the 751-9402 from its DEVCONF despite WAGO reporting it as CC100-751-9401, and refuses it', () => {
    expect(readCc100Identity(cc100IdentityOutput('751-9402'))).toEqual({
      status: 'unsupported-model',
      model: '751-9402',
      firmware: '04.09.01(31)',
    });
    agree(cc100IdentityOutput('751-9402'), false);
  });

  it.each(['751-9301', '751-9401', '751-9403'] as const)('reports the found firmware of a %s on FW28', (model) => {
    expect(readCc100Identity(cc100IdentityOutput(model, fw28Revisions))).toEqual({
      status: 'unsupported-firmware',
      model,
      firmware: '04.06.03(28)',
    });
    agree(cc100IdentityOutput(model, fw28Revisions), false);
  });

  it('also refuses a 751-9402 whose firmware reports its own order number', () => {
    const output = fw31IdentityOutput(
      fw31OsRelease,
      fw31Revisions,
      'CC100-751-9402\0',
      cc100DeviceTrees['751-9402'].compatible,
    );
    expect(readCc100Identity(output)).toMatchObject({ status: 'unsupported-model', model: '751-9402' });
    agree(output, false);
  });

  it('accepts a 751-9301 whose compatible entry names another SoC prefix with the same DEVCONF', () => {
    // FW31's device tree is not public: only vendor, "cc100" and the DEVCONF suffix decide.
    const output = fw31IdentityOutput(
      fw31OsRelease,
      fw31Revisions,
      fw31Model,
      'wago,stm32mp153-cc100-1011\0st,stm32mp153\0',
    );
    expect(readCc100Identity(output)).toMatchObject({ status: 'supported', model: '751-9301' });
    agree(output, true);
  });

  it('reports the 751-9402 model before its FW28 firmware', () =>
    expect(readCc100Identity(cc100IdentityOutput('751-9402', fw28Revisions))).toEqual({
      status: 'unsupported-model',
      model: '751-9402',
      firmware: '04.06.03(28)',
    }));

  it.each([
    ['FW30', 'FIRMWARE=04.08.09(30)\n', '04.08.09(30)'],
    ['missing firmware', '', null],
    ['unreadable firmware', 'FIRMWARE=$(reboot)\n', null],
  ])('reports %s on a supported variant', (_case, revisions, firmware) => {
    expect(readCc100Identity(cc100IdentityOutput('751-9403', revisions))).toEqual({
      status: 'unsupported-firmware',
      model: '751-9403',
      firmware,
    });
    agree(cc100IdentityOutput('751-9403', revisions), false);
  });

  it.each([
    ['an unknown model', 'CC100-751-9999\0', fw31Compatible, 'CC100-751-9999', 'wago,stm32mp151-cc100-751_9301-1011'],
    [
      'a model/compatible mismatch',
      fw31Model,
      cc100DeviceTrees['751-9401'].compatible,
      'CC100-751-9301',
      'wago,stm32mp151-cc100-751_9301-1013',
    ],
    [
      'a compatible entry from another vendor',
      fw31Model,
      'acme,stm32mp151-cc100-751_9301-1011\0',
      'CC100-751-9301',
      'acme,stm32mp151-cc100-751_9301-1011',
    ],
    [
      'a compatible entry with a longer DEVCONF',
      fw31Model,
      'wago,stm32mp151-cc100-751_9301-10111\0',
      'CC100-751-9301',
      'wago,stm32mp151-cc100-751_9301-10111',
    ],
    [
      'a Secure CC100',
      'CC100-751-9412\0',
      'wago,stm32mp151-cc100-751_9412-1020\0',
      'CC100-751-9412',
      'wago,stm32mp151-cc100-751_9412-1020',
    ],
    [
      'an unterminated compatible',
      fw31Model,
      'wago,stm32mp151-cc100-751_9301-1011',
      'CC100-751-9301',
      'wago,stm32mp151-cc100-751_9301-1011',
    ],
    ['an empty compatible', fw31Model, '', 'CC100-751-9301', null],
    ['an empty first compatible entry', fw31Model, '\0' + fw31Compatible, 'CC100-751-9301', null],
    [
      'a control byte in compatible',
      fw31Model,
      fw31Compatible.replace('st,', 'st\n'),
      'CC100-751-9301',
      'wago,stm32mp151-cc100-751_9301-1011',
    ],
  ])('refuses %s as an unrecognised model', (_case, model, compatible, deviceTreeModel, entry) => {
    const output = fw31IdentityOutput(fw31OsRelease, fw31Revisions, model, compatible);
    expect(readCc100Identity(output)).toEqual({
      status: 'unrecognised-model',
      deviceTreeModel,
      compatible: entry,
    });
    agree(output, false);
  });
});
