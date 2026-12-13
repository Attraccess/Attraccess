import { get, set } from 'lodash-es';
import { payloadPath } from './payload-path';

describe('payloadPath', () => {
  const answer = {
    'ENERGY.Power': 5,
    '1-0:1.8.0': 1234.5,
    a: { b: 1, 'b.c': 2, '': { d: 3 } },
    'a.b': 4,
    list: [{ 'x.y': 6 }],
    text: 'abc',
    empty: null,
  };

  it.each([
    'ENERGY.Power',
    '1-0:1.8.0',
    'a.b',
    'a..d',
    'a["b"]',
    "['a'].b",
    '[a].b',
    '["1-0:1.8.0"]',
    'list[0]',
    'list.0',
    'text.length',
    'text',
    'empty.x',
    'missing',
    'missing.x.y',
    '.a',
    'a.',
    '[',
    '',
    'a[b',
  ])('finds at the root what lodash finds there: %s', (path) => {
    expect(get(answer, payloadPath(answer, path), 'nothing')).toEqual(get(answer, path, 'nothing'));
  });

  it.each([
    ['device.data.ENERGY.Power', 5],
    ['device.data.1-0:1.8.0', 1234.5],
    ['device.data["1-0:1.8.0"]', 1234.5],
    ['["device"].data.ENERGY.Power', 5],
    // The field with the dot counts first, as at the root.
    ['device.data.a.b', 4],
    ['device.data.a.b.c', 2],
    ['device.data.list[0].x.y', 6],
    ['device.data.empty.x.y', 'nothing'],
  ])('finds a field with dots in its name at every depth: %s', (path, value) => {
    const data = { device: { data: answer } };
    expect(get(data, payloadPath(data, path), 'nothing')).toBe(value);
  });

  it('writes where it reads', () => {
    const data = { device: { data: { 'ENERGY.Power': 5 } } };
    set(data, payloadPath(data, 'device.data.ENERGY.Power'), 6);
    set(data, payloadPath(data, 'device.data.ENERGY.Total'), 7);
    set(data, payloadPath(data, 'list[0].x'), 8);
    expect(data).toEqual({ device: { data: { 'ENERGY.Power': 6, ENERGY: { Total: 7 } } }, list: [{ x: 8 }] });
  });
});
