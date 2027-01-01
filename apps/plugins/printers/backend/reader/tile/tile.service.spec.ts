import { HEAT_PRESETS, MIN_EXTRUDE_CELSIUS } from '../../../shared/filament/limits';
import {
  READER_UI_BACK_ACTION,
  type ReaderUiActionContext,
  type ReaderUiCanvasShape,
  type ReaderUiRefreshContext,
  type ReaderUiScreen,
} from '@attraccess/plugins-backend-sdk';
import { failureText, PrinterFailure } from '../../control/failure';
import { EXTERNAL_SPOOL_SLOT, type Capability, type PrinterSnapshot } from '../../drivers/contract';
import { ALL_CAPABILITIES } from '../../testing/fake-brand.test-utils';
import { PrinterRig } from '../../testing/rig.test-utils';
import { PrinterReader } from '../reader.service';
import { failureLine, text } from '../texts';
import { sample } from './samples.test-utils';

const MEMBER = 7;
const CAPABILITIES = { input: { touch: true }, screens: { version: 2 } };
const HANDLING: Capability[] = [
  'load',
  'slot-settings',
  'rfid',
  'drying',
  'filament-retry',
  'extrude',
  'move',
  'nozzle-heat',
  'bed-heat',
];

describe('the printer tile on a reader', () => {
  let rig: PrinterRig;
  let reader: PrinterReader;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];
  let id: number;
  let screen: ReaderUiScreen | undefined;

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    ({ id, device } = await rig.addPrinter());
    reader = new PrinterReader(rig.context, rig.store, rig.connections, rig.control, rig.files, () => rig.now);
    screen = undefined;
    rig.startSession(MEMBER);
    const { materials, filament, temperatures, homed, bedAxis } = sample();
    device.report({
      capabilities: new Set([...ALL_CAPABILITIES, ...HANDLING]),
      materials,
      filament,
      temperatures,
      homed,
      bedAxis,
    });
  });
  afterEach(() => rig.stop());

  const contextOf = (userId = MEMBER) => ({
    resourceId: 1,
    readerId: 3,
    language: 'en',
    userId,
    capabilities: CAPABILITIES,
    screen: screen && { key: screen.key, state: screen.state },
  });
  /** A tap, answered with what the host keeps of the open screen. */
  const press = async (actionId: string, value?: number, userId?: number): Promise<string> => {
    const answer = await reader.action({
      ...contextOf(userId),
      actionId,
      value,
    } as unknown as ReaderUiActionContext);
    if (!('screen' in answer)) throw new Error('closed');
    screen = answer.screen;
    return JSON.stringify(screen);
  };
  const look = async (): Promise<string> => {
    const next = await reader.refresh(contextOf() as unknown as ReaderUiRefreshContext);
    if (next) screen = next;
    return JSON.stringify(next);
  };
  const shapes = (): ReaderUiCanvasShape[] => (screen?.body as { shapes?: ReaderUiCanvasShape[] }).shapes ?? [];
  /** The shape a finger can press; undefined when there is none or it is switched off. */
  const target = (name: string, value?: number) =>
    shapes().find(
      (shape) =>
        'id' in shape &&
        shape.id === name &&
        !shape.disabled &&
        (value === undefined || ('value' in shape && shape.value === value)),
    );
  const report = (patch: Partial<PrinterSnapshot>) => device.report(patch);
  const later = (seconds: number) => void (rig.now = new Date(rig.now.getTime() + seconds * 1000));

  it('opens on the print page with a tab per page', async () => {
    await press('main');
    expect([screen?.key, screen?.body.t, screen?.tabs?.length]).toEqual(['tile-print', 'canvas', 4]);
  });

  it('shows a running print, pauses it and goes on', async () => {
    const job = { id: 'job-1', fileName: 'a.3mf', filePath: null };
    report({ state: 'printing', progress: 42, remainingSeconds: 5040, layer: 84, totalLayers: 200, job });
    await rig.settle(id);
    const shown = await press('main');
    for (const part of ['a.3mf', '42 %', '1 h 24 min left, layer 84 of 200']) expect(shown).toContain(part);
    expect([target('pause'), target('resume'), target('ask-cancel'), target('files')].map(Boolean)).toEqual([
      true,
      false,
      true,
      false,
    ]);
    await press('pause');
    expect(device.commands).toEqual([{ type: 'pause' }]);
    report({ state: 'paused' });
    await rig.settle(id);
    await look();
    expect([target('pause'), target('resume')].map(Boolean)).toEqual([false, true]);
    // Some printers say neither how far they are nor what they print.
    report({ state: 'printing', progress: null, remainingSeconds: null, layer: null, job: null });
    expect(await look()).toContain('Printing');
    expect(JSON.stringify(screen)).not.toContain(' %');
  });

  it('loads a spool, waits until the printer shows it, and follows the change', async () => {
    await press('main');
    await press('tab-filament');
    expect(target('load', 1)).toBeUndefined();
    await press('load', 3);
    expect(device.commands).toEqual([{ type: 'load', slot: 3 }]);
    // Nothing is offered twice while the printer has not said anything yet.
    expect(target('load', 0)).toBeUndefined();
    report({ filament: { ...sample().filament, operation: { step: 'loading', slot: 3 } } });
    expect(await look()).toContain('Loading A4, PLA light blue');
    report({ filament: sample().filament });
    later(7);
    await look();
    expect(target('load', 0)).toBeDefined();
  });

  it('offers loading again when the printer does nothing', async () => {
    await press('main');
    await press('tab-filament');
    await press('unload');
    expect(await look()).toContain('sent');
    later(7);
    await look();
    expect(target('unload')).toBeDefined();
  });

  it('sends what was chosen for a spool with the last button only', async () => {
    await press('main');
    await press('tab-filament');
    await press('edit', 0);
    await press('material', 1);
    await press('color', 0xc12e1f);
    expect(device.commands).toEqual([]);
    await press('save');
    expect(device.commands).toEqual([{ type: 'slot', slot: 0, material: 'PETG', color: '#c12e1f' }]);
    expect(screen?.key).toBe('tile-filament');
    // Nothing changed: nothing sent.
    await press('edit', 3);
    await press('save');
    expect(device.commands).toHaveLength(1);
  });

  it('does not change a spool the printer knows by its tag, and reads the tag again', async () => {
    await press('main');
    await press('tab-filament');
    expect(await press('edit', 1)).toContain('tag');
    expect([target('material'), target('color')]).toEqual([undefined, undefined]);
    await press('rfid');
    expect(device.commands).toEqual([{ type: 'rfid', slot: 1 }]);
  });

  it('tells what went wrong without taking the buttons away', async () => {
    const { filament } = sample();
    const advice = { en: 'Look at the printer.', de: '' };
    report({ filament: { ...filament, problem: { code: 'failed', text: null, advice, answers: [] } } });
    await press('main');
    expect(await press('tab-filament')).toContain('Look at the printer.');
    expect([target('load'), target('unload')].map(Boolean)).toEqual([true, true]);
  });

  it('offers the answers the printer understands, and sends the tapped one', async () => {
    const advice = { en: 'Pull out the filament.', de: '' };
    const problem = { code: 'waiting' as const, text: null, advice, answers: ['retry' as const, 'abort' as const] };
    report({ state: 'paused', filament: { ...sample().filament, problem } });
    await press('main');
    expect(await press('tab-filament')).toContain('Pull out the filament.');
    expect([target('retry'), target('abort'), target('done'), target('load')].map(Boolean)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    await press('retry');
    expect(device.commands).toEqual([{ type: 'retry' }]);
  });

  it('says why a printer with two nozzles has no buttons to load', async () => {
    device.report({
      capabilities: new Set(ALL_CAPABILITIES),
      materials: sample().materials.map((slot) => ({ ...slot, active: false })),
    });
    await press('main');
    expect(await press('tab-filament')).toContain('No filament loaded. Load it on the printer.');
  });

  it('sends somebody to the printer where only its own screen takes the answer', async () => {
    const problem = { code: 'waiting' as const, text: null, advice: { en: 'Pull it out.', de: '' } };
    report({
      state: 'paused',
      capabilities: new Set([...ALL_CAPABILITIES, 'load' as const]),
      filament: { ...sample().filament, problem: { ...problem, answers: ['retry'] } },
    });
    await press('main');
    expect(await press('tab-filament')).toContain(text('en', 'answerThere'));
    expect(target('retry')).toBeUndefined();
  });

  it('calls a print a print while filament is dried beside it', async () => {
    const { filament } = sample();
    const [changer] = filament.changers;
    const drying = { active: true, minutesLeft: 60, maxTemperature: 65, blocked: null };
    report({ filament: { ...filament, changers: [{ ...changer, drying }] } });
    await press('main');
    expect(screen?.status?.text).toBe('Drying');
    report({ state: 'printing' });
    await press('main');
    expect(screen?.status?.text).toBe('Printing');
  });

  it('dries with the chosen temperature and time', async () => {
    await press('main');
    await press('tab-filament');
    await press('dry-open', 0);
    await press('celsius', 5);
    await press('hours', 1);
    await press('hours', 1);
    await press('dry');
    expect(device.commands).toEqual([{ type: 'dry', changer: 0, temperature: 60, hours: 10 }]);
  });

  it('adds up taps on plus that are faster than the printer', async () => {
    await press('main');
    await press('tab-heat');
    await press('nozzle', 5);
    await press('nozzle', 5);
    await press('bed', -5);
    expect(device.commands).toEqual([
      { type: 'temperature', heater: 'nozzle', celsius: 250 },
      { type: 'temperature', heater: 'nozzle', celsius: 255 },
      { type: 'temperature', heater: 'bed', celsius: 70 },
    ]);
  });

  it('pushes filament only through a hot nozzle', async () => {
    const at = (nozzle: number) =>
      report({ temperatures: { nozzle, nozzleTarget: 220, bed: 23, bedTarget: 0, chamber: null } });
    at(24);
    await press('main');
    expect(await press('tab-heat')).toContain(text('en', 'cold', { min: MIN_EXTRUDE_CELSIUS }));
    expect(target('push')).toBeUndefined();
    expect(await press('push', 50)).toContain(failureText('nozzle_cold', { min: MIN_EXTRUDE_CELSIUS }).en);
    at(220);
    await look();
    expect(target('push', 50)).toBeDefined();
    await press('push', 50);
    await press('push', -50);
    expect(device.commands).toEqual([
      { type: 'extrude', millimetres: 50 },
      { type: 'extrude', millimetres: -50 },
    ]);
  });

  it('ends with both heaters off when that was tapped last, however slowly the printer answers', async () => {
    await press('main');
    await press('tab-heat');
    reader.late.budgetMs = 1;
    const operate = rig.control.operate.bind(rig.control);
    jest.spyOn(rig.control, 'operate').mockImplementation(async (...wish) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return operate(...wish);
    });
    await press('preset', 1);
    await press('preset', HEAT_PRESETS.length);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(device.commands).toEqual([
      expect.objectContaining({ heater: 'nozzle', celsius: HEAT_PRESETS[1].nozzle }),
      { type: 'temperature', heater: 'nozzle', celsius: 0 },
      { type: 'temperature', heater: 'bed', celsius: 0 },
    ]);
  });

  it('switches the bed off also when the nozzle did not take it', async () => {
    await press('main');
    await press('tab-heat');
    jest.spyOn(rig.control, 'operate').mockRejectedValueOnce(new PrinterFailure('rejected'));
    expect(await press('preset', HEAT_PRESETS.length)).toContain(failureLine(new PrinterFailure('rejected'), 'en'));
    expect(device.commands).toEqual([{ type: 'temperature', heater: 'bed', celsius: 0 }]);
  });

  it('moves nothing before somebody unlocked the page, and locks it when it is left', async () => {
    await press('main');
    await press('tab-move');
    await press('mv-right', 10);
    await press('home');
    expect(device.commands).toEqual([]);
    await press('unlock');
    await press('mv-right', 10);
    await press('mv-up', 1);
    expect(device.commands).toEqual([
      { type: 'move', axis: 'x', millimetres: 10 },
      { type: 'move', axis: 'z', millimetres: -1 },
    ]);
    await press('tab-heat');
    await press('tab-move');
    await press('mv-right', 10);
    expect(device.commands).toHaveLength(2);
    await press('unlock');
    report({ filament: { ...sample().filament, operation: { step: 'loading', slot: 3 } } });
    await press('mv-right', 10);
    expect(device.commands).toHaveLength(2);
  });

  it('locks the page again when the printer printed meanwhile', async () => {
    await press('main');
    await press('tab-move');
    await press('unlock');
    expect(target('mv-right', 10)).toBeDefined();
    report({ state: 'printing' });
    await look();
    report({ state: 'idle' });
    await look();
    expect(target('mv-right', 10)).toBeUndefined();
    await press('mv-right', 10);
    expect(device.commands).toEqual([]);
  });

  it('tells a refusal on the page it was asked for, for a while or until it is tapped', async () => {
    await press('main');
    await press('tab-filament');
    device.result = { outcome: 'refused' };
    const refused = failureLine(new PrinterFailure('rejected'), 'en');
    expect(await press('load', 0)).toContain(refused);
    expect(screen?.key).toBe('tile-filament');
    expect(await look()).toContain(refused);
    expect(await press('notice')).not.toContain(refused);
    await press('load', 0);
    later(11);
    expect(await look()).not.toContain(refused);
  });

  it('tells what became of a slow command at the next look', async () => {
    await press('main');
    await press('tab-filament');
    reader.late.budgetMs = 1;
    jest.spyOn(rig.control, 'operate').mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      throw new PrinterFailure('rejected');
    });
    expect(await press('load', 0)).not.toContain(failureLine(new PrinterFailure('rejected'), 'en'));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(await look()).toContain(failureLine(new PrinterFailure('rejected'), 'en'));
  });

  it('shows somebody without a session what is going on, and takes nothing', async () => {
    rig.host.sessions = [];
    await press('main');
    await press('tab-filament');
    expect(shapes().filter((shape) => 'id' in shape && shape.id && !shape.disabled)).toEqual([]);
    expect(await press('load', 0)).toContain(failureText('no_session').en);
    expect(device.commands).toEqual([]);
  });

  it('goes back to the spools from an edit, and refreshes only its own pages', async () => {
    await press('main');
    await press('tab-filament');
    await press('edit', EXTERNAL_SPOOL_SLOT);
    await press(READER_UI_BACK_ACTION);
    expect(screen?.key).toBe('tile-filament');
    await press('tab-print');
    await press('files');
    expect(screen?.key).toBe('files');
    expect(await look()).toBe('null');
    await press(READER_UI_BACK_ACTION);
    expect(screen?.key).toBe('tile-print');
    await rig.settle(id);
  });
});
