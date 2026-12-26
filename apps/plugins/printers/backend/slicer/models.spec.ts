import { writeZip } from '@attraccess/slicer-contract';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  axisRotation,
  boundsOf,
  freeSpots,
  placesOnBed,
  layFlatRotation,
  placedPositions,
  towerPosition,
  arrangeOnBed,
} from '../../shared/slicer/geometry';
import { autoSlot, slotPicker } from '../../shared/slicer/colors';
import { shownDefaults, singleMaterial } from '../../shared/slicer/materials';
import { readZipEntries } from '../files/zip';
import { decodePaint, encodePaint, mapStates } from './mesh/paint';
import { deserializeMesh, serializeMesh } from './mesh/mesh';
import { parseModel } from './mesh/parse';
import { tags } from './mesh/xml';
import { writePlate } from './plate-3mf';
import { materialProfileOf } from './profiles.service';
import { warningTexts } from './warnings';
import { DEFAULT_CHOICES, type Placement } from '../../shared/slicer/types';

const LIMITS = { maxTriangles: 1000, maxUnpackedBytes: 1024 * 1024 };
const PLACE: Placement = { x: 100, y: 90, rotation: [0, 0, 0, 1], scale: [1, 1, 1] };

/** Four corners of a tetrahedron, 10 mm. */
const CORNERS = [
  [0, 0, 0],
  [10, 0, 0],
  [0, 10, 0],
  [0, 0, 10],
];
const FACES = [
  [0, 2, 1],
  [0, 1, 3],
  [0, 3, 2],
  [1, 2, 3],
];

const mesh3mf = (paint: (string | null)[]) =>
  `<object id="1"><mesh><vertices>${CORNERS.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices><triangles>${FACES.map(
    ([a, b, c], i) => `<triangle v1="${a}" v2="${b}" v3="${c}"${paint[i] ? ` paint_color="${paint[i]}"` : ''}/>`,
  ).join('')}</triangles></mesh></object>`;

describe('uploaded models', () => {
  it('reads no tag out of a comment', () => {
    const xml = '<a><!-- <b/> --><!-<!---->-<c x="1 &amp; 2"/></a>';
    expect([...tags(xml)].map((tag) => tag.name)).toEqual(['a', 'c', 'a']);
  });

  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'slicer-models-'));
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  const file = async (name: string, data: string | Buffer) => {
    await writeFile(join(folder, name), data);
    return parseModel(join(folder, name), name, LIMITS);
  };

  it('reads OBJ and binary STL, centred on the plate', async () => {
    const obj = `${CORNERS.map((corner) => `v ${corner.join(' ')}`).join('\n')}\n${FACES.map(
      (face) => `f ${face.map((index) => index + 1).join(' ')}`,
    ).join('\n')}`;
    const [fromObj] = await file('t.obj', obj);
    expect(boundsOf(fromObj.positions)).toEqual({ min: [-5, -5, 0], max: [5, 5, 10] });

    const stl = Buffer.alloc(84 + 50 * FACES.length);
    stl.writeUInt32LE(FACES.length, 80);
    FACES.forEach((face, f) =>
      face.forEach((corner, v) =>
        CORNERS[corner].forEach((value, axis) => stl.writeFloatLE(value, 84 + f * 50 + 12 + v * 12 + axis * 4)),
      ),
    );
    const [fromStl] = await file('t.stl', stl);
    expect(fromStl.indices).toHaveLength(12);
    expect(deserializeMesh(serializeMesh(fromStl))).toEqual(fromStl);
  });

  it('refuses what is damaged, empty, too big or sliced already', async () => {
    await expect(file('t.stl', 'nonsense')).rejects.toBeDefined();
    await expect(file('e.stl', '')).rejects.toMatchObject({ code: 'model_empty' });
    await expect(file('b.3mf', 'not a zip')).rejects.toMatchObject({ code: 'model_unreadable' });
    const sliced = writeZip([{ name: 'Metadata/plate_1.gcode', data: 'G1' }]);
    await expect(file('s.3mf', sliced)).rejects.toMatchObject({ code: 'model_sliced' });
    const bomb = writeZip([{ name: '3D/3dmodel.model', data: ' '.repeat(2 * 1024 * 1024) }]);
    await expect(file('z.3mf', bomb)).rejects.toMatchObject({ code: 'model_too_large' });
    await writeFile(join(folder, 'm.obj'), `v 0 0 0\nv 1 0 0\nv 0 1 0\n${'f 1 2 3\n'.repeat(5)}`);
    await expect(parseModel(join(folder, 'm.obj'), 'm.obj', { ...LIMITS, maxTriangles: 2 })).rejects.toMatchObject({
      code: 'model_too_complex',
    });
  });

  it('gives objects of different extruders a colour each, also when the file names no colours', async () => {
    const model = `<?xml version="1.0"?><model unit="millimeter"><resources>${mesh3mf([])}${mesh3mf([]).replace('id="1"', 'id="2"')}</resources><build><item objectid="1"/><item objectid="2"/></build></model>`;
    const archive = writeZip([
      { name: '3D/3dmodel.model', data: model },
      {
        name: 'Metadata/model_settings.config',
        data: '<config><object id="2"><metadata key="extruder" value="3"/></object></config>',
      },
    ]);
    const colors = (await file('two.3mf', archive)).map((mesh) => mesh.color);
    expect(new Set(colors).size).toBe(2);
    expect(colors).not.toContain(null);
  });

  it('takes the external spool only when there is no changer slot', () => {
    const spool = { slot: 254, name: 'External spool', type: 'PLA', color: '#ffffff' };
    const red = { slot: 0, name: 'Slot 1', type: 'PLA', color: '#ff0000' };
    expect(autoSlot('#fefefe', [red, spool])).toBe(0);
    expect(autoSlot(null, [spool, red])).toBe(0);
    expect(autoSlot('#ffffff', [spool])).toBe(254);
  });

  it('keeps painted colours and extruders, and writes them into the plate', async () => {
    const model = `<?xml version="1.0"?><model unit="millimeter"><resources>${mesh3mf(['4', null, '8', null])}</resources><build><item objectid="1"/></build></model>`;
    const archive = writeZip([
      { name: '3D/3dmodel.model', data: model },
      {
        name: 'Metadata/model_settings.config',
        data: '<config><object id="1"><metadata key="extruder" value="3"/></object></config>',
      },
      {
        name: 'Metadata/project_settings.config',
        data: JSON.stringify({ filament_colour: ['#FF0000', '#00FF00', '#0000FF'] }),
      },
    ]);
    const [mesh] = await file('c.3mf', archive);
    expect(mesh.color).toBe('#0000FF');
    expect(mesh.paintColors).toEqual(['#FF0000', '#00FF00']);

    const plate = writePlate([{ mesh, placement: PLACE, name: 'c', extruder: 2, paintExtruders: [1, 3] }]);
    const [again] = await file('p.3mf', plate);
    expect(again.paint?.filter(Boolean)).toHaveLength(2);
    // Positions survive the plate.
    expect(boundsOf(again.positions)).toEqual({ min: [-5, -5, 0], max: [5, 5, 10] });
  });

  it('reads and writes the trees of split triangles', () => {
    for (const text of ['4', '8', '0C', '8841', '44043']) {
      const tree = decodePaint(text);
      if (tree) expect(encodePaint(tree)).toBe(text);
    }
    expect(decodePaint('F')).toBeNull();
    const split = { sides: 1, special: 0, children: [{ state: 1 }, { state: 2 }] };
    expect(decodePaint(encodePaint(split))).toEqual(split);
    expect(mapStates(split, () => 5)).toEqual({ state: 5 });
  });

  it('turns, flips and places objects the way the editor shows them', () => {
    const positions = CORNERS.flat();
    const placed = boundsOf(placedPositions(positions, { ...PLACE, rotation: axisRotation(2, 90), scale: [2, 1, 1] }));
    expect(placed.min.map(Math.round)).toEqual([95, 80, 0]);
    expect(placed.max.map(Math.round)).toEqual([105, 100, 10]);
    for (const normal of [
      [1, 0, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0.6, 0, 0.8],
    ] as const) {
      const [x, y, z] = [...placedPositions([0, 0, 0, ...normal], { ...PLACE, rotation: layFlatRotation([...normal]) })]
        .slice(3)
        .map(
          (value, axis) =>
            value -
            [...placedPositions([0, 0, 0, ...normal], { ...PLACE, rotation: layFlatRotation([...normal]) })][axis],
        );
      expect([x, y, z].map((value) => Math.round(value * 1000) / 1000 + 0)).toEqual([0, 0, -1]);
    }
    const volume = {
      bed: [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ] as [number, number][],
      excluded: [],
      height: 100,
    };
    const object = { minX: 30, minY: 30, maxX: 70, maxY: 70 };
    const at = towerPosition([object], volume, [20, 20]) as [number, number];
    expect(at[0] + 20 <= 25 || at[0] >= 75 || at[1] + 20 <= 25 || at[1] >= 75).toBe(true);
    expect(towerPosition([{ minX: 0, minY: 0, maxX: 100, maxY: 100 }], volume, [20, 20])).toBeNull();
  });
});

it('writes objects into the plate where they stand, turned and scaled', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'slicer-plate-'));
  try {
    const obj = `${CORNERS.map((corner) => `v ${corner.join(' ')}`).join('\n')}\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4`;
    await writeFile(join(folder, 'a.obj'), obj);
    const [mesh] = await parseModel(join(folder, 'a.obj'), 'a.obj', LIMITS);
    const placement: Placement = { x: 40, y: 60, rotation: axisRotation(0, 90), scale: [2, 1, 3] };
    const entry = { mesh, name: 'a & <b>', extruder: 1, paintExtruders: [] };
    const plate = writePlate([
      { ...entry, placement },
      { ...entry, placement: PLACE },
    ]);
    await writeFile(join(folder, 'plate.3mf'), plate);
    const xml = (
      await readZipEntries(join(folder, 'plate.3mf'), (name) => name.endsWith('.model'), {
        maxEntryBytes: 1e6,
        maxTotalBytes: 1e6,
      })
    ).get('3D/3dmodel.model') as Buffer;
    const written = [...tags(xml.toString())]
      .filter(({ name }) => name === 'vertex')
      .flatMap(({ attributes: { x, y, z } }) => [Number(x), Number(y), Number(z)]);
    const expected = [placement, PLACE].flatMap((place) => [...placedPositions(mesh.positions, place)]);
    expect(written).toHaveLength(expected.length);
    written.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 3));
    expect(boundsOf(written.slice(0, written.length / 2)).min[2]).toBe(0);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

describe('new objects on the plate', () => {
  const volume = {
    bed: [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ] as [number, number][],
    excluded: [],
    height: 100,
  };

  it('stand beside those there, and off the plate when there is no room', () => {
    const [place] = freeSpots([[20, 20]], volume, [{ minX: 30, minY: 30, maxX: 70, maxY: 70 }]);
    expect(Math.max(Math.abs(place[0] - 50), Math.abs(place[1] - 50))).toBeGreaterThanOrEqual(36);
    const [outside] = freeSpots([[60, 60]], volume, [{ minX: 20, minY: 20, maxX: 80, maxY: 80 }]);
    expect(outside[0]).toBeGreaterThan(100);
    expect(freeSpots([[200, 20]], volume, [])).toEqual([[50, 50]]);
  });

  it('are placed quickly on a round bed that is too small for all of them', () => {
    const bed = Array.from({ length: 100 }, (_, i): [number, number] => {
      const angle = (i / 100) * 2 * Math.PI;
      return [250 + 250 * Math.cos(angle), 250 + 250 * Math.sin(angle)];
    });
    const sizes = Array.from({ length: 64 }, (_, i): [number, number] => [80 + (i % 7) / 10, 80]);
    const start = performance.now();
    const places = placesOnBed(sizes, { ...volume, bed });
    // The search took half a minute before it stopped at sizes that found no room, and the server waits for it.
    expect(performance.now() - start).toBeLessThan(3000);
    expect(places.filter(([x]) => x < 500).length).toBeGreaterThan(12);
    expect(arrangeOnBed(sizes, { ...volume, bed })).toBeNull();
  });
});

describe('the slot of each colour', () => {
  const slots = ['#ff0000', '#00ff00', '#0000ff'].map((color, slot) => ({
    slot,
    name: `S${slot}`,
    type: 'PLA',
    color,
  }));
  const plate = (colors: string[], chosen: (number | null)[] = []) => {
    const objects = colors.map((_, index) => ({ meshId: String(index), slot: chosen[index] ?? null, paintSlots: [] }));
    const pick = slotPicker(objects, (id) => ({ color: colors[Number(id)], paintColors: [] }), slots);
    return objects.map((object, index) => pick(object.slot, colors[index]));
  };

  it('keeps different colours apart while there are spools for them', () => {
    // Yellow and purple are both closest to red.
    expect(new Set(plate(['#ffd000', '#c000a0'])).size).toBe(2);
    expect(plate(['#ee1111', '#ee1111'])).toEqual([0, 0]);
    expect(new Set(plate(['#110000', '#220000', '#330000', '#440000'])).size).toBe(3);
  });

  it('keeps the choice of the person and leaves that spool to it', () => {
    const [automatic, chosen] = plate(['#0000ff', '#1111ee'], [null, 2]);
    expect(chosen).toBe(2);
    expect(automatic).not.toBe(2);
  });
});

it('says in words what hangs in the air, and shows what it does not know as the slicer says it', () => {
  const [hangs, thin] = warningTexts([
    'It seems object Vase 2.0 has floating regions. Please re-orient the object or enable support generation.',
    'Something new',
  ]);
  expect(hangs).toEqual({
    en: 'Parts of "Vase 2.0" hang in the air. Turn it or switch on supports.',
    de: 'Teile von „Vase 2.0“ hängen in der Luft. Drehen Sie es oder schalten Sie Stützen ein.',
  });
  expect(thin.en).toBe('The slicer warns: Something new');
});

it('does not warn about the warm plate every PLA slice has', () => {
  expect(warningTexts(['bed_temperature_too_high_than_filament'])).toEqual([]);
});

it('shows the values a slice really gets: of the strength, the supports and the material on its plate', () => {
  const material = materialProfileOf({
    nozzle_temperature: ['220'],
    hot_plate_temp: ['60'],
    textured_plate_temp: ['65'],
    textured_plate_temp_initial_layer: ['65'],
  });
  const process = { wall_loops: '3', sparse_infill_density: '40', curr_bed_type: 'Textured PEI Plate' };
  expect(shownDefaults(process, DEFAULT_CHOICES, material)).toMatchObject({
    wall_loops: '2',
    sparse_infill_density: '15',
    support_type: 'tree(auto)',
    nozzle_temperature: '220',
    bed_temperature: '65',
  });
});

it('prints in the chosen material while it is offered, else in that of the spool', () => {
  const offered = ['PLA', 'PETG'].map((name) => ({ name, type: name }));
  const spool = { type: 'PETG' };
  expect(singleMaterial(spool, 'PLA', offered)).toBe('PLA');
  expect(singleMaterial(spool, null, offered)).toBe('PETG');
  // Renamed or removed by a manager since it was chosen.
  expect(singleMaterial(spool, 'PETG old', offered)).toBe('PETG');
  expect(singleMaterial(null, 'PETG old', offered)).toBe('PLA');
});
