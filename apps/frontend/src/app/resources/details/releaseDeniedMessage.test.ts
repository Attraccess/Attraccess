import { describe, expect, it } from 'vitest';
import { createDenialDeduper, isPersonalReason, releaseDeniedReason } from './releaseDeniedMessage';

describe('release denied message helpers', () => {
  it('shows one toast per resource, person and reason within 5 seconds', () => {
    let now = 1000;
    const show = createDenialDeduper(() => now);
    expect(show('1:7:no_introduction')).toBe(true);
    now += 4000;
    expect(show('1:7:no_introduction')).toBe(false);
    expect(show('1:8:no_introduction')).toBe(true);
    expect(show('1:7:in_use')).toBe(true);
    now += 1500;
    expect(show('1:7:no_introduction')).toBe(true);
  });

  it('reads unknown or missing reasons as "other"', () => {
    expect(releaseDeniedReason(null)).toBe('other');
    expect(releaseDeniedReason('never_heard_of_it')).toBe('other');
    expect(releaseDeniedReason('unknown_card')).toBe('unknown_card');
  });

  it('marks the reasons that name the card holder', () => {
    expect(isPersonalReason('not_permitted')).toBe(true);
    expect(isPersonalReason('maintenance')).toBe(false);
  });
});
