import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSettingsLinks } from './useSettingsLinks';

const license = vi.hoisted(() => ({ status: 'licensed' }));
vi.mock('../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: license.status, refusal: null }),
}));

it.each([
  ['licensed', true],
  ['missing', false],
])('links to the display on readers with Attractap %s: %s', (status, isLinked) => {
  license.status = status;
  const { result } = renderHook(() => useSettingsLinks(7));
  const keys = result.current.map(({ key }) => key);
  expect(keys.includes('readerUi')).toBe(isLinked);
  expect(keys).toContain('groups');
});
