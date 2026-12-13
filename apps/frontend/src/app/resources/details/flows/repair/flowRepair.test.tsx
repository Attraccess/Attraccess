// The repair screen of a stopped flow: problems, JSON, the request for an AI, checking an answer and discarding.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlowRepairProblemDto } from '@attraccess/react-query-client';
import { formatDocument } from './flowDocument';
import { StoppedFlowRepair } from './StoppedFlowRepair';

const api = vi.hoisted(() => ({
  repair: undefined as unknown,
  isError: false,
  check: vi.fn(),
  prompt: vi.fn(),
  discard: vi.fn(),
  copy: vi.fn(),
  apiError: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock('./flowRepairApi', () => ({
  useFlowRepairQuery: () => ({ data: api.repair, isError: api.isError, isFetching: false, refetch: api.refetch }),
  useCheckFlowDocument: () => api.check,
  useCreateFlowRepairPrompt: () => api.prompt,
  useDiscardFlowRepair: () => api.discard,
}));
vi.mock('../../../../../hooks/useCopyToClipboard', () => ({ useCopyToClipboard: () => api.copy }));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), apiError: api.apiError }),
}));

const problem = (changes: Partial<FlowRepairProblemDto>): FlowRepairProblemDto =>
  ({
    nodeId: 'b',
    nodeName: 'Scale',
    nodeType: 'processing.if',
    field: 'path',
    expression: '{{topic}}',
    code: 'no_replacement',
    details: { name: 'topic' },
    ...changes,
  }) as FlowRepairProblemDto;
const document = JSON.stringify({ nodes: [{ id: 'a' }, { id: 'b', data: { name: 'Scale' } }], edges: [] }, null, 2);
const canvas = { nodes: [{ id: 'b', type: 'processing.if', position: { x: 0, y: 0 }, data: {} }], edges: [] };
const onShowOnCanvas = vi.fn();
const onHasPastedText = vi.fn();
const onDiscarded = vi.fn();

function show() {
  render(
    <StoppedFlowRepair
      owner={{ kind: 'resource', resourceId: 1, flowId: 2 }}
      stopped={{ stoppedAt: '2026-12-01T10:00:00.000Z', problemCount: 1 }}
      onShowOnCanvas={onShowOnCanvas}
      onHasPastedText={onHasPastedText}
      onDiscarded={onDiscarded}
    />,
  );
  return userEvent.setup();
}
async function checkAnswer(user: ReturnType<typeof userEvent.setup>, result: unknown) {
  api.check.mockResolvedValueOnce(result);
  await user.type(screen.getByRole('textbox', { name: 'Answer of the AI or corrected JSON' }), 'answer');
  await user.click(screen.getByRole('button', { name: 'Check' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  api.isError = false;
  api.repair = { stoppedAt: '2026-12-01T10:00:00.000Z', document, problems: [problem({})] };
});
afterEach(cleanup);

describe('StoppedFlowRepair', () => {
  it('lists each problem with its node, setting and value, and shows the node in the JSON', async () => {
    const user = show();
    const list = screen.getByRole('region', { name: 'Problems' });
    expect(list).toHaveTextContent('Scale · If');
    expect(list).toHaveTextContent('ID: b');
    expect(list).toHaveTextContent('path');
    expect(list).toHaveTextContent('{{topic}}');

    const button = within(list).getByRole('button', { name: /Show in JSON/ });
    await user.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    const mark = window.document.querySelector('mark');
    expect(mark).toHaveTextContent('"id": "b"');
    expect(mark).not.toHaveTextContent('"id": "a"');
  });

  it('names a node of an earlier version as it was called there', () => {
    api.repair = {
      stoppedAt: '2026-12-01T10:00:00.000Z',
      document,
      problems: [problem({ nodeName: null, nodeType: 'output.mqtt.sendMessage' } as never)],
    };
    show();
    expect(screen.getByRole('region', { name: 'Problems' })).toHaveTextContent('Send MQTT message');
  });

  it('writes the request for an AI and copies it', async () => {
    api.prompt.mockResolvedValueOnce('Please repair');
    const user = show();
    await user.type(screen.getByRole('textbox', { name: /What should the flow do/ }), 'Switch the lamp');
    await user.click(screen.getByRole('button', { name: 'Create request' }));
    expect(await screen.findByDisplayValue('Please repair')).toBeInTheDocument();
    expect(api.prompt).toHaveBeenCalledWith({ document, problems: [problem({})], description: 'Switch the lamp' });
    await user.click(screen.getByRole('button', { name: 'Copy request' }));
    expect(api.copy).toHaveBeenCalledWith('Please repair', expect.anything());
  });

  it('drops the request once the description or the checked flow changes, and keeps the description', async () => {
    api.prompt.mockResolvedValue('Please repair');
    const user = show();
    const description = screen.getByRole('textbox', { name: /What should the flow do/ });
    await user.type(description, 'Switch');
    await user.click(screen.getByRole('button', { name: 'Create request' }));
    expect(await screen.findByDisplayValue('Please repair')).toBeInTheDocument();
    await user.type(description, ' the lamp');
    expect(screen.queryByDisplayValue('Please repair')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Create request' }));
    expect(await screen.findByDisplayValue('Please repair')).toBeInTheDocument();
    await checkAnswer(user, { canvas, document: '{"nodes":[]}', problems: [problem({ nodeId: 'c' })] });
    await waitFor(() => expect(screen.queryByDisplayValue('Please repair')).toBeNull());
    expect(description).toHaveValue('Switch the lamp');
    await user.click(screen.getByRole('button', { name: 'Create request' }));
    expect(api.prompt).toHaveBeenLastCalledWith({
      document: formatDocument('{"nodes":[]}'),
      problems: [problem({ nodeId: 'c' })],
      description: 'Switch the lamp',
    });
  });

  it('reports pasted text until it is removed or the screen closes', async () => {
    const user = show();
    const text = screen.getByRole('textbox', { name: 'Answer of the AI or corrected JSON' });
    expect(onHasPastedText).toHaveBeenLastCalledWith(false);
    await user.type(text, '{{');
    expect(onHasPastedText).toHaveBeenLastCalledWith(true);
    await user.clear(text);
    expect(onHasPastedText).toHaveBeenLastCalledWith(false);
    await user.type(text, 'x');
    cleanup();
    expect(onHasPastedText).toHaveBeenLastCalledWith(false);
  });

  it('shows a repaired flow on the canvas with its node IDs', async () => {
    const user = show();
    await checkAnswer(user, { canvas, document, problems: [] });
    await waitFor(() => expect(onShowOnCanvas).toHaveBeenCalledOnce());
    expect(onShowOnCanvas.mock.lastCall?.[0]).toMatchObject({ canvas, problems: [] });
  });

  it('lists what is still wrong in the answer, and goes back to the original', async () => {
    const user = show();
    await checkAnswer(user, {
      canvas,
      document,
      problems: [problem({ code: 'unknown_node_type', details: {} } as never)],
    });
    expect(await screen.findByText(/1 problem is left/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Problems in the checked text' })).toHaveTextContent(
      'does not know this type of node',
    );
    expect(screen.queryByRole('button', { name: 'Show on the canvas' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show the original again' }));
    expect(screen.queryByText(/does not know this type of node/)).toBeNull();
  });

  it('opens an answer with an unknown device on request, to choose another one there', async () => {
    const user = show();
    const details = { provider: 'matter', deviceId: 'lamp' };
    await checkAnswer(user, { canvas, document, problems: [problem({ code: 'unknown_device', details } as never)] });
    await user.click(await screen.findByRole('button', { name: 'Show on the canvas' }));
    expect(onShowOnCanvas).toHaveBeenCalledOnce();
  });

  it('reports a check or a request that failed', async () => {
    const user = show();
    api.prompt.mockRejectedValueOnce(new Error('offline'));
    await user.click(screen.getByRole('button', { name: 'Create request' }));
    await waitFor(() => expect(api.apiError).toHaveBeenCalledOnce());
    api.check.mockRejectedValueOnce(new Error('offline'));
    await user.type(screen.getByRole('textbox', { name: 'Answer of the AI or corrected JSON' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(api.apiError).toHaveBeenCalledTimes(2));
  });

  it('discards the flow only after a confirmation', async () => {
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Discard and start empty' }));
    expect(api.discard).not.toHaveBeenCalled();
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(api.discard).toHaveBeenCalledOnce());
    await waitFor(() => expect(onDiscarded).toHaveBeenCalledOnce());
  });

  it('says when the flow cannot be loaded, and tries again', async () => {
    api.repair = undefined;
    api.isError = true;
    const user = show();
    expect(screen.getByText('The stopped flow could not be loaded.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(api.refetch).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Discard and start empty' })).toBeEnabled();
  });
});
