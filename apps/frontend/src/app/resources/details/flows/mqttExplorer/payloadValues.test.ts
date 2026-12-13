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

  it.each([
    ['ON', 'boolean'],
    ['21.5', 'number'],
    ['ready', 'text'],
    ['', 'text'],
    [null, 'text'],
  ])('offers %s only as a whole, as %s', (payload, type) => {
    expect(payloadValues(payload)).toEqual([{ path: null, sample: payload ?? '', type }]);
  });
});
