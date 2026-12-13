import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { FlowRepairProblemCode } from '@attraccess/react-query-client';
import { RejectedFileRepair } from './RejectedFileRepair';

vi.mock('./flowRepairApi', () => ({
  useCheckFlowDocument: () => vi.fn(),
  useCreateFlowRepairPrompt: () => vi.fn(),
}));
vi.mock('../../../../../hooks/useCopyToClipboard', () => ({ useCopyToClipboard: () => vi.fn() }));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => ({}) }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const onClose = vi.fn();
function show(hasPastedText: boolean) {
  const problem = { nodeId: null, nodeName: null, nodeType: null, field: null, expression: null };
  render(
    <RejectedFileRepair
      owner={{ kind: 'global', flowId: 2 }}
      file={{
        document: '{"version":1}',
        canvas: null,
        problems: [{ ...problem, code: FlowRepairProblemCode.OLD_FILE_VERSION, details: { version: 1 } }],
      }}
      hasPastedText={hasPastedText}
      onClose={onClose}
      onShowOnCanvas={vi.fn()}
      onHasPastedText={vi.fn()}
    />,
  );
}

it('says that nothing was changed, offers the repair and leads back to the flow', async () => {
  show(false);
  expect(screen.getByText('This file was not imported')).toBeInTheDocument();
  expect(screen.getByText('Whole flow')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create request' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Show on the canvas' })).toBeNull();
  await userEvent.setup().click(screen.getByRole('button', { name: 'Back to the flow' }));
  expect(onClose).toHaveBeenCalledOnce();
});

it('asks before it drops pasted text', async () => {
  show(true);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Back to the flow' }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Drop the pasted text?');
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Back to the flow' }));
  expect(onClose).toHaveBeenCalledOnce();
});
