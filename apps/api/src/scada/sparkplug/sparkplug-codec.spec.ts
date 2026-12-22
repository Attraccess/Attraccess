import { encodePayload } from './sparkplug-codec';

/** Sparkplug needs zeroes and empty values on the wire: a host reads an absent field as "not sent". */
describe('encodePayload', () => {
  it('writes a sequence number of 0', () => {
    expect(encodePayload({ timestamp: 0, metrics: [], seq: 0 }).toString('hex')).toBe('08001800');
  });

  it('leaves the sequence number out when there is none', () => {
    expect(encodePayload({ timestamp: 0, metrics: [] }).toString('hex')).toBe('0800');
  });

  it.each([
    ['Int32', 0, '5000'],
    ['Int64', 0, '5800'],
    ['Double', 0, '690000000000000000'],
    ['Boolean', false, '7000'],
    ['String', '', '7a00'],
  ] as const)('writes the zero of a %s metric', (type, value, encoded) => {
    const hex = encodePayload({ timestamp: 0, metrics: [{ name: 'm', type, value }] }).toString('hex');
    expect(hex.endsWith(encoded)).toBe(true);
  });
});
