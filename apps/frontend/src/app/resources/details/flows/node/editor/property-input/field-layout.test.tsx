// Every kind of field reads the same way: label, then help, then the input, with no text below it.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevicePropertyInput } from './DevicePropertyInput';
import { PropertyInput, type Property } from './index';

vi.mock('../../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
  useDevicesGetPicture: () => ({ data: undefined }),
}));
afterEach(cleanup);

const HELP = 'Help for this field';

function show(schema: Property<unknown>, value: unknown, isRequired = false) {
  const { container } = render(
    <PropertyInput
      nodeType="plugin.example.node"
      name="field"
      schema={{ title: 'Field', description: HELP, ...schema }}
      value={value}
      onChange={() => undefined}
      tNodeTranslations={(key) => key}
      isRequired={isRequired}
    />,
  );
  return container;
}

/** HeroUI marks a label as required by its own class, or by the field it sits in directly. */
const isMarkedRequired = (label: Element) =>
  label.classList.contains('label--required') || label.parentElement?.getAttribute('data-required') === 'true';

const follows = (node: Node, reference: Node) =>
  (reference.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 && !reference.contains(node);

/** The visible text in the field that comes after its input, outside of it. */
function textAfter(container: HTMLElement, input: Element): string {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const texts: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const isHidden = !!node.parentElement?.closest('select, [aria-hidden="true"], [hidden]');
    if (follows(node, input) && !isHidden) texts.push(node.textContent ?? '');
  }
  return texts.join('').trim();
}

function expectLabelHelpInput(container: HTMLElement, input: Element) {
  const label = screen.getAllByText('Field').find((element) => !input.contains(element)) as HTMLElement;
  const help = screen.getByText(new RegExp(`^${HELP}`));
  expect(follows(help, label)).toBe(true);
  expect(follows(input, help)).toBe(true);
  expect(textAfter(container, input)).toBe('');
}

describe('field layout', () => {
  it.each<[string, Property<unknown>, unknown, () => Element]>([
    ['a text', { type: 'string' }, 'a', () => screen.getByRole('textbox')],
    ['a text taking expressions', { type: 'string', allowsTemplate: true }, 'a', () => screen.getByRole('textbox')],
    ['a long text', { type: 'string', stringVariant: 'multiline' }, 'a', () => screen.getByRole('textbox')],
    ['a number', { type: 'number' }, 1, () => screen.getByRole('textbox').closest('[role="group"]') as Element],
    ['a yes/no', { type: 'boolean' }, true, () => screen.getByRole('switch').closest('label') as Element],
    [
      'a choice',
      { type: 'string', oneOf: [{ const: 'a', title: 'A' }] },
      'a',
      () => screen.getByRole('button', { name: /Field/ }),
    ],
    ['a read-only value', { type: 'string', readOnly: true }, 'a', () => screen.getByRole('textbox')],
    [
      'a slider',
      { type: 'number', controlKind: 'slider', minimum: 0, maximum: 10 },
      5,
      () => screen.getByRole('group', { name: 'Field' }),
    ],
    [
      'a colour',
      { type: 'string', controlKind: 'color' },
      '#ffffff',
      () => screen.getByRole('textbox').closest('.flex.items-end') as Element,
    ],
    [
      'a duration',
      { type: 'number', controlKind: 'duration' },
      60,
      () => screen.getByRole('textbox').closest('.flex.items-end') as Element,
    ],
    [
      'a mode',
      { type: 'string', controlKind: 'modeSelect', oneOf: [{ const: 'a', title: 'A' }] },
      'a',
      () => screen.getByRole('radio').closest('.flex-wrap') as Element,
    ],
    [
      'a list of choices',
      { type: 'array', uniqueItems: true, items: { type: 'string', oneOf: [{ const: 'a', title: 'A' }] } },
      [],
      () => screen.getByRole('checkbox').closest('label') as Element,
    ],
    [
      'a number taking expressions',
      { type: 'number', allowsTemplate: true },
      1,
      () => screen.getByRole('textbox').closest('[data-template-drop-target]') as Element,
    ],
    [
      'an expression',
      { type: 'number', allowsTemplate: true },
      '{{x}}',
      () => screen.getByRole('textbox').closest('[data-template-drop-target]') as Element,
    ],
  ])('shows %s as label, help, input', (_kind, schema, value, input) => {
    const container = show(schema, value);
    expectLabelHelpInput(container, input());
  });

  it('puts the help of a list between its label and its entries', () => {
    show({ type: 'array', items: { type: 'string' } }, ['entry']);
    const label = screen.getByText('Field');
    const help = screen.getByText(HELP);
    expect(follows(help, label)).toBe(true);
    expect(follows(screen.getByRole('textbox'), help)).toBe(true);
  });

  it('shows a device field as label, help, input', () => {
    const { container } = render(
      <DevicePropertyInput
        schema={{
          type: 'string',
          controlKind: 'device',
          title: 'Field',
          description: HELP,
          devices: [{ provider: 'shelly', providerName: 'Shelly', deviceId: '1', title: 'Lamp' }],
        }}
        provider="shelly"
        deviceId="1"
        onChange={() => undefined}
        isRequired={false}
        tNodeTranslations={(key) => key}
      />,
    );
    expectLabelHelpInput(container, screen.getByRole('button', { name: /Field/ }));
  });

  it('puts the help of a group of fields between its label and its fields, each in the same order', () => {
    const container = show(
      { type: 'object', properties: { inner: { type: 'string', title: 'Inner', description: 'Inner help' } } },
      { inner: 'x' },
    );
    const field = screen.getByRole('textbox', { name: 'Inner' });
    const [label, help, innerLabel, innerHelp] = ['Field', HELP, 'Inner', 'Inner help'].map((text) =>
      screen.getByText(text),
    );
    expect(follows(help, label)).toBe(true);
    expect(follows(innerLabel, help)).toBe(true);
    expect(follows(innerHelp, innerLabel)).toBe(true);
    expect(follows(field, innerHelp)).toBe(true);
    expect(textAfter(container, field)).toBe('');
  });

  it('puts the help of a list of names and values between its label and its rows', () => {
    show({ type: 'object', additionalProperties: { type: 'string' } }, { name: 'value' });
    const [nameField, valueField] = screen.getAllByRole('textbox');
    expect(nameField).toHaveValue('name');
    expect(valueField).toHaveValue('value');
    const help = screen.getByText(HELP);
    expect(follows(help, screen.getByText('Field'))).toBe(true);
    expect(follows(nameField, help)).toBe(true);
    expect(follows(valueField, nameField)).toBe(true);
  });

  it('shows each field of a list entry with its help before its input', () => {
    show(
      {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            first: { type: 'string', title: 'First', description: 'First help' },
            second: { type: 'string', title: 'Second', description: 'Second help' },
          },
        },
      },
      [{ first: 'a', second: 'b' }],
    );
    const [first, second] = screen.getAllByRole('textbox');
    const help = screen.getByText(HELP);
    expect(follows(help, screen.getByText('Field'))).toBe(true);
    expect(follows(screen.getByText('First help'), help)).toBe(true);
    expect(follows(first, screen.getByText('First help'))).toBe(true);
    expect(follows(screen.getByText('Second help'), first)).toBe(true);
    expect(follows(second, screen.getByText('Second help'))).toBe(true);
    // Only the list's own "Add" button follows the entry.
    expect(textAfter(second.closest('.grid') as HTMLElement, second)).toBe('');
  });

  it.each<[string, Property<unknown>, unknown]>([
    ['a text', { type: 'string' }, ''],
    ['a text taking expressions', { type: 'string', allowsTemplate: true }, ''],
    ['a long text taking expressions', { type: 'string', stringVariant: 'multiline', allowsTemplate: true }, ''],
    ['a number taking expressions', { type: 'number', allowsTemplate: true }, 1],
    ['an expression in a number field', { type: 'number', allowsTemplate: true }, '{{x}}'],
  ])('marks %s as required in its label', (_, schema, value) => {
    const container = show(schema, value, true);
    const label = container.querySelector('label') as Element;
    expect(label).toHaveTextContent('Field');
    expect(isMarkedRequired(label)).toBe(true);
  });

  it('shows "Insert value" in the label row of a field that takes expressions', () => {
    show({ type: 'string', allowsTemplate: true }, '');
    const button = screen.getByRole('button', { name: 'Insert value: Field' });
    expect(follows(button, screen.getByText('Field'))).toBe(true);
    expect(follows(screen.getByText(HELP), button)).toBe(true);
  });

  it('shows no "Insert value" where a field takes no expressions', () => {
    show({ type: 'string' }, '');
    expect(screen.queryByRole('button', { name: /Insert value/ })).toBeNull();
  });
});

// A label and help shown above a field, outside its React Aria component, still name and describe it.
describe('field name and help', () => {
  it.each<[string, Property<unknown>, unknown, () => HTMLElement]>([
    [
      'a duration',
      { type: 'number', controlKind: 'duration' },
      60,
      () => screen.getByRole('textbox', { name: 'Field' }),
    ],
    [
      'a colour',
      { type: 'string', controlKind: 'color' },
      '#ffffff',
      () => screen.getByRole('textbox', { name: 'Field' }),
    ],
    [
      'a slider',
      { type: 'number', controlKind: 'slider', minimum: 0, maximum: 10 },
      5,
      () => screen.getByRole('slider', { name: 'Field' }),
    ],
    ['a yes/no with help', { type: 'boolean' }, true, () => screen.getByRole('switch', { name: 'Field' })],
    [
      'an expression',
      { type: 'number', allowsTemplate: true },
      '{{x}}',
      () => screen.getByRole('textbox', { name: 'Field' }),
    ],
    [
      'a fixed value of a field taking expressions',
      { type: 'number', allowsTemplate: true },
      1,
      () => screen.getByRole('group', { name: 'Field' }),
    ],
  ])('announces the help of %s with it', (_kind, schema, value, field) => {
    show(schema, value);
    expect(field()).toHaveAccessibleDescription(new RegExp(`^${HELP}`));
  });

  it.each<[string, Property<unknown>, unknown, () => HTMLElement]>([
    ['a duration', { type: 'number', controlKind: 'duration' }, 60, () => screen.getByRole('textbox')],
    ['a colour', { type: 'string', controlKind: 'color' }, '#ffffff', () => screen.getByRole('textbox')],
    ['a yes/no with help', { type: 'boolean' }, true, () => screen.getByRole('switch')],
    ['an expression', { type: 'number', allowsTemplate: true }, '{{x}}', () => screen.getByRole('textbox')],
    [
      'a fixed value of a field taking expressions',
      { type: 'number', allowsTemplate: true },
      1,
      () => screen.getByRole('textbox'),
    ],
  ])('focuses %s when its label is clicked', async (_kind, schema, value, input) => {
    const user = userEvent.setup();
    show(schema, value);
    await user.click(screen.getAllByText('Field').find((element) => element.tagName === 'LABEL') as HTMLElement);
    expect(input()).toHaveFocus();
  });
});
