import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApplyReviewDialog } from './ApplyReviewDialog';

const message =
  "Channel removed. Existing flow references may fail. This channel's command nodes will fail until they are corrected.";

const reference = (flowId: number, flowName: string | null, resourceId: number | null = 4) => ({
  flowId,
  flowName,
  resourceId,
  nodeId: 'n',
  nodeType: 'output.device.control',
});
const usedBy = [reference(1, 'Power'), reference(1, 'Power'), reference(2, 'Night shift', null), reference(3, null)];

const relay = {
  logicalChannels: [{ id: 'relay', physicalPointId: 'do1', capabilities: ['output'] }],
  physicalPoints: [{ id: 'do1', hardwareProfile: '751-9301', channel: 0 }],
};

function renderDialog(
  names: Record<string, string> = {},
  references: object[] = usedBy,
  model: string | null = null,
  snapshot: object = { logicalChannels: [], physicalPoints: [] },
) {
  const panel = {
    review: { impacts: [{ channelId: 'channel-1', message, references }] },
    applied: { snapshot, metadata: { names: { 'channel-1': 'LED', relay: 'Laser' } } },
    configuration: { metadata: { names } },
    live: { enabled: false },
    diagnostics: {},
    busy: false,
    cancelReview: vi.fn(),
    confirmApply: vi.fn(),
  } as unknown as Parameters<typeof ApplyReviewDialog>[0]['panel'];
  return render(<ApplyReviewDialog panel={panel} model={model} />);
}

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(cleanup);

it('names a removed channel and says that its command nodes will fail', () => {
  renderDialog();
  expect(screen.getByText(/^LED · used by Power, Night shift \(global\), #3$/)).toBeTruthy();
  expect(screen.getByText(/affect 1 configured channel\./)).toBeTruthy();
  expect(screen.getByText(message)).toBeTruthy();
});

it('prefers the new name of a channel that stays', () => {
  renderDialog({ 'channel-1': 'Cabinet LED' });
  expect(screen.getByText(/Cabinet LED · used by Power/)).toBeTruthy();
});

it('says when no flow uses a changed channel', () => {
  renderDialog({}, []);
  expect(screen.getByText(/LED · no flow uses it/)).toBeTruthy();
});

it('explains the impact in German', () => {
  useTranslationState.setState({ language: 'de' });
  renderDialog();
  expect(screen.getByText(/Die Befehlsknoten dieses Kanals schlagen fehl/)).toBeTruthy();
});

it.each([
  ['751-9402', 'DIO1'],
  ['751-9301', 'DO1'],
  [null, 'DO1'],
])('names the output terminal of a %s as printed on it (%s)', (model, label) => {
  renderDialog({}, usedBy, model, relay);
  expect(screen.getByText(new RegExp(`^${label} · Laser:`))).toBeTruthy();
});
