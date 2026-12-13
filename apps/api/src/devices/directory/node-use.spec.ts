import { ResourceFlowNodeType } from '@attraccess/application-models';
import { plugDescription } from '../testing/fake-device-provider.test-fixture';
import { matches, missingIn, useOf, usesByDevice } from './node-use';

const flow = {
  id: 1,
  name: 'Main flow',
  enabled: true,
  stopped: false,
  scope: 'resource' as const,
  resourceId: 1,
  resourceName: 'Laser',
};
const use = (type: ResourceFlowNodeType, data: object) =>
  useOf({ id: 'node', type, flow, data: { provider: 'fake', deviceId: 'plug', ...data } });
const {
  INPUT_DEVICE_STATE_CHANGED: changed,
  INPUT_DEVICE_EVENT: event,
  INPUT_DEVICE_HEALTH_CHANGED: health,
  PROCESSING_DEVICE_READ_STATE: read,
  PROCESSING_DEVICE_WAIT: wait,
  OUTPUT_DEVICE_CONTROL: control,
} = ResourceFlowNodeType;

describe('what a device node uses', () => {
  it.each([
    [changed, {}, { parts: ['main'], state: 'power', event: null, action: null }],
    [read, {}, { parts: ['main'], state: 'power', event: null, action: null }],
    [wait, {}, { parts: ['main'], state: 'power', event: null, action: null }],
    [wait, { waitFor: 'event' }, { parts: ['main'], state: null, event: 'pressed', action: null }],
    [event, {}, { parts: ['main'], state: null, event: 'pressed', action: null }],
    [health, {}, { parts: [], state: null, event: null, action: null }],
    [control, {}, { parts: ['main', 'input:0'], state: null, event: null, action: 'on' }],
  ])('reads only the settings of its kind: %s %j', (type, settings, expected) => {
    const everything = { part: 'main', parts: ['main', 'input:0'], state: 'power', event: 'pressed', action: 'on' };
    expect(use(type, { ...everything, ...settings })).toMatchObject({ label: 'device', ...expected });
  });

  it('matches what a removal asks for', () => {
    const node = use(control, { parts: ['main', 'input:0'], action: 'on' });
    expect(matches(node, {})).toBe(true);
    expect(matches(node, { part: 'input:0', action: 'on' })).toBe(true);
    expect(matches(node, { part: 'other' })).toBe(false);
    expect(matches(node, { action: 'off' })).toBe(false);
    expect(matches(node, { state: 'power' })).toBe(false);
    expect(matches(node, { event: 'pressed' })).toBe(false);
  });

  it.each([
    [read, { part: 'main', state: 'power' }, null],
    [read, { part: 'main' }, null],
    [read, { part: 'gone', state: 'power' }, 'part_missing'],
    [read, { part: 'main', state: 'gone' }, 'state_missing'],
    [event, { part: 'input:0', event: 'gone' }, 'event_missing'],
    [control, { parts: ['main', 'input:0'], action: 'toggle' }, 'action_missing'],
    [health, {}, null],
  ])('says what is missing: %s %j', (type, settings, expected) => {
    expect(missingIn(plugDescription(), use(type, settings))).toBe(expected);
    expect(missingIn(null, use(type, settings))).toBe('device_missing');
  });

  it('leaves nodes without a device out', () => {
    expect(usesByDevice([use(read, { deviceId: '' }), use(read, {}), use(health, {})])).toMatchObject([
      { device: { provider: 'fake', deviceId: 'plug' }, uses: [{}, {}] },
    ]);
  });
});
