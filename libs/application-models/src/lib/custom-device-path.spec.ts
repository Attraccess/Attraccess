import { addValuePathStep } from './custom-device-path';

const pathOf = (...steps: (string | number)[]) =>
  steps.reduce<string | null>((path, step) => (path === null ? null : addValuePathStep(path, step)), '');

describe('addValuePathStep', () => {
  it.each([
    [['power'], 'power'],
    [['ENERGY', 'Power'], 'ENERGY.Power'],
    [['sensors', 0, 'value'], 'sensors[0].value'],
    [[0, 1], '[0][1]'],
    [['a name', 'Größe'], 'a name.Größe'],
    [['1-0:1.8.0'], '["1-0:1.8.0"]'],
    [['meter', '1-0:1.8.0', 'value'], 'meter["1-0:1.8.0"].value'],
    [['list[0]'], '["list[0]"]'],
    [['3.5" disk'], `['3.5" disk']`],
    [["it's 1.0"], `["it's 1.0"]`],
    [['say "hi"'], 'say "hi"'],
    [[''], '[""]'],
    [[' padded '], '[" padded "]'],
    [[`both "a.b" and 'c'`], null],
  ])('writes %j as %s', (steps, path) => expect(pathOf(...steps)).toBe(path));
});
