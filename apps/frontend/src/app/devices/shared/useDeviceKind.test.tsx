import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useDeviceKind } from './useDeviceKind';

it('adds the kind of a device to the name of its provider', () => {
  const { result } = renderHook(() => useDeviceKind());
  const companion = { provider: 'companion', providerName: 'Companion' };
  expect(result.current({ ...companion, kind: { en: 'iPad', de: 'iPad' } })).toBe('Companion\u00a0· iPad');
  expect(result.current(companion)).toBe('Companion');
});
