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
});
