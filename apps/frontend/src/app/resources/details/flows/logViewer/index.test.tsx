import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import { LogViewer } from './index';
import { useFlowLogsContext } from '../context/index';
type Log = {
  flowId: number;
  flowName: string;
  id: number;
  flowRunId: string;
  nodeId?: string;
  type: string;
  createdAt: string;
  payload?: string;
};
const state = vi.hoisted(() => ({
  recording: undefined as undefined | { isRecording: boolean; startedAt: string | null; expiresAt: string | null },
  logs: [] as Log[],
  live: [] as Log[],
  paused: false,
  flows: [] as Array<{ id: number; name: string; enabled: boolean }> | undefined,
  flowsFailed: false,
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, tExists: (key: string) => !key.startsWith('logTypes.') }),
    useDateTimeFormatter: () => (date: string) => date,
  }))()),
}));
vi.mock('./useNodesOfFlows', () => ({ useNodesOfFlows: () => new Map() }));
vi.mock('../context/index', () => ({
  useFlowContext: () => ({ owner: { kind: 'resource', resourceId: 7, flowId: 3 } }),
  useFlowLogsContext: vi.fn(() => ({ liveLogs: state.live, isPausedForInactivity: state.paused })),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ResourceFlowLogType: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ResourceFlowLogType,
  useGetGlobalFlowCanvas: () => ({ data: undefined }),
  useGetGlobalFlowNodeSchemas: () => ({ data: undefined }),
  useGetGlobalFlowsLogRecordingStatus: () => ({ data: undefined }),
  useGetGlobalFlowsLogs: () => ({ data: undefined }),
  useListResourceFlows: () => ({ data: state.flows, isError: state.flowsFailed }),
  useListGlobalFlows: () => ({ data: undefined }),
  useGetNodeSchemas: () => ({ data: undefined }),
  useGetResourceFlowCanvas: () => ({
    data: {
      nodes: [
        { id: 'trigger', type: 'timer' },
        { id: 'action', type: 'http' },
      ],
    },
  }),
  useGetFlowLogRecordingStatus: () => ({ data: state.recording }),
  useGetResourceFlowLogs: () => ({ data: { logs: state.logs } }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.recording = undefined;
  state.logs = [];
  state.live = [];
  state.paused = false;
  state.flowsFailed = false;
  state.flows = [
    { id: 3, name: 'Main flow', enabled: true },
    { id: 4, name: 'Alarm', enabled: true },
  ];
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-01T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
// Changing version propagates mocked query updates through React Compiler's memoization.
function Viewer({ version = 0 }: { version?: number }) {
  const [confettiEnabled, setConfettiEnabled] = useState(false);
  return (
    <LogViewer confettiEnabled={confettiEnabled} onConfettiEnabledChange={setConfettiEnabled}>
      {(open) => (
        <button data-version={version} onClick={open}>
          View logs
        </button>
      )}
    </LogViewer>
  );
}
async function open() {
  const view = render(
    <MemoryRouter>
      <Viewer />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('View logs'));
  await screen.findByText('subtitle');
  return view;
}
it('has no recording controls, only the status, download and the confetti toggle', async () => {
  await open();
  const confetti = screen.getByRole('button', { name: 'confetti' });
  expect(confetti).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(confetti);
  expect(confetti).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(confetti);
  expect(confetti).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByText(/^recording\.(start|stop|duration|active|hint)$/)).toBeNull();
  expect(screen.queryByRole('button', { name: /recording\./ })).toBeNull();
  expect(screen.getByRole('button', { name: /download.label/ })).toBeTruthy();
});
it('shows "Starting logging…" while the first keep-alive is pending', async () => {
  await open();
  expect(screen.getByText('recording.off')).toBeTruthy();
  expect(screen.getByText('recording.starting')).toBeTruthy();
});
it('shows the recording chip and waits for a run while recording', async () => {
  state.recording = { isRecording: true, startedAt: '2026-09-01T11:00:00Z', expiresAt: '2026-09-01T12:05:00Z' };
  await open();
  expect(screen.getByText('recording.on').closest('[data-cy="flow-log-recording-chip"]')).toBeTruthy();
  expect(screen.getByText('recording.waiting')).toBeTruthy();
});
it.each([
  { isRecording: false, chip: 'recording.off' },
  { isRecording: true, chip: 'recording.on' },
])(
  'says logging is paused once this page timed out (server recording: $isRecording)',
  async ({ isRecording, chip }) => {
    state.paused = true;
    state.recording = { isRecording, startedAt: isRecording ? '2026-09-01T11:00:00Z' : null, expiresAt: null };
    await open();
    expect(screen.getByText(chip)).toBeTruthy();
    expect(screen.getByText('recording.paused')).toBeTruthy();
    expect(screen.queryByText('recording.waiting')).toBeNull();
  },
);
it('merges recorded and live logs once, removes stale runs and exposes formatted payloads', async () => {
  state.recording = { isRecording: true, startedAt: '2026-09-01T11:00:00Z', expiresAt: '2026-09-01T12:05:00Z' };
  const first: Log = {
    id: 1,
    flowRunId: 'run-a',
    nodeId: 'trigger',
    type: 'node.processing.started',
    flowId: 3,
    flowName: 'Main flow',
    createdAt: '2026-09-01T11:30:00Z',
    payload: '{"ok":true}',
  };
  state.logs = [
    { id: 0, flowRunId: 'old', type: 'OLD', flowId: 3, flowName: 'Main flow', createdAt: '2026-09-01T10:00:00Z' },
    first,
    {
      id: 2,
      flowRunId: 'run-a',
      nodeId: 'action',
      type: 'node.processing.finished',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T11:31:00Z',
      payload: 'truncated {',
    },
  ];
  state.live = [
    first,
    {
      id: 3,
      flowRunId: 'run-b',
      type: 'flow.start',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T11:40:00Z',
    },
  ];
  await open();
  expect(screen.queryByText(/OLD/)).toBeNull();
  expect(screen.getAllByRole('button', { name: 'nodes.timer.title -> node.processing.started' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'nodes.timer.title -> node.processing.started' }));
  expect(await screen.findByRole('textbox')).toHaveValue('{\n  "ok": true\n}');
  fireEvent.click(screen.getByRole('button', { name: 'nodes.http.title -> node.processing.finished' }));
  expect(await screen.findByDisplayValue('truncated {')).toBeTruthy();
});

it('keeps fetched and live logs visible after the recording expired until the page is unmounted', async () => {
  state.recording = { isRecording: true, startedAt: '2026-09-01T11:00:00Z', expiresAt: '2026-09-01T12:05:00Z' };
  state.logs = [
    {
      id: 1,
      flowRunId: 'run-a',
      nodeId: 'trigger',
      type: 'FETCHED',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T11:30:00Z',
      payload: '{"ok":true}',
    },
  ];
  state.live = [
    {
      id: 2,
      flowRunId: 'run-a',
      nodeId: 'action',
      type: 'LIVE',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T11:31:00Z',
    },
  ];
  const view = await open();
  expect(screen.getByRole('button', { name: 'nodes.timer.title -> FETCHED' })).toBeTruthy();
  state.recording = { isRecording: false, startedAt: null, expiresAt: null };
  state.logs = [];
  view.rerender(
    <MemoryRouter>
      <Viewer version={1} />
    </MemoryRouter>,
  );
  expect(screen.getByText('recording.off')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'nodes.timer.title -> FETCHED' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'nodes.http.title -> LIVE' })).toBeTruthy();
  expect(screen.queryByText('recording.starting')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'nodes.timer.title -> FETCHED' }));
  expect(await screen.findByRole('textbox')).toHaveValue('{\n  "ok": true\n}');

  view.unmount();
  state.live = [];
  await open();
  expect(screen.queryByRole('button', { name: 'nodes.timer.title -> FETCHED' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'nodes.http.title -> LIVE' })).toBeNull();
  expect(screen.getByText('recording.starting')).toBeTruthy();
});

it('keeps previous recordings and deduplicates logs when recording starts again on the same page', async () => {
  state.recording = { isRecording: true, startedAt: '2026-09-01T11:00:00Z', expiresAt: '2026-09-01T12:05:00Z' };
  const first: Log = {
    id: 1,
    flowRunId: 'run-a',
    nodeId: 'trigger',
    type: 'FIRST',
    flowId: 3,
    flowName: 'Main flow',
    createdAt: '2026-09-01T11:30:00Z',
  };
  state.logs = [first];
  state.live = [first];
  const view = await open();
  state.recording = { isRecording: false, startedAt: null, expiresAt: null };
  state.logs = [];
  view.rerender(
    <MemoryRouter>
      <Viewer version={1} />
    </MemoryRouter>,
  );
  state.recording = { isRecording: true, startedAt: '2026-09-01T12:00:00Z', expiresAt: '2026-09-01T12:15:00Z' };
  const second: Log = {
    id: 2,
    flowRunId: 'run-b',
    nodeId: 'action',
    type: 'SECOND',
    flowId: 3,
    flowName: 'Main flow',
    createdAt: '2026-09-01T12:00:01Z',
  };
  state.logs = [first, second];
  state.live = [first, second];
  view.rerender(
    <MemoryRouter>
      <Viewer version={2} />
    </MemoryRouter>,
  );
  expect(screen.getAllByRole('button', { name: 'nodes.timer.title -> FIRST' })).toHaveLength(1);
  expect(screen.getAllByRole('button', { name: 'nodes.http.title -> SECOND' })).toHaveLength(1);
});

it('does not read the live entries while the drawer is closed', () => {
  render(
    <MemoryRouter>
      <Viewer />
    </MemoryRouter>,
  );
  expect(useFlowLogsContext).not.toHaveBeenCalled();
});
it('shows only the open flow by default, and the flows of the owner once the filter says so, each naming its flow', async () => {
  state.recording = { isRecording: true, startedAt: '2026-09-01T11:00:00Z', expiresAt: '2026-09-01T12:05:00Z' };
  state.live = [
    {
      id: 1,
      flowRunId: 'run-a',
      type: 'node.processing.started',
      nodeId: 'trigger',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T11:30:00Z',
    },
    {
      id: 2,
      flowRunId: 'run-a',
      type: 'node.warning',
      nodeId: 'action',
      flowId: 4,
      flowName: 'Alarm',
      createdAt: '2026-09-01T11:30:01Z',
    },
  ];
  localStorage.clear();
  const view = await open();
  expect(screen.getByText('filter.label')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: /node\.processing\.started/ })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /node\.warning/ })).toBeNull();
  view.unmount();

  // The choice is remembered for this resource, so the next visit starts with all flows.
  localStorage.setItem('flowLogs.filter.resource:7', JSON.stringify({ mode: 'all' }));
  await open();
  expect(screen.getByRole('button', { name: /node\.warning/ })).toBeTruthy();
  const flowLines = [...document.querySelectorAll('[data-cy="flow-log-flow"]')];
  expect(flowLines.map((line) => line.textContent)).toEqual(['flow: Alarm', 'flow: Main flow']);
  // The collapsed rows name their flow too, so entries of different flows can be told apart.
  expect([...document.querySelectorAll('[data-cy="flow-log-row-flow"]')].map((row) => row.textContent)).toEqual([
    'Alarm',
    'Main flow',
  ]);
  // Only a flow other than the open one is a link to its editor.
  // (The entries are collapsed, so the links are looked up in the document.)
  const links = [...document.querySelectorAll('[data-cy="flow-log-flow"] a')];
  expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Alarm', '/resources/7/flows/4'],
  ]);
  localStorage.clear();
});
it('hides the flow filter and shows the open flow when the owner has a single flow', async () => {
  state.flows = [{ id: 3, name: 'Main flow', enabled: true }];
  state.recording = { isRecording: true, startedAt: '2026-09-01T11:00:00Z', expiresAt: '2026-09-01T12:05:00Z' };
  state.live = [
    {
      id: 1,
      flowRunId: 'run-a',
      type: 'node.processing.started',
      nodeId: 'trigger',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T11:30:00Z',
    },
  ];
  // A choice stored while the resource still had more flows does not apply.
  localStorage.setItem('flowLogs.filter.resource:7', JSON.stringify({ mode: 'choose', flowIds: [4] }));
  await open();
  expect(screen.queryByText('filter.label')).toBeNull();
  expect(screen.getAllByRole('button', { name: /node\.processing\.started/ })).toHaveLength(1);
  expect(document.querySelector('[data-cy="flow-log-row-flow"]')).toBeNull();
  localStorage.clear();
});

it('hides the flow filter and shows the open flow when the flow list fails to load', async () => {
  state.flows = undefined;
  state.flowsFailed = true;
  state.recording = { isRecording: true, startedAt: '2026-09-01T11:00:00Z', expiresAt: '2026-09-01T12:05:00Z' };
  state.live = [
    {
      id: 1,
      flowRunId: 'run-a',
      type: 'node.processing.started',
      nodeId: 'trigger',
      flowId: 3,
      flowName: 'Main flow',
      createdAt: '2026-09-01T11:30:00Z',
    },
  ];
  // The stored choice could not be changed without the filter, so it does not apply.
  localStorage.setItem('flowLogs.filter.resource:7', JSON.stringify({ mode: 'choose', flowIds: [4] }));
  await open();
  expect(screen.queryByText('filter.label')).toBeNull();
  expect(screen.getAllByRole('button', { name: /node\.processing\.started/ })).toHaveLength(1);
  expect(document.querySelector('[data-cy="flow-log-row-flow"]')).toBeNull();
  localStorage.clear();
});
