import { BadRequestException, ValidationPipe, type Type } from '@nestjs/common';
import { WagoApplyDto, WagoSaveDraftDto } from './configuration/dto';
import { WagoSettingsDto } from './controllers/dto';
import { WagoSetupLoginDto, WagoSetupStartDto } from './setup/dto';

// Without implicit conversion: the built bundle carries no property types, so the host's pipe converts nothing.
const pipe = new ValidationPipe({ whitelist: true, transform: true });
const check = (metatype: Type<object>, value: unknown) => pipe.transform(value, { type: 'body', metatype });

const login = { address: '192.168.1.10' };
const setup = { ...login, name: 'Saw' };
const draft = { snapshot: '{}', presetProvenance: null, updatedAt: '2026-01-01T00:00:00Z' };

describe('WAGO request bodies', () => {
  it.each<[string, Type<object>, unknown]>([
    ['a null operational prefix', WagoSettingsDto, { operationalPrefix: null }],
    ['a default server as text', WagoSettingsDto, { defaultMqttServerId: '2' }],
    ['an apply forced as text', WagoApplyDto, { force: 'true' }],
    ['an apply of a draft as text', WagoApplyDto, { expectedDraft: 'draft' }],
    ['an apply of a draft without its time', WagoApplyDto, { expectedDraft: { ...draft, updatedAt: undefined } }],
    ['an expected draft as text', WagoSaveDraftDto, { snapshot: {}, expectedDraft: 'draft' }],
    [
      'an expected draft without provenance',
      WagoSaveDraftDto,
      { snapshot: {}, expectedDraft: { ...draft, presetProvenance: undefined } },
    ],
    ['a draft without a snapshot', WagoSaveDraftDto, {}],
    ['a list as snapshot', WagoSaveDraftDto, { snapshot: [] }],
    ['a setup without an address', WagoSetupLoginDto, {}],
    ['an address longer than an IPv4 address', WagoSetupLoginDto, { address: '192.168.100.100.1' }],
    ['a user name with a shell character', WagoSetupLoginDto, { ...login, username: 'root;reboot' }],
    ['a password spanning two lines', WagoSetupLoginDto, { ...login, password: 'a\nb' }],
    ['a numeric password', WagoSetupLoginDto, { ...login, password: 1 }],
    ['a server id as text', WagoSetupLoginDto, { ...login, mqttServerId: '1' }],
    ['a start without a name', WagoSetupStartDto, login],
    ['a blank name', WagoSetupStartDto, { ...login, name: '  ' }],
  ])('refuses %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).rejects.toThrow(BadRequestException);
  });

  it.each<[string, Type<object>, unknown]>([
    ['the default server removed', WagoSettingsDto, { defaultMqttServerId: null }],
    ['a check with the factory login', WagoSetupLoginDto, login],
    ['a check with an own login', WagoSetupLoginDto, { ...login, username: 'root', password: ' p ', mqttServerId: 2 }],
    ['a start', WagoSetupStartDto, setup],
    ['applying without a body', WagoApplyDto, undefined],
    ['a forced apply of a saved draft', WagoApplyDto, { force: true, expectedDraft: draft }],
    ['a first draft', WagoSaveDraftDto, { snapshot: {}, expectedDraft: null }],
    ['a draft saved without comparison', WagoSaveDraftDto, { snapshot: {} }],
    ['an expected draft', WagoSaveDraftDto, { snapshot: {}, expectedDraft: draft }],
  ])('accepts %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).resolves.toEqual(value ?? {});
  });

  it('keeps null and omitted expected drafts apart', async () => {
    await expect(check(WagoSaveDraftDto, { snapshot: {}, expectedDraft: null })).resolves.toHaveProperty(
      'expectedDraft',
      null,
    );
    expect(((await check(WagoSaveDraftDto, { snapshot: {} })) as WagoSaveDraftDto).expectedDraft).toBeUndefined();
  });

  it('passes snapshot and metadata through unchanged', async () => {
    const opaque = { version: 1, list: [{ a: null, b: [1, '2', false], c: {} }], unknown: { deep: { x: 0 } } };
    await expect(check(WagoSaveDraftDto, { snapshot: opaque, metadata: opaque })).resolves.toEqual({
      snapshot: opaque,
      metadata: opaque,
    });
  });
});
