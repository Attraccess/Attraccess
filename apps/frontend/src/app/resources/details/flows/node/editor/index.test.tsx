import { act, cleanup, fireEvent, screen, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, vi, expect, it } from 'vitest';
import type { ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import { NodeEditor } from './index';
import userEvent from '@testing-library/user-event';
const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  current: { data: {} as Record<string, unknown> },
  resolveNodeSchema: vi.fn(),
  resolveGlobalNodeSchema: vi.fn(),
  owner: { kind: 'resource', resourceId: 1, flowId: 3 } as const,
}));
vi.mock('../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@xyflow/react', () => ({ useNodeId: () => 'node', useNodesData: () => mocks.current }));
vi.mock('../../context/flowContext', () => ({
  useFlowContext: () => ({ updateNodeData: mocks.update, resourceId: 1, owner: mocks.owner }),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ResourceFlowNodeType: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ResourceFlowNodeType,
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
  useDevicesGetPicture: () => ({}),
  useResolveGlobalFlowNodeSchema: () => ({ mutateAsync: mocks.resolveGlobalNodeSchema }),
  useResolveNodeSchema: () => ({
    mutateAsync: mocks.resolveNodeSchema,
  }),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    StandardModal: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) =>
      isOpen ? <div>{children}</div> : null,
  }))()),
}));

const baseProperties = {
  command: { type: 'string', title: 'Command', refreshesSchema: true, default: 'first' },
};

const base: ResourceFlowNodeSchemaDto = {
  type: 'test',
  configSchema: {
    dynamic: true,
    properties: baseProperties,
  },
} as unknown as ResourceFlowNodeSchemaDto;

function editor(schema = base) {
  return (
    <NodeEditor schema={schema} tNodeTranslations={(key) => key}>
      {(open) => <button onClick={open}>Open</button>}
    </NodeEditor>
  );
}

const pending: Array<{
  resolve: (schema: ResourceFlowNodeSchemaDto) => void;
  reject: (error: Error) => void;
}> = [];
async function respond(index: number, schema = base, ok = true) {
  await act(async () => (ok ? pending[index].resolve(schema) : pending[index].reject(new Error('failed'))));
}
function submit() {
  const form = screen.getByLabelText('Command').closest('form');
  if (!form) throw new Error('Missing editor form');
  fireEvent.submit(form);
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.update.mockClear();
  mocks.current = { data: {} };
  pending.length = 0;
  mocks.resolveNodeSchema.mockImplementation(
    () => new Promise<ResourceFlowNodeSchemaDto>((resolve, reject) => pending.push({ resolve, reject })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  mocks.resolveNodeSchema.mockReset();
});

describe('dynamic node editor', () => {
  it('selects controller, channel, and operation through HeroUI and replaces an incompatible pulse before saving', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    mocks.current = { data: { revision: 'outdated' } };
    const commandSchema = (
      channels: boolean,
      operations: string[] = [],
      argument?: 'duration' | 'value',
      revision = 'current-revision',
    ): ResourceFlowNodeSchemaDto => ({
      ...base,
      configSchema: {
        dynamic: true,
        required: ['controllerId', 'channel', 'operation', 'revision', ...(argument ? [argument] : [])],
        properties: {
          ...baseProperties,
          controllerId: {
            type: 'integer',
            title: 'Controller',
            oneOf: [
              { const: 1, title: 'Controller A' },
              { const: 2, title: 'Controller B' },
            ],
            refreshesSchema: true,
          },
          revision: { type: 'string', title: 'Revision', readOnly: true, default: revision },
          ...(channels
            ? {
                channel: {
                  type: 'string',
                  title: 'Channel',
                  oneOf: [
                    { const: 'pulse-output', title: 'Pulse-capable output' },
                    { const: 'set-output', title: 'Set-only output' },
                  ],
                  refreshesSchema: true,
                },
              }
            : {}),
          ...(operations.length
            ? {
                operation: {
                  type: 'string',
                  title: 'Operation',
                  oneOf: operations.map((operation) => ({
                    const: operation,
                    title: operation === 'pulse' ? 'Pulse' : 'Set',
                  })),
                  refreshesSchema: true,
                },
              }
            : {}),
          ...(argument === 'duration' ? { duration: { type: 'number', title: 'Duration', default: 250 } } : {}),
          ...(argument === 'value' ? { value: { type: 'boolean', title: 'Value' } } : {}),
        },
      },
    });
    async function select(label: string, option: string, requestCount: number) {
      await user.click(screen.getByRole('button', { name: new RegExp(label) }));
      await user.click(await screen.findByRole('option', { name: option }));
      expect(screen.getByText('Apply')).toBeDisabled();
      submit();
      expect(mocks.update).not.toHaveBeenCalled();
      await waitFor(() => expect(mocks.resolveNodeSchema).toHaveBeenCalledTimes(requestCount));
      return mocks.resolveNodeSchema.mock.calls[requestCount - 1][0].body.config;
    }

    render(editor(commandSchema(false)));
    await user.click(screen.getByText('Open'));
    await respond(0, commandSchema(false));
    expect(await select('Controller', 'Controller B', 2)).toMatchObject({ controllerId: 2 });
    await respond(1, commandSchema(true));
    expect(await select('Channel', 'Pulse-capable output', 3)).toMatchObject({
      controllerId: 2,
      channel: 'pulse-output',
    });
    await respond(2, commandSchema(true, ['set', 'pulse']));
    expect(await select('Operation', 'Pulse', 4)).toMatchObject({ operation: 'pulse' });
    await respond(3, commandSchema(true, ['set', 'pulse'], 'duration'));
    expect(screen.getByText('Apply')).toBeEnabled();

    expect(await select('Channel', 'Set-only output', 5)).toMatchObject({ channel: 'set-output', operation: 'pulse' });
    await respond(4, commandSchema(true, ['set'], undefined, 'new-revision'));
    expect(screen.getByText('nodes.genericConfig.selectAvailableOption')).toBeInTheDocument();
    expect(screen.getByText('Apply')).toBeDisabled();
    submit();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(await select('Operation', 'Set', 6)).toMatchObject({ channel: 'set-output', operation: 'set' });
    await respond(5, commandSchema(true, ['set'], 'value', 'new-revision'));

    expect(screen.getByRole('switch', { name: 'Value' })).not.toBeChecked();
    expect(screen.getByLabelText('Revision')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Revision')).toHaveValue('new-revision');
    expect(screen.queryByText('nodes.genericConfig.selectAvailableOption')).not.toBeInTheDocument();
    await user.click(screen.getByText('Apply'));
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith('node', {
      command: 'first',
      controllerId: 2,
      channel: 'set-output',
      operation: 'set',
      value: false,
      revision: 'new-revision',
    });
  });

  it('blocks save when a resolved schema requires a field absent from its properties', async () => {
    render(editor());
    fireEvent.click(screen.getByText('Open'));
    await respond(0, {
      ...base,
      configSchema: { ...base.configSchema, required: ['missingChannel'] },
    });
    expect(screen.getByText('Apply')).toBeDisabled();
    submit();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('allows an optional defaulted numeric field to be cleared before saving', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    render(
      editor({
        ...base,
        configSchema: {
          ...base.configSchema,
          dynamic: false,
          properties: { ...baseProperties, timeout: { type: 'number', title: 'Optional timeout', default: 15 } },
        },
      }),
    );
    fireEvent.click(screen.getByText('Open'));
    const timeout = screen.getByRole('textbox', { name: /Optional timeout/ });
    await user.clear(timeout);
    await user.tab();
    await user.click(screen.getByText('Apply'));
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update.mock.calls[0][1].timeout).toBeUndefined();
  });

  it('guards keyboard Enter while pending and saves after resolution', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    render(editor());
    fireEvent.click(screen.getByText('Open'));
    await user.click(screen.getByLabelText('Command'));
    await user.keyboard('{Enter}');
    expect(mocks.update).not.toHaveBeenCalled();
    await respond(0);
    await user.keyboard('{Enter}');
    expect(mocks.update).toHaveBeenCalledWith('node', { command: 'first' });
  });

  it('sends saved dynamic fields before the full schema is available', async () => {
    mocks.current = { data: { command: 'first', nested: { saved: 'keep' }, removed: 'old' } };
    render(editor());
    fireEvent.click(screen.getByText('Open'));
    expect(mocks.resolveNodeSchema.mock.calls[0][0].body.config.nested).toEqual({ saved: 'keep' });
    await respond(0, {
      ...base,
      configSchema: {
        properties: {
          ...baseProperties,
          nested: { type: 'object', properties: { saved: { type: 'string' } } },
        },
      },
    });
    submit();
    expect(mocks.update).toHaveBeenCalledWith('node', { command: 'first', nested: { saved: 'keep' } });
  });

  it('blocks submit during initial resolution, debounce, and failure, then retries current values', async () => {
    render(editor());
    fireEvent.click(screen.getByText('Open'));
    submit();
    expect(mocks.update).not.toHaveBeenCalled();
    await respond(0);
    fireEvent.change(screen.getByLabelText('Command'), { target: { value: 'second' } });
    submit();
    expect(screen.getByText('Apply')).toBeDisabled();
    expect(mocks.update).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(300));
    await respond(1, base, false);
    submit();
    expect(mocks.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('nodes.genericConfig.retry'));
    expect(mocks.resolveNodeSchema.mock.calls[2][0].body).toEqual({ config: { command: 'second' } });
    await respond(2);
    submit();
    expect(mocks.update).toHaveBeenCalledWith('node', { command: 'second' });
  });

  it('ignores responses after close/reopen when an older resolution completes', async () => {
    render(editor());
    fireEvent.click(screen.getByText('Open'));
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByText('Open'));
    await respond(0, {
      ...base,
      configSchema: { properties: { stale: { type: 'string', title: 'Stale' } } },
    });
    expect(screen.queryByLabelText('Stale')).not.toBeInTheDocument();
    submit();
    expect(mocks.update).not.toHaveBeenCalled();
    await respond(1);
    submit();
    expect(mocks.update).toHaveBeenCalledWith('node', { command: 'first' });
  });

  it('ignores old selection results during the next debounce and cancels timers on close', async () => {
    render(editor());
    fireEvent.click(screen.getByText('Open'));
    await respond(0);
    fireEvent.change(screen.getByLabelText('Command'), { target: { value: 'second' } });
    await act(async () => vi.advanceTimersByTime(300));
    fireEvent.change(screen.getByLabelText('Command'), { target: { value: 'third' } });
    await respond(1, {
      ...base,
      configSchema: { properties: { stale: { type: 'string', title: 'Stale' } } },
    });
    expect(screen.queryByLabelText('Stale')).not.toBeInTheDocument();
    submit();
    expect(mocks.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Cancel'));
    await act(async () => vi.advanceTimersByTime(300));
    expect(mocks.resolveNodeSchema).toHaveBeenCalledTimes(2);
  });

  it('invalidates an in-flight request when the schema changes', async () => {
    const view = render(editor());
    fireEvent.click(screen.getByText('Open'));
    const next = { ...base, type: 'next' };
    view.rerender(editor(next));
    await respond(0, {
      ...base,
      configSchema: { properties: { stale: { type: 'string', title: 'Stale' } } },
    });
    expect(screen.queryByLabelText('Stale')).not.toBeInTheDocument();
    await respond(1, next);
    submit();
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it('persists nested defaults and required false values without editing', async () => {
    const schema = {
      ...base,
      configSchema: {
        dynamic: false,
        required: ['enabled', 'nested'],
        properties: {
          command: { type: 'string', title: 'Command', default: 'first' },
          enabled: { type: 'boolean' },
          nested: {
            type: 'object',
            properties: {
              count: { type: 'integer', default: 0 },
              deeper: { type: 'object', properties: { text: { type: 'string', default: 'nested' } } },
            },
          },
          fixed: {
            type: 'string',
            title: 'Fixed',
            default: 'locked',
            readOnly: true,
            description: 'Conflict details\nKeep this value.',
          },
        },
      },
    };
    render(editor(schema));
    fireEvent.click(screen.getByText('Open'));
    expect(screen.getByLabelText('Fixed')).toHaveAttribute('readonly');
    submit();
    expect(mocks.update).toHaveBeenCalledWith('node', {
      command: 'first',
      enabled: false,
      nested: { count: 0, deeper: { text: 'nested' } },
      fixed: 'locked',
    });
    expect(mocks.resolveNodeSchema).not.toHaveBeenCalled();
  });

  it('blocks incompatible enum values even through form submit', async () => {
    mocks.current = { data: { command: 'first', choice: 'removed' } };
    const schema = {
      ...base,
      configSchema: {
        ...base.configSchema,
        dynamic: false,
        properties: {
          ...baseProperties,
          choice: { type: 'string', title: 'Choice', enum: ['available'] },
        },
      },
    };
    render(editor(schema));
    fireEvent.click(screen.getByText('Open'));
    const hint = screen.getByText('nodes.genericConfig.selectAvailableOption');
    // HeroUI's styles hide the description of an invalid field unless it asks to be shown.
    expect(hint.closest('[data-slot="description"]')).toHaveClass('block');
    submit();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('gives up a choice the new selection withdraws and asks again for what its default offers', async () => {
    mocks.current = { data: { command: 'first', part: 3 } };
    const withParts = (parts: number[], extra: object = {}): ResourceFlowNodeSchemaDto => ({
      ...base,
      configSchema: {
        dynamic: true,
        properties: {
          ...baseProperties,
          part: {
            type: 'integer',
            title: 'Part',
            oneOf: parts.map((part) => ({ const: part, title: `Part ${part}` })),
            refreshesSchema: true,
            ...(parts.length === 1 ? { default: parts[0] } : {}),
          },
          ...extra,
        },
      },
    });
    render(editor());
    fireEvent.click(screen.getByText('Open'));
    await respond(0, withParts([1, 3]));
    fireEvent.change(screen.getByLabelText('Command'), { target: { value: 'second' } });
    await act(async () => vi.advanceTimersByTime(300));
    await respond(1, withParts([1]));
    expect(mocks.resolveNodeSchema).toHaveBeenCalledTimes(3);
    submit();
    expect(mocks.update).not.toHaveBeenCalled();
    await respond(2, withParts([1], { level: { type: 'integer', title: 'Level', default: 7 } }));
    submit();
    expect(mocks.update).toHaveBeenCalledWith('node', { command: 'second', part: 1, level: 7 });
  });
});

it('sets provider and device together, hides hidden settings and keeps arguments the device no longer describes', async () => {
  const device = { provider: 'matter', providerName: 'Matter' };
  const schema = {
    type: 'output.device.control',
    configSchema: {
      dynamic: true,
      properties: {
        provider: { type: 'string', hidden: true },
        deviceId: {
          type: 'string',
          title: 'Device',
          controlKind: 'device',
          devices: [{ ...device, deviceId: 'lamp', title: 'Lamp' }],
        },
        action: { type: 'string', title: 'Command' },
      },
      required: ['provider', 'deviceId', 'action'],
    },
  } as unknown as ResourceFlowNodeSchemaDto;
  const saved = { provider: 'matter', deviceId: 'lamp', action: 'dim', arg_level: 5 };
  mocks.current = { data: saved };
  render(editor(schema));
  fireEvent.click(screen.getByText('Open'));
  await respond(0, schema);

  expect(screen.getByRole('button', { name: 'Lamp · Matter Device' })).toBeTruthy();
  expect(screen.queryByText(/provider/i)).toBeNull();
  submit();
  expect(mocks.update).toHaveBeenCalledWith('node', saved);
});

describe('node without settings', () => {
  it('opens and says the step has no settings', async () => {
    vi.useRealTimers();
    const trigger = {
      type: 'input.resource.usage.started',
      inputs: [],
      outputs: ['output'],
      configSchema: { properties: {} },
    } as unknown as ResourceFlowNodeSchemaDto;
    render(editor(trigger));

    await userEvent.click(screen.getByRole('button', { name: 'Open' }));

    expect(screen.getByText('This step has no settings.')).toBeInTheDocument();
  });
});
