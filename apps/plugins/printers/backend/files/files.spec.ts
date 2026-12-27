import { cpuSeconds } from '../testing/cpu-time.test-utils';
import { isOtherModel } from './model-match';
import { safeFileName } from './safe-name';
import { matchMaterials, suggestedMapping } from '../control/materials';
import type { MaterialSlot } from '../drivers/contract';

describe('file names', () => {
  it.each([
    ['Würfel Größe.gcode', 'Würfel Größe.gcode'],
    ['../../etc/passwd.gcode', 'passwd.gcode'],
    ['C:\\Users\\x\\a:b?.gcode', 'ab.gcode'],
    ['..hidden.GCODE', 'hidden.GCODE'],
    ['a\u0000\n.gcode', 'a.gcode'],
  ])('makes %p safe', (input, expected) => {
    expect(safeFileName(input, ['.gcode.3mf', '.gcode'])).toBe(expected);
  });

  it.each(['.gcode', 'a.exe', '', '../'])('refuses %p', (input) => {
    expect(safeFileName(input, ['.gcode'])).toBeNull();
  });

  it('limits the length in bytes without cutting the ending', () => {
    const name = safeFileName(`${'ü'.repeat(300)}.gcode`, ['.gcode']) as string;
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(180);
    expect(name.endsWith('.gcode')).toBe(true);
  });

  it('never leaves half a character', () => {
    // Byte lengths around the limit, so that it falls into the middle of an emoji.
    for (const start of ['', 'a', 'ab', 'abc']) {
      const name = safeFileName(`${start}${'🖨'.repeat(100)}.gcode`, ['.gcode']) as string;
      expect(Buffer.from(name).toString()).toBe(name);
      expect(Buffer.byteLength(name)).toBeGreaterThan(170);
    }
    expect(safeFileName('a\ud83d b\udda8.gcode', ['.gcode'])).toBe('a b.gcode');
    expect(safeFileName('\ud83d.gcode', ['.gcode'])).toBeNull();
  });
});

describe('printer models', () => {
  it.each([
    ['Bambu Lab A1 mini', 'A1 mini', false],
    ['Bambu Lab A1 mini', 'A1', true],
    ['MK4', 'Original Prusa MK4', false],
    ['MK3', 'MK3S', true],
    [null, 'MK3S', false],
  ])('%p on %p', (file, printer, other) => {
    expect(isOtherModel(file, printer)).toBe(other);
  });
});

describe('material matching', () => {
  const slot = (index: number, type: string, color: string | null, loaded = true): MaterialSlot => ({
    slot: index,
    name: `S${index}`,
    type,
    color,
    loaded,
  });
  const filament = (index: number, type: string | null, color: string | null) => ({ index, type, color, grams: 1 });

  it('picks the only slot of the type, or the one of a like colour', () => {
    expect(matchMaterials([filament(0, 'PLA', null)], [slot(0, 'PETG', null), slot(1, 'PLA', null)])).toEqual([1]);
    expect(
      matchMaterials([filament(1, 'PLA', '#ff0000')], [slot(0, 'PLA', '#000000'), slot(3, 'PLA', '#f80808')]),
    ).toEqual([-1, 3]);
  });

  it('keeps the slots of a slice only while they hold what it was sliced for', () => {
    const sliced = [filament(0, 'PLA', '#ff0000'), filament(1, 'PLA', '#00ff00')];
    const red = slot(0, 'PLA', '#ff0000');
    const green = slot(1, 'PLA', '#00ff00');
    expect(suggestedMapping([0, 1], sliced, [red, green])).toEqual([0, 1]);
    // Swapped trays: the slice follows the colours.
    expect(suggestedMapping([0, 1], sliced, [slot(0, 'PLA', '#00ff00'), slot(1, 'PLA', '#ff0000')])).toEqual([1, 0]);
    // Another material where the slice expects PLA.
    expect(suggestedMapping([0, 1], sliced, [slot(0, 'ABS', '#ff0000'), green])).toBeNull();
    expect(suggestedMapping([0], [sliced[0]], [slot(0, null as never, null), green])).toEqual([0]);
  });

  it('leaves it to the person when in doubt', () => {
    expect(matchMaterials([filament(0, 'PLA', null)], [slot(0, 'PLA', null), slot(1, 'PLA', null)])).toBeNull();
    expect(matchMaterials([filament(0, 'ABS', null)], [slot(0, 'PLA', null)])).toBeNull();
    expect(matchMaterials([filament(0, 'PLA', null)], [slot(0, 'PLA', null, false)])).toBeNull();
    expect(matchMaterials([], [slot(2, 'PLA', null)])).toEqual([2]);
  });

  it('refuses to put two colours of the file on one spool', () => {
    const file = [filament(0, 'PLA', '#ff0000'), filament(1, 'PLA', '#00ff00')];
    expect(matchMaterials(file, [slot(0, 'PLA', null)])).toBeNull();
    expect(matchMaterials([file[0], { ...file[0], index: 1 }], [slot(0, 'PLA', null)])).toEqual([0, 0]);
  });

  it.each([-1, 64, 1.5, 4_294_967_296, Number.NaN, '0', null, undefined])(
    'matches nothing for a stored filament at position %p',
    (index) => {
      expect(matchMaterials([filament(index as number, 'PLA', null)], [slot(0, 'PLA', null)])).toBeNull();
    },
  );

  it('does not compare thousands of filaments with each other', async () => {
    const many = Array.from({ length: 50_000 }, (_, index) => filament(index % 64, 'PLA', '#ff0000'));
    const work = () => expect(matchMaterials(many, [slot(0, 'PLA', null)])).toBeNull();
    expect(await cpuSeconds(work)).toBeLessThan(2);
  });
});
