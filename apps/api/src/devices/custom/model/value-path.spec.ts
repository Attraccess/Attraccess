import { pathSteps, valueAt } from './value-path';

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
