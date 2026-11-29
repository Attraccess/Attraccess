import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApplyReviewDialog } from './ApplyReviewDialog';

const message =
  "Channel removed. Existing flow references may fail. This channel's command nodes will fail until they are corrected.";

function renderDialog(names: Record<string, string> = {}) {
  const panel = {
    review: { impacts: [{ channelId: 'channel-1', message, references: [{}, {}] }] },
    applied: { snapshot: { logicalChannels: [], physicalPoints: [] }, metadata: { names: { 'channel-1': 'LED' } } },
    configuration: { metadata: { names } },
    live: { enabled: false },
    diagnostics: {},
    busy: false,
    cancelReview: vi.fn(),
    confirmApply: vi.fn(),
  } as unknown as Parameters<typeof ApplyReviewDialog>[0]['panel'];
  return render(<ApplyReviewDialog panel={panel} />);
}

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(cleanup);

it('names a removed channel and says that its command nodes will fail', () => {
  renderDialog();
  expect(screen.getByText(/LED · 2 flow references/)).toBeTruthy();
  expect(screen.getByText(message)).toBeTruthy();
});

it('prefers the new name of a channel that stays', () => {
  renderDialog({ 'channel-1': 'Cabinet LED' });
  expect(screen.getByText(/Cabinet LED · 2 flow references/)).toBeTruthy();
});

it('explains the impact in German', () => {
  useTranslationState.setState({ language: 'de' });
  renderDialog();
  expect(screen.getByText(/Die Befehlsknoten dieses Kanals schlagen fehl/)).toBeTruthy();
});
