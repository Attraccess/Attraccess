// @vitest-environment jsdom
// The two lines of the closed sheet on a phone.
import { cleanup } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { DEFAULT_CHOICES, type SliceChoices, type SliceStats } from '../../../shared/slicer/types';
import { doneJob, nozzleProfiles, plateObject, slicerContext, slicerProject } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { plateSettings } from './plateSettings';
import { SheetSummary } from './SheetSummary';

afterEach(cleanup);

const lines = (patch: Partial<SliceChoices>, stats: SliceStats | null = null) => {
  const choices = { ...DEFAULT_CHOICES, ...patch };
  const plate = { objects: [plateObject], meshes: slicerProject.meshes, choices };
  const settings = plateSettings(plate, slicerContext, nozzleProfiles, () => 0);
  mount(<SheetSummary choices={choices} settings={settings} stats={stats} />);
  return [...document.querySelectorAll('p')].map((line) => line.textContent);
};

it('names the settings, and supports only where they are on', () => {
  const [first, second] = lines({});
  expect(first).toBe('Standard · Normal');
  expect(second).not.toContain('Supports');
  cleanup();
  expect(lines({ supports: true })[1]).toContain('Supports');
});

it('names a chosen printing profile for the quality', () => {
  expect(lines({ process: '0.20 Strength' })[0]).toBe('0.20 Strength · Normal');
});

it('says what the finished slice takes', () => {
  const stats = doneJob.stats as SliceStats;
  expect(lines({}, { ...stats, durationSeconds: 3600, grams: 12, layers: 80 })).toEqual([
    '1 h 00 min · 12 g',
    '80 layers',
  ]);
  cleanup();
  expect(lines({}, { ...stats, durationSeconds: 0, grams: null, layers: 0 })).toEqual(['', '']);
});
