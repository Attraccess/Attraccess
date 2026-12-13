import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReleaseDeniedToaster } from './ReleaseDeniedToaster';

type Handler = (event: Record<string, unknown>) => void;
let emit: Handler;
let subscribed: { topic: string; resourceId?: number } | undefined;
const warning = vi.fn();

vi.mock('../../../utils/live-updates', () => ({
  useLiveUpdates: (props: { topic: string; resourceId?: number; onUpdate: Handler }) => {
    subscribed = props;
    emit = props.onUpdate;
  },
}));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => ({ warning }) }));

const denied = (extra: Record<string, unknown> = {}) => ({
  eventType: 'release_denied',
  resourceId: 3,
  reason: 'no_introduction',
  origin: 'reader',
  at: '2026-12-01T10:00:00Z',
  ...extra,
});

beforeEach(() => {
  warning.mockClear();
  render(<ReleaseDeniedToaster resourceId={3} resourceName="Laser" />);
});

describe('ReleaseDeniedToaster', () => {
  it('listens on the owner-only topic, not on the machine stream', () => {
    expect(subscribed?.topic).toBe('release-denied');
    expect(subscribed?.resourceId).toBeUndefined();
  });

  it('speaks to the person about their own card', () => {
    emit(denied());
    expect(warning).toHaveBeenCalledWith({
      title: 'Your card was refused at Laser',
      description: 'You have no introduction for this resource.',
    });
  });

  it('reads an unexpected reason as a plain refusal', () => {
    emit(denied({ reason: 'something_new' }));
    expect(warning.mock.calls[0][0].description).toBe('The start was refused.');
  });

  it('ignores denials at other resources', () => {
    emit(denied({ resourceId: 4 }));
    expect(warning).not.toHaveBeenCalled();
  });

  it('shows duplicates of one reason within 5 seconds once', () => {
    emit(denied());
    emit(denied());
    emit(denied({ reason: 'in_use' }));
    expect(warning).toHaveBeenCalledTimes(2);
  });
});
