import { isOtherModel } from './model-match';
import { safeFileName } from './safe-name';
import { matchMaterials } from '../control/materials';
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

  it('leaves it to the person when in doubt', () => {
    expect(matchMaterials([filament(0, 'PLA', null)], [slot(0, 'PLA', null), slot(1, 'PLA', null)])).toBeNull();
    expect(matchMaterials([filament(0, 'ABS', null)], [slot(0, 'PLA', null)])).toBeNull();
    expect(matchMaterials([filament(0, 'PLA', null)], [slot(0, 'PLA', null, false)])).toBeNull();
    expect(matchMaterials([], [slot(2, 'PLA', null)])).toEqual([2]);
  });
});
