import { Readable } from 'node:stream';
import { readdir } from 'node:fs/promises';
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
      await controller.update(printerId, project.id, { choices: { ...choices, advanced } as never }, request(2));
      await expect(controller.slice(printerId, project.id, request(2))).rejects.toMatchObject({
        code: 'invalid_option',
      });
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
