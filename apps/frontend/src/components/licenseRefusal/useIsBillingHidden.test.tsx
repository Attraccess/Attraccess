import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useIsBillingHidden } from './useIsBillingHidden';

const license = vi.hoisted(() => ({ status: 'loading' }));
vi.mock('./useModuleLicense', () => ({ useModuleLicense: () => license }));

it.each([
  ['hidden', true],
  ['loading', true],
  ['licensed', false],
  ['missing', false],
  ['unknown', false],
])('with the status %s it is %s', (status, expected) => {
  license.status = status;
  expect(renderHook(() => useIsBillingHidden()).result.current).toBe(expected);
});
