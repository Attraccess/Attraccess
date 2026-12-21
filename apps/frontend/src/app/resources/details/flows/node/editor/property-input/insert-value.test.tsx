// "Insert value" and dropped values: where the expression goes, and how a field with a fixed value takes one.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlowContext, type FlowContextType } from '../../../context/flowContext';
import { NodeInputDataContext } from '../../../insertValue/NodeInputDataContext';
import { TEMPLATE_PATH_MIME } from '../../../insertValue/templatePathDrag';
import { PropertyInput, type Property } from './index';

vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
}));
vi.mock('../../../variablesModal/useFlowOwnerVariables', () => ({
  useFlowOwnerVariables: () => ({ variables: [{ scope: 'global', key: 'price', value: 2.5 }] }),
}));
afterEach(cleanup);

const input = { user: { username: 'ada' }, quantity: 2 };
const flow = { owner: { kind: 'resource', resourceId: 1, flowId: 3 } } as unknown as FlowContextType;

function show(schema: Property<unknown>, initial: unknown, inputData: { input: unknown } = { input }) {
  const onChange = vi.fn();
  function Editor() {
    const [value, setValue] = useState(initial);
    return (
      <PropertyInput
        nodeType="plugin.example.node"
        name="field"
        schema={{ title: 'Field', ...schema }}
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        tNodeTranslations={(key) => key}
        isRequired={false}
      />
    );
  }
  render(
    <FlowContext.Provider value={flow}>
      <NodeInputDataContext.Provider value={inputData}>
        <Editor />
      </NodeInputDataContext.Provider>
    </FlowContext.Provider>,
  );
  return { onChange, user: userEvent.setup() };
}

async function choose(user: ReturnType<typeof userEvent.setup>, option: RegExp) {
  await user.click(screen.getByRole('button', { name: 'Insert value: Field' }));
  await user.click(await screen.findByRole('option', { name: option }));
}

const dragOf = (path: string) => ({
  dataTransfer: {
    types: [TEMPLATE_PATH_MIME, 'text/plain'],
    getData: (type: string) => (type === TEMPLATE_PATH_MIME ? path : `{{${path}}}`),
    dropEffect: 'none',
  },
});

describe('insert value in a plain text', () => {
  it('inserts the expression at the caret', async () => {
    const { onChange, user } = show({ type: 'string', allowsTemplate: true }, 'Hello !');
    const field = screen.getByRole('textbox', { name: 'Field' }) as HTMLInputElement;
    await user.click(field);
    field.setSelectionRange(6, 6);
    fireEvent.select(field);
    await choose(user, /Username/);
    expect(onChange).toHaveBeenLastCalledWith('Hello {{user.username}}!');
    expect(field).toHaveValue('Hello {{user.username}}!');
  });

  it('gives the focus back to the field, with the caret after the insertion', async () => {
    const { user } = show({ type: 'string', allowsTemplate: true }, 'Hello !');
    const field = screen.getByRole('textbox', { name: 'Field' }) as HTMLInputElement;
    await user.click(field);
    field.setSelectionRange(6, 6);
    fireEvent.select(field);
    await choose(user, /Username/);
    await waitFor(() => expect(field).toHaveFocus());
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe('Hello {{user.username}}'.length);
  });

  it('appends the expression when the field never had a caret', async () => {
    const { onChange, user } = show({ type: 'string', allowsTemplate: true }, 'Total: ');
    await choose(user, /^price/);
    expect(onChange).toHaveBeenLastCalledWith('Total: {{variables.global.price}}');
  });

  it('offers the values in sections with their sample values', async () => {
    const { user } = show({ type: 'string', allowsTemplate: true }, '');
    await user.click(screen.getByRole('button', { name: 'Insert value: Field' }));
    const option = await screen.findByRole('option', { name: /Username/ });
    expect(option).toHaveTextContent('"ada"');
    expect(screen.getByText('Input data')).toBeInTheDocument();
    expect(screen.getByText('Resource')).toBeInTheDocument();
    expect(screen.getByText('Global variables')).toBeInTheDocument();
    expect(screen.queryByText(/after a test run/)).toBeNull();
  });

  it('finds values by name', async () => {
    const { user } = show({ type: 'string', allowsTemplate: true }, '');
    await user.click(screen.getByRole('button', { name: 'Insert value: Field' }));
    await user.type(await screen.findByRole('searchbox', { name: 'Search values' }), 'quant');
    expect(screen.getByRole('option', { name: /Quantity/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Username/ })).toBeNull();
  });

  it('offers the resource and variables, and says where values come from, without input data', async () => {
    const { user } = show({ type: 'string', allowsTemplate: true }, '', { input: undefined });
    await user.click(screen.getByRole('button', { name: 'Insert value: Field' }));
    expect(await screen.findByText(/after a test run or once you load its input data/)).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /^Name/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Username/ })).toBeNull();
  });
});

describe('insert value in a field with a fixed value', () => {
  it('switches the field to an expression and inserts the value', async () => {
    const { onChange, user } = show({ type: 'number', allowsTemplate: true }, 7);
    await choose(user, /Username/);
    expect(onChange).toHaveBeenLastCalledWith('{{user.username}}');
    expect(screen.getByRole('textbox', { name: 'Field' })).toHaveValue('{{user.username}}');
    expect(screen.getByRole('button', { name: 'nodes.genericConfig.template.useFixed: Field' })).toBeInTheDocument();
  });

  it('inserts at the caret of an expression it already holds', async () => {
    const { onChange, user } = show({ type: 'number', allowsTemplate: true }, '{{a}} + ');
    await choose(user, /Quantity/);
    expect(onChange).toHaveBeenLastCalledWith('{{a}} + {{quantity}}');
  });
});

describe('dropped values', () => {
  it('outlines a text while a value is dragged over it and inserts it on drop', () => {
    const { onChange } = show({ type: 'string', allowsTemplate: true }, 'Hi ');
    const target = screen.getByRole('textbox').closest('[data-template-drop-target]') as HTMLElement;
    fireEvent.dragOver(target, dragOf('user.username'));
    expect(target).toHaveClass('outline-dashed');
    fireEvent.drop(target, dragOf('user.username'));
    expect(target).not.toHaveClass('outline-dashed');
    expect(onChange).toHaveBeenLastCalledWith('Hi {{user.username}}');
  });

  it('ignores drags of other things', () => {
    const { onChange } = show({ type: 'string', allowsTemplate: true }, 'Hi ');
    const target = screen.getByRole('textbox').closest('[data-template-drop-target]') as HTMLElement;
    const files = { dataTransfer: { types: ['Files'], getData: () => '', dropEffect: 'none' } };
    fireEvent.dragOver(target, files);
    fireEvent.drop(target, files);
    expect(target).not.toHaveClass('outline-dashed');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('turns a fixed value into an expression of the dropped value', () => {
    const { onChange } = show({ type: 'number', allowsTemplate: true }, 7);
    const target = screen.getByRole('textbox').closest('[data-template-drop-target]') as HTMLElement;
    fireEvent.dragEnter(target, dragOf('quantity'));
    fireEvent.drop(target, dragOf('quantity'));
    expect(onChange).toHaveBeenLastCalledWith('{{quantity}}');
    expect(screen.getByRole('textbox', { name: 'Field' })).toHaveValue('{{quantity}}');
  });

  it('takes no drops where a field takes no expressions', () => {
    show({ type: 'string' }, 'Hi ');
    expect(screen.getByRole('textbox').closest('[data-template-drop-target]')).toBeNull();
  });
});
