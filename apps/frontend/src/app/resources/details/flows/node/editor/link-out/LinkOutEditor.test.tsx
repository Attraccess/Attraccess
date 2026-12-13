import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LinkReceiverDto } from '@attraccess/react-query-client';
import type { FlowOwner } from '../../../flowOwner';
import { LinkOutEditor } from './LinkOutEditor';

const state = vi.hoisted(() => ({
  owner: { kind: 'resource', resourceId: 7, flowId: 1 } as FlowOwner,
  receivers: [] as LinkReceiverDto[],
  isError: false,
  refetch: vi.fn(),
  nodes: [] as Array<{ id: string; type: string; data: Record<string, unknown>; position: { x: number; y: number } }>,
}));

vi.mock('../../../context/flowContext', () => ({
  useFlowContext: () => ({ owner: state.owner, nodes: state.nodes }),
}));
vi.mock('../../../flowOwner', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useFlowLinkReceiversQuery: () => ({
    data: state.isError ? undefined : state.receivers,
    isLoading: false,
    isError: state.isError,
    refetch: state.refetch,
  }),
  useOwnerFlowsQuery: () => ({ data: [{ id: 1, name: 'Main', enabled: true }] }),
}));

const t = (key: string, options?: Record<string, string>) => `${key}${options?.flow ? `:${options.flow}` : ''}`;
const receiver = (partial: Partial<LinkReceiverDto>): LinkReceiverDto => ({
  nodeId: 'r1',
  name: 'Power off',
  flowId: 2,
  flowName: 'Second',
  flowEnabled: true,
  flowStopped: false,
  flowScope: 'resource',
  resourceId: 7,
  resourceName: 'Laser',
  ...partial,
});

beforeEach(() => {
  state.owner = { kind: 'resource', resourceId: 7, flowId: 1 };
  state.receivers = [receiver({}), receiver({ nodeId: 'r2', flowId: 3, flowName: 'Night', flowEnabled: false })];
  state.isError = false;
  state.refetch.mockClear();
  state.nodes = [];
});
afterEach(cleanup);

function show(value: object, onChange = vi.fn()) {
  render(
    <MemoryRouter>
      <LinkOutEditor tNodeTranslations={t as never} value={value} onChange={onChange} />
    </MemoryRouter>,
  );
  return onChange;
}

it('lists the chosen receivers with a link to their flow and no warning for a healthy one', () => {
  show({ targets: [{ flowId: 2, nodeId: 'r1' }] });

  expect(screen.getByText('Second › Power off')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'nodes.link.out.editor.goToFlow:Second' }).getAttribute('href')).toBe(
    '/resources/7/flows/2',
  );
  expect(document.querySelector('[data-status="ok"]')).not.toBeNull();
});

it('warns about a receiver that is gone and one in a switched-off flow', () => {
  show({
    targets: [
      { flowId: 2, nodeId: 'deleted' },
      { flowId: 3, nodeId: 'r2' },
    ],
  });

  expect(screen.getByText('nodes.link.out.editor.warnings.dangling')).toBeTruthy();
  expect(screen.getByText('nodes.link.out.editor.warnings.switchedOff:Night')).toBeTruthy();
});

it('removes a target and keeps the others', () => {
  const onChange = show({
    targets: [
      { flowId: 2, nodeId: 'r1' },
      { flowId: 3, nodeId: 'r2' },
    ],
  });

  fireEvent.click(screen.getAllByRole('button', { name: 'nodes.link.out.editor.remove' })[0]);

  expect(onChange).toHaveBeenCalledWith({ targets: [{ flowId: 3, nodeId: 'r2' }] });
});

it('offers the by-name mode in global flows only', () => {
  show({ mode: 'byName', name: 'Power off' });
  expect(screen.queryByText('nodes.link.out.config.mode.label')).toBeNull();
  expect(screen.queryByDisplayValue('Power off')).toBeNull();
  cleanup();

  state.owner = { kind: 'global', flowId: 1 };
  show({ mode: 'byName', name: 'Power off' });
  expect(screen.getByText('nodes.link.out.config.mode.label')).toBeTruthy();
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Power off');
});

it('says the receivers failed to load instead of calling the chosen ones gone, and retries', () => {
  state.isError = true;
  show({ targets: [{ flowId: 2, nodeId: 'r1' }] });

  expect(screen.getByRole('alert').textContent).toContain('nodes.link.out.editor.loadFailed');
  expect(screen.queryByText('nodes.link.out.editor.warnings.dangling')).toBeNull();
  expect(screen.queryByText('nodes.link.out.editor.noReceivers')).toBeNull();
  expect(screen.getByText('nodes.link.out.editor.receiverNotLoaded')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'nodes.link.out.editor.retry' }));
  expect(state.refetch).toHaveBeenCalled();
});

it('turns a by-name node pasted into a resource flow into one with chosen receivers', () => {
  const onChange = show({ mode: 'byName', name: 'Power off' });

  expect(onChange).toHaveBeenCalledWith({ mode: 'fixed', name: 'Power off' });
});

it('keeps the by-name mode in a global flow', () => {
  state.owner = { kind: 'global', flowId: 1 };
  const onChange = show({ mode: 'byName', name: 'Power off' });

  expect(onChange).not.toHaveBeenCalled();
});

it('explains how to get a receiver when there is none', () => {
  state.receivers = [];
  show({ targets: [] });

  expect(screen.getByText('nodes.link.out.editor.noReceivers')).toBeTruthy();
});

it('knows the unsaved receive nodes of the open flow', () => {
  state.nodes = [
    { id: 'fresh', type: 'link.in', data: { name: 'Fresh' }, position: { x: 0, y: 0 } },
    { id: 'other', type: 'timer', data: {}, position: { x: 0, y: 0 } },
  ];
  show({ targets: [{ flowId: 1, nodeId: 'fresh' }] });

  expect(screen.getByText('Main › Fresh')).toBeTruthy();
  expect(screen.queryByText('nodes.link.out.editor.warnings.dangling')).toBeNull();
  expect(screen.queryByText('nodes.link.out.editor.noReceivers')).toBeNull();
});
