import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PropertyInput, type Property } from './index';

vi.mock('../../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
}));
afterEach(cleanup);

function Editor({ schema, initial }: { schema: Property<unknown>; initial: unknown }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <PropertyInput
        nodeType="input.button"
        name="value"
        schema={schema}
        value={value}
        onChange={setValue}
        tNodeTranslations={(key, vars) => {
          if (key.endsWith('.add')) return 'Add';
          return vars ? `${key} ${JSON.stringify(vars)}` : key;
        }}
        isRequired={false}
      />
      <output aria-label="Saved value">{JSON.stringify(value)}</output>
    </>
  );
}

it('edits nested object properties without dropping sibling values', async () => {
  const user = userEvent.setup();
  render(
    <Editor
      schema={{
        type: 'object',
        title: 'Details',
        properties: { name: { type: 'string', title: 'Name' }, enabled: { type: 'boolean', title: 'Enabled' } },
        required: ['name'],
      }}
      initial={{ name: 'old', enabled: true }}
    />,
  );
  const name = screen.getByRole('textbox', { name: 'Name' });
  await user.clear(name);
  await user.type(name, 'new');
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('{"name":"new","enabled":true}');
});

it('adds, edits, and removes dictionary entries', async () => {
  const user = userEvent.setup();
  render(
    <Editor schema={{ type: 'object', title: 'Headers', additionalProperties: { type: 'string' } }} initial={{}} />,
  );
  await user.click(screen.getByRole('button', { name: 'Add' }));
  await user.type(screen.getByPlaceholderText('nodes.genericConfig.object.keyPlaceholder'), 'X-Device');
  await user.type(screen.getByPlaceholderText('nodes.genericConfig.object.valuePlaceholder'), 'cc100');
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('{"X-Device":"cc100"}');
  await user.click(screen.getByRole('button', { name: 'nodes.genericConfig.object.remove' }));
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('{}');
});

it('renames dictionary entries in place without moving focus to a sibling', async () => {
  const user = userEvent.setup();
  render(
    <Editor
      schema={{ type: 'object', title: 'Headers', additionalProperties: { type: 'string' } }}
      initial={{ First: 'one', Second: 'two' }}
    />,
  );
  const [firstHeader, secondHeader] = screen.getAllByPlaceholderText('nodes.genericConfig.object.keyPlaceholder');
  await user.clear(firstHeader);
  await user.type(firstHeader, 'X-First');
  expect(firstHeader).toHaveFocus();
  expect(firstHeader).toHaveValue('X-First');
  expect(secondHeader).toHaveValue('Second');
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('{"X-First":"one","Second":"two"}');
});

it('rejects dictionary key renames that would overwrite a sibling value', () => {
  render(
    <Editor
      schema={{ type: 'object', title: 'Headers', additionalProperties: { type: 'string' } }}
      initial={{ First: 'one', Second: 'two' }}
    />,
  );
  const [firstHeader] = screen.getAllByPlaceholderText('nodes.genericConfig.object.keyPlaceholder');
  fireEvent.change(firstHeader, { target: { value: 'Second' } });
  expect(firstHeader).toHaveValue('First');
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('{"First":"one","Second":"two"}');
});

it('initializes object array defaults and edits row properties', async () => {
  const user = userEvent.setup();
  render(
    <Editor
      schema={{
        type: 'array',
        title: 'Rows',
        items: {
          type: 'object',
          properties: { name: { type: 'string', title: 'Name', default: 'initial' } },
          required: ['name'],
        },
      }}
      initial={[]}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Add' }));
  const name = screen.getByRole('textbox', { name: 'Name' });
  expect(screen.getByText('Name').tagName).toBe('LABEL');
  expect(name).not.toHaveAttribute('placeholder');
  expect(name).toHaveValue('initial');
  await user.clear(name);
  await user.type(name, 'updated');
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('[{"name":"updated"}]');
});

it('edits primitive array items and removes rows', async () => {
  const user = userEvent.setup();
  render(<Editor schema={{ type: 'array', title: 'Names', items: { type: 'string' } }} initial={['first', 'other']} />);
  const field = screen.getAllByRole('textbox')[0];
  await user.clear(field);
  await user.type(field, 'second');
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('["second","other"]');
  expect(screen.getByRole('button', { name: 'nodes.genericConfig.array.remove {"index":2}' })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'nodes.genericConfig.array.remove {"index":1}' }));
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('["other"]');
});

it('falls back to the generic add and empty texts when a node has none of its own', async () => {
  const user = userEvent.setup();
  const generic: Record<string, string> = {
    'nodes.genericConfig.array.add': 'Add item',
    'nodes.genericConfig.array.empty': 'Nothing added yet.',
  };
  function PluginEditor() {
    const [value, setValue] = useState<unknown>([]);
    return (
      <PropertyInput
        nodeType="plugin.example.node"
        name="parts"
        schema={{ type: 'array', title: 'Parts', items: { type: 'string', title: 'Part' } } as Property<unknown>}
        value={value}
        onChange={setValue}
        tNodeTranslations={(key) => generic[key] ?? `!!! ${key} !!!`}
        tNodeExists={(key) => key in generic}
        isRequired={false}
      />
    );
  }
  render(<PluginEditor />);
  expect(screen.getByText('Nothing added yet.')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Add item' }));
  expect(screen.getByRole('textbox', { name: 'Part' })).toBeTruthy();
  expect(screen.queryByText(/!!!/)).toBeNull();
});

it('keeps six decimals of a number', async () => {
  const user = userEvent.setup();
  render(<Editor schema={{ type: 'number', title: 'Limit' }} initial={12.345678} />);
  const limit = screen.getByRole('textbox');
  expect(limit).toHaveValue('12.345678');
  await user.clear(limit);
  await user.type(limit, '0.000125');
  await user.tab();
  expect(screen.getByLabelText('Saved value')).toHaveTextContent('0.000125');
});

it('leaves no empty description below a choice that has none', () => {
  const choice = { type: 'string' as const, title: 'Mode', enum: ['a', 'b'] };
  const { container, rerender } = render(<Editor schema={choice} initial="a" />);
  expect(container.querySelector('.whitespace-pre-wrap')).toBeNull();
  rerender(<Editor key="other" schema={choice} initial="gone" />);
  expect(screen.getByText('nodes.genericConfig.selectAvailableOption')).toBeInTheDocument();
});

it('names what has neither a title nor a text, and never shows a translation key', () => {
  const show = (schema: object, value: unknown) =>
    render(
      <PropertyInput
        nodeType="plugin.example.node"
        name="names"
        schema={schema as Property<unknown>}
        value={value}
        onChange={vi.fn()}
        tNodeTranslations={(key) => key}
        tNodeExists={(key) => key.startsWith('nodes.genericConfig.')}
        isRequired={false}
      />,
    );
  const titled = show({ type: 'array', title: 'Names', items: { type: 'string' } }, ['first', 'other']);
  expect(screen.getByRole('textbox', { name: 'Names 2' })).toHaveValue('other');
  expect(screen.getByText('Names 1').tagName).toBe('LABEL');
  titled.unmount();

  const untitled = show({ type: 'array', items: { type: 'string' } }, ['first']);
  expect(screen.getByText('names')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'names 1' })).toHaveValue('first');
  expect(screen.queryByText(/nodes\.plugin/)).not.toBeInTheDocument();
  untitled.unmount();

  show({ type: 'array', items: { type: 'object', properties: { alias: { type: 'string' } } } }, [{ alias: 'x' }]);
  expect(screen.getByRole('textbox', { name: 'alias' })).toHaveValue('x');
});
