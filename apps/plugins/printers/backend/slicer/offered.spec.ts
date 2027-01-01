// Several nozzles and plates, any filament, and any printing profile: what is offered, sliced with, and when a result
// stops being what would be made now.
import type { NozzleProfiles, SliceChoices, SlicerContext, SlicingSetup } from '../../shared/slicer/types';
import { importedKey } from '../../shared/slicer/types';
import { builtin, request, SETUP, SlicingRig } from '../testing/slicing-rig.test-utils';
import type { MachineCache } from './profiles.service';

const [NOZZLE] = SETUP.nozzles;
const processes = (suffix: string) => ({
  fine: builtin(`fine ${suffix}`),
  standard: builtin(`standard ${suffix}`),
  fast: builtin(`fast ${suffix}`),
});
const WIDE = { machine: builtin('machine 0.6'), processes: processes('0.6') };
const TWO: SlicingSetup = {
  ...SETUP,
  nozzles: [NOZZLE, WIDE],
  plates: ['Textured PEI Plate', 'High Temp Plate'],
};

describe('a printer with several nozzles, plates and profiles', () => {
  let slicing: SlicingRig;
  beforeEach(async () => {
    slicing = await new SlicingRig().start();
    const { slicer } = slicing;
    slicer.machines.push('machine 0.6');
    slicer.named['machine 0.6'] = {
      nozzle_diameter: ['0.6'],
      max_layer_height: ['0.42'],
      default_filament_profile: ['Wide PLA @Test 0.6'],
    };
    const only = (machine: string, names: string[], more: object = {}) => {
      for (const name of names) slicer.named[name] = { ...slicer.named[name], compatible_printers: [machine], ...more };
    };
    slicer.processes.push('strong', 'fine 0.6', 'standard 0.6', 'fast 0.6');
    only('machine', ['fine', 'standard', 'fast', 'strong']);
    only('machine 0.6', ['fine 0.6', 'standard 0.6', 'fast 0.6'], { layer_height: '0.3' });
    slicer.named['strong'] = { ...slicer.named['strong'], wall_loops: '6', sparse_infill_density: '25%' };
    slicer.filaments.push('Wide PLA @Test 0.6', 'Matte PLA @Test');
    only('machine 0.6', ['Wide PLA @Test 0.6']);
    slicer.filamentIds['Matte PLA @Test'] = 'GFA01';
    await slicing.setUp(TWO);
  });
  afterEach(() => slicing.stop());

  const context = async (userId = 2) => {
    let body: unknown;
    await slicing.controller.context(slicing.printerId, request(userId), { json: (value) => (body = value) });
    return body as SlicerContext;
  };
  const profiles = (nozzle: string | undefined, userId = 2): Promise<NozzleProfiles> =>
    slicing.controller.api.profiles(slicing.printerId, nozzle, request(userId));
  const choose = async (projectId: number, patch: Partial<SliceChoices>, userId = 2) => {
    const { choices } = await slicing.controller.one(slicing.printerId, projectId, request(userId));
    return slicing.controller.update(
      slicing.printerId,
      projectId,
      { choices: { ...choices, ...patch } },
      request(userId),
    );
  };
  const asked = () => slicing.slicer.slices.at(-1)?.header;
  const seen = (projectId: number) => slicing.seen(projectId);

  it('offers them, with the nozzle the printer says it has', async () => {
    const shown = await context();
    expect(shown.nozzles.map(({ key, diameter }) => [key, diameter])).toEqual([
      ['machine', 0.4],
      ['machine 0.6', 0.6],
    ]);
    expect(shown).toMatchObject({ nozzle: 'machine', mountedNozzle: null, plates: TWO.plates, plate: TWO.plate });
    slicing.rig.brand.device('printer.local').report({ nozzleDiameter: 0.6 });
    await expect(context()).resolves.toMatchObject({ mountedNozzle: 'machine 0.6', mountedDiameter: 0.6 });
    slicing.rig.brand.device('printer.local').report({ nozzleDiameter: 0.8 });
    await expect(context()).resolves.toMatchObject({ mountedNozzle: null, mountedDiameter: 0.8 });

    const wide = await profiles('machine 0.6');
    expect(wide.qualities.standard).toBe('standard 0.6');
    expect(wide.filaments.map(({ key }) => key)).toEqual(['pla', 'Wide PLA', 'Matte PLA']);
    expect(wide.usualFilaments).toEqual(['Wide PLA']);
    expect(JSON.stringify(wide)).not.toContain('vendor');
    await expect(profiles('no such')).rejects.toMatchObject({ code: 'nozzle_gone' });
  });

  it('slices with the chosen nozzle, plate and filament, without anybody having named filaments before', async () => {
    const { id } = await slicing.createProject();
    await choose(id, { nozzle: 'machine 0.6', plate: 'High Temp Plate', filaments: { single: 'Matte PLA' } });
    const job = await slicing.slice(id);
    expect(asked()).toMatchObject({
      machine: { name: 'machine 0.6' },
      process: { name: 'standard 0.6', overrides: { curr_bed_type: 'High Temp Plate' } },
      filaments: [{ name: 'Matte PLA @Test' }],
    });
    expect(job.result).toMatchObject({
      stats: { nozzle: 0.6, plate: 'High Temp Plate', process: 'standard 0.6', filaments: [{ material: 'Matte PLA' }] },
    });
    // Nothing chosen: the printer's usual nozzle and plate.
    const other = await slicing.createProject();
    await slicing.slice(other.id);
    expect(asked()).toMatchObject({ machine: { name: 'machine' }, process: { name: 'standard' } });
  });

  it('slices with the filament the printer reads from the spool', async () => {
    const spool = { slot: 254, name: 'External spool', type: 'PLA', color: '#112233', loaded: true };
    const { id } = await slicing.createProject();
    slicing.rig.brand.device('printer.local').report({ materials: [{ ...spool, filamentId: 'GFA01' }] });
    await slicing.slice(id);
    expect(asked()?.filaments).toMatchObject([{ name: 'Matte PLA @Test' }]);
  });

  it('refuses what is not offered', async () => {
    const { id } = await slicing.createProject();
    await expect(choose(id, { nozzle: 'machine 0.8' })).rejects.toMatchObject({ code: 'nozzle_gone' });
    await expect(choose(id, { plate: 'Cool Plate' })).rejects.toMatchObject({ code: 'plate_gone' });
    await expect(choose(id, { filaments: { single: 'Wide PLA' } })).rejects.toMatchObject({ code: 'filament_gone' });
    await expect(choose(id, { process: 'standard 0.6' })).rejects.toMatchObject({ code: 'process_gone' });
    await expect(choose(id, { filaments: { extruder: 'pla' } })).rejects.toMatchObject({ code: 'invalid_project' });
    await expect(choose(id, { nozzle: 'machine 0.6', filaments: { single: 'Wide PLA' } })).resolves.toBeDefined();
  });

  it('limits slicer and server alike to the selected filaments', async () => {
    await slicing.setUp({ ...TWO, filaments: ['pla'] });
    expect((await profiles('machine')).filaments.map(({ key }) => key)).toEqual(['pla']);
    const { id } = await slicing.createProject();
    await expect(choose(id, { filaments: { single: 'Matte PLA' } })).rejects.toMatchObject({ code: 'filament_gone' });
    // One nozzle would have none left.
    await expect(slicing.setUp({ ...TWO, filaments: ['Wide PLA'] })).rejects.toMatchObject({
      code: 'nozzle_no_filament',
      values: { name: 'machine' },
    });
  });

  it('lets people with more options take any printing profile, with its own walls and infill', async () => {
    expect((await profiles('machine')).processes.map(({ key }) => key)).toContain('strong');
    const { id } = await slicing.createProject();
    await choose(id, { process: 'strong', profileStrength: true });
    await slicing.slice(id);
    expect(asked()?.process.name).toBe('strong');
    expect(asked()?.process.overrides).not.toHaveProperty('wall_loops');
    await choose(id, { strength: 'strong', profileStrength: false });
    await slicing.slice(id);
    expect(asked()?.process).toMatchObject({ name: 'strong', overrides: { wall_loops: '4' } });

    await slicing.rig.slicerProfiles.save(await slicing.printer(), { membersAdvanced: false });
    expect((await profiles('machine')).processes.map(({ key }) => key).sort()).toEqual(['fast', 'fine', 'standard']);
    await expect(choose(id, { process: null, profileStrength: false })).rejects.toMatchObject({ code: 'not_allowed' });
    const plain = await slicing.createProject();
    await choose(plain.id, { supports: true });
    await expect(choose(plain.id, { process: 'strong' })).rejects.toMatchObject({ code: 'not_allowed' });
    // Chosen while it was allowed: the quality's profile is used instead, and that result counts.
    await slicing.slice(id);
    expect(asked()?.process.name).toBe('standard');
    await expect(seen(id)).resolves.toMatchObject({ outdated: false });
  });

  it('keeps a result while only something it does not use comes or goes', async () => {
    const { id } = await slicing.createProject();
    await slicing.slice(id);
    const isOutdated = async (setup: SlicingSetup) => {
      await slicing.setUp(setup);
      return (await seen(id))?.outdatedReason ?? null;
    };
    await expect(isOutdated({ ...TWO, plates: [...TWO.plates, 'Cool Plate'] })).resolves.toBeNull();
    await expect(isOutdated({ ...TWO, nozzles: [NOZZLE] })).resolves.toBeNull();
    await expect(isOutdated({ ...TWO, filaments: ['pla', 'Matte PLA'] })).resolves.toBeNull();
    const fine = { ...NOZZLE, processes: { ...NOZZLE.processes, fine: builtin('strong') } };
    await expect(isOutdated({ ...TWO, nozzles: [fine] })).resolves.toBeNull();

    await expect(isOutdated({ ...TWO, plates: ['Cool Plate'], plate: 'Cool Plate' })).resolves.toBe('printer');
    await expect(isOutdated({ ...TWO, filaments: ['Matte PLA'] })).resolves.toBe('printer');
    const standard = { ...NOZZLE, processes: { ...NOZZLE.processes, standard: builtin('strong') } };
    await expect(isOutdated({ ...TWO, nozzles: [standard] })).resolves.toBe('printer');
    await expect(isOutdated({ ...TWO, nozzles: [WIDE], nozzle: 'machine 0.6' })).resolves.toBe('printer');
    await expect(isOutdated(TWO)).resolves.toBeNull();
    // A changed quality is the person's own change.
    await choose(id, { quality: 'fine' });
    await expect(seen(id)).resolves.toMatchObject({ outdatedReason: 'model' });
  });

  it('asks for another choice once the chosen one is no longer offered', async () => {
    const { id } = await slicing.createProject();
    await choose(id, { nozzle: 'machine', plate: 'High Temp Plate', filaments: { single: 'Matte PLA' } });
    await slicing.setUp({ ...TWO, plates: ['Textured PEI Plate'] });
    await expect(slicing.slice(id)).rejects.toMatchObject({ code: 'plate_gone' });
    // Everything else about the file can still be changed.
    await expect(choose(id, { supports: true })).resolves.toBeDefined();
    await choose(id, { plate: null });
    await slicing.setUp({ ...TWO, filaments: ['pla'] });
    await expect(slicing.slice(id)).rejects.toMatchObject({ code: 'filament_gone', values: { name: 'Matte PLA' } });
    await choose(id, { filaments: {} });
    await slicing.setUp({ ...TWO, nozzles: [WIDE], nozzle: 'machine 0.6' });
    await expect(slicing.slice(id)).rejects.toMatchObject({ code: 'nozzle_gone' });
  });

  it('offers fitting imported profiles beside those of OrcaSlicer', async () => {
    const own = async (profile: object) =>
      importedKey((await slicing.rig.slicerProfiles.import(JSON.stringify(profile))).id);
    const pla = await own({ type: 'filament', name: 'Our PLA', filament_type: ['PLA'] });
    const process = await own({ type: 'process', name: 'Our process', compatible_printers: ['machine'] });
    const [narrow, wide] = [await profiles('machine'), await profiles('machine 0.6')];
    expect(narrow.filaments).toContainEqual(expect.objectContaining({ key: pla, name: 'Our PLA' }));
    expect(narrow.processes).toContainEqual(expect.objectContaining({ key: process, name: 'Our process' }));
    expect(wide.filaments).toContainEqual(expect.objectContaining({ key: pla }));
    expect(wide.processes).not.toContainEqual(expect.objectContaining({ key: process }));

    // A manager who sets the printer up chooses from the same ones.
    const admin = slicing.rig.slicerProfiles;
    const fitting = await admin.fitting(builtin('machine'));
    expect(fitting.diameter).toBe(0.4);
    expect(fitting.filaments).toContainEqual({ key: pla, name: 'Our PLA', type: 'PLA' });
    expect(fitting.processes.map(({ key }) => key)).toEqual(narrow.processes.map(({ key }) => key));
    const machine = await admin.import(JSON.stringify({ type: 'machine', name: 'Our printer', inherits: 'machine' }));
    const onOwn = await admin.fitting({ source: 'imported', id: machine.id });
    expect(onOwn.processes).toContainEqual(expect.objectContaining({ key: 'strong', ref: builtin('strong') }));
    const { id } = await slicing.createProject();
    await choose(id, { process, profileStrength: true, filaments: { single: pla } });
    await slicing.slice(id);
    expect(asked()).toMatchObject({
      process: { content: { name: 'Our process' } },
      filaments: [{ content: { name: 'Our PLA' } }],
    });
    await slicing.rig.slicerProfiles.removeImported(Number(process.split(':')[1]));
    await expect(seen(id)).resolves.toMatchObject({ outdatedReason: 'printer' });
    await expect(slicing.slice(id)).rejects.toMatchObject({ code: 'process_gone' });
  });

  it('works on with what it knows while the slicer is away, and reads old profiles again', async () => {
    const { slicer, rig } = slicing;
    const asks = slicer.asked.length;
    await profiles('machine');
    expect(slicer.asked).toHaveLength(asks);
    slicer.filaments.push('New PLA @Test');
    rig.passes(8 * 86_400);
    // The old answer at once, the new one next time.
    expect((await profiles('machine')).filaments.map(({ key }) => key)).not.toContain('New PLA');
    for (let i = 0; i < 100 && !(await profiles('machine')).filaments.some(({ key }) => key === 'New PLA'); i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await profiles('machine')).filaments.map(({ key }) => key)).toContain('New PLA');
    await slicer.stop();
    rig.passes(8 * 86_400);
    await expect(profiles('machine')).resolves.toMatchObject({ nozzle: 'machine' });
  });

  it('asks an older slicer for each profile, and then knows no filament ids', async () => {
    slicing.slicer.bulk = false;
    const row = await slicing.setUp(TWO);
    expect((row.machine as MachineCache)['machine 0.6']).toMatchObject({ diameter: 0.6 });
    const { filaments } = await profiles('machine');
    expect(filaments).toContainEqual(
      expect.objectContaining({ key: 'Matte PLA', filamentId: null, maxNozzleTemperature: 240 }),
    );
  });
});
