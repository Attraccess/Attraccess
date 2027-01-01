import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cpuSeconds } from '../testing/cpu-time.test-utils';
import { parse3mf } from './threemf';
import { readZipEntries, ZipLimitError } from './zip';
import { zipOf, type ZipEntry } from './zip.test-utils';

const MB = 1024 * 1024;
/** Many reads or megabytes: a busy disk takes its time. */
const SLOW_DISK_MS = 120_000;
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'threemf-'));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

const stored = async (entries: ZipEntry[]) => {
  const path = join(folder, 'a.3mf');
  await writeFile(path, zipOf(entries));
  return path;
};
const parse = async (entries: ZipEntry[]) => parse3mf(await stored(entries));
const gcode = (plate: number | string) => ({ name: `Metadata/plate_${plate}.gcode`, data: 'G28' });
const config = (xml: string) => ({ name: 'Metadata/slice_info.config', data: `<config>${xml}</config>` });
const plateXml = (index: number, inner: string) =>
  `<plate><metadata key="index" value="${index}"/>${inner}<object name="a>b"/></plate>`;

describe('a sliced 3MF', () => {
  it('gives the plates with G-code, their filaments and pictures', async () => {
    const info = await parse([
      {
        name: 'Metadata/project_settings.config',
        data: JSON.stringify({
          printer_model: 'Bambu Lab A1 mini',
          nozzle_diameter: ['0.4'],
          curr_bed_type: 'Textured PEI Plate',
        }),
      },
      config(
        plateXml(1, '') +
          plateXml(
            2,
            '<metadata key="prediction" value="3720"/><metadata key="weight" value="12.50"/>' +
              '<filament id="1" tray_info_idx="GFA00" type="PLA" color="#FF0000FF" used_m="4" used_g="10.5"/>\n' +
              '<filament id="3" type="PETG" color="red" used_g="0"/>',
          ),
      ),
      gcode(10),
      gcode(2),
      { name: 'Metadata/plate_2.png', data: 'picture' },
      { name: 'Metadata/plate_1.png', data: 'not sliced' },
    ]);
    expect(info).toEqual({
      printerModel: 'Bambu Lab A1 mini',
      plates: [
        {
          plate: 2,
          grams: 12.5,
          durationSeconds: 3720,
          filaments: [
            { index: 0, type: 'PLA', color: '#FF0000', grams: 10.5 },
            { index: 2, type: 'PETG', color: null, grams: null },
          ],
          nozzle: 0.4,
          plateType: 'Textured PEI Plate',
          preview: Buffer.from('picture'),
        },
        {
          plate: 10,
          grams: null,
          durationSeconds: null,
          filaments: [],
          nozzle: 0.4,
          plateType: 'Textured PEI Plate',
          preview: null,
        },
      ],
    });
  });

  it('has no plates when it was never sliced', async () => {
    await expect(parse([config(plateXml(1, ''))])).resolves.toEqual({ plates: [], printerModel: null });
  });

  it('ignores impossible values', async () => {
    const filaments = ['0', '-3', '1.5', '65', '4294967296', 'x'].map((id) => `<filament id="${id}" used_g="1"/>`);
    const info = await parse([
      config(
        plateXml(1, `<metadata key="weight" value="-5"/><metadata key="prediction" value="0"/>${filaments.join('')}`),
      ),
      { name: 'Metadata/project_settings.config', data: JSON.stringify({ printer_model: 'x'.repeat(5000) }) },
      ...['1', '0', '01', '1000', '99999999999999999999'].map(gcode),
    ]);
    expect(info.plates).toEqual([
      // `id="x"` is no number and counts as the first, as a missing one does.
      expect.objectContaining({ plate: 1, grams: null, durationSeconds: null, filaments: [expect.anything()] }),
    ]);
    expect(info.printerModel).toHaveLength(100);
  });

  it('takes at most 64 plates and 64 filaments', async () => {
    const filaments = Array.from({ length: 5000 }, (_, id) => `<filament id="${id + 1}" used_g="1"/>`).join('');
    const info = await parse([
      config(plateXml(1, filaments)),
      ...Array.from({ length: 200 }, (_, at) => gcode(at + 1)),
    ]);
    expect(info.plates).toHaveLength(64);
    expect(info.plates[0].filaments).toHaveLength(64);
  });

  it.each([
    ['plates that never end', '<plate>'.repeat(500_000)],
    ['filaments that never end', plateXml(1, '<filament id="1" '.repeat(230_000))],
    ['plates full of metadata', plateXml(1, '<metadata key="index" value="1"/>'.repeat(100_000))],
    ['a tag of one megabyte', plateXml(1, `<filament ${' id='.repeat(250_000)}>`)],
  ])('reads %s without delay', async (_name, xml) => {
    const path = await stored([config(xml), gcode(1)]);
    expect(await cpuSeconds(() => parse3mf(path))).toBeLessThan(10);
  });

  it(
    'refuses archives that unpack to more than is allowed, or are none',
    async () => {
      const picture = (plate: number, size: number) => ({
        name: `Metadata/plate_${plate}.png`,
        data: Buffer.alloc(size),
      });
      await expect(parse([gcode(1), picture(1, 5 * MB)])).rejects.toThrow(ZipLimitError);
      await expect(parse(Array.from({ length: 8 }, (_, at) => picture(at + 1, 4 * MB)))).resolves.toBeDefined();
      await expect(parse(Array.from({ length: 9 }, (_, at) => picture(at + 1, 4 * MB)))).rejects.toThrow(ZipLimitError);
      const path = join(folder, 'text.3mf');
      await writeFile(path, 'G28');
      await expect(parse3mf(path)).rejects.toThrow();
    },
    SLOW_DISK_MS,
  );
});

describe('reading a ZIP archive', () => {
  const limits = { maxEntryBytes: 100, maxTotalBytes: 150 };
  const read = async (entries: ZipEntry[]) => readZipEntries(await stored(entries), (name) => name !== 'other', limits);

  it('reads the wanted entries only', async () => {
    const found = await read([
      { name: 'a', data: 'A' },
      { name: 'other', data: Buffer.alloc(1000) },
    ]);
    expect([...found]).toEqual([['a', Buffer.from('A')]]);
  });

  it('limits each entry and all together', async () => {
    const entry = (name: string, size: number) => ({ name, data: Buffer.alloc(size) });
    await expect(read([entry('a', 101)])).rejects.toThrow(ZipLimitError);
    await expect(read([entry('a', 100), entry('b', 51)])).rejects.toThrow(ZipLimitError);
    await expect(read([entry('a', 100), entry('b', 50)])).resolves.toBeDefined();
  });

  it('stops when an entry unpacks to more than it claims', async () => {
    await expect(read([{ name: 'a', data: Buffer.alloc(MB), claimedSize: 10 }])).rejects.toThrow(/too many bytes/);
  });

  it(
    'refuses thousands of entries',
    async () => {
      await expect(read(Array.from({ length: 5001 }, () => ({ name: 'other', data: '' })))).rejects.toThrow(
        ZipLimitError,
      );
    },
    SLOW_DISK_MS,
  );
});
