import { describe, expect, it } from 'vitest';
import { createDenialDeduper, releaseDeniedReason } from './releaseDeniedMessage';

describe('release denied message helpers', () => {
  it('shows one toast per resource and reason within 5 seconds', () => {
    let now = 1000;
    const show = createDenialDeduper(() => now);
    expect(show('1:no_introduction')).toBe(true);
    now += 4000;
    expect(show('1:no_introduction')).toBe(false);
    expect(show('2:no_introduction')).toBe(true);
    expect(show('1:in_use')).toBe(true);
    now += 1500;
    expect(show('1:no_introduction')).toBe(true);
  });

  it('reads unknown, unregistered-card or missing reasons as "other"', () => {
    expect(releaseDeniedReason(null)).toBe('other');
    expect(releaseDeniedReason('never_heard_of_it')).toBe('other');
    expect(releaseDeniedReason('unknown_card')).toBe('other');
    expect(releaseDeniedReason('in_use')).toBe('in_use');
  });
});
