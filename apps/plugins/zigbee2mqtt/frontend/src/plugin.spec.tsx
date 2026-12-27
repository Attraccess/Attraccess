import { describe, expect, it } from 'vitest';
import Zigbee2MqttPlugin from './plugin';

describe('Zigbee2MqttPlugin', () => {
  const ui = () => new Zigbee2MqttPlugin().getDeviceUi();
  const device = (features?: string[]) => ({ features }) as never;

  it('has no sidebar item and no page of its own', () => {
    expect(new Zigbee2MqttPlugin()).not.toHaveProperty('getSidebarItems');
    expect(new Zigbee2MqttPlugin().getRoutes()).toEqual([]);
  });

  it('offers exactly one way to add a device', () => {
    expect(ui().provider).toBe('zigbee2mqtt');
    expect(ui().kinds.map((kind) => kind.name)).toEqual(['Zigbee device']);
  });

  it('says that deleting takes the device out of the Zigbee network', () => {
    expect(ui().deleteNotice).toBe('The device also leaves the Zigbee network.');
  });

  it('shows the Zigbee settings for devices but not for groups', () => {
    const [section] = ui().sections ?? [];
    expect(section.isVisible?.(device(['zigbee']))).toBe(true);
    expect(section.isVisible?.(device(['group']))).toBe(false);
  });

  it('shows the Firmware tab only for a device that can be updated', () => {
    const [tab] = ui().tabs ?? [];
    expect(tab.isVisible?.(device(['zigbee', 'firmware']))).toBe(true);
    expect(tab.isVisible?.(device(['zigbee']))).toBe(false);
  });
});
