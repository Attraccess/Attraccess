import { expect, it } from 'vitest';
import type { SliceStats } from '../../../shared/slicer/types';
import { doneJob } from '../slicer.test-utils';
import { otherMaterial } from './otherMaterial';

const filament = { color: null, grams: 1 };
const stats = (slot: number | null, type: string | null): SliceStats => ({
  ...(doneJob.stats as SliceStats),
  filaments: [{ ...filament, slot, type }],
});
const slot = (number: number, type: string | null) => ({ slot: number, name: 'AMS', type, color: null, loaded: true });

it('tells when the spool a slice was made for was changed since', () => {
  const on = { slots: [slot(0, 'ABS'), slot(1, 'PLA')], spool: null };
  expect(otherMaterial(stats(0, 'PLA'), on)).toEqual({ sliced: 'PLA', loaded: 'ABS' });
  expect(otherMaterial(stats(1, 'pla'), on)).toBeNull();
  expect(otherMaterial(stats(null, 'PLA'), { slots: [], spool: slot(0, 'PETG') })).toEqual({
    sliced: 'PLA',
    loaded: 'PETG',
  });
});

it('says nothing about what nobody knows', () => {
  expect(otherMaterial(stats(0, 'PLA'), { slots: [slot(0, null)], spool: null })).toBeNull();
  expect(otherMaterial(stats(3, 'PLA'), { slots: [slot(0, 'ABS')], spool: null })).toBeNull();
  expect(otherMaterial(null, { slots: [], spool: null })).toBeNull();
});
