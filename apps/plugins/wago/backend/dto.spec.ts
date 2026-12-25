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

const rollback = { force: false, sourceHash: 'a', currentHash: 'b', draftHash: 'c' };
const preset = { application: {}, selectedPaths: [], previewedDraftHash: 'a' };
const ssh = { username: 'root', password: ' p ' };

describe('WAGO request bodies', () => {
  it.each<[string, Type<object>, unknown]>([
    ['a numeric controller name', WagoClaimDto, { name: 1 }],
    ['a server id as text', WagoClaimDto, { mqttServerId: '1' }],
    ['a null operational prefix', WagoSettingsDto, { operationalPrefix: null }],
    ['a default server as text', WagoSettingsDto, { defaultMqttServerId: '2' }],
    ['a rejection without its hash', WagoRejectionAcknowledgementDto, { reportedAt: '2026-01-01T00:00:00Z' }],
    ['a rejection without its time', WagoRejectionAcknowledgementDto, { contentHash: 'a' }],
    ['force as text', WagoRollbackDto, { ...rollback, force: 'false' }],
    ['a rollback without the current hash', WagoRollbackDto, { ...rollback, currentHash: undefined }],
    ['a rollback without a preview', WagoRollbackDto, {}],
    ['a publication forced as text', WagoPublishDto, { force: 'true' }],
    ['a numeric reviewed hash', WagoPublishDto, { reviewedHash: 1 }],
    ['an expected draft as text', WagoSaveDraftDto, { snapshot: {}, expectedDraft: 'draft' }],
    [
      'an expected draft without provenance',
      WagoSaveDraftDto,
      { snapshot: {}, expectedDraft: { ...draft, presetProvenance: undefined } },
    ],
    ['a draft without a snapshot', WagoSaveDraftDto, {}],
    ['a list as snapshot', WagoSaveDraftDto, { snapshot: [] }],
    ['a null snapshot to apply a preset to', WagoApplyPresetDto, { ...preset, snapshot: null }],
    ['an apply without the previewed hash', WagoApplyPresetDto, { application: {} }],
    ['a preview without an application', WagoPreviewPresetDto, {}],
    ['an apply without an application', WagoApplyPresetDto, {}],
    ['selected paths as text', WagoApplyPresetDto, { ...preset, selectedPaths: 'a' }],
    ['consent as text', WagoCommissioningAttemptDto, { confirmInstall: 'true' }],
    ['a numeric SSH password', WagoCommissioningAttemptDto, { temporarySsh: { username: 'root', password: 1 } }],
    ['SSH credentials as text', WagoCommissioningAttemptDto, { temporarySsh: 'root:wago' }],
    ['an unknown management mode', WagoManagementActionDto, { mode: 'open' }],
    ['an unknown exception', WagoManagementActionDto, { exceptions: ['all'] }],
    ['management consent as text', WagoManagementActionDto, { confirm: 'true' }],
    ['a numeric review token', WagoManagementActionDto, { reviewToken: 1 }],
    ['Docker approval as text', WagoPlatformActionDto, { reviewedDockerActivation: 'yes' }],
    ['a missing fingerprint', WagoConfirmHostKeyDto, {}],
    ['an empty fingerprint', WagoConfirmHostKeyDto, { hostKeyFingerprint: '' }],
    [
      'an identity confirmation as text',
      WagoConfirmHostKeyDto,
      { hostKeyFingerprint: 'SHA256:x', physicalIdentityConfirmed: 'true' },
    ],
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
    ['a rollback with nothing published', WagoRollbackDto, { ...rollback, currentHash: null }],
    ['a rejection', WagoRejectionAcknowledgementDto, { contentHash: 'a', reportedAt: '2026-01-01T00:00:00Z' }],
    ['a preset applied to the saved draft', WagoApplyPresetDto, preset],
    ['an installation', WagoCommissioningAttemptDto, { confirmInstall: true, temporarySsh: ssh }],
    [
      'a management review',
      WagoManagementActionDto,
      { mode: 'baseline', exceptions: ['wbm_exposed'], temporarySsh: ssh },
    ],
    ['a management change', WagoManagementActionDto, { reviewToken: 't', confirm: true, temporarySsh: ssh }],
    ['a Docker activation', WagoPlatformActionDto, { reviewedDockerActivation: true, temporarySsh: ssh }],
    [
      'an isolated first connection',
      WagoConfirmHostKeyDto,
      {
        hostKeyFingerprint: 'SHA256:x',
        trustMethod: 'isolated_service_connection',
        physicalIdentityConfirmed: true,
      },
    ],
    ['publishing without a body', WagoPublishDto, undefined],
    ['validating the stored draft', WagoValidateDraftDto, undefined],
    ['a first draft', WagoSaveDraftDto, { snapshot: {}, expectedDraft: null }],
    ['a draft saved without comparison', WagoSaveDraftDto, { snapshot: {} }],
    ['an expected draft', WagoSaveDraftDto, { snapshot: {}, expectedDraft: draft }],
    ['a session', WagoCreateSessionDto, session],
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

  it('passes snapshot, metadata and preset application through unchanged', async () => {
    const opaque = { version: 1, list: [{ a: null, b: [1, '2', false], c: {} }], unknown: { deep: { x: 0 } } };
    await expect(check(WagoValidateDraftDto, { snapshot: opaque })).resolves.toEqual({ snapshot: opaque });
    await expect(check(WagoSaveDraftDto, { snapshot: opaque, metadata: opaque })).resolves.toEqual({
      snapshot: opaque,
      metadata: opaque,
    });
    await expect(check(WagoApplyPresetDto, { ...preset, application: opaque, snapshot: opaque })).resolves.toEqual({
      ...preset,
      application: opaque,
      snapshot: opaque,
    });
  });
});
