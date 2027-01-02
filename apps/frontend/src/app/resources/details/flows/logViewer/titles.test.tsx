import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ResourceFlowLogType } from '@attraccess/react-query-client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogViewer } from './index';
import de from './de.json';
import en from './en.json';

const state = vi.hoisted(() => ({
  nodes: [] as { id: string; type: string }[],
  schemas: undefined as { type: string; label?: string }[] | undefined,
  logs: [] as {
    flowId?: number;
    flowName?: string;
    id: number;
    flowRunId: string;
    nodeId?: string;
    type: string;
    createdAt: string;
  }[],
}));

vi.mock('./useNodesOfFlows', () => ({ useNodesOfFlows: () => new Map() }));
vi.mock('../context/index', () => ({
  useFlowContext: () => ({ owner: { kind: 'resource', resourceId: 7, flowId: 3 } }),
  useFlowLogsContext: () => ({ liveLogs: state.logs, isPausedForInactivity: false }),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ResourceFlowLogType: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ResourceFlowLogType,
  useGetGlobalFlowCanvas: () => ({ data: undefined }),
  useGetGlobalFlowNodeSchemas: () => ({ data: undefined }),
  useGetGlobalFlowsLogRecordingStatus: () => ({ data: undefined }),
  useGetGlobalFlowsLogs: () => ({ data: undefined }),
  useGetResourceFlowCanvas: () => ({ data: { nodes: state.nodes } }),
  useListResourceFlows: () => ({ data: [{ id: 3, name: 'Main flow', enabled: true }] }),
  useListGlobalFlows: () => ({ data: undefined }),
  useGetNodeSchemas: () => ({ data: state.schemas }),
  useGetFlowLogRecordingStatus: () => ({ data: { isRecording: false } }),
  useGetResourceFlowLogs: () => ({ data: { logs: [] } }),
}));

beforeEach(() => {
  state.nodes = [];
  state.schemas = undefined;
  state.logs = [];
});
afterEach(() => {
  cleanup();
  useTranslationState.getState().setLanguage('en');
});

async function open() {
  render(
    <MemoryRouter>
      <LogViewer confettiEnabled={false} onConfettiEnabledChange={vi.fn()}>
        {(open) => <button onClick={open}>View logs</button>}
      </LogViewer>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('View logs'));
  await screen.findByRole('button', { name: /Step started|Schritt gestartet/ });
}

function run(nodeId?: string) {
  state.logs = [
    {
      id: 1,
      flowRunId: 'run',
      type: 'flow.start',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T12:00:00Z',
    },
    {
      id: 2,
      flowRunId: 'run',
      nodeId,
      type: 'node.processing.started',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T12:00:01Z',
    },
    {
      id: 3,
      flowRunId: 'run',
      nodeId,
      type: 'node.processing.completed',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T12:00:02Z',
    },
  ];
}

const LOG_TYPES = {
  en: { flowStarted: 'Flow started', started: 'Step started', completed: 'Step completed' },
  de: { flowStarted: 'Flow gestartet', started: 'Schritt gestartet', completed: 'Schritt abgeschlossen' },
};

function expectTitle(title: string) {
  const types = LOG_TYPES[useTranslationState.getState().language as 'en' | 'de'];
  expect(screen.getByRole('heading', { name: title })).toBeTruthy();
  expect(screen.getByRole('button', { name: `${title} -> ${types.started}` })).toBeTruthy();
  expect(screen.getByRole('button', { name: `${title} -> ${types.completed}` })).toBeTruthy();
  expect(screen.getByRole('button', { name: `Flow -> ${types.flowStarted}` })).toBeTruthy();
  expect(screen.queryByText(/!!!/)).toBeNull();
}

it.each(Object.values(ResourceFlowLogType))('has a name for the event %s in both languages', (type) => {
  for (const texts of [en, de]) {
    const name = type.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown>)?.[key], texts.logTypes);
    expect(name).toEqual(expect.any(String));
  }
});

describe.each(['en', 'de'] as const)('%s node titles', (language) => {
  beforeEach(() => useTranslationState.getState().setLanguage(language));

  it.each([
    ['plugin.example.event-received', 'Example event received'],
    ['plugin.example.command', 'Example command'],
    ['plugin.plugin-hello-world.usage-started', 'Hello World usage started'],
  ])('uses the registered label for %s in entries and the run heading', async (type, label) => {
    state.nodes = [{ id: 'trigger', type }];
    state.schemas = [{ type, label }];
    run('trigger');
    await open();
    expectTitle(label);
  });

  it.each([
    ['input.button', { en: 'Button', de: 'Taste' }],
    ['output.device.control', { en: 'Control device', de: 'Gerät steuern' }],
  ])('prefers the built-in translation for %s over a schema label', async (type, titles) => {
    state.nodes = [{ id: 'trigger', type }];
    state.schemas = [{ type, label: 'Schema label' }];
    run('trigger');
    await open();
    expectTitle(titles[language]);
  });

  it.each([{ schemas: undefined }, { schemas: [] }, { schemas: [{ type: 'plugin.unknown.node' }] }])(
    'uses the node type when schemas or their label are unavailable (%j)',
    async ({ schemas }) => {
      state.nodes = [{ id: 'trigger', type: 'plugin.unknown.node' }];
      state.schemas = schemas;
      run('trigger');
      await open();
      expectTitle('plugin.unknown.node');
    },
  );

  it('keeps the raw name of an event type it does not know', async () => {
    run();
    state.logs.push({ ...state.logs[1], id: 4, type: 'node.rested' });
    await open();
    expect(screen.getByRole('button', { name: 'Flow -> node.rested' })).toBeTruthy();
  });

  it.each([undefined, 'deleted-node'])('keeps the generic Flow title for absent nodes (%s)', async (nodeId) => {
    run(nodeId);
    await open();
    expectTitle('Flow');
  });
});
