import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReleaseDeniedToaster } from './ReleaseDeniedToaster';

type Handler = (event: Record<string, unknown>) => void;
let emit: Handler;
const warning = vi.fn();
let viewerId = 5;

vi.mock('../../../utils/live-updates', () => ({
  useLiveUpdates: (props: { onUpdate: Handler }) => {
    emit = props.onUpdate;
  },
}));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => ({ warning }) }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: viewerId } }) }));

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
  viewerId = 5;
  render(<ReleaseDeniedToaster resourceId={3} resourceName="Laser" />);
});

describe('ReleaseDeniedToaster', () => {
  it('names the card holder when the API sends a name', () => {
    emit(denied({ userId: 9, userName: 'Sara Kim' }));
    expect(warning).toHaveBeenCalledWith({
      title: 'Card denied at Laser',
      description: 'Sara Kim has no introduction for this resource.',
    });
  });

  it('stays anonymous without a name', () => {
    emit(denied());
    expect(warning.mock.calls[0][0].description).toBe('This person has no introduction for this resource.');
  });

  it('speaks to the viewer about their own denial', () => {
    emit(denied({ userId: 5, userName: 'Me' }));
    expect(warning.mock.calls[0][0].description).toBe('You have no introduction for this resource.');
  });

  it('says an unknown card is not registered', () => {
    emit(denied({ reason: 'unknown_card' }));
    expect(warning.mock.calls[0][0].description).toBe('This card is not registered.');
  });

  it('shows duplicates within 5 seconds once and ignores other events', () => {
    emit(denied({ userId: 9, userName: 'Sara' }));
    emit(denied({ userId: 9, userName: 'Sara' }));
    emit({ eventType: 'resource.usage.session_started', resourceId: 3 });
    expect(warning).toHaveBeenCalledTimes(1);
  });
});
