import { describe, expect, it } from 'vitest';
import ShellyPlugin from './plugin';

describe('ShellyPlugin', () => {
  it('puts its page into the host’s Devices group', () => {
    expect(new ShellyPlugin().getSidebarItems()).toEqual([
      expect.objectContaining({ label: 'Shelly', path: '/shelly', group: 'devices' }),
    ]);
  });

  it('leaves the devices of a resource to the host', () => {
    expect(new ShellyPlugin()).not.toHaveProperty('getSlotContributions');
  });
});
