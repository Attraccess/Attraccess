// @vitest-environment jsdom
// What another nozzle leaves of the other choices, for people with and without "More options".
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_CHOICES, type SliceChoices } from '../../../shared/slicer/types';
import { nozzleProfiles, slicerContext, slicerNozzle } from '../slicer.test-utils';
import { fetchProfiles } from './slicerApi';
import { useChoiceActions } from './useChoiceActions';

vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  fetchProfiles: vi.fn(),
}));

beforeEach(() => {
  // The larger nozzle has only its own profiles.
  vi.mocked(fetchProfiles).mockResolvedValue({ ...nozzleProfiles, nozzle: 'n06', processes: [] });
});
afterEach(cleanup);

const before: SliceChoices = { ...DEFAULT_CHOICES, nozzle: 'n04', process: '0.20 Strength', profileStrength: true };

async function changeNozzle(advanced: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  let choices = before;
  const { result, rerender } = renderHook(
    () =>
      useChoiceActions({
        context: { ...slicerContext, advanced, nozzles: [slicerNozzle, { ...slicerNozzle, key: 'n06' }] },
        profiles: nozzleProfiles,
        choices,
        onChange: (change) => (choices = change(choices)),
        onRefused: vi.fn(),
      }),
    { wrapper },
  );
  act(() => result.current.actions.nozzle('n06'));
  await waitFor(() => expect(choices.nozzle).toBe('n06'));
  rerender();
  return { choices, letGo: result.current.letGo };
}

it('lets go of a printing profile that does not go with the nozzle, and names it', async () => {
  const { choices, letGo } = await changeNozzle(true);
  expect(choices).toMatchObject({ process: null, profileStrength: false });
  expect(letGo).toEqual(['0.20 Strength']);
});

it('leaves the stored one alone for who may not choose it: the server would refuse the change', async () => {
  const { choices, letGo } = await changeNozzle(false);
  expect(choices).toMatchObject({ process: '0.20 Strength', profileStrength: true });
  expect(letGo).toEqual([]);
});
