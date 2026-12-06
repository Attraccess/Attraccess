import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LinkReceiverDto } from '@attraccess/react-query-client';
import type { FlowOwner } from '../../../flowOwner';
import { LinkOutEditor } from './LinkOutEditor';

const state = vi.hoisted(() => ({
  owner: { kind: 'resource', resourceId: 7, flowId: 1 } as FlowOwner,
  receivers: [] as LinkReceiverDto[],
}));

vi.mock('../../../context/flowContext', () => ({ useFlowContext: () => ({ owner: state.owner }) }));
vi.mock('../../../flowOwner', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useFlowLinkReceiversQuery: () => ({ data: state.receivers, isLoading: false, isError: false }),
}));

const t = (key: string, options?: Record<string, string>) => `${key}${options?.flow ? `:${options.flow}` : ''}`;
const receiver = (partial: Partial<LinkReceiverDto>): LinkReceiverDto => ({
  nodeId: 'r1',
  name: 'Power off',
  flowId: 2,
  flowName: 'Second',
  flowEnabled: true,
  flowScope: 'resource',
  resourceId: 7,
  resourceName: 'Laser',
  ...partial,
});

beforeEach(() => {
  state.owner = { kind: 'resource', resourceId: 7, flowId: 1 };
  state.receivers = [receiver({}), receiver({ nodeId: 'r2', flowId: 3, flowName: 'Night', flowEnabled: false })];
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
