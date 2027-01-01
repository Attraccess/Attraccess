import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { filamentIdOf, readFilamentIds } from './filament-ids';

describe('the number a printer reports for a filament', () => {
  let profiles: string;
  beforeEach(async () => {
    profiles = await mkdtemp(join(tmpdir(), 'filament-ids-'));
  });
  afterEach(() => rm(profiles, { recursive: true, force: true }));

  const list = async (data: unknown) => {
    await mkdir(join(profiles, 'BBL/filament'), { recursive: true });
    await writeFile(join(profiles, 'BBL/filament/filaments_color_codes.json'), JSON.stringify({ data }));
  };

  it('is that of the list, before what the profile says, and never one of another filament', async () => {
    await list([
      { fila_id: 'GFA01', fila_type: 'PLA Matte' },
      { fila_id: 'GFA05', fila_type: 'PLA Silk' },
      { fila_id: 'nonsense', fila_type: 'PLA Glow' },
    ]);
    const ids = await readFilamentIds(profiles);
    const idOf = (name: string, more: object = {}) => filamentIdOf({ name, ...more }, ids);
    expect(idOf('Bambu PLA Matte @BBL A1M', { setting_id: 'GFSA05_02' })).toBe('GFA01');
    expect(idOf('Generic PETG @BBL A1M', { setting_id: 'GFSG99_07' })).toBe('GFG99');
    expect(idOf('Generic PETG', { filament_id: 'GFG98', setting_id: 'GFSG99' })).toBe('GFG98');
    // The setting id of PLA Silk on a filament that is not it.
    expect(idOf('Generic PLA @BBL A1M', { setting_id: 'GFSA05_02' })).toBeNull();
    expect(idOf('Bambu PLA Glow')).toBeNull();
  });

  it('comes from the profiles alone without the list', async () => {
    const ids = await readFilamentIds(profiles);
    expect(filamentIdOf({ name: 'Bambu PLA Matte', setting_id: 'GFSA01' }, ids)).toBe('GFA01');
  });
});
