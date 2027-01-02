// Profiles a manager imports from OrcaSlicer.
import { importedKey, type ProfileRef } from '../../shared/slicer/types';
import { builtin, request, SETUP, SlicingRig, until } from '../testing/slicing-rig.test-utils';
import { SlicerError } from './client';

describe('imported profiles', () => {
  let slicing: SlicingRig;
  beforeEach(async () => {
    slicing = await new SlicingRig().start();
  });
  afterEach(() => slicing.stop());

  const profiles = () => slicing.rig.slicerProfiles;
  const imported = async (profile: object): Promise<ProfileRef & { source: 'imported' }> => {
    const { id } = await profiles().import(JSON.stringify(profile));
    return { source: 'imported', id };
  };

  it('are sliced with as they are, on the printer they inherit from', async () => {
    const own = { type: 'machine', name: 'Our printer', inherits: 'machine', printable_height: '150' };
    const machine = await imported({ ...own, post_process: 'rm -rf /' });
    const pla = await imported({ type: 'filament', name: 'Our PLA', filament_type: ['PLA'] });
    slicing.slicer.named['standard'] = { compatible_printers: ['machine'] };
    const nozzle = importedKey(machine.id);
    const row = await slicing.setUp({
      ...SETUP,
      nozzles: [{ ...SETUP.nozzles[0], machine }],
      nozzle,
      filaments: [importedKey(pla.id)],
    });
    expect(row.machine).toMatchObject({
      [nozzle]: { name: 'Our printer', system: 'machine', volume: { height: 150 } },
    });

    const project = await slicing.createProject();
    await expect(slicing.slice(project.id)).resolves.toMatchObject({ state: 'done' });
    const { header } = slicing.slicer.slices[0];
    expect(header.machine).toEqual({ content: own });
    expect(header.filaments[0].content).toMatchObject({ name: 'Our PLA' });

    // Without the profile the result is no longer what a slice would make now.
    await expect(slicing.seen(project.id)).resolves.toMatchObject({ outdated: false });
    await profiles().removeImported(pla.id);
    await expect(slicing.seen(project.id)).resolves.toMatchObject({ outdated: true, outdatedReason: 'printer' });
    // Nothing is queued that could only fail, and the printer is no longer one to slice for.
    await expect(slicing.slice(project.id)).rejects.toMatchObject({ code: 'profile_unknown' });
    await expect(slicing.controller.api.printers(project.id, request(2))).resolves.toEqual([]);
    const context = { json: jest.fn() };
    await slicing.controller.context(slicing.printerId, request(2), context);
    expect(context.json).toHaveBeenCalledWith(expect.objectContaining({ profileMissing: true }));
  });

  it('are read later when the slicer was away, without anybody waiting for it', async () => {
    const { id } = await imported({ type: 'filament', name: 'Our PLA', filament_type: ['PLA'] });
    const rows = slicing.rig.store.tables.slicerProfiles;
    await rows.update({ id }, { info: null });
    let goAway: () => void = () => undefined;
    const resolve = jest
      .spyOn(slicing.rig.slicerClient, 'resolve')
      .mockImplementation(() => new Promise((_, reject) => (goAway = () => reject(new SlicerError('unreachable')))));
    const offer = () => slicing.controller.api.profiles(slicing.printerId, 'machine', request(2));
    await offer();
    await offer();
    await until(() => resolve.mock.calls.length > 0);
    goAway();
    // It is left alone for a while, and then read.
    await new Promise((done) => setTimeout(done, 20));
    await offer();
    expect(resolve).toHaveBeenCalledTimes(1);
    resolve.mockRestore();
    slicing.rig.passes(6 * 60);
    await offer();
    await until(async () => !!(await rows.findOne({ where: { id } }))?.info);
  });

  it('are refused when the printer has several nozzles', async () => {
    const machine = { type: 'machine', name: 'Twin', inherits: 'machine' };
    for (const nozzles of [{ nozzle_diameter: ['0.4', '0.4'] }, { extruder_max_nozzle_count: ['1', '6'] }])
      await expect(imported({ ...machine, ...nozzles })).rejects.toMatchObject({ code: 'profile_nozzles' });
    slicing.slicer.named['twin'] = { nozzle_diameter: ['0.4', '0.4'] };
    const twin = { ...SETUP, nozzles: [{ ...SETUP.nozzles[0], machine: builtin('twin') }], nozzle: 'twin' };
    await expect(slicing.setUp(twin)).rejects.toMatchObject({
      code: 'profile_nozzles',
    });
  });

  it.each([
    ['no JSON', 'G1 X0'],
    ['a list', '[]'],
    ['no kind of profile', '{"name":"x"}'],
    ['no name', '{"type":"process"}'],
    ['too much', JSON.stringify({ type: 'process', name: 'x', notes: 'x'.repeat(300_000) })],
  ])('are refused with %s', async (_name, text) => {
    await expect(profiles().import(text)).rejects.toMatchObject({ code: 'profile_invalid' });
  });
});
