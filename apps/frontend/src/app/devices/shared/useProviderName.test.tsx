import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useProviderName } from './useProviderName';

it('names HTTP and MQTT devices itself and leaves plugins their own name', () => {
  const { result } = renderHook(() => useProviderName());
  expect(result.current({ provider: 'http', providerName: 'x' })).toBe('HTTP device');
  expect(result.current({ provider: 'mqtt', providerName: 'x' })).toBe('MQTT device');
  expect(result.current({ provider: 'shelly', providerName: 'Shelly' })).toBe('Shelly');
});
