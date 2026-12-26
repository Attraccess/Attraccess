// Small files that would keep the server busy or fill its memory.
import { writeZip } from '@attraccess/slicer-contract';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cpuSeconds } from '../testing/cpu-time.test-utils';
import { encodePaint, MAX_PAINT_STATE, type PaintNode } from './mesh/paint';
import { parseModel } from './mesh/parse';

const LIMITS = { maxTriangles: 10_000, maxUnpackedBytes: 64 * 1024 * 1024 };
const MESH =
  '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="9" y="0" z="0"/><vertex x="0" y="9" z="0"/><vertex x="0" y="0" z="9"/></vertices><triangles>FACES</triangles></mesh>';
const FACE = '<triangle v1="0" v2="1" v3="2"/>';
const object = (id: number, content: string) => `<object id="${id}">${content}</object>`;
const mesh = (id: number, faces = FACE) => object(id, MESH.replace('FACES', faces));

describe('models made to do harm', () => {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'hostile-models-'));
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  const read = async (name: string, data: string | Buffer) => {
    await writeFile(join(folder, name), data);
    return parseModel(join(folder, name), name, LIMITS);
  };
  const archive = (resources: string, items = '<item objectid="1"/>', more: { name: string; data: string }[] = []) =>
    writeZip([
      {
        name: '3D/3dmodel.model',
        data: `<model unit="millimeter"><resources>${resources}</resources><build>${items}</build></model>`,
      },
      ...more,
    ]);

  it('reads megabytes of blank lines and of comments that never end in no time', async () => {
    const blank = `solid t\n${'\n'.repeat(4_000_000)}vertex 0 0 0\n`;
    const comments = archive(`${mesh(1)}${'<!-- '.repeat(400_000)}`);
    const spent = await cpuSeconds(async () => {
      await expect(read('blank.stl', blank)).rejects.toMatchObject({ code: 'model_empty' });
      await expect(read('comments.3mf', comments)).rejects.toMatchObject({ code: 'model_empty' });
    });
    expect(spent).toBeLessThan(10);
  });

  it('refuses more triangles than a plate may have before it reads them all', async () => {
    const stl = Buffer.alloc(84 + 50 * (LIMITS.maxTriangles + 1));
    stl.writeUInt32LE(LIMITS.maxTriangles + 1, 80);
    await expect(read('many.stl', stl)).rejects.toMatchObject({ code: 'model_too_complex' });
    // Also in an object that nothing uses.
    const unused = archive(mesh(1) + mesh(2, FACE.repeat(LIMITS.maxTriangles)));
    await expect(read('unused.3mf', unused)).rejects.toMatchObject({ code: 'model_too_complex' });
    const vertices = 'v 0 0 0\n'.repeat(LIMITS.maxTriangles * 3 + 1);
    await expect(read('vertices.obj', vertices)).rejects.toMatchObject({ code: 'model_too_complex' });
  });

  it('refuses objects that name each other over and over', async () => {
    const names = (id: number) => `<components>${`<component objectid="${id}"/>`.repeat(30)}</components>`;
    const nested = archive(mesh(9) + [1, 2, 3, 4, 5].map((id) => object(id, names(id === 5 ? 9 : id + 1))).join(''));
    const spent = await cpuSeconds(() =>
      expect(read('nested.3mf', nested)).rejects.toMatchObject({ code: 'model_too_complex' }),
    );
    expect(spent).toBeLessThan(5);
  });

  it('refuses paint that splits triangles into more parts than can be drawn', async () => {
    const split = (depth: number): PaintNode =>
      depth === 0
        ? { state: 1 + (depth % 2) }
        : { sides: 3, special: 0, children: [{ state: 2 }, split(depth - 1), split(depth - 1), split(depth - 1)] };
    const face = FACE.replace('/>', ` paint_color="${encodePaint(split(7))}"/>`);
    await expect(read('one.3mf', archive(mesh(1, face)))).resolves.toHaveLength(1);
    await expect(read('paint.3mf', archive(mesh(1, face.repeat(20))))).rejects.toMatchObject({
      code: 'model_too_complex',
    });
  });

  it('keeps the most used of more colours than paint can name, and says so', async () => {
    const colours = Array.from({ length: 60 }, (_, index) => `#${(index * 4).toString(16).padStart(2, '0')}0000`);
    const group = `<colorgroup id="7">${colours.map((color) => `<color color="${color}"/>`).join('')}</colorgroup>`;
    const faces = colours.map((_, index) => FACE.replace('/>', ` pid="7" p1="${index}"/>`).repeat(index < 5 ? 1 : 2));
    const [model] = await read('colours.3mf', archive(group + mesh(1, faces.join(''))));
    expect(model.paintColors).toHaveLength(MAX_PAINT_STATE);
    expect(model.colorsDropped).toBe(true);
    expect(model.paintColors).not.toContain('#040000');
  });
});

describe('colours a file has and a slice cannot keep', () => {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'lost-colours-'));
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  const settings = (part: string) =>
    `<config><object id="1"><metadata key="extruder" value="1"/>${part}</object></config>`;
  const layers = (type: number) =>
    `<custom_gcodes_per_layer><plate><layer top_z="2" type="${type}" extruder="2" color="#FF0000"/></plate></custom_gcodes_per_layer>`;
  const part = (subtype: string, extruder: number) =>
    settings(`<part id="2" subtype="${subtype}"><metadata key="extruder" value="${extruder}"/></part>`);
  const volume = '<volume firstid="5" lastid="6"><metadata type="volume" key="volume_type" value="ParameterModifier"/>';

  it.each([
    ['nothing of the kind', '', [], false],
    ['mixed properties', '<multiproperties id="5"/>', [], true],
    ['a texture', '<texture2d id="5"/>', [], true],
    ['a colour change at a height', '', [['custom_gcode_per_layer.xml', layers(0)]], true],
    ['a tool change at a height', '', [['custom_gcode_per_layer.xml', layers(2)]], true],
    ['only a pause at a height', '', [['custom_gcode_per_layer.xml', layers(1)]], false],
    ['a modifier in another colour', '', [['model_settings.config', part('modifier_part', 2)]], true],
    ['a modifier in the same colour', '', [['model_settings.config', part('modifier_part', 1)]], false],
    ['a hole that names a colour', '', [['model_settings.config', part('negative_part', 2)]], false],
    [
      'a modifier of PrusaSlicer',
      '',
      [['Slic3r_PE_model.config', settings(`${volume}<metadata type="volume" key="extruder" value="3"/></volume>`)]],
      true,
    ],
  ])('tells of %s: %#', async (name, resources, files, dropped) => {
    const path = join(folder, `${name}.3mf`);
    const model = `<model><resources>${resources}${mesh(1)}</resources><build><item objectid="1"/></build></model>`;
    const more = files.map(([file, data]) => ({ name: `Metadata/${file}`, data }));
    await writeFile(path, writeZip([{ name: '3D/3dmodel.model', data: model }, ...more]));
    const [parsed] = await parseModel(path, 'a.3mf', LIMITS);
    expect(parsed.colorsDropped).toBe(dropped);
  });
});
