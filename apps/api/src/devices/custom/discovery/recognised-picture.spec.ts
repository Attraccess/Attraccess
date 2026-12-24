import type { AnnouncedEntity } from './announcement';
import { grouped } from './found-device';
import { recognisedPictures } from './recognised-picture';

describe('recognisedPictures', () => {
  const entity = (device: object, origin: object | null = null, id = 'thing'): AnnouncedEntity => ({
    component: 'switch',
    id,
    objectId: id,
    config: {},
    device: { identifiers: id, ...device },
    origin: origin as AnnouncedEntity['origin'],
  });
  const of = (...entities: AnnouncedEntity[]) => {
    const groups = grouped(entities);
    const found = recognisedPictures(groups);
    return groups.map((group) => found.get(group) ?? null);
  };
  const zigbee = (device: object) => of(entity(device, { name: 'Zigbee2MQTT' }))[0];
  const esphome = { logo: 'esphome' };

  it.each([
    { model_id: 'ZNCZ02LM', model: 'Mi smart plug' },
    { model: 'Mi smart plug (ZNCZ02LM)' },
    { manufacturer: 'Zigbee2MQTT', model: 'Group' },
  ])('gives a Zigbee2MQTT device only the logo, whatever it says of its model: %j', (device) => {
    expect(zigbee(device)).toEqual({ logo: 'zigbee2mqtt' });
  });

  it('knows Zigbee2MQTT when another project adds to the device', () => {
    const other = entity({ manufacturer: 'Tasmota' }, { name: 'Bridge' });
    expect(of(other, entity({}, { name: 'Zigbee2MQTT' }))).toEqual([{ logo: 'zigbee2mqtt' }]);
  });

  it('knows Tasmota by its manufacturer, which only one of its announcements names', () => {
    const relay = { ...entity({}), id: 'relay', device: { identifiers: ['DC4F22'] } };
    const status = { ...entity({}), id: 'status', device: { identifiers: ['DC4F22'], manufacturer: 'Tasmota' } };
    expect(of(relay, status)).toEqual([{ logo: 'tasmota' }]);
    expect(of(status, relay)).toEqual([{ logo: 'tasmota' }]);
  });

  it.each([
    { sw_version: '2025.1.0 (ESPHome 2025.1.0)' },
    { sw_version: '2025.5.0 (config hash 0x1a2b3c4d)' },
    { sw_version: 'esphome v2023.1.0 Jan  1 2023, 12:00:00' },
    { sw_version: '2025.1.0 (Jan  1 2025, 12:00:00)', manufacturer: 'Espressif' },
    { sw_version: '2025.1.0 (2025-01-01 12:00:00 +0100)', manufacturer: 'Raspberry Pi' },
  ])('knows ESPHome by %j', (device) => {
    expect(of(entity(device))).toEqual([esphome]);
  });

  it.each([
    { sw_version: '2025.1.0 (Jan  1 2025, 12:00:00)', manufacturer: 'Somebody' },
    { sw_version: '1.2.3', manufacturer: 'Espressif' },
    { manufacturer: 'Shelly' },
  ])('does not guess from %j', (device) => {
    expect(of(entity(device))).toEqual([null]);
  });

  it('gives a sub-device of ESPHome the logo of the device it belongs to', () => {
    const parent = entity({ sw_version: '2025.1.0 (ESPHome 2025.1.0)' }, null, 'parent');
    const child = entity({ via_device: 'parent' }, null, 'child');
    const stranger = entity({ via_device: 'nobody' }, null, 'stranger');
    expect(of(parent, child, stranger)).toEqual([esphome, esphome, null]);
  });
});
