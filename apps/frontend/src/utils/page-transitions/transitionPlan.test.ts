import { describe, expect, it } from 'vitest';
import { planTransition } from './transitionPlan';

const desktop = { isDesktop: true, isPop: false };
const phone = { isDesktop: false, isPop: false };

describe('planTransition', () => {
  it('morphs the clicked row into the detail header on desktop, and back', () => {
    expect(planTransition('/resources', '/resources/7', desktop)).toEqual({ direction: 'forward', morphId: 7 });
    expect(planTransition('/resources/7', '/resources', { ...desktop, isPop: true })).toEqual({
      direction: 'back',
      morphId: 7,
    });
  });

  it('does not animate other desktop navigations', () => {
    expect(planTransition('/dashboard', '/projects', desktop)).toBeNull();
    expect(planTransition('/resources/7', '/resources/7/history', desktop)).toBeNull();
  });

  it('never animates a query-only change', () => {
    expect(planTransition('/resources', '/resources', phone)).toBeNull();
  });

  it('slides forward and back on a phone', () => {
    expect(planTransition('/resources', '/resources/7', phone)).toEqual({ direction: 'forward', morphId: null });
    expect(planTransition('/resources/7', '/resources', phone)).toEqual({ direction: 'back', morphId: null });
    expect(planTransition('/account', '/settings', { ...phone, isPop: true })?.direction).toBe('back');
  });

  it('crossfades between the tab bar tabs on a phone', () => {
    expect(planTransition('/dashboard', '/projects', phone)).toEqual({ direction: 'fade', morphId: null });
  });
});
