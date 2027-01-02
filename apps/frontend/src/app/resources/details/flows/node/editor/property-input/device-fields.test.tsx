// The fields only device nodes use: template or fixed value, parts as checkboxes, "any" as a choice, and hidden ones.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PropertyInput, type Property } from './index';
import { isValueValid } from './schema-values';

vi.mock('../../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
}));
afterEach(cleanup);

function show(schema: Property<unknown>, initial: unknown) {
  const onChange = vi.fn();
  function Editor() {
    const [value, setValue] = useState(initial);
    return (
      <PropertyInput
        nodeType="output.device.control"
        name="value"
        schema={schema}
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        isRequired
        tNodeTranslations={(key) => key}
      />
    );
  }
  render(<Editor />);
  return { onChange, user: userEvent.setup() };
}

describe('template instead of a value', () => {
  const level: Property<unknown> = { type: 'number', title: 'Level', allowsTemplate: true, default: 4 };

  it('switches between a fixed value and an expression', async () => {
    const { onChange, user } = show(level, 7);
    await user.click(screen.getByRole('button', { name: 'nodes.genericConfig.template.use: Level' }));
    expect(screen.getByRole('textbox', { name: 'Level' })).toHaveFocus();
    await user.keyboard('{{{{device.value}}');
    expect(onChange).toHaveBeenLastCalledWith('{{device.value}}');
    await user.click(screen.getByRole('button', { name: 'nodes.genericConfig.template.useFixed: Level' }));
    expect(onChange).toHaveBeenLastCalledWith(4);
    expect(screen.getByRole('textbox', { name: /Level/ })).toHaveFocus();
  });

  it('opens a saved expression as one', () => {
    show(level, '{{payload.level}}');
    expect(screen.getByRole('textbox', { name: 'Level' })).toHaveValue('{{payload.level}}');
  });

  it('offers no switch for a plain text, which takes an expression as it is', () => {
    show({ type: 'string', title: 'Text', allowsTemplate: true }, 'a');
    expect(screen.queryByRole('button', { name: /nodes\.genericConfig\.template/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Insert value: Text' })).toBeInTheDocument();
  });

  it('accepts an expression only where the field allows one', () => {
    expect(isValueValid(level, '{{device.value}}', true)).toBe(true);
    expect(isValueValid(level, 'abc', true)).toBe(false);
    expect(isValueValid({ type: 'number' }, '{{device.value}}', true)).toBe(false);
  });
});

describe('a list of choices', () => {
  const parts: Property<unknown> = {
    type: 'array',
    title: 'Parts',
    uniqueItems: true,
    minItems: 1,
    items: {
      type: 'string',
      oneOf: [
        { const: 'a', title: 'Relay A' },
        { const: 'b', title: 'Relay B' },
      ],
    },
  };

  it('keeps the order of the choices', async () => {
    const { onChange, user } = show(parts, ['b']);
    await user.click(screen.getByRole('checkbox', { name: 'Relay A' }));
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b']);
  });

  it('shows a chosen entry the device no longer has, so it can be taken out', async () => {
    const { onChange, user } = show(parts, ['gone', 'a']);
    expect(isValueValid(parts, ['gone', 'a'], true)).toBe(false);
    await user.click(screen.getByRole('checkbox', { name: 'gone' }));
    expect(onChange).toHaveBeenLastCalledWith(['a']);
  });
});

it('lets a filter go back to any value', async () => {
  const filter: Property<unknown> = {
    type: 'string',
    title: 'Button',
    oneOf: [
      { const: '', title: 'Any' },
      { const: 'left', title: 'Left' },
    ],
  };
  const { onChange, user } = show(filter, 'left');
  await user.click(screen.getByRole('button', { name: /Button/ }));
  await user.click(screen.getByRole('option', { name: 'Any' }));
  expect(onChange).toHaveBeenLastCalledWith('');
  expect(screen.getByRole('button', { name: /Button/ })).toHaveTextContent('Any');
});
