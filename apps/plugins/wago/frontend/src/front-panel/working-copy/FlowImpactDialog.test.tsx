import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ConfigurationImpact } from '../../api/client';
import { FlowImpactDialog } from './FlowImpactDialog';

const flow = (flowId: number, flowName: string | null) => ({ flowId, flowName, resourceId: 4 });
const removed = (flows = [flow(1, 'Open workshop')]): ConfigurationImpact => ({
  channelId: 'channel-1',
  change: 'removed',
  flows,
});

const relay = {
  logicalChannels: [{ id: 'channel-1', physicalPointId: 'do1', capabilities: ['output'] }],
  physicalPoints: [{ id: 'do1', hardwareProfile: '751-9301', channel: 0 }],
};

function renderDialog(
  impacts: ConfigurationImpact[],
  { names = {}, appliedNames = { 'channel-1': 'Lamp' } as Record<string, string>, model = null as string | null } = {},
) {
  const panel = {
    impacts,
    applied: { snapshot: relay, metadata: { names: appliedNames } },
    configuration: { metadata: { names } },
    busy: false,
    cancelApply: vi.fn(),
    applyAnyway: vi.fn(),
  };
  render(
    <FlowImpactDialog panel={panel as unknown as Parameters<typeof FlowImpactDialog>[0]['panel']} model={model} />,
  );
  return panel;
}

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(cleanup);

it('lists the affected parts and counts every flow once', () => {
  renderDialog([
    removed([flow(1, 'Open workshop')]),
    { channelId: 'door', change: 'disabled', flows: [flow(1, 'Open workshop'), flow(2, null)] },
  ]);
  expect(screen.getByText('2 flows use what you changed')).toBeTruthy();
  expect(screen.getByText('Lamp: removed, used by “Open workshop”')).toBeTruthy();
  expect(screen.getByText(/^door: .*“Open workshop”, “#2”/)).toBeTruthy();
});

it('applies or cancels as chosen', () => {
  const panel = renderDialog([removed()]);
  fireEvent.click(screen.getByRole('button', { name: 'Apply anyway' }));
  expect(panel.applyAnyway).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(panel.cancelApply).toHaveBeenCalled();
});

it('speaks German', () => {
  useTranslationState.setState({ language: 'de' });
  renderDialog([removed()]);
  expect(screen.getByText(/Lamp: .*„Open workshop“/)).toBeTruthy();
});

it('prefers the new name of a part that stays', () => {
  renderDialog([removed()], { names: { 'channel-1': 'Cabinet light' } });
  expect(screen.getByText(/^Cabinet light:/)).toBeTruthy();
});

it.each([
  ['751-9402', 'DIO1'],
  ['751-9301', 'DO1'],
  [null, 'DO1'],
])('names an unnamed output of a %s as printed on it (%s)', (model, label) => {
  renderDialog([removed()], { appliedNames: {}, model });
  expect(screen.getByText(new RegExp(`^${label}:`))).toBeTruthy();
});
