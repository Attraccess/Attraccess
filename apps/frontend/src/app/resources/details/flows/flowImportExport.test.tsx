// Tests for useFlowImportExport: the file-picker import path and the exported file.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { FlowRepairProblemCode, type FlowDocumentValidationDto } from '@attraccess/react-query-client';
import { buildFlowExport, useFlowImportExport } from './flowImportExport';

const toastError = vi.fn();

vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: toastError }),
}));

const onImport = vi.fn();
const onReject = vi.fn();

function Harness({ check }: Readonly<{ check: (document: string) => Promise<FlowDocumentValidationDto> }>) {
  const { handleImportClick } = useFlowImportExport({
    nodes: [],
    edges: [],
    resourceId: 1,
    flowId: 3,
    checkDocument: check,
    onImport,
    onReject,
    t: (key) => key,
  });
  return <button onClick={handleImportClick}>import</button>;
}

async function runImport(text: string, validation: FlowDocumentValidationDto | Error) {
  const check = vi.fn(async () => {
    if (validation instanceof Error) throw validation;
    return validation;
  });
  const { getByText } = render(<Harness check={check} />);
  getByText('import').click();
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File([text], 'flow.json', { type: 'application/json' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
  await waitFor(() => expect(check).toHaveBeenCalledOnce());
  return check;
}

const canvas = { nodes: [{ id: 'a', type: 'input.button', position: { x: 0, y: 0 }, data: {} }], edges: [] };
const problem = (code: FlowRepairProblemCode, nodeId: string | null = 'a') => ({
  nodeId,
  nodeName: null,
  nodeType: null,
  field: null,
  expression: null,
  code,
  details: {},
});
const validation = (...problems: ReturnType<typeof problem>[]) =>
  ({ canvas, problems }) as unknown as FlowDocumentValidationDto;

describe('useFlowImportExport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  it('exports version 2', () => {
    expect(buildFlowExport([], [])).toMatchObject({ version: 2, nodes: [], edges: [] });
  });

  it('loads a file without problems', async () => {
    const text = JSON.stringify({ version: 2, ...canvas });
    const check = await runImport(text, validation());
    expect(check).toHaveBeenCalledWith(text);
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    expect(onImport.mock.lastCall?.[0]).toMatchObject({ canvas, problems: [] });
    expect(onReject).not.toHaveBeenCalled();
  });

  it('loads a file with an unknown device, so another one can be chosen', async () => {
    await runImport('{}', validation(problem(FlowRepairProblemCode.UNKNOWN_DEVICE)));
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
  });

  it.each([
    ['an old file', validation(problem(FlowRepairProblemCode.OLD_FILE_VERSION, null))],
    ['an old node type', validation(problem(FlowRepairProblemCode.OLD_NODE_TYPE))],
    ['a node of another kind of flow', validation(problem(FlowRepairProblemCode.WRONG_FLOW_KIND))],
    ['no flow at all', { canvas: null, problems: [problem(FlowRepairProblemCode.NOT_A_FLOW, null)] }],
  ])('loads nothing of %s and hands it to the repair', async (_name, result) => {
    await runImport('{}', result as FlowDocumentValidationDto);
    await waitFor(() => expect(onReject).toHaveBeenCalledOnce());
    expect(onImport).not.toHaveBeenCalled();
  });

  it('reports a file that could not be checked', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await runImport('{}', new Error('offline'));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith({
        title: 'import.error.title',
        description: 'import.errors.unknown',
      }),
    );
    log.mockRestore();
  });
});
