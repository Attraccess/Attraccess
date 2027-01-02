// The node form's main settings, the "Advanced" section and the list of values the incoming data replaces them with.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEditor } from './index';

const mocks = vi.hoisted(() => ({
  current: { data: {} as Record<string, unknown> },
  resolve: { mutateAsync: () => Promise.reject(new Error('not dynamic')) },
  flow: { updateNodeData: () => undefined, resourceId: 1, owner: { kind: 'resource', resourceId: 1, flowId: 3 } },
}));
vi.mock('../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@xyflow/react', () => ({ useNodeId: () => 'node', useNodesData: () => mocks.current }));
vi.mock('../../context/flowContext', () => ({
  useFlowContext: () => mocks.flow,
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ResourceFlowNodeType: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ResourceFlowNodeType,
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
  useResolveGlobalFlowNodeSchema: () => mocks.resolve,
  useResolveNodeSchema: () => mocks.resolve,
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  StandardModal: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) =>
    isOpen ? <div>{children}</div> : null,
}));
afterEach(cleanup);

const node = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: 'plugin.example.node', configSchema: { properties, required } }) as unknown as ResourceFlowNodeSchemaDto;

const coreLike = node({
  status: { type: 'string', title: 'Status', enum: ['healthy', 'unhealthy'], overrideWithInput: 'health.status' },
  timeout: { type: 'number', title: 'Timeout', default: 5, advanced: true },
  identifier: {
    type: 'string',
    title: 'Name of this check',
    default: '',
    advanced: true,
    overrideWithInput: 'health.identifier',
  },
});

async function open(schema: ResourceFlowNodeSchemaDto, data: Record<string, unknown> = {}) {
  mocks.current = { data };
  const user = userEvent.setup();
  render(
    <NodeEditor schema={schema} tNodeTranslations={(key) => key}>
      {(onOpen) => <button onClick={onOpen}>Open</button>}
    </NodeEditor>,
  );
  await user.click(screen.getByRole('button', { name: 'Open' }));
  return user;
}

const advancedButton = () => screen.getByRole('button', { name: 'Advanced' });

describe('advanced settings', () => {
  it('keeps the advanced settings in a closed "Advanced" section below the main ones', async () => {
    const user = await open(coreLike, { status: 'healthy', timeout: 5 });
    expect(advancedButton()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /Status/ })).toBeInTheDocument();
    await user.click(advancedButton());
    expect(advancedButton()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('textbox', { name: /Timeout/ })).toBeVisible();
  });

  it('opens "Advanced" when one of its settings differs from its default', async () => {
    await open(coreLike, { status: 'healthy', timeout: 9 });
    expect(advancedButton()).toHaveAttribute('aria-expanded', 'true');
    cleanup();
    await open(coreLike, { status: 'healthy', identifier: 'door' });
    expect(advancedButton()).toHaveAttribute('aria-expanded', 'true');
  });

  it('has no "Advanced" section for a node without advanced settings or values from the data', async () => {
    await open(node({ name: { type: 'string', title: 'Name' } }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Advanced' })).toBeNull();
  });

  it('lists the settings the incoming data can replace, with the path of each value', async () => {
    const user = await open(coreLike, { status: 'healthy' });
    await user.click(advancedButton());
    const box = screen.getByRole('region', { name: 'Values from incoming data' });
    const items = within(box).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Status ← health.status',
      'Name of this check ← health.identifier',
    ]);
    expect(within(items[0]).getByText('health.status').tagName).toBe('CODE');
    expect(box).toHaveTextContent(
      'If the data reaching this step contains one of these values, it is used instead of the setting.',
    );
  });

  it('shows "Advanced" for values from the data alone, closed', async () => {
    await open(node({ quantity: { type: 'number', title: 'Quantity', overrideWithInput: 'quantity' } }), {
      quantity: 3,
    });
    expect(advancedButton()).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('schemas of plugins', () => {
  it('renders a plain JSON schema with help, advanced, expression and data keys', async () => {
    const user = await open(
      node(
        {
          message: { type: 'string', title: 'Message', description: 'What is sent.', allowsTemplate: true },
          retries: { type: 'integer', title: 'Retries', description: 'How often to try.', default: 3, advanced: true },
          target: { type: 'string', title: 'Target', overrideWithInput: 'payload.target' },
        },
        ['message'],
      ),
      { message: 'Hi' },
    );
    const message = screen.getByRole('textbox', { name: /Message/ });
    expect(message).toHaveAccessibleDescription('What is sent.');
    expect(screen.getByRole('button', { name: 'Insert value: Message' })).toBeInTheDocument();
    await user.click(advancedButton());
    expect(screen.getByRole('textbox', { name: /Retries/ })).toHaveAccessibleDescription('How often to try.');
    expect(screen.getByRole('region', { name: 'Values from incoming data' })).toHaveTextContent(
      'Target ← payload.target',
    );
  });

  it('still renders an old schema without any of these keys', async () => {
    await open(node({ url: { type: 'string', title: 'URL' }, count: { type: 'number', title: 'Count' } }), {
      url: 'https://example.com',
    });
    expect(screen.getByRole('textbox', { name: /URL/ })).toHaveValue('https://example.com');
    expect(screen.getByRole('textbox', { name: /Count/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Advanced' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Insert value/ })).toBeNull();
  });
});
