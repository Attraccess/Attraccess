import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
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
afterEach(cleanup);

it('says that nothing was changed, offers the repair and leads back to the flow', async () => {
  const onClose = vi.fn();
  const problem = { nodeId: null, nodeName: null, nodeType: null, field: null, expression: null };
  render(
    <RejectedFileRepair
      owner={{ kind: 'global', flowId: 2 }}
      file={{
        document: '{"version":1}',
        canvas: null,
        problems: [{ ...problem, code: FlowRepairProblemCode.OLD_FILE_VERSION, details: { version: 1 } }],
      }}
      onClose={onClose}
      onShowOnCanvas={vi.fn()}
    />,
  );
  expect(screen.getByText('This file was not imported')).toBeInTheDocument();
  expect(screen.getByText('Whole flow')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create request' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Show on the canvas' })).toBeNull();
  await userEvent.setup().click(screen.getByRole('button', { name: 'Back to the flow' }));
  expect(onClose).toHaveBeenCalledOnce();
});
