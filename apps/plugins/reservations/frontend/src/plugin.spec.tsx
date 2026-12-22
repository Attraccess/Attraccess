import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResourceOverviewContribution } from '@attraccess/plugins-frontend-sdk';
import ReservationsPlugin from './plugin';
import { mockFetch } from './test-utils';

afterEach(() => {
  vi.unstubAllGlobals();
});

const auth = (effectivePermissions: string[] = [], id = 1) =>
  ({ authToken: 'token', user: { id, effectivePermissions } }) as never;

describe('ReservationsPlugin navigation', () => {
  it('shows one sidebar entry for everyone, without asking whether the user manages anything', () => {
    const calls = mockFetch({});
    const plugin = new ReservationsPlugin();
    plugin.onApiAuthStateChange(auth());
    expect(plugin.getSidebarItems().map((item) => item.path)).toEqual(['/reservations']);
    plugin.onApiAuthStateChange(auth(['resources.update']));
    expect(plugin.getSidebarItems().map((item) => item.path)).toEqual(['/reservations']);
    expect(calls).toHaveLength(0);
  });

  it('routes the calendar, the approvals tab, the old manage page and the mail deep link', () => {
    const routes = new ReservationsPlugin().getRoutes().map((route) => route.path);
    expect(routes).toEqual(['/reservations', '/reservations/approvals', '/reservations/manage', '/reservations/:id']);
  });
});

describe('ReservationsPlugin resource overview', () => {
  it('contributes a schedule section and an always mounted keep-or-free question', () => {
    const [section, keepFree] = new ReservationsPlugin()
      .getSlotContributions()
      .filter((entry) => entry.slotId === 'resource.overview') as ResourceOverviewContribution[];
    expect(section).toMatchObject({ zone: 'schedule', audience: 'everyone', title: 'This week' });
    expect(section.useSection).toBeTypeOf('function');
    expect(keepFree.zone).toBeUndefined();
    expect(keepFree.useSection).toBeUndefined();
  });
});
