import { HttpDeviceDefinitionSchema, type HttpDeviceDefinitionInput } from '@attraccess/application-models';
import { checkHttpDefinition } from './http-definition-check';

const definition = (input: HttpDeviceDefinitionInput) => HttpDeviceDefinitionSchema.parse(input);

const withMode = (fallback: string | null) =>
  definition({
    connections: [{ id: 'web', baseUrl: 'http://192.168.1.20' }],
    actions: [
      {
        key: 'mode',
        name: 'Mode',
        arguments: [
          {
            key: 'mode',
            name: 'Mode',
            type: 'choice',
            options: [
              { value: 'eco', name: 'Eco' },
              { value: 'full', name: 'Full' },
            ],
            default: fallback,
          },
        ],
        request: { connectionId: 'web', path: '/mode/{{args.mode}}' },
      },
    ],
  });

describe('checkHttpDefinition', () => {
  it('takes an action whose choice defaults to one of its choices, or to nothing', () => {
    expect(checkHttpDefinition(withMode('eco'))).toEqual([]);
    expect(checkHttpDefinition(withMode(null))).toEqual([]);
  });

  it('refuses a choice that defaults to none of its choices', () => {
    expect(checkHttpDefinition(withMode('turbo'))).toEqual([
      { path: ['actions', 0, 'arguments', 0, 'default'], message: 'This is none of the choices.' },
    ]);
  });

  it('refuses an action that sets a value its state cannot have, an argument it does not have, or a state twice', () => {
    const source = { connectionId: 'web', path: '/s' };
    const sets = (...given: NonNullable<NonNullable<HttpDeviceDefinitionInput['actions']>[number]['sets']>) =>
      checkHttpDefinition(
        definition({
          connections: [{ id: 'web', baseUrl: 'http://192.168.1.20' }],
          states: [
            { key: 'on', name: 'On', type: 'boolean', source },
            { key: 'level', name: 'Level', type: 'number', source },
            { key: 'note', name: 'Note', type: 'text', source },
            { key: 'mode', name: 'Mode', type: 'enum', source, options: [{ value: 'eco', name: 'Eco', match: 'eco' }] },
          ],
          actions: [
            {
              key: 'set',
              name: 'Set',
              arguments: [{ key: 'level', name: 'Level', type: 'number' }],
              request: { connectionId: 'web', path: '/set/{{args.level}}' },
              sets: given,
            },
          ],
        }),
      ).map(({ path }) => path.slice(3));
    expect(
      sets(
        { state: 'on', value: false },
        { state: 'level', argument: 'level' },
        { state: 'note', value: 'busy' },
        { state: 'mode', value: 'eco' },
        // The device does not report this one, so any value may be right.
        { state: 'spindle', value: 3 },
      ),
    ).toEqual([]);
    expect(
      sets(
        { state: 'on', value: 'off' },
        { state: 'level', argument: 'speed' },
        { state: 'note', value: 1 },
        { state: 'mode', value: 'turbo' },
        { state: 'on', value: true },
      ),
    ).toEqual([
      [0, 'value'],
      [1, 'argument'],
      [2, 'value'],
      [3, 'value'],
      [4, 'state'],
    ]);
  });
});
