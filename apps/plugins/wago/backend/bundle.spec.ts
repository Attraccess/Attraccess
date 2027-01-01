import { resolve } from 'node:path';
import request from 'supertest';
import { bodyClasses, bootBuiltPlugin, type BuiltPluginApp } from '../../scripts/built-plugin.test-utils';

let plugin: BuiltPluginApp;
beforeAll(async () => {
  plugin = await bootBuiltPlugin(resolve(__dirname, 'plugin.ts'));
}, 180_000);
afterAll(() => plugin?.app.close());
beforeEach(() => plugin.service.mockReset());

it('boots without Nest warning about missing decorator metadata', () => {
  expect(plugin.warnings).toEqual([]);
});

const post = (path: string, body: object) => request(plugin.app.getHttpServer()).post(`/wago/${path}`).send(body);

it('gives every body its DTO class, except those whose own parser refuses unknown keys', () => {
  expect(bodyClasses(plugin.controllers)).toEqual({
    'WagoControllerApi.acknowledgeRejection': 'WagoRejectionAcknowledgementDto',
    'WagoControllerApi.applyPreset': 'WagoApplyPresetDto',
    'WagoControllerApi.confirmManualRevocation': null,
    'WagoControllerApi.manualCommand': null,
    'WagoControllerApi.previewPreset': 'WagoPreviewPresetDto',
    'WagoControllerApi.publishDraft': 'WagoPublishDto',
    'WagoControllerApi.rollback': 'WagoRollbackDto',
    'WagoControllerApi.rotateCredentials': null,
    'WagoControllerApi.saveDraft': 'WagoSaveDraftDto',
    'WagoControllerApi.setSettings': 'WagoSettingsDto',
    'WagoControllerApi.validateDraft': 'WagoValidateDraftDto',
    'WagoSetupController.blink': 'WagoSetupLoginDto',
    'WagoSetupController.check': 'WagoSetupLoginDto',
    'WagoSetupController.start': 'WagoSetupStartDto',
    'WagoUpdatesController.changeNetwork': null,
    'WagoUpdatesController.recovery': null,
  });
});

it('passes the content of a draft on unchanged', async () => {
  const snapshot = { version: 1, list: [{ a: null, b: ['2', false] }], unknown: { x: 0 } };
  await post('controllers/1/configuration/draft', {
    snapshot,
    metadata: { names: { toString: 'Saw' } },
    extra: 1,
  }).expect(201);
  expect(plugin.service).toHaveBeenCalledWith(
    'saveDraft',
    1,
    snapshot,
    { names: { toString: 'Saw' } },
    expect.objectContaining({ userId: 7 }),
    undefined,
  );
});

it.each([
  ['controllers/1/configuration/draft', { snapshot: 'text' }, 'snapshot must be an object'],
  ['setup', { address: '192.168.1.10' }, 'name must be a string'],
  ['settings', { defaultMqttServerId: '2' }, 'defaultMqttServerId must be an integer number'],
])('refuses a wrong body of %s', async (path, body, message) => {
  const response = await post(path, body).expect(400);
  expect([response.body.message].flat()).toContain(message);
  expect(plugin.service).not.toHaveBeenCalled();
});

// A DTO class would have the host drop the unknown key before the handler can refuse it.
it.each([
  ['controllers/1/credentials/rotate', { confirm: true }],
  ['setup/1/root-recovery', { confirm: true }],
])('refuses an unknown key in the body of %s', async (path, body) => {
  await post(path, { ...body, extra: 1 }).expect(400);
  expect(plugin.service).not.toHaveBeenCalled();
  await post(path, body);
  expect(plugin.service).toHaveBeenCalled();
});
