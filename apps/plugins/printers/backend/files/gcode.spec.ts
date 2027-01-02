import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cpuSeconds } from '../testing/cpu-time.test-utils';
import { parseGcodeText, parseThumbnail } from './gcode';
import { readSlicedFile } from './sliced-file';

const plate = (text: string) => parseGcodeText(text).plates[0];
const thumbnail = (size: string, content: string, kind = '') =>
  `; thumbnail${kind} begin ${size} 99\n; ${Buffer.from(content).toString('base64')}\n; thumbnail${kind} end\n`;

describe('the summary of a G-code file', () => {
  it('reads what PrusaSlicer writes, with several filaments', () => {
    const text = [
      '; printer_model = MK4S',
      '; nozzle_diameter = 0.4,0.4',
      // Every printer gets one named by OrcaSlicer; this one has no plates to choose from.
      '; curr_bed_type = Cool Plate',
      '; filament used [g] = 12.5, 3.25',
      '; filament_type = PLA;PETG',
      '; filament_colour = #ff0000;#00FF0080',
      '; estimated printing time (normal mode) = 1d 2h 3m 4s',
    ].join('\r\n');
    expect(parseGcodeText(text)).toEqual({
      printerModel: 'MK4S',
      plates: [
        {
          plate: 1,
          grams: 15.75,
          durationSeconds: 93_784,
          filaments: [
            { index: 0, type: 'PLA', color: '#ff0000', grams: 12.5 },
            { index: 1, type: 'PETG', color: '#00FF00', grams: 3.25 },
          ],
          nozzle: 0.4,
          plateType: null,
          preview: null,
        },
      ],
    });
  });

  it('reads the times of Bambu Studio and Cura', () => {
    expect(plate('; model printing time: 1h 2m; total estimated time: 1h 5m')).toMatchObject({ durationSeconds: 3900 });
    expect(plate('; model printing time: 1h 2m')).toMatchObject({ durationSeconds: 3720 });
    expect(plate(';TIME:123\nG28')).toMatchObject({ durationSeconds: 123, grams: null, filaments: [] });
  });

  it('does not take the next line for the value of an empty setting', () => {
    const info = parseGcodeText('; printer_model =\n; filament_type = PLA\n; filament used [g] =\nG1 X0');
    expect(info).toMatchObject({ printerModel: null, plates: [{ grams: null, filaments: [] }] });
  });

  it.each(['0', '0.00', '-4', '100001', '1e300', 'NaN', 'much'])('does not believe a weight of %s g', (weight) => {
    expect(plate(`; filament used [g] = ${weight}`)).toMatchObject({ grams: null, filaments: [{ grams: null }] });
  });

  it('gives no total when one of the weights is unknown', () => {
    expect(plate('; filament used [g] = 5, -3').grams).toBeNull();
    expect(plate('; filament used [g] = 5, x').grams).toBeNull();
  });

  it('leaves out the filaments of the printer that the print does not use', () => {
    expect(plate('; filament used [g] = 0.00, 5.1\n; filament_type = PLA;PETG')).toMatchObject({
      grams: 5.1,
      filaments: [{ index: 1, type: 'PETG', grams: 5.1 }],
    });
  });

  it('limits names and the number of filaments', () => {
    const info = parseGcodeText(
      `; printer_model = ${'M'.repeat(2000)}\n; filament used [g] = ${Array(500).fill('1').join(',')}`,
    );
    expect(info.printerModel).toHaveLength(100);
    expect(info.plates[0].filaments).toHaveLength(64);
    expect(info.plates[0].grams).toBe(500);
  });

  it('takes the largest preview a browser can show', () => {
    const text =
      thumbnail('16x16', 'small') + thumbnail('400x300', 'large') + thumbnail('900x900', 'qoi', '_QOI') + 'G28\n';
    expect(parseThumbnail(text)?.toString()).toBe('large');
    expect(parseThumbnail(thumbnail('16x16', 'jpeg', '_JPG'))?.toString()).toBe('jpeg');
    expect(parseThumbnail('; thumbnail begin 16x16 9\n; QUJD\n')).toBeNull();
  });

  it.each([
    ['a value with endless spaces', `; printer_model = x${' '.repeat(700_000)}x\n`],
    ['nothing but comments and line breaks', `;${'\n'.repeat(350_000)};${' '.repeat(350_000)}`],
    ['settings with spaces only', '; filament used [g] =     \n'.repeat(27_000)],
    ['previews that never end', '; thumbnail begin 9x9 9\n'.repeat(30_000)],
    ['long numbers', `; estimated printing time (normal mode) = ${'1'.repeat(4000)}\n`.repeat(170)],
  ])('reads %s without delay', async (_name, text) => {
    expect(await cpuSeconds(() => parseGcodeText(text))).toBeLessThan(5);
  });

  it('reads only the ends of a large file, and no line that the gap cuts in two', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'gcode-'));
    try {
      const path = join(folder, 'a.gcode');
      const head = `${'; x\n'.repeat(131_071)}; `;
      // The first half megabyte ends within this number.
      const cut = `${head.slice(0, 512 * 1024 - 23)}\n; filament used [g] = 12.5\n`;
      await writeFile(path, `${cut}${'G1 X0\n'.repeat(100_000)}; printer_model = MK4\n`);
      await expect(readSlicedFile(path, 'a.gcode')).resolves.toMatchObject({
        printerModel: 'MK4',
        plates: [{ grams: null }],
      });
      await writeFile(path, `${cut}${'G1 X0\n'.repeat(1000)}`);
      await expect(readSlicedFile(path, 'a.gcode')).resolves.toMatchObject({ plates: [{ grams: 12.5 }] });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
