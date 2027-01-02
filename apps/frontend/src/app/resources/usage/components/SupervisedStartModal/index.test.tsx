import '@testing-library/jest-dom/vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SupervisedStartModal } from './index';

const license = vi.hoisted(() => ({ attractap: 'licensed' }));
const { requestMutate, apiErrorToast, invalidate, ApiErrorMock, candidates } = vi.hoisted(() => {
  class ApiErrorMock extends Error {
    status: number;
    body: unknown;
    constructor(status: number, body?: unknown) {
      super('api error');
      this.status = status;
      this.body = body;
    }
  }
  return {
    requestMutate: vi.fn(),
    apiErrorToast: vi.fn(),
    invalidate: vi.fn(),
    ApiErrorMock,
    candidates: {
      value: [
        { userId: 2, username: 'alice', role: 'introducer' },
        { userId: 1, username: 'me', role: 'introducer' },
        { userId: 3, username: 'marcel', role: 'maintainer' },
      ],
    },
  };
});

vi.mock('../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: license.attractap, refusal: null }),
}));

vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, username: 'me' }, hasPermission: () => true }),
}));

vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ apiError: apiErrorToast }),
}));

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: invalidate }) }));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
    AttraccessUser: ({ user }: { user: { username: string } }) => <div>{user.username}</div>,
  }))()),
}));

vi.mock('@attraccess/react-query-client', () => ({
  ApiError: ApiErrorMock,
  useGetNetworkRestrictionStatusKey: 'network-status',
  ResourceIntroducerType: { INTRODUCER: 'introducer', MAINTAINER: 'maintainer' },
  useResourceIntroducersGetNames: () => ({
    isLoading: false,
    data: candidates.value,
  }),
  useResourceUsageRequestSupervisedSession: () => ({ mutate: requestMutate }),
  useGetReaders: () => ({
    data: [
      // Attached to this resource.
      {
        id: 5,
        name: 'Workshop reader',
        resources: [{ id: 42 }],
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: true, cardRelay: true } },
      },
      // Elsewhere in the building — offered behind the disclosure.
      {
        id: 6,
        name: 'Lobby reader',
        resources: [{ id: 7 }],
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: true, cardRelay: true } },
      },
      // No display, so it cannot run the supervision screen at all.
      {
        id: 7,
        name: 'Lite reader',
        resources: [{ id: 42 }],
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: false, cardRelay: true } },
      },
      // Firmware before 2.0.0 does not relay cards; the server refuses it.
      {
        id: 8,
        name: 'Old firmware reader',
        resources: [{ id: 42 }],
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: true, cardRelay: false } },
      },
    ],
  }),
}));

const getLastCallbacks = () => requestMutate.mock.calls[requestMutate.mock.calls.length - 1][1];

describe('SupervisedStartModal', () => {
  beforeEach(() => {
    requestMutate.mockClear();
    apiErrorToast.mockClear();
    license.attractap = 'licensed';
    candidates.value = [
      { userId: 2, username: 'alice', role: 'introducer' },
      { userId: 1, username: 'me', role: 'introducer' },
      { userId: 3, username: 'marcel', role: 'maintainer' },
    ];
  });

  function renderModal(onApproved = vi.fn()) {
    return render(
      <SupervisedStartModal
        isOpen={true}
        onClose={vi.fn()}
        resourceId={42}
        requestBody={{ notes: 'hi' }}
        onApproved={onApproved}
      />,
    );
  }

  it('lists authorized supervisors and excludes the requester', () => {
    renderModal();
    expect(screen.getByText('alice')).toBeInTheDocument();
    // The requester (id 1) must not be offered as a supervisor.
    expect(screen.queryByText('me')).not.toBeInTheDocument();
    expect(screen.queryByText('marcel')).not.toBeInTheDocument();
  });

  it('mentions no Attractap while the module is missing', () => {
    license.attractap = 'missing';
    renderModal();

    expect(screen.getByText('alice')).toBeInTheDocument();
    expect(screen.getByText('select.descriptionWithoutReaders')).toBeInTheDocument();
    expect(screen.queryByText('select.description')).not.toBeInTheDocument();
    expect(screen.queryByText('Workshop reader')).not.toBeInTheDocument();
  });

  it('does not offer a reader when no introducer is available', () => {
    candidates.value = [{ userId: 3, username: 'marcel', role: 'maintainer' }];

    renderModal();

    expect(screen.getByText('select.empty')).toBeInTheDocument();
    expect(screen.queryByText('Workshop reader')).not.toBeInTheDocument();
  });

  it('requests supervision for the selected supervisor and waits', async () => {
    renderModal();
    await userEvent.click(screen.getByText('alice'));

    expect(requestMutate).toHaveBeenCalledWith(
      { path: { resourceId: 42 }, body: { notes: 'hi', supervisorUserId: 2 } },
      expect.any(Object),
    );
    expect(screen.getByText('waiting.description')).toBeInTheDocument();
  });

  it('shows the timeout state on a 408 and allows retry', async () => {
    renderModal();
    await userEvent.click(screen.getByText('alice'));

    act(() => getLastCallbacks().onError(new ApiErrorMock(408)));
    expect(screen.getByText('timeout.description')).toBeInTheDocument();

    await userEvent.click(screen.getByText('retry'));
    expect(screen.getByText('select.description')).toBeInTheDocument();
  });

  it('shows the rejected state on a 403', async () => {
    renderModal();
    await userEvent.click(screen.getByText('alice'));

    act(() => getLastCallbacks().onError(new ApiErrorMock(403)));
    expect(screen.getByText('rejected.description')).toBeInTheDocument();
  });

  it('treats a network restriction refusal as an error of the request, not a rejection', async () => {
    renderModal();
    await userEvent.click(screen.getByText('alice'));

    const refusal = new ApiErrorMock(403, { message: 'NETWORK_RESTRICTED', code: 'NETWORK_RESTRICTED' });
    act(() => getLastCallbacks().onError(refusal));
    expect(screen.queryByText('rejected.description')).not.toBeInTheDocument();
    expect(apiErrorToast).toHaveBeenCalledWith(expect.objectContaining({ error: refusal, baseTranslationKey: 'api' }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['network-status'] });
  });

  it('says that a device kept the approved session from starting, not that the request failed', async () => {
    renderModal();
    await userEvent.click(screen.getByText('alice'));

    const body = { code: 'DEVICE_ACTION_FAILED', failureKind: 'transport-dispatch', deviceName: 'Saw plug' };
    act(() => getLastCallbacks().onError(new ApiErrorMock(503, body)));

    expect(screen.getByRole('alert')).toHaveTextContent('start.title');
    expect(screen.getByRole('alert')).toHaveTextContent('start.noAnswer.named');
    expect(screen.queryByText('error.description')).not.toBeInTheDocument();
    expect(apiErrorToast).not.toHaveBeenCalled();
  });

  it('calls onApproved when the supervisor approves', async () => {
    const onApproved = vi.fn();
    renderModal(onApproved);
    await userEvent.click(screen.getByText('alice'));

    const session = { id: 99 };
    act(() => getLastCallbacks().onSuccess(session));
    expect(onApproved).toHaveBeenCalledWith(session);
  });

  describe('reader authentication (ATT-816)', () => {
    it("offers the resource's own readers and hides display-less ones", () => {
      renderModal();

      expect(screen.getByText('Workshop reader')).toBeInTheDocument();
      // Attached to this resource, but has no screen to run the supervision flow on.
      expect(screen.queryByText('Lite reader')).not.toBeInTheDocument();
    });

    it('hides readers on firmware before 2.0.0, which the server refuses', () => {
      renderModal();
      expect(screen.queryByText('Old firmware reader')).not.toBeInTheDocument();
    });

    it('puts readers belonging to other resources behind a disclosure', async () => {
      renderModal();

      // The accordion keeps its panel mounted, so assert on visibility rather than presence.
      expect(screen.getByText('Lobby reader')).not.toBeVisible();

      await userEvent.click(screen.getByText('select.otherReaders'));
      expect(screen.getByText('Lobby reader')).toBeVisible();
    });

    it('requests supervision at the selected reader and names it while waiting', async () => {
      renderModal();
      await userEvent.click(screen.getByText('Workshop reader'));

      expect(requestMutate).toHaveBeenCalledWith(
        { path: { resourceId: 42 }, body: { notes: 'hi', readerId: 5 } },
        expect.any(Object),
      );
      expect(screen.getByText('waiting.atReader')).toBeInTheDocument();
    });

    it('distinguishes an unusable reader from a supervisor declining', async () => {
      renderModal();
      await userEvent.click(screen.getByText('Workshop reader'));

      // 409: the reader is busy with another flow — not a rejection.
      act(() => getLastCallbacks().onError(new ApiErrorMock(409)));
      expect(screen.getByText('error.description')).toBeInTheDocument();
      expect(screen.queryByText('rejected.description')).not.toBeInTheDocument();
    });

    it('says why the reader was refused', async () => {
      renderModal();
      await userEvent.click(screen.getByText('Workshop reader'));

      const error = new ApiErrorMock(409);
      act(() => getLastCallbacks().onError(error));
      expect(apiErrorToast).toHaveBeenCalledWith(expect.objectContaining({ error, baseTranslationKey: 'api' }));
    });

    it('does not toast a declined or timed-out request', async () => {
      renderModal();
      await userEvent.click(screen.getByText('Workshop reader'));
      act(() => getLastCallbacks().onError(new ApiErrorMock(403)));
      act(() => getLastCallbacks().onError(new ApiErrorMock(408)));
      expect(apiErrorToast).not.toHaveBeenCalled();
    });
  });
});
