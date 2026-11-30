import type { MetricSet } from '../snapshot/scada-snapshot.types';
import { diffDevice } from './device-diff';
import { PrimaryHostState } from './host-state';

const set = (...entries: [string, number | null][]): MetricSet =>
  new Map(entries.map(([name, value]) => [name, { name, type: 'Int32', value }]));

describe('diffDevice', () => {
  it('sends only the metrics whose value changed', () => {
    expect(diffDevice(set(['a', 1], ['b', 2]), set(['a', 1], ['b', null]))).toEqual({
      kind: 'data',
      metrics: [{ name: 'b', type: 'Int32', value: null }],
    });
    expect(diffDevice(set(['a', 1]), set(['a', 1]))).toEqual({ kind: 'none' });
  });

  it('births, kills and reborns a device', () => {
    expect(diffDevice(undefined, set(['a', 1])).kind).toBe('birth');
    expect(diffDevice(set(['a', 1]), null)).toEqual({ kind: 'death' });
    expect(diffDevice(undefined, null)).toEqual({ kind: 'none' });
    // A new or retyped metric is never sent as data.
    expect(diffDevice(set(['a', 1]), set(['a', 1], ['b', 2])).kind).toBe('rebirth');
    expect(diffDevice(set(['a', 1]), new Map([['a', { name: 'a', type: 'String', value: '1' }]])).kind).toBe('rebirth');
  });
});

describe('primary host state', () => {
  const json = (online: boolean, timestamp: number) => Buffer.from(JSON.stringify({ online, timestamp }));

  it('reads the 3.0 JSON state and ignores the death of an older host session', () => {
    const host = new PrimaryHostState('scada');
    expect(host.read('spBv1.0/STATE/scada', json(true, 100))).toBe(true);
    expect(host.read('spBv1.0/STATE/scada', json(false, 50))).toBeNull();
    expect(host.read('spBv1.0/STATE/scada', json(false, 100))).toBe(false);
    expect(host.read('spBv1.0/STATE/scada', Buffer.from('nonsense'))).toBeNull();
    expect(host.read('spBv1.0/STATE/other', json(true, 200))).toBeNull();
  });

  it('accepts the 2.2 text until a 3.0 message was seen', () => {
    const host = new PrimaryHostState('scada');
    expect(host.read('STATE/scada', Buffer.from('OFFLINE'))).toBe(false);
    expect(host.read('STATE/scada', Buffer.from('ONLINE'))).toBe(true);
    host.read('spBv1.0/STATE/scada', json(true, 100));
    expect(host.read('STATE/scada', Buffer.from('OFFLINE'))).toBeNull();
  });
});
