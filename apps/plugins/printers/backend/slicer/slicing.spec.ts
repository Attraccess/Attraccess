import { Readable } from 'node:stream';
import { readdir } from 'node:fs/promises';
import { writeZip } from '@attraccess/slicer-contract';
import type { PlateObject, SlicingSetup } from '../../shared/slicer/types';
import { actor, PrinterRig } from '../testing/rig.test-utils';
import type { PrinterRow, SliceJobRow } from '../storage';
import { FakeSlicer, TOKEN } from '../testing/fake-slicer.test-utils';
import { SlicerController } from '../api/slicer.controller';
import type { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';

/** A tetrahedron of 20 mm as ASCII STL. */
const STL = (() => {
  const [a, b, c, d] = ['0 0 0', '20 0 0', '0 20 0', '0 0 20'];
  const facet = (...v: string[]) =>
    `facet normal 0 0 0\nouter loop\n${v.map((p) => `vertex ${p}\n`).join('')}endloop\nendfacet\n`;
  return `solid t\n${facet(a, c, b)}${facet(a, b, d)}${facet(a, d, c)}${facet(b, c, d)}endsolid t\n`;
})();

const builtin = (name: string) => ({ source: 'builtin' as const, vendor: 'Test', name });
const SETUP: SlicingSetup = {
  machine: builtin('machine'),
  plateType: 'Textured PEI Plate',
  materials: [{ name: 'PLA', profile: builtin('pla') }],
  processes: { fine: builtin('fine'), standard: builtin('standard'), fast: builtin('fast') },
};

const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('did not happen');
};

describe('slicing', () => {
  let rig: PrinterRig;
  let slicer: FakeSlicer;
  let controller: SlicerController;
  let printerId: number;

  const member = () => {
    rig.host.starters.set(1, new Set([2, 3]));
    return actor(2);
  };
  const request = (id: number, body?: string | Buffer) =>
    Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(body)]), {
      user: actor(id),
    }) as unknown as AuthenticatedRequest;
  const printer = async () => (await rig.store.get(printerId)) as PrinterRow;
  const latest = async (projectId: number) => (await rig.sliceQueue.latest(projectId)) as SliceJobRow;
  const createProject = async (userId = 2) => {
    member();
    return controller.create(printerId, 'cube.stl', request(userId, STL));
  };
  const finish = async (projectId: number) => {
    await rig.sliceQueue.tick();
    await until(async () => !['waiting', 'running'].includes((await latest(projectId)).state));
    return latest(projectId);
  };

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    slicer = await new FakeSlicer().start();
    rig.host.managers.add(1);
    printerId = (await rig.addPrinter()).id;
    await rig.slicerSettings.save({ url: slicer.url, token: TOKEN });
    await rig.slicerProfiles.save(await printer(), { setup: SETUP });
    const { queries, slicing, files } = rig;
    const { SlicerAccess } = await import('./access.service');
    const access = new SlicerAccess(
      rig.control,
      rig.connections,
      rig.slicerSettings,
      rig.slicerProfiles,
      (rig.slicerProfiles as unknown as { client: never }).client,
    );
    controller = new SlicerController(
      queries,
      access,
      rig.sliceProjects,
      rig.sliceQueue,
      slicing,
      rig.slicingData,
      files,
      { record: jest.fn() } as never,
    );
  });
  afterEach(async () => {
    await rig.stop();
    await slicer.stop();
  });

  it('turns an upload into a sliced file of "My files" that keeps picture, grams and time', async () => {
    const project = await createProject();
    expect(project.objects).toHaveLength(1);
    expect(project.objects[0]).toMatchObject({ x: 100, y: 100 });
    const queued = await controller.slice(printerId, project.id, request(2));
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

    const picture = Buffer.from('89504e470d0a1a0a0000', 'hex');
    const { fileId } = await controller.save(printerId, project.id, job.id, request(2, picture));
    await expect(controller.save(printerId, project.id, job.id, request(2))).resolves.toEqual({ fileId });
    const file = await rig.files.get(printerId, fileId, 2);
    expect(file).toMatchObject({ name: 'cube.gcode', printerModel: 'Test One' });
    await expect(rig.files.preview(file, 1)).resolves.toEqual(picture);
  });

  it('marks a slice as outdated once the plate or the choices change', async () => {
    const project = await createProject();
    await controller.slice(printerId, project.id, request(2));
    await finish(project.id);
    const seen = async () => {
      let body: unknown;
      await controller.job(printerId, project.id, request(2), { json: (value) => (body = value) });
      return body;
    };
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
    await controller.slice(printerId, project.id, request(2));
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
      // As if stored before the printer's profiles changed: it is refused when slicing, not in other edits.
      await rig.store.tables.sliceProjects.update({ id: project.id }, { choices: { ...choices, advanced } });
      await expect(controller.slice(printerId, project.id, request(2))).rejects.toMatchObject({
        code: 'invalid_option',
      });
      await expect(
        controller.update(printerId, project.id, { ...patch, name: 'n' }, request(2)),
      ).resolves.toBeDefined();
      await expect(controller.update(printerId, project.id, { choices }, request(2))).resolves.toBeDefined();
    }
    await rig.slicerProfiles.save(await printer(), { membersAdvanced: false });
    await expect(controller.update(printerId, project.id, { choices }, request(2))).rejects.toMatchObject({
      code: 'not_allowed',
    });
    await expect(controller.slice(printerId, project.id, request(2))).rejects.toMatchObject({ code: 'not_allowed' });
  });

  it('refuses objects outside the plate before anything is queued', async () => {
    const project = await createProject();
    const objects: PlateObject[] = [{ ...project.objects[0], x: 199 }];
    await controller.update(printerId, project.id, { objects }, request(2));
    await expect(controller.slice(printerId, project.id, request(2))).rejects.toMatchObject({ code: 'off_bed' });
    await controller.update(
      printerId,
      project.id,
      { objects: [{ ...project.objects[0], scale: [1, 1, 10] }] },
      request(2),
    );
    await expect(controller.slice(printerId, project.id, request(2))).rejects.toMatchObject({ code: 'too_tall' });
    await expect(rig.sliceQueue.latest(project.id)).resolves.toBeNull();
  });

  it('shows people their own projects only and nothing without the right or with slicing off', async () => {
    const project = await createProject();
    await expect(controller.one(printerId, project.id, request(3))).rejects.toMatchObject({ code: 'project_missing' });
    await expect(controller.list(printerId, request(3))).resolves.toEqual([]);
    await expect(controller.one(printerId, project.id, request(1))).resolves.toMatchObject({ id: project.id });

    await rig.slicerProfiles.save(await printer(), { membersMaySlice: false });
    await expect(controller.list(printerId, request(2))).rejects.toMatchObject({ code: 'slicing_disabled' });
    await expect(controller.list(printerId, request(1))).resolves.toHaveLength(1);
    rig.host.starters.set(1, new Set());
    await expect(controller.list(printerId, request(2))).rejects.toBeDefined();
  });

  it('tells managers whose each project is, and nobody else', async () => {
    await createProject();
    await expect(controller.list(printerId, request(1))).resolves.toEqual([
      expect.objectContaining({ owner: 'user2' }),
    ]);
    await expect(controller.list(printerId, request(2))).resolves.toEqual([expect.objectContaining({ owner: null })]);
  });

  it('fails a slice in words, cancels one and fails one whose instance is gone', async () => {
    const project = await createProject();
    slicer.fail = { code: 'slicer_failed', returnCode: -52 };
    await controller.slice(printerId, project.id, request(2));
    await expect(finish(project.id)).resolves.toMatchObject({
      state: 'failed',
      error: { en: 'Something is not completely on the plate.' },
    });

    slicer.fail = 'hang';
    const running = await controller.slice(printerId, project.id, request(2));
    await rig.sliceQueue.tick();
    await until(async () => slicer.slices.length === 2);
    await controller.cancel(printerId, project.id, running.id, request(2));
    await expect(rig.sliceQueue.latest(project.id)).resolves.toMatchObject({ state: 'cancelled', slot: null });

    // A job another instance claimed before it was killed.
    await rig.store.tables.sliceJobs.insert({
      projectId: project.id,
      printerId,
      userId: 2,
      state: 'running',
      slot: 1,
      heartbeatAt: rig.now,
      input: '',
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
      projects.map((project) => controller.slice(printerId, project.id, request(2))),
    );
    expect(asked.map((answer) => answer.status).filter((status) => status === 'fulfilled')).toHaveLength(3);
    // Slicing one of them again replaces its job and needs no further place.
    const queued = projects[asked.findIndex((answer) => answer.status === 'fulfilled')];
    await expect(controller.slice(printerId, queued.id, request(2))).resolves.toMatchObject({ state: 'waiting' });
    for (const project of projects) await rig.sliceQueue.drop(project.id);
  });

  it('removes unused projects with their models, and all of them with the printer', async () => {
    const old = await createProject();
    rig.passes(91 * 86_400);
    const fresh = await createProject();
    await rig.slicingData.sweep();
    await expect(rig.sliceProjects.ofPrinter(printerId)).resolves.toEqual([expect.objectContaining({ id: fresh.id })]);
    expect(old.meshes).toHaveLength(1);
    await expect(readdir(rig.sliceProjects.folder)).resolves.toEqual([`${fresh.meshes[0].id}.mesh`]);
    await rig.admin.remove(actor(1), printerId);
    await expect(readdir(rig.sliceProjects.folder)).resolves.toEqual([]);
  });

  it('gives each person their own file of a result and keeps the owner’s', async () => {
    const project = await createProject();
    await controller.slice(printerId, project.id, request(2));
    const job = await finish(project.id);
    const seen = async (userId: number) => {
      let body: { fileId: number | null } | undefined;
      await controller.job(printerId, project.id, request(userId), { json: (value) => (body = value as never) });
      return body?.fileId;
    };
    const own = await controller.save(printerId, project.id, job.id, request(2));
    const managers = await controller.save(printerId, project.id, job.id, request(1));
    expect(managers.fileId).not.toBe(own.fileId);
    await expect(controller.save(printerId, project.id, job.id, request(1))).resolves.toEqual(managers);
    await expect(rig.files.get(printerId, own.fileId, 2)).resolves.toMatchObject({ userId: 2 });
    await expect(rig.files.get(printerId, managers.fileId, 1)).resolves.toMatchObject({ userId: 1 });
    await expect(seen(2)).resolves.toBe(own.fileId);
    await expect(seen(1)).resolves.toBe(managers.fileId);
    await rig.files.remove(await rig.files.get(printerId, own.fileId, 2));
    await expect(seen(2)).resolves.toBeNull();
  });

  it('removes the projects of deleted people, whatever the retention setting', async () => {
    await createProject();
    await rig.slicerSettings.save({ retentionDays: null });
    const users = rig.context.hostData.users;
    jest.spyOn(users, 'getDisplayNames').mockResolvedValueOnce(new Map());
    await rig.slicingData.sweep();
    await expect(rig.sliceProjects.ofPrinter(printerId)).resolves.toHaveLength(1);
    jest.spyOn(users, 'getDisplayNames').mockResolvedValueOnce(new Map([[1, 'manager']]));
    await rig.slicingData.sweep();
    await expect(rig.sliceProjects.ofPrinter(printerId)).resolves.toEqual([]);
    await expect(readdir(rig.sliceProjects.folder)).resolves.toEqual([]);
  });

  it('puts an added model into a free spot', async () => {
    const project = await createProject();
    const added = await controller.addModel(printerId, project.id, 'more.stl', request(2, STL));
    const [a, b] = added.objects;
    expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(26);
  });

  it('does not tell people to upload a sliced file their printer cannot take', async () => {
    member();
    const sliced = writeZip([{ name: 'Metadata/plate_1.gcode', data: 'G1' }]);
    const upload = () => controller.create(printerId, 'part.3mf', request(2, sliced));
    await expect(upload()).rejects.toMatchObject({ code: 'model_sliced' });
    jest.replaceProperty(rig.brand.driver, 'fileExtensions', ['.gcode']);
    await expect(upload()).rejects.toMatchObject({ code: 'model_sliced_unprintable' });
  });

  it('outdates a slice when the printer’s setup changes', async () => {
    const project = await createProject();
    await controller.slice(printerId, project.id, request(2));
    const job = await finish(project.id);
    await rig.slicerProfiles.save(await printer(), { setup: { ...SETUP, plateType: 'High Temp Plate' } });
    await expect(controller.save(printerId, project.id, job.id, request(2))).rejects.toMatchObject({
      code: 'job_outdated',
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
      return controller.slice(printerId, project.id, request(2));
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
  });
});
