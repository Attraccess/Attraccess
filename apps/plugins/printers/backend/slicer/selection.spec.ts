// Which filament stands in a slot before anybody chooses, and what a change of the nozzle leaves of the choices.
import { NOTHING_DROPPED, pinned, withNozzle, withProcess } from '../../shared/slicer/choices';
import { filamentOf, shownDefaults, singleFilament } from '../../shared/slicer/materials';
import { DEFAULT_CHOICES, type FilamentSlot } from '../../shared/slicer/types';

const filament = (name: string, type: string, filamentId: string | null = null) => ({
  key: name,
  name,
  type,
  filamentId,
});
const FILAMENTS = [
  filament('Bambu PLA Basic', 'PLA', 'GFA00'),
  filament('Bambu PLA Matte', 'PLA', 'GFA01'),
  filament('Bambu PLA Matte Special', 'PLA', 'GFA01'),
  filament('Fiberon PETG-ESD', 'PETG', 'GFB99'),
  filament('Generic PETG', 'PETG', 'GFG99'),
  filament('Generic PLA', 'PLA', 'GFL99'),
  filament('Polymaker ABS', 'ABS'),
];
const slot = (type: string | null, filamentId: string | null = null): FilamentSlot => ({
  slot: 3,
  name: 'AMS 4',
  type,
  color: '#ffffff',
  filamentId,
});

describe('the filament of a slot', () => {
  const offer = { filaments: FILAMENTS, usualFilaments: ['Bambu PLA Basic'] };
  const of = (loaded: FilamentSlot, filaments: Record<string, string> = {}, from = offer) =>
    filamentOf(loaded, { filaments }, from)?.name ?? null;

  it.each([
    ['what was chosen before', slot('PLA', 'GFA01'), { '3': 'Generic PLA' }, 'Generic PLA'],
    ['exactly the spool the printer reads', slot('PLA', 'GFA01'), {}, 'Bambu PLA Matte'],
    ['the printer’s usual one of the type', slot('PLA', 'P1234567'), {}, 'Bambu PLA Basic'],
    ['a generic one of the type', slot('PETG', 'P1234567'), {}, 'Generic PETG'],
    ['any of the type', slot('ABS'), {}, 'Polymaker ABS'],
    ['the usual one where nothing is known', slot(null), {}, 'Bambu PLA Basic'],
    ['none of another type', slot('PA-CF'), {}, null],
    ['not what was chosen for a spool of another type', slot('PETG'), { '3': 'Generic PLA' }, 'Generic PETG'],
  ])('is %s', (_name, loaded, chosen, expected) => {
    expect(of(loaded, chosen as Record<string, string>)).toBe(expected);
  });

  it('is matched by type where the slicer knows no ids', () => {
    const filaments = FILAMENTS.map((item) => ({ ...item, filamentId: null }));
    expect(of(slot('PLA', 'GFA01'), {}, { ...offer, filaments })).toBe('Bambu PLA Basic');
  });

  it('is, without a changer, the chosen one whatever the spool says', () => {
    expect(singleFilament(slot('PETG'), 'Generic PLA', offer)?.name).toBe('Generic PLA');
    expect(singleFilament(slot('PETG'), undefined, offer)?.name).toBe('Generic PETG');
    // Sliced as PLA it would print far too cold or too hot.
    expect(singleFilament(slot('Unheard of'), undefined, offer)).toBeNull();
    expect(singleFilament(slot('Unheard of'), 'Generic PLA', offer)?.name).toBe('Generic PLA');
    expect(singleFilament(null, 'gone', offer)?.name).toBe('Bambu PLA Basic');
  });
});

describe('another nozzle', () => {
  const process = (key: string) => ({ key, name: key, layerHeight: 0.2, defaults: {} });
  const choices = {
    ...DEFAULT_CHOICES,
    nozzle: '0.4',
    process: 'Strong @0.4',
    profileStrength: true,
    filaments: { '1': 'Generic PLA', '2': 'Wood', '3': 'Wood' },
  };

  it('takes away only what does not go with it, and names it', () => {
    const profiles = { processes: [process('Strong @0.6')], filaments: [{ key: 'Generic PLA' }] } as never;
    expect(withNozzle(choices, '0.6', profiles)).toEqual({
      choices: { ...choices, nozzle: '0.6', process: null, profileStrength: false, filaments: { '1': 'Generic PLA' } },
      dropped: { process: 'Strong @0.4', filaments: ['Wood'] },
    });
  });

  it('keeps everything that fits', () => {
    const profiles = {
      processes: [process('Strong @0.4')],
      filaments: [{ key: 'Generic PLA' }, { key: 'Wood' }],
    } as never;
    expect(withNozzle(choices, '0.6', profiles)).toEqual({
      choices: { ...choices, nozzle: '0.6' },
      dropped: NOTHING_DROPPED,
    });
  });
});

it('leaves walls and infill to a chosen printing profile until they are changed', () => {
  const changed = { ...DEFAULT_CHOICES, advanced: { wall_loops: 5, seam_position: 'back' } };
  const chosen = withProcess(changed, 'Strong');
  expect(chosen).toMatchObject({ process: 'Strong', profileStrength: true, advanced: { seam_position: 'back' } });
  const values = { wall_loops: '6', sparse_infill_density: '25' };
  const plate = 'Textured PEI Plate' as const;
  expect(shownDefaults(values, chosen, null, plate)).toMatchObject(values);
  expect(shownDefaults(values, { ...chosen, profileStrength: false }, null, plate)).toMatchObject({ wall_loops: '2' });
  expect(shownDefaults(values, withProcess(chosen, null), null, plate)).toMatchObject({ wall_loops: '2' });
});

it('names the mounted nozzle and the usual plate for what the person saw but did not choose', () => {
  const offer = {
    nozzles: [],
    nozzle: '0.4',
    mountedNozzle: '0.6',
    plates: [],
    plate: 'Cool Plate' as const,
  };
  expect(pinned(DEFAULT_CHOICES, offer)).toMatchObject({ nozzle: '0.6', plate: 'Cool Plate' });
  expect(pinned(DEFAULT_CHOICES, { ...offer, mountedNozzle: null }).nozzle).toBe('0.4');
  expect(pinned({ ...DEFAULT_CHOICES, nozzle: '0.2' }, offer).nozzle).toBe('0.2');
});
