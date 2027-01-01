import type { Capability, PrinterConnection } from '../contract';
import { testContext, until } from '../testing/driver-suite.test-cases';
import { changerOf } from './changer';
import { moonrakerDriver } from './driver';
import { startFakeMoonraker, type FakeMoonraker, type FakeMoonrakerOptions } from './fake-moonraker.test-utils';
import { slotScript } from './scripts';

describe('filament and movement on Klipper', () => {
  let fake: FakeMoonraker;
  let connection: PrinterConnection;
  const snapshot = () => connection.snapshot();
  /** Short waits: a script that takes longer than 1.2 s counts as sent. */
  const start = async (options: FakeMoonrakerOptions = {}, requestTimeoutMs = 2400) => {
    fake = await startFakeMoonraker(options);
    const context = testContext();
    context.timing.requestTimeoutMs = requestTimeoutMs;
    connection = moonrakerDriver.connect(fake.config, context, () => undefined);
    await until(() => snapshot().online && snapshot().state !== null, 'connected');
  };
  afterEach(async () => {
    await connection.close();
    await fake.stop();
  });

  const active = () => snapshot().materials.find((slot) => slot.active)?.slot ?? null;
  const MOVING: Capability[] = ['move', 'extrude', 'nozzle-heat', 'bed-heat'];

  it.each<[NonNullable<FakeMoonrakerOptions['changer']>, Capability[]]>([
    ['happy-hare', ['load', 'slot-settings', 'materials']],
    ['afc', ['load', 'slot-settings', 'materials']],
    ['macros', ['load']],
    ['none', []],
  ])('offers what a printer with "%s" can do', async (changer, expected) => {
    await start({ changer });
    const before = ['pause', 'cancel', 'start', 'upload', 'files', 'light', 'camera'];
    const offered = [...snapshot().capabilities].filter((item) => !before.includes(item));
    expect(offered.sort()).toEqual([...MOVING, ...expected].sort());
    expect(snapshot().maxTemperatures).toEqual({ nozzle: 290, bed: 120 });
  });

  it.each(['happy-hare', 'afc'] as const)('lists the slots of %s', async (changer) => {
    await start({ changer });
    const slots = snapshot().materials;
    expect(slots.map(({ name }) => name)).toEqual(
      changer === 'afc' ? ['lane1', 'lane2', 'lane3', 'lane4'] : ['Gate 0', 'Gate 1', 'Gate 2', 'Gate 3'],
    );
    expect(slots.map(({ slot, type, color, loaded }) => [slot, type, color, loaded])).toEqual([
      [0, 'PLA', '#ffffff', true],
      [1, 'PLA', '#000000', true],
      [2, null, null, false],
      [3, 'PETG', '#c12e1f', true],
    ]);
    if (changer === 'afc') expect(slots[0].remainingGrams).toBe(750);
  });

  it.each([
    ['happy-hare', 'MMU_UNLOAD\nMMU_SELECT GATE=1\nMMU_LOAD', 'MMU_UNLOAD'],
    ['afc', 'CHANGE_TOOL LANE=lane2', 'TOOL_UNLOAD'],
  ] as const)('loads and unloads with %s', async (changer, load, unload) => {
    await start({ changer });
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'confirmed' });
    expect(active()).toBe(1);
    expect(await connection.execute({ type: 'unload' })).toEqual({ outcome: 'confirmed' });
    expect(active()).toBeNull();
    expect(fake.scripts).toEqual([load, unload]);
  });

  it('loads and unloads with the macros of the printer', async () => {
    await start({ changer: 'macros' });
    expect((await connection.execute({ type: 'load', slot: null })).outcome).toBe('confirmed');
    expect((await connection.execute({ type: 'unload' })).outcome).toBe('confirmed');
    expect(fake.scripts).toEqual(['LOAD_FILAMENT', 'UNLOAD_FILAMENT']);
  });

  it('answers "sent" when it takes longer, and shows that it goes on', async () => {
    await start({ changer: 'happy-hare' });
    fake.script('done', 1500);
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'sent' });
    expect(snapshot().filament.operation).toMatchObject({ slot: 1 });
    expect(await connection.execute({ type: 'unload' })).toEqual({ outcome: 'refused', reason: 'busy' });
    await until(() => snapshot().filament.operation === null, 'the end');
    expect(active()).toBe(1);
    expect(snapshot().filament.problem).toBeNull();
    expect(fake.scripts).toHaveLength(1);
  });

  it('waits for a change of filament longer than for any other answer, and sends it once', async () => {
    await start({ changer: 'happy-hare' }, 600);
    fake.script('done', 1500);
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'sent' });
    await until(() => snapshot().filament.operation === null, 'the end');
    expect(active()).toBe(1);
    expect(snapshot().filament.problem).toBeNull();
    expect(fake.scripts).toHaveLength(1);
  });

  it('counts as busy while a movement waits behind something else, so that no second one queues up', async () => {
    await start({}, 400);
    await connection.execute({ type: 'home' });
    fake.script('done', 2600);
    const move = { type: 'move', axis: 'x', millimetres: 10 } as const;
    // Longer than one request may take, and still known in the end.
    expect(await connection.execute(move)).toEqual({ outcome: 'unconfirmed' });
    expect(snapshot().filament.operation).toMatchObject({ slot: null });
    expect(await connection.execute(move)).toEqual({ outcome: 'refused', reason: 'busy' });
    await until(() => snapshot().filament.operation === null, 'the end');
    expect(fake.scripts).toHaveLength(2);
    fake.script('done', 800);
    expect(await connection.execute(move)).toEqual({ outcome: 'confirmed' });
  });

  it('says so when it never learns what became of a change of filament', async () => {
    await start({ changer: 'happy-hare' }, 1000);
    fake.script('done', 1500);
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'sent' });
    await fake.setOffline(true);
    await until(() => snapshot().filament.problem?.code === 'failed', 'the note');
    expect(snapshot().filament.problem?.advice?.en).toContain('did not say');
  });

  it('notices that the changer only logged an error', async () => {
    await start({ changer: 'happy-hare' });
    fake.script('ignored');
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'rejected', reason: 'not_done' });
    fake.script('ignored', 1500);
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'sent' });
    await until(() => snapshot().filament.problem?.code === 'failed', 'the failure');
    expect(snapshot().filament.problem?.advice?.en).toContain('try again');
    fake.script('done');
    await connection.execute({ type: 'load', slot: 1 });
    expect(snapshot().filament.problem).toBeNull();
  });

  it('forgets a failed change of filament once the printer prints', async () => {
    await start({ changer: 'happy-hare' });
    fake.script('ignored', 1500);
    await connection.execute({ type: 'load', slot: 1 });
    await until(() => snapshot().filament.problem?.code === 'failed', 'the failure');
    fake.print({ fileName: 'a.gcode' });
    await until(() => snapshot().state === 'printing', 'the print');
    expect(snapshot().filament.problem).toBeNull();
  });

  it('tells of a change of filament that fails after the print began', async () => {
    await start({ changer: 'happy-hare' });
    fake.script('ignored', 1500);
    expect(await connection.execute({ type: 'load', slot: 1 })).toEqual({ outcome: 'sent' });
    fake.print({ fileName: 'a.gcode' });
    await until(() => snapshot().filament.problem?.code === 'failed', 'the failure');
    fake.progress(10);
    await until(() => snapshot().progress === 10, 'the progress');
    expect(snapshot().filament.problem?.code).toBe('failed');
  });

  it.each(['happy-hare', 'afc'] as const)('changes material and colour of a slot with %s', async (changer) => {
    await start({ changer });
    await connection.execute({ type: 'slot', slot: 3, material: 'PLA-CF', color: '#0a2989' });
    await until(() => snapshot().materials[3].type === 'PLA-CF', 'the material');
    expect(snapshot().materials[3].color).toBe('#0a2989');
  });

  it('homes, moves with the limits of Klipper and restores the positioning', async () => {
    await start();
    expect(snapshot().homed).toBe(false);
    expect((await connection.execute({ type: 'move', axis: 'z', millimetres: 1 })).outcome).toBe('rejected');
    // Relative positioning does not stay on after a refusal.
    expect(fake.scripts.at(-1)).toBe('RESTORE_GCODE_STATE NAME=attraccess');
    await connection.execute({ type: 'home' });
    expect(snapshot().homed).toBe(true);
    expect((await connection.execute({ type: 'move', axis: 'z', millimetres: -10 })).outcome).toBe('confirmed');
    expect(fake.scripts.at(-1)).toBe(
      'SAVE_GCODE_STATE NAME=attraccess\nG91\nG1 Z-10 F600\nRESTORE_GCODE_STATE NAME=attraccess',
    );
  });

  it('extrudes and heats the active extruder', async () => {
    await start();
    fake.change({ extruder: { temperature: 220 } });
    expect((await connection.execute({ type: 'extrude', millimetres: 10 })).outcome).toBe('confirmed');
    expect(fake.scripts.at(-1)).toContain('M83\nG1 E10 F300');
    await connection.execute({ type: 'temperature', heater: 'nozzle', celsius: 220 });
    await connection.execute({ type: 'temperature', heater: 'bed', celsius: 60 });
    expect(fake.scripts.slice(-2)).toEqual([
      'SET_HEATER_TEMPERATURE HEATER=extruder TARGET=220',
      'SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=60',
    ]);
    await until(() => snapshot().temperatures.bedTarget === 60, 'the target');
  });

  it('moves along Y and Z the way it was asked for', async () => {
    await start();
    await connection.execute({ type: 'home' });
    await connection.execute({ type: 'move', axis: 'y', millimetres: -10 });
    expect(fake.scripts.at(-1)).toContain('\nG1 Y-10 F');
    await connection.execute({ type: 'move', axis: 'z', millimetres: 1 });
    expect(fake.scripts.at(-1)).toContain('\nG1 Z1 F');
  });

  it('means the print head that is in use', async () => {
    await start({ secondExtruder: { temperature: 170, max: 260 } });
    expect(snapshot().temperatures.nozzle).toBe(170);
    expect(snapshot().maxTemperatures.nozzle).toBe(260);
    await connection.execute({ type: 'temperature', heater: 'nozzle', celsius: 220 });
    expect(fake.scripts.at(-1)).toBe('SET_HEATER_TEMPERATURE HEATER=extruder1 TARGET=220');
  });

  it('refuses what Klipper has nothing for', async () => {
    await start({ changer: 'happy-hare' });
    for (const command of [{ type: 'rfid', slot: 1 }, { type: 'retry' }, { type: 'dry-stop', changer: 0 }] as const)
      expect((await connection.execute(command)).outcome).toBe('refused');
    expect((await connection.execute({ type: 'load', slot: 9 })).outcome).toBe('refused');
    expect(fake.scripts).toEqual([]);
  });

  const print = async (materialMapping?: number[]) => {
    await connection.uploadFile(__filename, 'a.gcode');
    return connection.execute({ type: 'start', path: 'a.gcode', materialMapping });
  };

  it.each([
    ['happy-hare', ['MMU_TTG_MAP TOOL=0 GATE=3', 'MMU_TTG_MAP TOOL=2 GATE=0']],
    ['afc', ['SET_MAP LANE=lane4 MAP=T0', 'SET_MAP LANE=lane1 MAP=T2']],
  ] as const)('tells %s the slots before it starts', async (changer, scripts) => {
    await start({ changer });
    expect((await print([3, -1, 0])).outcome).toBe('confirmed');
    expect(fake.scripts).toEqual(scripts);
    await until(() => snapshot().state !== 'idle', 'printing');
  });

  it.each(['happy-hare', 'afc'] as const)('does not start when %s did not take the slots', async (changer) => {
    await start({ changer });
    fake.script('ignored');
    expect(await print([3])).toEqual({ outcome: 'refused', reason: 'mapping_failed' });
    fake.script('refused');
    expect(await print([3])).toEqual({ outcome: 'refused', reason: 'mapping_failed' });
    expect(fake.state()).toBe('idle');
  });

  it('does not start with two tools on one lane, which AFC cannot do', async () => {
    await start({ changer: 'afc' });
    expect(await print([1, 1])).toEqual({ outcome: 'refused', reason: 'mapping_failed' });
    expect(fake.scripts).toEqual([]);
  });

  it('starts without a changer as before', async () => {
    await start();
    expect((await print()).outcome).toBe('confirmed');
    expect(fake.scripts).toEqual([]);
  });
});

describe('reading a changer', () => {
  it('reads what Happy Hare is doing and what it waits for', () => {
    const mmu = { num_gates: 2, gate: 1, filament: 'Loaded', action: 'Heating', gate_status: [-1, 1] };
    expect(changerOf({ mmu })).toMatchObject({ operation: { step: 'heating', slot: 1 }, problem: null });
    // Not looked at yet and nothing entered: nothing to offer.
    expect(changerOf({ mmu })?.slots.map(({ slot }) => slot.loaded)).toEqual([false, true]);
    expect(changerOf({ mmu: { ...mmu, is_paused: true, reason_for_pause: 'Clog' } })).toMatchObject({
      operation: null,
      problem: { code: 'waiting', text: { en: 'Clog' }, advice: { en: expect.stringContaining('resume it') } },
    });
  });

  it('reads what AFC is doing, and leaves out lanes with odd names', () => {
    const objects = {
      AFC: { lanes: ['a', 'b\nG28'], current_state: 'ToolSwap', next_lane: 'a' },
      'AFC_lane a': { load: true, material: 'PLA', color: '#FFF' },
      'AFC_lane b\nG28': { load: true },
    };
    expect(changerOf(objects)).toMatchObject({ operation: { step: 'switching', slot: 0 }, slots: [{ address: 'a' }] });
    const failed = { ...objects, AFC: { ...objects.AFC, error_state: true, message: { message: 'Jam' } } };
    expect(changerOf(failed)).toMatchObject({ operation: null, problem: { text: { en: 'Jam' } } });
  });

  it('puts nothing but known names and colours into a command', () => {
    expect(slotScript('afc', 'lane1', 'PLA\nG28', '#ffffff')).toBeNull();
    expect(slotScript('happy-hare', '1', 'PLA', '#fff\nM112')).toBeNull();
  });
});
