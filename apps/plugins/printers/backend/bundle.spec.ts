import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { resolve } from 'node:path';
import request from 'supertest';
import { bodyClasses, bootBuiltPlugin, type BuiltPluginApp } from '../../scripts/built-plugin.test-utils';

let plugin: BuiltPluginApp;
beforeAll(async () => {
  plugin = await bootBuiltPlugin(resolve(__dirname, 'plugin.ts'), resolve(__dirname, '../tsconfig.spec.json'));
}, 180_000);
afterAll(() => plugin?.app.close());
beforeEach(() => plugin.service.mockReset());

it('boots without Nest warning about missing decorator metadata', () => {
  expect(plugin.warnings).toEqual([]);
});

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
    'SlicerController.setPrinters': 'SlicedPrintersDto',
    'SlicerController.update': 'SliceProjectDto',
  });
});

it('has no route that an earlier route with a parameter would take', () => {
  const routes = plugin.controllers.flatMap((controller) =>
    Object.getOwnPropertyNames(controller.prototype)
      .map((name) => ({ name, handler: Reflect.get(controller.prototype, name) as object }))
      .filter(({ handler }) => Reflect.hasMetadata(METHOD_METADATA, handler))
      .map(({ name, handler }) => ({
        route: `${controller.name}.${name}`,
        method: Reflect.getMetadata(METHOD_METADATA, handler) as number,
        path: [controller, handler]
          .flatMap((target) => String(Reflect.getMetadata(PATH_METADATA, target)).split('/'))
          .filter(Boolean),
      })),
  );
  const takes = (first: (typeof routes)[number], later: (typeof routes)[number]) =>
    first.method === later.method &&
    first.path.length === later.path.length &&
    first.path.every((part, index) => part.startsWith(':') || part === later.path[index]);
  expect(
    routes.flatMap((later, index) =>
      routes
        .slice(0, index)
        .filter((first) => takes(first, later))
        .map((first) => `${first.route} takes ${later.route}`),
    ),
  ).toEqual([]);
});

it('saves the slicer settings, not the settings of a printer called "slicer"', async () => {
  plugin.service.mockResolvedValue({});
  await request(plugin.app.getHttpServer()).put('/printers/slicer/settings').send({ concurrency: 2 }).expect(200);
  expect(plugin.service).toHaveBeenCalledWith('save', expect.objectContaining({ concurrency: 2 }));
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
