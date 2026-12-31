// A printer with a material changer: which colour prints from which slot, up to the start of the print.
import { writeZip } from '@attraccess/slicer-contract';
import type { MaterialSlot } from '../drivers/contract';
import { actor } from '../testing/rig.test-utils';
import { builtin, request, SETUP, SlicingRig } from '../testing/slicing-rig.test-utils';
import type { FakePrinterDevice } from '../testing/fake-brand.test-utils';
import { slotsOf, type JobResult } from './slice.service';

const slot = (number: number, color: string, type = 'PLA', loaded = true): MaterialSlot => ({
  slot: number,
  name: `Slot ${number + 1}`,
  type: loaded ? type : null,
  color: loaded ? color : null,
  loaded,
});

/** A block whose faces are painted blue and red on white. */
const PAINTED = (() => {
  const corners = [
    [0, 0, 0],
    [20, 0, 0],
    [0, 20, 0],
    [0, 0, 20],
  ];
  const faces = [
    [0, 2, 1, '8'],
    [0, 1, 3, '0C'],
    [0, 3, 2, ''],
    [1, 2, 3, ''],
  ];
  const model = `<model unit="millimeter"><resources><object id="1"><mesh><vertices>${corners
    .map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`)
    .join('')}</vertices><triangles>${faces
    .map(([a, b, c, paint]) => `<triangle v1="${a}" v2="${b}" v3="${c}"${paint ? ` paint_color="${paint}"` : ''}/>`)
    .join('')}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
  return writeZip([
    { name: '3D/3dmodel.model', data: model },
    {
      name: 'Metadata/project_settings.config',
      data: JSON.stringify({ filament_colour: ['#FFFFFF', '#0000FF', '#FF0000'] }),
    },
  ]);
})();

/** What OrcaSlicer returns for a Bambu Lab printer; the prime tower stands at `tower`. */
const sliced = (tower: [number, number]) =>
  writeZip([
    {
      name: 'Metadata/plate_1.gcode',
      data: [
        'M83',
        '; CHANGE_LAYER',
        '; Z_HEIGHT: 0.2',
        '; FEATURE: Outer wall',
        'G1 X90 Y90',
        'G1 X110 Y90 E6',
        '; FEATURE: Prime tower',
        `G1 X${tower[0]} Y${tower[1]}`,
        `G1 X${tower[0] + 30} Y${tower[1] + 30} E2`,
      ].join('\n'),
    },
    {
      name: 'Metadata/slice_info.config',
      data: `<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="600"/><metadata key="weight" value="8.00"/>${[
        [1, 5, '#FFFFFF'],
        [2, 2, '#0000FF'],
        [3, 1, '#FF0000'],
      ]
        .map(([id, grams, color]) => `<filament id="${id}" type="PLA" color="${color}" used_m="1" used_g="${grams}"/>`)
        .join('')}</plate></config>`,
    },
  ]);

describe('slicing for a printer with a material changer', () => {
  let slicing: SlicingRig;
  let device: FakePrinterDevice;
  let printerId: number;
  beforeEach(async () => {
    slicing = await new SlicingRig({ driver: 'bambu' }).start();
    printerId = slicing.printerId;
    device = slicing.rig.brand.device('printer.local');
    slicing.slicer.gcode = sliced([5, 5]);
  });
  afterEach(() => slicing.stop());

  const load = (...materials: MaterialSlot[]) => device.report({ materials });
  const painted = () => slicing.createProject(2, 'painted.3mf', PAINTED);
  const context = async () => {
    let body: unknown;
    await slicing.controller.context(printerId, request(2), { json: (value) => (body = value) });
    return body as { noMaterials: boolean; slots: unknown[] };
  };

  it('prints each colour from the slot that holds it, and starts with those slots', async () => {
    load(slot(0, '#ff0000'), slot(1, '#00ff00'), slot(2, '#ffffff'), slot(5, '#0000ff'));
    const project = await painted();
    expect(project.meshes[0]).toMatchObject({ color: '#FFFFFF', paintColors: ['#0000FF', '#FF0000'] });
    const job = await slicing.slice(project.id);
    const { header } = slicing.slicer.slices[0];
    expect(header.output).toBe('3mf');
    expect(header.filaments.map((filament) => filament.overrides?.['filament_colour'])).toEqual([
      ['#ffffff'],
      ['#0000ff'],
      ['#ff0000'],
    ]);
    expect(header.process.overrides).toMatchObject({ enable_prime_tower: '1' });
    expect(header.process.overrides?.['wipe_tower_x']).toHaveLength(1);
    expect(job.result).toMatchObject({
      extension: '.gcode.3mf',
      slotMapping: [2, 5, 0],
      stats: {
        grams: 8,
        // A quarter of the filament went into the tower.
        wasteGrams: 2,
        filaments: [
          { slot: 2, color: '#ffffff', grams: 5, material: 'PLA' },
          { slot: 5, color: '#0000ff', grams: 2 },
          { slot: 0, color: '#ff0000', grams: 1 },
        ],
      },
    });

    const fileId = job.fileId;
    slicing.rig.startSession(2);
    await slicing.rig.control.start(actor(2), await slicing.printer(), {
      fileId,
      plate: 1,
      bedConfirmed: true,
    } as never);
    expect(device.commands).toContainEqual(expect.objectContaining({ materialMapping: [2, 5, 0] }));
  });

  it('takes the slots a person chose', async () => {
    load(slot(0, '#ff0000'), slot(1, '#00ff00'), slot(2, '#ffffff'));
    const project = await painted();
    const objects = [{ ...project.objects[0], slot: 1, paintSlots: [2, 0] }];
    await slicing.controller.update(printerId, project.id, { objects }, request(2));
    await expect(slicing.slice(project.id)).resolves.toMatchObject({ result: { slotMapping: [1, 2, 0] } });
  });

  it('refuses a result whose prime tower stands on an object or off the plate', async () => {
    load(slot(0, '#ff0000'), slot(1, '#0000ff'), slot(2, '#ffffff'));
    const project = await painted();
    for (const tower of [
      [95, 95],
      [190, 5],
    ] as [number, number][]) {
      slicing.slicer.gcode = sliced(tower);
      const job = await slicing.slice(project.id);
      expect(job).toMatchObject({ state: 'failed', error: { en: expect.stringContaining('prime tower') } });
    }
  });

  it('never slices a spool as another material', async () => {
    load(slot(0, '#0000ff', 'PETG'), slot(1, '#fefefe'));
    const project = await painted();
    // The colours go to the materials that are set up, however alike the others look.
    await expect(slicing.slice(project.id)).resolves.toMatchObject({ result: { slotMapping: [1] } });
    const objects = [{ ...project.objects[0], paintSlots: [0, null] }];
    await slicing.controller.update(printerId, project.id, { objects }, request(2));
    const slice = () => slicing.controller.slice(printerId, project.id, {}, request(2));
    await expect(slice()).rejects.toMatchObject({ code: 'material_not_offered', values: { material: 'PETG' } });

    slicing.slicer.named['petg'] = { filament_type: ['PETG'] };
    await slicing.setUp({ ...SETUP, materials: [...SETUP.materials, { name: 'PETG', profile: builtin('petg') }] });
    await expect(slice()).resolves.toBeDefined();
  });

  it('says that the printer names no materials instead of that it prints only one', async () => {
    const project = await painted();
    const notice = async () => ((await slicing.slice(project.id)).result as JobResult).notices[0].en;
    // Not heard since the server started.
    await expect(context()).resolves.toMatchObject({ noMaterials: true });
    await expect(notice()).resolves.toContain('names no loaded materials');
    load(slot(0, '', 'PLA', false), slot(254, '', 'PLA', false));
    await expect(context()).resolves.toMatchObject({ noMaterials: true });
    // Without a changer it does print one at a time.
    load(slot(254, '', 'PLA', false));
    await expect(context()).resolves.toMatchObject({ noMaterials: false });
    await expect(notice()).resolves.toContain('one material at a time');
    load(slot(0, '#ffffff'));
    await expect(context()).resolves.toMatchObject({ noMaterials: false, slots: [{ slot: 0 }] });
  });

  it('slices for another brand as before, whatever its changer holds', () => {
    const materials = [slot(0, '#ffffff'), slot(1, '#ff0000')];
    expect(slotsOf({ driver: 'moonraker' }, materials)).toEqual({ slots: [], spool: null });
    expect(slotsOf({ driver: 'bambu' }, materials).slots).toHaveLength(2);
  });
});
