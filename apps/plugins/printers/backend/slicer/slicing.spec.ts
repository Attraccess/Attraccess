import { readdir } from 'node:fs/promises';
import { writeZip } from '@attraccess/slicer-contract';
import type { PlateObject, SlicingSetup } from '../../shared/slicer/types';
import { TOKEN, type FakeSlicer } from '../testing/fake-slicer.test-utils';
import { actor, type PrinterRig } from '../testing/rig.test-utils';
import { builtin, request, SETUP, SlicingRig, STL, until } from '../testing/slicing-rig.test-utils';

describe('slicing', () => {
  let slicing: SlicingRig;
  let rig: PrinterRig;
  let slicer: FakeSlicer;
  let controller: SlicingRig['controller'];
  let printerId: number;

  const printer = () => slicing.printer();
  const latest = (projectId: number) => slicing.latest(projectId);
  const createProject = () => slicing.createProject();
  const finish = (projectId: number) => slicing.finish(projectId);

  beforeEach(async () => {
    slicing = await new SlicingRig().start();
    ({ rig, slicer, controller, printerId } = slicing);
  });
  afterEach(() => slicing.stop());

  it('turns an upload into a sliced file of "My files" that keeps picture, grams and time', async () => {
    const project = await createProject();
    expect(project.objects).toHaveLength(1);
    expect(project.objects[0]).toMatchObject({ x: 100, y: 100 });
    const queued = await controller.slice(printerId, project.id, {}, request(2));
    const job = await finish(project.id);
    expect(job).toMatchObject({ id: queued.id, state: 'done', slot: null });
    expect(job.result).toMatchObject({
      extension: '.gcode',
      slotMapping: null,
      stats: { grams: 4.2, durationSeconds: 3723, layers: 1 },
    });
    const { header } = slicer.slices[0];
    expect(header.output).toBe('gcode');
    expect(header.process.overrides).toMatchObject({
      wall_loops: '2',
      sparse_infill_density: '15%',
      enable_support: '0',
      enable_prime_tower: '0',
      curr_bed_type: 'Textured PEI Plate',
    });

    // Kept at once, with the picture that came with the request.
    const kept = await slicing.result(project.id);
    expect(job.fileId).toBe(kept?.id);
    const { file, outdated } = await rig.files.get(await printer(), kept.id, 2);
    expect(file).toMatchObject({ name: 'cube.gcode', printerModel: 'Test One' });
    expect(outdated).toBeNull();
  });

  it('keeps the picture the browser sent with the request', async () => {
    const project = await createProject();
    const picture = Buffer.from('89504e470d0a1a0a0000', 'hex');
    await controller.api.slice(project.id, String(printerId), project.revision, request(2, picture));
    await finish(project.id);
    const kept = await slicing.result(project.id);
    await expect(rig.files.preview(kept, 1)).resolves.toEqual(picture);
  });

  it('marks a slice as outdated once the plate or the choices change', async () => {
    const project = await createProject();
    await controller.slice(printerId, project.id, {}, request(2));
    await finish(project.id);
    const seen = () => slicing.seen(project.id);
    // The order of keys is not a change.
    const reordered = { ...Object.fromEntries(Object.entries(project.choices).reverse()) } as typeof project.choices;
    await controller.update(printerId, project.id, { name: 'Renamed', choices: reordered }, request(2));
    await expect(seen()).resolves.toMatchObject({ outdated: false });
    await controller.update(printerId, project.id, { choices: { ...project.choices, supports: true } }, request(2));
    await expect(seen()).resolves.toMatchObject({ outdated: true });
  });

  it('writes the chosen options into the profiles and refuses what is not allowed', async () => {
    const project = await createProject();
    const choices = {
      ...project.choices,
      strength: 'strong' as const,
      supports: true,
      advanced: { layer_height: 0.12, nozzle_temperature: 215 },
    };
    await controller.update(printerId, project.id, { choices }, request(2));
    await controller.slice(printerId, project.id, {}, request(2));
    await finish(project.id);
    expect(slicer.slices[0].header.process.overrides).toMatchObject({
      wall_loops: '4',
      sparse_infill_density: '35%',
      enable_support: '1',
      support_type: 'tree(auto)',
      layer_height: '0.12',
    });
    expect(slicer.slices[0].header.filaments[0].overrides).toMatchObject({
      nozzle_temperature: ['215'],
      nozzle_temperature_initial_layer: ['215'],
    });

    for (const advanced of [{ layer_height: 0.5 }, { nozzle_temperature: 300 }, { machine_start_gcode: 'M112' }]) {
      const patch = { choices: { ...choices, advanced } as never };
      await expect(controller.update(printerId, project.id, patch, request(2))).rejects.toMatchObject({
        code: 'invalid_option',
      });
    }
    // Stored for another printer, or before the printer's profiles changed: left out here, and it stays stored.
    await rig.store.tables.sliceProjects.update(
      { id: project.id },
      { choices: { quality: 'standard', strength: 'normal', supports: false, advanced: { layer_height: 0.5 } } },
    );
    await controller.slice(printerId, project.id, {}, request(2));
    await finish(project.id);
    expect(slicer.slices[1].header.process.overrides).not.toHaveProperty('layer_height');
    await expect(controller.one(printerId, project.id, request(2))).resolves.toMatchObject({
      choices: { advanced: { layer_height: 0.5 } },
    });

    await rig.slicerProfiles.save(await printer(), { membersAdvanced: false });
    await expect(controller.update(printerId, project.id, { choices }, request(2))).rejects.toMatchObject({
      code: 'not_allowed',
    });
    await controller.slice(printerId, project.id, {}, request(2));
    await finish(project.id);
    expect(slicer.slices[2].header.filaments[0].overrides).not.toHaveProperty('nozzle_temperature');
  });

  it('refuses objects outside the plate before anything is queued', async () => {
    const project = await createProject();
    const objects: PlateObject[] = [{ ...project.objects[0], x: 199 }];
    await controller.update(printerId, project.id, { objects }, request(2));
    await expect(controller.slice(printerId, project.id, {}, request(2))).rejects.toMatchObject({ code: 'off_bed' });
    await controller.update(
      printerId,
      project.id,
      { objects: [{ ...project.objects[0], scale: [1, 1, 10] }] },
      request(2),
    );
    await expect(controller.slice(printerId, project.id, {}, request(2))).rejects.toMatchObject({ code: 'too_tall' });
    await expect(rig.sliceQueue.latest(project.id, printerId)).resolves.toBeNull();
  });

  it('shows people their own files only and nothing without the right or with slicing off', async () => {
    const project = await createProject();
    await expect(controller.one(printerId, project.id, request(3))).rejects.toMatchObject({ code: 'project_missing' });
    await expect(controller.list(printerId, request(3))).resolves.toEqual([]);
    await expect(controller.one(printerId, project.id, request(1))).resolves.toMatchObject({ id: project.id });

    await rig.slicerProfiles.save(await printer(), { membersMaySlice: false });
    await expect(controller.one(printerId, project.id, request(2))).rejects.toMatchObject({ code: 'slicing_disabled' });
    // The page still lists the file, so it can be deleted.
    await expect(controller.list(printerId, request(2))).resolves.toHaveLength(1);
    await expect(createProject()).rejects.toMatchObject({ code: 'slicing_disabled' });
    await rig.slicerProfiles.save(await printer(), { membersMaySlice: true });
    rig.host.starters.set(1, new Set());
    await expect(controller.one(printerId, project.id, request(2))).rejects.toMatchObject({ code: 'slicing_disabled' });
  });

  it('tells managers whose each file is when they ask for everybody’s, and shows others their own', async () => {
    await createProject();
    await expect(controller.api.list(undefined, request(1))).resolves.toEqual([]);
    await expect(controller.api.list('true', request(1))).resolves.toEqual([
      expect.objectContaining({ owner: 'user2', userId: 2 }),
    ]);
    await expect(controller.api.list('true', request(3))).resolves.toEqual([]);
  });

  it('fails a slice in words, cancels one and fails one whose instance is gone', async () => {
    const project = await createProject();
    slicer.fail = { code: 'slicer_failed', returnCode: -52 };
    await controller.slice(printerId, project.id, {}, request(2));
    await expect(finish(project.id)).resolves.toMatchObject({
      state: 'failed',
      error: { en: 'Something is not completely on the plate.' },
    });

    slicer.fail = 'hang';
    const running = await controller.slice(printerId, project.id, {}, request(2));
    await rig.sliceQueue.tick();
    await until(async () => slicer.slices.length === 2);
    await controller.cancel(printerId, project.id, running.id, request(2));
    await expect(latest(project.id)).resolves.toMatchObject({ state: 'cancelled', slot: null });

    // A job another instance claimed before it was killed.
    await rig.store.tables.sliceJobs.insert({
      projectId: project.id,
      printerId,
      userId: 2,
      state: 'running',
      slot: 1,
      heartbeatAt: rig.now,
      input: '',
      setup: '',
    });
    rig.passes(120);
    await rig.sliceQueue.tick();
    await until(async () => (await latest(project.id)).state === 'failed');
    expect((await latest(project.id)).error).toMatchObject({
      en: 'Slicing was interrupted. Try again.',
    });
  });

  it('takes no more than three waiting slices of a person, also when they are asked for at once', async () => {
    slicer.fail = 'hang';
    const projects = [];
    for (let index = 0; index < 5; index++) projects.push(await createProject());
    const asked = await Promise.allSettled(
      projects.map((project) => controller.slice(printerId, project.id, {}, request(2))),
    );
    expect(asked.map((answer) => answer.status).filter((status) => status === 'fulfilled')).toHaveLength(3);
    // Slicing one of them again replaces its job and needs no further place.
    const queued = projects[asked.findIndex((answer) => answer.status === 'fulfilled')];
    await expect(controller.slice(printerId, queued.id, {}, request(2))).resolves.toMatchObject({ state: 'waiting' });
    for (const project of projects) await rig.sliceQueue.drop({ projectId: project.id });
  });

  it('removes unused files with their models, and keeps the others when a printer goes', async () => {
    const old = await createProject();
    rig.passes(91 * 86_400);
    const fresh = await createProject();
    await rig.slicingData.sweep();
    await expect(rig.sliceProjects.list(null)).resolves.toEqual([expect.objectContaining({ id: fresh.id })]);
    expect(old.meshes).toHaveLength(1);
    await expect(readdir(rig.sliceProjects.folder)).resolves.toEqual([`${fresh.meshes[0].id}.mesh`]);
    await rig.admin.remove(actor(1), printerId);
    await expect(rig.sliceProjects.list(null)).resolves.toHaveLength(1);
    await expect(readdir(rig.sliceProjects.folder)).resolves.toEqual([`${fresh.meshes[0].id}.mesh`]);
  });

  it('keeps one result per file and printer and replaces it when sliced again', async () => {
    const project = await createProject();
    await controller.slice(printerId, project.id, {}, request(2));
    await finish(project.id);
    const first = await slicing.result(project.id);
    await controller.slice(printerId, project.id, {}, request(2));
    await finish(project.id);
    const results = await rig.store.tables.files.find({ where: { projectId: project.id } });
    expect(results).toHaveLength(1);
    expect(results[0].id).not.toBe(first.id);
    await expect(slicing.seen(project.id)).resolves.toMatchObject({ fileId: results[0].id });
    await rig.files.remove(results[0]);
    await expect(slicing.seen(project.id)).resolves.toMatchObject({ fileId: null });
  });

  it('removes the projects of deleted people, whatever the retention setting', async () => {
    await createProject();
    await rig.slicerSettings.save({ retentionDays: null });
    const users = rig.context.hostData.users;
    jest.spyOn(users, 'getDisplayNames').mockResolvedValueOnce(new Map());
    await rig.slicingData.sweep();
    await expect(rig.sliceProjects.list(null)).resolves.toHaveLength(1);
    jest.spyOn(users, 'getDisplayNames').mockResolvedValueOnce(new Map([[1, 'manager']]));
    await rig.slicingData.sweep();
    await expect(rig.sliceProjects.list(null)).resolves.toEqual([]);
    await expect(readdir(rig.sliceProjects.folder)).resolves.toEqual([]);
  });

  it('puts an added model into a free spot', async () => {
    const project = await createProject();
    const added = await controller.addModel(printerId, project.id, 'more.stl', request(2, STL));
    const [a, b] = added.objects;
    expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(26);
  });

  it('does not tell people to upload a sliced file their printer cannot take', async () => {
    const sliced = writeZip([{ name: 'Metadata/plate_1.gcode', data: 'G1' }]);
    const upload = () => controller.create(printerId, 'part.3mf', request(2, sliced));
    await expect(upload()).rejects.toMatchObject({ code: 'model_sliced' });
    jest.replaceProperty(rig.brand.driver, 'fileExtensions', ['.gcode']);
    await expect(upload()).rejects.toMatchObject({ code: 'model_sliced_unprintable' });
  });

  it('outdates a slice when the printer’s setup changes', async () => {
    const project = await createProject();
    await controller.slice(printerId, project.id, {}, request(2));
    const job = await finish(project.id);
    await rig.slicerProfiles.save(await printer(), { setup: { ...SETUP, plateType: 'High Temp Plate' } });
    await expect(slicing.seen(project.id)).resolves.toMatchObject({ outdated: true, outdatedReason: 'printer' });
    await expect(rig.files.get(await printer(), job.fileId as number, 2)).resolves.toMatchObject({
      outdated: 'printer',
    });
  });

  it('keeps the result of the slice before a failed one, and says what changed since', async () => {
    const project = await createProject();
    await controller.slice(printerId, project.id, {}, request(2));
    const done = await finish(project.id);
    slicer.fail = { code: 'slicer_failed', returnCode: -52 };
    await controller.slice(printerId, project.id, {}, request(2));
    await finish(project.id);
    await expect(slicing.seen(project.id)).resolves.toMatchObject({
      state: 'failed',
      previous: { id: done.id, state: 'done', outdated: false, fileId: done.fileId },
    });
    await controller.update(printerId, project.id, { choices: { ...project.choices, supports: true } }, request(2));
    await expect(slicing.seen(project.id)).resolves.toMatchObject({
      previous: { outdated: true, outdatedReason: 'model' },
    });
  });

  it('holds a slice to the materials it uses, and refuses a plate they do not go on', async () => {
    slicer.named['pla'] = { nozzle_temperature_range_high: ['240'], cool_plate_temp: ['35'] };
    slicer.named['petg'] = {
      filament_type: ['PETG'],
      nozzle_temperature: ['255'],
      nozzle_temperature_range_high: ['270'],
      cool_plate_temp: ['0'],
      cool_plate_temp_initial_layer: ['0'],
    };
    const materials = [...SETUP.materials, { name: 'PETG', profile: builtin('petg') }];
    await rig.slicerProfiles.save(await printer(), { setup: { ...SETUP, materials } });
    const project = await createProject();
    const slice = async (material: string, advanced: Record<string, string | number>) => {
      const choices = { ...project.choices, material, advanced };
      await controller.update(printerId, project.id, { choices }, request(2));
      return controller.slice(printerId, project.id, {}, request(2));
    };
    await expect(slice('PETG', { nozzle_temperature: 250 })).resolves.toBeDefined();
    await expect(slice('PLA', { nozzle_temperature: 250 })).rejects.toMatchObject({ code: 'invalid_option' });
    await expect(slice('PETG', { curr_bed_type: 'Cool Plate' })).rejects.toMatchObject({ code: 'plate_material' });
    await expect(slice('PLA', { curr_bed_type: 'Cool Plate' })).resolves.toBeDefined();
  });

  it('refuses profiles that could never be sliced with', async () => {
    const save = async (setup: SlicingSetup) => rig.slicerProfiles.save(await printer(), { setup });
    slicer.named['pla'] = { compatible_printers: ['another printer'] };
    await expect(save(SETUP)).rejects.toMatchObject({ code: 'profile_incompatible', values: { name: 'pla' } });
    slicer.named['pla'] = { compatible_printers: ['machine'] };
    await expect(save(SETUP)).resolves.toBeDefined();
    slicer.named['machine'] = { printable_area: ['0x0', '1000000000x0', '1000000000x200', '0x200'] };
    await expect(save(SETUP)).rejects.toMatchObject({ code: 'profile_bed_invalid' });
    const orphan = JSON.stringify({ type: 'process', name: 'Orphan', inherits: 'missing' });
    await expect(rig.slicerProfiles.import(orphan)).rejects.toMatchObject({ code: 'profile_parent_unknown' });
  });

  it('keeps the built-in printer the settings were chosen from', async () => {
    const base = { vendor: 'Test', machine: 'machine' };
    const row = await rig.slicerProfiles.save(await printer(), { setup: { ...SETUP, base } });
    expect(row.setup).toMatchObject({ base });
  });

  it('keeps the token to itself and only sends it where it was entered', async () => {
    const view = await rig.slicerSettings.view();
    expect(view).toMatchObject({ url: slicer.url, tokenConfigured: true, source: 'settings' });
    expect(JSON.stringify(view)).not.toContain(TOKEN);
    await expect(rig.slicerSettings.save({ url: 'https://elsewhere.example' })).rejects.toMatchObject({
      code: 'slicer_token',
    });
    await expect(rig.slicerSettings.save({ url: 'http://elsewhere.example', token: TOKEN })).rejects.toMatchObject({
      code: 'slicer_url',
    });
    await rig.slicerSettings.save({ url: null });
    await expect(rig.slicerSettings.save({ url: slicer.url })).rejects.toMatchObject({ code: 'slicer_token_missing' });
  });
});
