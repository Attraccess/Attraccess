import { payloadOf } from './mqtt-payload';

describe('payloadOf', () => {
  it.each([
    ['{"a":[1]}', { a: [1] }],
    ['5', 5],
    ['null', null],
    ['"ON"', 'ON'],
    ['ON', 'ON'],
    ['', ''],
  ])('reads %s', (text, value) => {
    expect(payloadOf(text)).toEqual(value);
  });

  it('leaves what nobody could write again as text', () => {
    for (const levels of [1_001, 20_000]) {
      const text = `{"a":${'['.repeat(levels)}${']'.repeat(levels)}}`;
      expect(payloadOf(text)).toBe(text);
    }
  });

  it('counts only levels, not their number or brackets in texts', () => {
    const wide = JSON.stringify({ list: Array.from({ length: 5_000 }, () => [1]), text: `"\\${'['.repeat(5_000)}` });
    expect(payloadOf(wide)).toEqual(JSON.parse(wide));
  });
});
