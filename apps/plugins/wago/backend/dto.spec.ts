import { BadRequestException, ValidationPipe, type Type } from '@nestjs/common';
import {
  WagoCommissioningAttemptDto,
  WagoConfirmHostKeyDto,
  WagoCreateSessionDto,
  WagoManagementActionDto,
  WagoPlatformActionDto,
} from './commissioning/dto';
import {
  WagoApplyPresetDto,
  WagoPreviewPresetDto,
  WagoPublishDto,
  WagoRejectionAcknowledgementDto,
  WagoRollbackDto,
  WagoSaveDraftDto,
  WagoValidateDraftDto,
} from './configuration/dto';
import { WagoClaimDto, WagoSettingsDto } from './controllers/dto';

// Without implicit conversion: the built bundle carries no property types, so the host's pipe converts nothing.
const pipe = new ValidationPipe({ whitelist: true, transform: true });
const check = (metatype: Type<object>, value: unknown) => pipe.transform(value, { type: 'body', metatype });

const session = { mqttServerId: 1, name: 'Saw', targetHost: '192.168.1.10' };
const draft = { snapshot: '{}', presetProvenance: null, updatedAt: '2026-01-01T00:00:00Z' };

describe('WAGO request bodies', () => {
  it.each<[string, Type<object>, unknown]>([
    ['a numeric controller name', WagoClaimDto, { name: 1 }],
    ['a server id as text', WagoClaimDto, { mqttServerId: '1' }],
    ['a null operational prefix', WagoSettingsDto, { operationalPrefix: null }],
    ['a default server as text', WagoSettingsDto, { defaultMqttServerId: '2' }],
    ['a numeric report time', WagoRejectionAcknowledgementDto, { reportedAt: 1 }],
    ['force as text', WagoRollbackDto, { force: 'false' }],
    ['a numeric reviewed hash', WagoPublishDto, { reviewedHash: 1 }],
    ['an expected draft as text', WagoSaveDraftDto, { expectedDraft: 'draft' }],
    ['an incomplete expected draft', WagoSaveDraftDto, { expectedDraft: { snapshot: '{}' } }],
    ['a preview without an application', WagoPreviewPresetDto, {}],
    ['an apply without an application', WagoApplyPresetDto, {}],
    ['selected paths as text', WagoApplyPresetDto, { application: {}, selectedPaths: 'a' }],
    ['consent as text', WagoCommissioningAttemptDto, { confirmInstall: 'true' }],
    ['a numeric SSH password', WagoCommissioningAttemptDto, { temporarySsh: { username: 'root', password: 1 } }],
    ['SSH credentials as text', WagoCommissioningAttemptDto, { temporarySsh: 'root:wago' }],
    ['an unknown management mode', WagoManagementActionDto, { mode: 'open' }],
    ['an unknown exception', WagoManagementActionDto, { exceptions: ['all'] }],
    ['Docker approval as text', WagoPlatformActionDto, { reviewedDockerActivation: 'yes' }],
    ['a missing fingerprint', WagoConfirmHostKeyDto, {}],
    ['an unknown trust method', WagoConfirmHostKeyDto, { hostKeyFingerprint: 'SHA256:x', trustMethod: 'none' }],
    ['a session without a server', WagoCreateSessionDto, { ...session, mqttServerId: undefined }],
    ['a session without a name', WagoCreateSessionDto, { ...session, name: undefined }],
    ['a numeric session name', WagoCreateSessionDto, { ...session, name: 7 }],
    ['a numeric target host', WagoCreateSessionDto, { ...session, targetHost: 7 }],
  ])('refuses %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).rejects.toThrow(BadRequestException);
  });

  it.each<[string, Type<object>, unknown]>([
    ['the default server removed', WagoSettingsDto, { defaultMqttServerId: null }],
    ['a rollback with nothing published', WagoRollbackDto, { force: false, currentHash: null }],
    ['publishing without a body', WagoPublishDto, undefined],
    ['validating the stored draft', WagoValidateDraftDto, undefined],
    ['a first draft', WagoSaveDraftDto, { snapshot: {}, expectedDraft: null }],
    ['a draft saved without comparison', WagoSaveDraftDto, { snapshot: {} }],
    ['an expected draft', WagoSaveDraftDto, { snapshot: {}, expectedDraft: draft }],
    ['a session', WagoCreateSessionDto, session],
  ])('accepts %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).resolves.toBeDefined();
  });

  it('keeps null and omitted expected drafts apart', async () => {
    await expect(check(WagoSaveDraftDto, { expectedDraft: null })).resolves.toHaveProperty('expectedDraft', null);
    expect(((await check(WagoSaveDraftDto, {})) as WagoSaveDraftDto).expectedDraft).toBeUndefined();
  });

  it('passes snapshot, metadata and preset application through unchanged', async () => {
    const opaque = { version: 1, list: [{ a: null, b: [1, '2', false], c: {} }], unknown: { deep: { x: 0 } } };
    await expect(check(WagoSaveDraftDto, { snapshot: opaque, metadata: opaque })).resolves.toEqual({
      snapshot: opaque,
      metadata: opaque,
    });
    await expect(check(WagoApplyPresetDto, { application: opaque, snapshot: opaque })).resolves.toEqual({
      application: opaque,
      snapshot: opaque,
    });
  });
});
