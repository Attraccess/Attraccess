import { describe, expect, it } from 'vitest';
import ShellyPlugin from './plugin';

describe('ShellyPlugin', () => {
  it('has no sidebar item: the devices are on the host’s device pages', () => {
    expect(new ShellyPlugin()).not.toHaveProperty('getSidebarItems');
  });

  it('sends the old /shelly page to the host’s device list', () => {
    const routes = new ShellyPlugin().getRoutes();
    expect(routes).toEqual([expect.objectContaining({ path: '/shelly', authRequired: true })]);
  });

  it('plugs the ways to add a Shelly, the settings sections and the tabs into the device pages', () => {
    const ui = new ShellyPlugin().getDeviceUi();
    expect(ui.provider).toBe('shelly');
    expect(ui.providerName).toBe('Shelly');
    expect(ui.kinds.map(({ provider, name, description }) => [provider, name, description])).toEqual([
      ['shelly', 'Shelly', 'On your network or new over Bluetooth'],
    ]);
    expect(ui.sections?.map((section) => section.key)).toEqual(['connection', 'admin-password', 'zigbee', 'mqtt']);
    expect(ui.tabs?.map((tab) => tab.key)).toEqual(['firmware', 'diagnostics']);
    for (const piece of [...(ui.sections ?? []), ...(ui.tabs ?? [])]) {
      expect(['overview', 'settings', 'flows']).not.toContain(piece.key);
    }
  });

  it('contributes its firmware overview to the Settings page', () => {
    expect(new ShellyPlugin().getSlotContributions()).toEqual([
      expect.objectContaining({ slotId: 'admin.settings', title: 'Shelly' }),
    ]);
  });
});
