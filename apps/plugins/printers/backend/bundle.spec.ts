import { resolve } from 'node:path';
import request from 'supertest';
import { bodyClasses, bootBuiltPlugin, type BuiltPluginApp } from '../../scripts/built-plugin.test-utils';

let plugin: BuiltPluginApp;
beforeAll(async () => {
  plugin = await bootBuiltPlugin(resolve(__dirname, 'plugin.ts'), resolve(__dirname, '../tsconfig.spec.json'));
}, 180_000);
afterAll(() => plugin?.app.close());
beforeEach(() => plugin.service.mockReset());

it('gives every body its DTO class', () => {
  expect(bodyClasses(plugin.controllers)).toEqual({
    'PrinterMachineController.command': 'PrinterCommandDto',
    'PrinterMachineController.start': 'StartPrintDto',
    'PrintersController.add': 'PrinterInputDto',
    'PrintersController.authorizePoll': 'AuthorizePollDto',
    'PrintersController.authorizeStart': 'AuthorizeStartDto',
    'PrintersController.changeSettings': 'PrinterSettingsDto',
    'PrintersController.saveSettings': 'PluginSettingsDto',
    'PrintersController.test': 'TestPrinterDto',
    'PrintersController.update': 'PrinterInputDto',
    'SlicerAdminController.import': 'ImportProfileDto',
    'SlicerAdminController.save': 'SlicerSettingsDto',
    'SlicerAdminController.saveSlicing': 'SlicingSetupDto',
    'SlicerController.update': 'SliceProjectDto',
  });
});

it.each([
  ['post', '', { host: 5 }, 'host must be a string'],
  ['put', '/3/connection', { port: '80' }, 'port must be an integer number'],
  ['put', '/3/settings', { membersCamera: 'false' }, 'membersCamera must be a boolean value'],
  ['post', '/3/start', { fileId: 1, bedConfirmed: 'true' }, 'bedConfirmed must be a boolean value'],
] as const)('refuses a wrong body of %s /printers%s before anything is done', async (method, path, body, message) => {
  const response = await request(plugin.app.getHttpServer())[method](`/printers${path}`).send(body).expect(400);
  expect([response.body.message].flat()).toContain(message);
  expect(plugin.service).not.toHaveBeenCalled();
});

it('passes null and passwords on as they were sent', async () => {
  plugin.service.mockResolvedValue({ result: 'ok' });
  await request(plugin.app.getHttpServer())
    .post('/printers/test')
    .send({ printerId: 3, host: 'a', port: null, certificate: null, password: ' secret ' })
    .expect(200);
  expect(plugin.service).toHaveBeenCalledWith(
    'test',
    { host: 'a', port: null, certificate: null, password: ' secret ' },
    3,
  );
});
