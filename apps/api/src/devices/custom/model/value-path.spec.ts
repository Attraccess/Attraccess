import { DeviceText, pathSteps, textOf, valueAt } from './value-path';

describe('pathSteps', () => {
  it.each([
    ['', []],
    ['ENERGY.Power', ['ENERGY', 'Power']],
    ['sensors[0].value', ['sensors', 0, 'value']],
    ['[1]["a.b"]', [1, 'a.b']],
    ["a['b c']", ['a', 'b c']],
  ])('reads %s', (path, steps) => {
    expect(pathSteps(path)).toEqual(steps);
  });

  it.each(['a..b', '.', 'a.', 'a[', 'a[b]', 'a]b', 'a[0]b', 'a.[0]'])('refuses %s', (path) => {
    expect(pathSteps(path)).toBeNull();
  });
});

describe('valueAt', () => {
  it('never answers something an object only inherits', () => {
    expect(valueAt('{"a":{}}', 'a.constructor')).toEqual({ reason: 'value_missing' });
    expect(valueAt('{"a":[5]}', 'a.length')).toEqual({ value: 1 });
    expect(valueAt('{"a":[5]}', 'a.0')).toEqual({ value: 5 });
    expect(valueAt('{"a":null}', 'a')).toEqual({ reason: 'value_missing' });
    expect(valueAt('text', 'a')).toEqual({ reason: 'not_json' });
  });
});

describe('DeviceText', () => {
  it('is parsed once, and only when somebody looks into it', () => {
    const parse = jest.spyOn(JSON, 'parse');
    try {
      const text = new DeviceText('{"a":1,"b":2}');
      expect(valueAt(text, null)).toEqual({ value: '{"a":1,"b":2}' });
      expect(parse).not.toHaveBeenCalled();
      expect([valueAt(text, 'a'), valueAt(text, 'b')]).toEqual([{ value: 1 }, { value: 2 }]);
      expect(parse).toHaveBeenCalledTimes(1);
      expect(valueAt(new DeviceText('{"a":1}', { value: { a: 1 } }), 'a')).toEqual({ value: 1 });
      expect(parse).toHaveBeenCalledTimes(1);
    } finally {
      parse.mockRestore();
    }
  });
});

describe('textOf', () => {
  it('writes objects and lists as JSON, except where no JSON can be written', () => {
    expect([textOf('a'), textOf(5), textOf(true), textOf({ a: [1] })]).toEqual(['a', '5', 'true', '{"a":[1]}']);
    expect(textOf(JSON.parse('['.repeat(20_000) + ']'.repeat(20_000)))).toBeNull();
  });
});
