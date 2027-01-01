// While the flow can only be viewed, a field shows its value without the buttons that would change it.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsReadOnlyContext } from './settingsReadOnlyContext';
import { PropertyInput, type Property } from './index';

vi.mock('../../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
}));
afterEach(cleanup);

function show(schema: Property<unknown>, value: unknown, readOnly: boolean) {
  render(
    <SettingsReadOnlyContext.Provider value={readOnly}>
      <PropertyInput
        nodeType="plugin.example.node"
        name="field"
        schema={{ title: 'Field', ...schema }}
        value={value}
        onChange={() => undefined}
        tNodeTranslations={(key) => key}
        isRequired={false}
      />
    </SettingsReadOnlyContext.Provider>,
  );
}

const EDIT_BUTTONS = [
  'Insert value: Field',
  'nodes.genericConfig.template.use: Field',
  'nodes.genericConfig.template.useFixed: Field',
  'nodes.genericConfig.object.remove',
  'nodes.genericConfig.array.remove',
  'nodes.plugin.example.node.config.field.add',
];
const editButtons = () =>
  screen.queryAllByRole('button').filter((button) => EDIT_BUTTONS.includes(button.getAttribute('aria-label') ?? ''));
const addButton = () => screen.queryByRole('button', { name: /\.add$/ });

describe.each<[string, Property<unknown>, unknown, () => HTMLElement]>([
  ['a text taking expressions', { type: 'string', allowsTemplate: true }, 'Laser', () => screen.getByRole('textbox')],
  ['a number taking expressions', { type: 'number', allowsTemplate: true }, 5, () => screen.getByDisplayValue('5')],
  ['an expression', { type: 'number', allowsTemplate: true }, '{{x}}', () => screen.getByDisplayValue('{{x}}')],
  ['a list', { type: 'array', items: { type: 'string' } }, ['first'], () => screen.getByDisplayValue('first')],
  [
    'a list of names and values',
    { type: 'object', additionalProperties: { type: 'string' } },
    { Accept: 'json' },
    () => screen.getByDisplayValue('json'),
  ],
])('%s', (_kind, schema, value, field) => {
  it('hides the buttons that change it while the flow can only be viewed, but shows the value', () => {
    show(schema, value, true);
    expect(editButtons()).toEqual([]);
    expect(addButton()).toBeNull();
    expect(field()).toBeInTheDocument();
  });

  it('shows them while the flow is edited', () => {
    show(schema, value, false);
    expect(editButtons().length + (addButton() ? 1 : 0)).toBeGreaterThan(0);
  });
});

it('keeps the values of a read-only list visible', () => {
  show({ type: 'array', items: { type: 'string' } }, ['first', 'second'], true);
  expect(screen.getAllByRole('textbox').map((box) => (box as HTMLInputElement).value)).toEqual(['first', 'second']);
});
