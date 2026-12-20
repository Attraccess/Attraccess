import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { FlowTestStateDto } from '@attraccess/react-query-client';
import { FlowEditSessionContext, type FlowEditSessionContextType } from './flowEditSessionContext';
import { FlowTestCard } from './FlowTestCard';

const flow = vi.hoisted(() => ({
  nodes: [
    { id: 'tap', type: 'custom.trigger', position: { x: 0, y: 0 }, data: {} },
    { id: 'lamp', type: 'custom.action', position: { x: 0, y: 100 }, data: {} },
  ],
  nodeSchemasByType: new Map([
    ['custom.trigger', { type: 'custom.trigger', label: 'Card tapped', isInput: true }],
    ['custom.action', { type: 'custom.action', label: 'Switch lamp', isInput: false }],
  ]),
  testFlow: vi.fn(),
  loadInputFor: vi.fn(),
}));
vi.mock('../context/index', () => ({ useFlowContext: () => flow }));

const NOW = new Date('2026-12-20T10:00:00.000Z');
const waiting: FlowTestStateDto = {
  id: 'test-1',
  startedAt: NOW.toISOString(),
  expiresAt: new Date(NOW.getTime() + 10 * 60_000).toISOString(),
  targetNodeId: null,
  claimedAt: null,
  finishedAt: null,
  failed: null,
};

const cancelTest = vi.fn();
function show(test: FlowTestStateDto | null) {
  const session = { test, isStartingTest: false, cancelTest } as unknown as FlowEditSessionContextType;
  return render(
    <FlowEditSessionContext.Provider value={session}>
      <FlowTestCard />
    </FlowEditSessionContext.Provider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.clearAllMocks();
  act(() => useTranslationState.getState().setLanguage('en'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('FlowTestCard', () => {
  it('shows nothing without a test', () => {
    const { container } = show(null);
    expect(container).toBeEmptyDOMElement();
  });

  it('waits for an event of the triggers on the canvas, counts down and can be stopped', () => {
    show(waiting);
    expect(screen.getByText('Test is waiting for an event')).toBeInTheDocument();
    expect(screen.getByText(/Triggers: Card tapped/)).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('Waits 10:00 more');
    expect(screen.getByText(/A test really runs every step/)).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(65_000));
    expect(screen.getByRole('timer')).toHaveTextContent('Waits 08:55 more');

    act(() => screen.getByRole('button', { name: 'Stop test' }).click());
    expect(cancelTest).toHaveBeenCalledOnce();
  });

  it('says for which step a "Load input data" test waits', () => {
    show({ ...waiting, targetNodeId: 'lamp' });
    expect(screen.getByText('Waiting for an event to load the input of “Switch lamp”')).toBeInTheDocument();
  });

  it('says when the test ran through, and tests again', () => {
    show({ ...waiting, claimedAt: NOW.toISOString(), finishedAt: '2026-12-20T10:02:00.000Z', failed: false });
    expect(
      screen.getByText(/^Test ran through at \d\d:\d\d\. Open a step to see its input and output\./),
    ).toBeInTheDocument();

    act(() => screen.getByRole('button', { name: 'Test again' }).click());
    expect(flow.testFlow).toHaveBeenCalledOnce();
    expect(flow.loadInputFor).not.toHaveBeenCalled();
  });

  it('loads the input again for the same step', () => {
    show({
      ...waiting,
      targetNodeId: 'lamp',
      claimedAt: NOW.toISOString(),
      finishedAt: NOW.toISOString(),
      failed: false,
    });
    expect(screen.getByText(/Input of “Switch lamp” loaded at/)).toBeInTheDocument();
    act(() => screen.getByRole('button', { name: 'Test again' }).click());
    expect(flow.loadInputFor).toHaveBeenCalledWith('lamp');
  });

  it('says when the test failed', () => {
    show({ ...waiting, claimedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), failed: true });
    expect(screen.getByText(/Test failed at \d\d:\d\d/)).toBeInTheDocument();
  });

  it('says that the test ended without an event once its time is up', () => {
    show(waiting);
    act(() => vi.advanceTimersByTime(10 * 60_000 + 1000));
    expect(screen.getByText('The test ended without an event.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop test' })).toBeNull();
  });
});
