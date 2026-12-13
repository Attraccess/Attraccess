import { describe, expect, it } from 'vitest';
import { planTransition } from './transitionPlan';

const desktop = { isDesktop: true, isBack: false };
const phone = { isDesktop: false, isBack: false };

describe('planTransition', () => {
  it('morphs the clicked row into the detail header on desktop, and back', () => {
    expect(planTransition('/resources', '/resources/7', desktop)).toEqual({ direction: 'forward', morphId: 7 });
    expect(planTransition('/resources/7', '/resources', { ...desktop, isBack: true })).toEqual({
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
    expect(planTransition('/account', '/settings', { ...phone, isBack: true })?.direction).toBe('back');
  });

  it('keeps the page for a tab change inside one resource page, also on a phone', () => {
    expect(planTransition('/resources/7', '/resources/7/history', phone)).toBeNull();
    expect(planTransition('/resources/7/history', '/resources/7', { ...phone, isBack: true })).toBeNull();
    expect(planTransition('/resources/7', '/resources/8', phone)?.direction).toBe('forward');
  });

  it('slides back for a back button to a page that is no ancestor, the home page included', () => {
    expect(planTransition('/resources/7', '/', { ...phone, isBack: true })?.direction).toBe('back');
    expect(planTransition('/projects/3', '/resources/7', { ...phone, isBack: true })?.direction).toBe('back');
  });

  it('crossfades between the tab bar tabs on a phone', () => {
    expect(planTransition('/dashboard', '/projects', phone)).toEqual({ direction: 'fade', morphId: null });
    expect(planTransition('/dashboard', '/projects', { ...phone, isBack: true })?.direction).toBe('fade');
  });

  it('crossfades to a tab from a page deeper in another tab', () => {
    expect(planTransition('/resources/5', '/dashboard', phone)).toEqual({ direction: 'fade', morphId: null });
    expect(planTransition('/account', '/messages', phone)?.direction).toBe('fade');
  });
});
