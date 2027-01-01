import type { PrinterConnection } from '../contract';
import { testContext, until } from '../testing/driver-suite.test-cases';
import { octoprintDriver } from './driver';
import { startFakeOctoPrint, type FakeOctoPrint, type FakeOctoPrintOptions } from './fake-octoprint.test-utils';

describe('movement and temperatures with OctoPrint', () => {
  let fake: FakeOctoPrint;
  let connection: PrinterConnection;
  const snapshot = () => connection.snapshot();
  const start = async (options: FakeOctoPrintOptions) => {
    fake = await startFakeOctoPrint(options);
    connection = octoprintDriver.connect(fake.config, testContext(), () => undefined);
    await until(() => snapshot().online && snapshot().state !== null, 'connected');
  };
  afterEach(async () => {
    await connection.close();
    await fake.stop();
  });
  const permissions = ['STATUS', 'PRINT', 'CONTROL'];

  it('offers them only with a key that may control the printer', async () => {
    await start({});
    expect(snapshot().capabilities.has('move')).toBe(false);
    await connection.close();
    await fake.stop();
    await start({ permissions });
    for (const capability of ['move', 'extrude', 'nozzle-heat', 'bed-heat'] as const)
      expect(snapshot().capabilities.has(capability)).toBe(true);
    expect(snapshot().capabilities.has('load')).toBe(false);
  });

  it('homes, moves, extrudes and heats', async () => {
    await start({ permissions });
    const run = async (command: Parameters<PrinterConnection['execute']>[0]) =>
      expect(await connection.execute(command)).toEqual({ outcome: 'confirmed' });
    await run({ type: 'home' });
    await run({ type: 'move', axis: 'x', millimetres: -10 });
    await run({ type: 'move', axis: 'y', millimetres: 10 });
    await run({ type: 'move', axis: 'z', millimetres: -1 });
    await run({ type: 'extrude', millimetres: 5 });
    await run({ type: 'temperature', heater: 'nozzle', celsius: 220 });
    await run({ type: 'temperature', heater: 'bed', celsius: 60 });
    expect(fake.handled).toEqual([
      { path: '/api/printer/printhead', body: { command: 'home', axes: ['x', 'y', 'z'] } },
      { path: '/api/printer/printhead', body: { command: 'jog', x: -10 } },
      { path: '/api/printer/printhead', body: { command: 'jog', y: 10 } },
      { path: '/api/printer/printhead', body: { command: 'jog', z: -1 } },
      { path: '/api/printer/tool', body: { command: 'extrude', amount: 5 } },
      { path: '/api/printer/tool', body: { command: 'target', targets: { tool0: 220 } } },
      { path: '/api/printer/bed', body: { command: 'target', target: 60 } },
    ]);
    await until(
      () => snapshot().temperatures.nozzleTarget === 220 && snapshot().temperatures.bedTarget === 60,
      'targets',
    );
  });

  it('heats the active one of several tools', async () => {
    await start({ permissions, tools: 2 });
    await connection.execute({ type: 'temperature', heater: 'nozzle', celsius: 200 });
    expect(fake.handled).toEqual([{ path: '/api/printer/command', body: { command: 'M104 S200' } }]);
  });

  it('refuses filament commands', async () => {
    await start({ permissions });
    expect((await connection.execute({ type: 'load', slot: null })).outcome).toBe('refused');
    expect(fake.handled).toEqual([]);
  });
});
