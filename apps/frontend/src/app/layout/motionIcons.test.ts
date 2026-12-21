import { describe, expect, it } from 'vitest';
import { motionIcons } from './motionIcons';
import { themeIcons } from './themeIcons';

describe('design and motion icons', () => {
  it('never shows the same icon for a design and a motion setting', () => {
    const designIcons = new Set(Object.values(themeIcons));

    for (const icon of Object.values(motionIcons)) expect(designIcons.has(icon)).toBe(false);
  });

  it('gives every motion setting its own icon', () => {
    expect(new Set(Object.values(motionIcons)).size).toBe(Object.keys(motionIcons).length);
  });
});
