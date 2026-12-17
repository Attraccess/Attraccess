import { describe, expect, it } from 'vitest';
import { payloadValues } from './payloadValues';

describe('payloadValues', () => {
  it('offers the whole message and every value of a JSON message', () => {
    expect(payloadValues('{"ENERGY":{"Power":12.5},"relays":[{"on":true}],"name":"Lamp"}').slice(1)).toEqual([
      { path: 'ENERGY.Power', sample: '12.5', type: 'number' },
      { path: 'relays[0].on', sample: 'true', type: 'boolean' },
      { path: 'name', sample: 'Lamp', type: 'text' },
    ]);
  });

  it('quotes keys a path cannot hold as they are, and leaves out those it cannot hold at all', () => {
    const payload = JSON.stringify({ meter: { '1-0:1.8.0': { value: 7 } }, [`a.b "c" 'd'`]: 1, 'x[0]': 'on' });
    expect(
      payloadValues(payload)
        .slice(1)
        .map(({ path }) => path),
    ).toEqual(['meter["1-0:1.8.0"].value', '["x[0]"]']);
  });

  it.each([
    ['ON', 'boolean'],
    ['21.5', 'number'],
    ['ready', 'text'],
    ['', 'text'],
    [null, 'text'],
  ])('offers %s only as a whole, as %s', (payload, type) => {
    expect(payloadValues(payload)).toEqual([{ path: null, sample: payload ?? '', type }]);
  });

  it('offers the first 100 values of a large message after the whole one', () => {
    const values = payloadValues(JSON.stringify({ list: Array.from({ length: 5000 }, (_, index) => index) }));
    expect(values).toHaveLength(101);
    expect(values[100]).toEqual({ path: 'list[99]', sample: '99', type: 'number' });
  });
});
