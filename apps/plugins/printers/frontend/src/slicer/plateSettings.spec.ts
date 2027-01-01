import { describe, expect, it } from 'vitest';
import { DEFAULT_CHOICES, type SliceChoices, type SlicerContext } from '../../../shared/slicer/types';
import {
  nozzleProfiles,
  offeredFilament,
  plateObject,
  slicerContext,
  slicerNozzle,
  slicerProject,
} from '../slicer.test-utils';
import { choiceObstacles, plateSettings, savableChoices } from './plateSettings';

const matte = offeredFilament('PLA Matte', 'PLA', { filamentId: 'GFA01', maxNozzleTemperature: 230 });
const profiles = {
  ...nozzleProfiles,
  filaments: [...nozzleProfiles.filaments, matte, offeredFilament('PETG', 'PETG')],
};
const slot = { slot: 2, name: 'Slot 3', type: 'PLA', color: '#112233', loaded: true, filamentId: 'GFA01' };
const context: SlicerContext = {
  ...slicerContext,
  nozzles: [slicerNozzle, { ...slicerNozzle, key: 'n06', name: 'Ender 0.6 nozzle', diameter: 0.6 }],
  slots: [slot, { ...slot, slot: 3, type: 'PETG', filamentId: null }],
};
const settings = (choices: Partial<SliceChoices>, on = context) =>
  plateSettings(
    { objects: [plateObject], meshes: slicerProject.meshes, choices: { ...DEFAULT_CHOICES, ...choices } },
    on,
    profiles,
    () => 2,
  );
const said = (choices: Partial<SliceChoices>) => choiceObstacles(settings(choices), (key) => key);

describe('the settings of a plate', () => {
  it('are those of the slots in use only, and of the filament the printer names', () => {
    const { used, limits, process } = settings({});
    expect(used).toHaveLength(1);
    expect(used[0]).toMatchObject({ place: '2', filament: { key: 'PLA Matte' }, gone: null });
    // Only what the slot holds.
    expect(used[0].options.map(({ key }) => key)).toEqual(['PLA', 'PLA Matte']);
    expect(limits.maxNozzleTemperature).toBe(230);
    expect(process?.key).toBe('0.20 Standard');
  });

  it('take a chosen printing profile for the quality', () => {
    expect(settings({ process: '0.20 Strength', profileStrength: true })).toMatchObject({
      process: { key: '0.20 Strength' },
      defaults: { wall_loops: '6' },
    });
  });

  it('have one filament without slots', () => {
    const { used } = settings({ filaments: { single: 'PETG' } }, { ...context, slots: [] });
    expect(used).toMatchObject([{ place: 'single', slot: null, filament: { key: 'PETG' } }]);
  });

  it('need a choice where the loaded spool is of a material nobody can slice for', () => {
    const on = { ...context, slots: [], spool: { ...slot, type: 'TPU', filamentId: null } };
    const problems = (filaments: Record<string, string>) => choiceObstacles(settings({ filaments }, on), (key) => key);
    expect(problems({})).toEqual(['slicer.problem.spool_not_offered']);
    // A person knows better what it prints like.
    expect(problems({ single: 'PETG' })).toEqual([]);
  });

  it('refuse materials and spools that cannot be in one print', () => {
    const two = [plateObject, { ...plateObject, id: 'o2', slot: 3 }];
    const problems = (other: Partial<typeof slot>) =>
      choiceObstacles(
        plateSettings(
          { objects: two, meshes: slicerProject.meshes, choices: DEFAULT_CHOICES },
          { ...context, slots: [slot, { ...slot, ...other }] },
          { ...profiles, filaments: [...profiles.filaments, offeredFilament('ABS', 'ABS')] },
          (chosen) => chosen ?? 2,
        ),
        (key, values) => [key, values?.types].filter(Boolean).join(' '),
      );
    expect(problems({ slot: 3, type: 'PETG', filamentId: null })).toEqual([]);
    expect(problems({ slot: 3, type: 'ABS', filamentId: null })).toEqual(['slicer.problem.mixed_materials PLA + ABS']);
  });

  it('name what is chosen but offered no more, and nothing else', () => {
    expect(said({ nozzle: 'n06' })).toEqual([]);
    expect(said({ nozzle: 'n08' })).toEqual(['slicer.problem.nozzleGone']);
    expect(said({ plate: 'Cool Plate' })).toEqual(['slicer.problem.plateGone']);
    expect(said({ process: 'old' })).toEqual(['slicer.problem.processGone']);
    expect(said({ filaments: { 2: 'old', 3: 'unused and old' } })).toEqual(['slicer.problem.filamentGone']);
  });
});

it('takes back a step without the settings its nozzle cannot use, which would not be saved', () => {
  const at = (advanced: SliceChoices['advanced']) => ({ ...DEFAULT_CHOICES, nozzle: 'n04', advanced });
  const now = at({ wall_loops: 2 });
  const fits = at({ layer_height: 0.2 });
  expect(savableChoices(fits, now, context)).toBe(fits);
  expect(savableChoices(at({ layer_height: 0.5, wall_loops: 4 }), now, context).advanced).toEqual({ wall_loops: 4 });
  // What stands there already is let through by the server too.
  expect(savableChoices(at({ layer_height: 0.5 }), at({ layer_height: 0.5 }), context).advanced).toEqual({
    layer_height: 0.5,
  });
});
