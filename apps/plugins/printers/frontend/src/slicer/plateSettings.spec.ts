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
import { goneChoices, plateSettings } from './plateSettings';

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
const said = (choices: Partial<SliceChoices>) => goneChoices(settings(choices), (key) => key);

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

  it('name what is chosen but offered no more, and nothing else', () => {
    expect(said({ nozzle: 'n06' })).toEqual([]);
    expect(said({ nozzle: 'n08' })).toEqual(['slicer.problem.nozzleGone']);
    expect(said({ plate: 'Cool Plate' })).toEqual(['slicer.problem.plateGone']);
    expect(said({ process: 'old' })).toEqual(['slicer.problem.processGone']);
    expect(said({ filaments: { 2: 'old', 3: 'unused and old' } })).toEqual(['slicer.problem.filamentGone']);
  });
});
