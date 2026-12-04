import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGetResourceMeteringLive, useResourceUsageGetActiveSession } from '@attraccess/react-query-client';
import { LiveSessionBilling } from './LiveSessionBilling';
import en from './en.json';

vi.mock('@attraccess/react-query-client', () => ({
  useGetResourceMeteringLive: vi.fn(),
  useGetRunningPartBilling: () => ({ data: undefined, isError: false }),
  useResourceUsageGetActiveSession: vi.fn(),
}));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 }, hasPermission: () => false }),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (async () => {
    // Every component resolves its own English strings, plurals by `count`.
    const resolve = (translations: Record<string, unknown>, key: string, count: unknown): string | undefined => {
      const value = key
        .split('.')
        .reduce<unknown>(
          (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
          translations,
        );
      if (value && typeof value === 'object') return (value as Record<string, string>)[count === 1 ? 'one' : 'many'];
      return value as string | undefined;
    };
    return {
      useTranslations: ({ en }: { en: Record<string, unknown> }) => ({
        t: (key: string, params?: Record<string, string | number>) =>
          Object.entries(params ?? {}).reduce(
            (out, [name, value]) => out.replaceAll(`{{${name}}}`, String(value)),
            resolve(en, key, params?.count) ?? key,
          ),
      }),
      useTranslationState: () => ({ language: 'en' }),
      useNumberFormatter: () => (value: number) => String(value),
    };
  })()),
}));

const props = { resourceId: 7, currency: 'EUR', minorUnit: 2, dlClass: '', valueClass: '' };

/** My own session (the API gives its user the billing factor; null is a legacy session) unless overridden. */
function mock(usage: object | null, live: object | null) {
  vi.mocked(useResourceUsageGetActiveSession).mockReturnValue({
    data: {
      usage: usage ? { id: 10, userId: 1, user: { id: 1, username: 'Alex' }, billingFactor: null, ...usage } : null,
    },
  } as ReturnType<typeof useResourceUsageGetActiveSession>);
  vi.mocked(useGetResourceMeteringLive).mockReturnValue({
    data: {
      meters: live
        ? [
            {
              id: 1,
              name: 'Renamed meter',
              creditsPerUnit: 100,
              session: { sessionId: 'retained', usageId: 10, meterName: 'Heartbeats', creditsPerUnit: 30, ...live },
            },
          ]
        : [],
    },
  } as ReturnType<typeof useGetResourceMeteringLive>);
}

describe('LiveSessionBilling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-28T10:03:30Z'));
  });

  it('renders nothing without a running session', () => {
    mock(null, null);
    const { container } = render(<LiveSessionBilling {...props} />);
    expect(container).toBeEmptyDOMElement();
  });

  describe('parallel sessions', () => {
    // I (user 1) run session 10 next to user 2's earlier session 5; the meter belongs to whoever holds it.
    function parallel(meterSession: object | null) {
      vi.mocked(useResourceUsageGetActiveSession).mockReturnValue({
        data: {
          usage: { id: 5, userId: 2, startTime: '2026-09-28T10:00:00Z' },
          usages: [
            { id: 5, userId: 2, startTime: '2026-09-28T10:00:00Z' },
            {
              id: 10,
              userId: 1,
              user: { id: 1, username: 'Alex' },
              billingFactor: null,
              startTime: '2026-09-28T10:01:00Z',
              creditsPerUsage: 100,
              meterRates: [{ meterId: 1, name: 'Heartbeats', creditsPerUnit: 30 }],
            },
          ],
          maxParallelSessions: 3,
        },
      } as unknown as ReturnType<typeof useResourceUsageGetActiveSession>);
      vi.mocked(useGetResourceMeteringLive).mockReturnValue({
        data: { meters: [{ id: 1, name: 'Heartbeats', creditsPerUnit: 30, session: meterSession }] },
      } as unknown as ReturnType<typeof useGetResourceMeteringLive>);
    }

    it('estimates my bill without the meter that another running session holds', () => {
      parallel({ sessionId: 's5', usageId: 5, meterName: 'Heartbeats', creditsPerUnit: 30, chargeCredits: 900 });
      render(<LiveSessionBilling {...props} />);
      expect(screen.getByText('1 EUR')).toBeInTheDocument();
      expect(screen.queryByText(en.live.estimateWaiting)).not.toBeInTheDocument();
      expect(screen.queryByText('Heartbeats')).not.toBeInTheDocument();
    });

    it('does not wait for a meter reading once the holder ended and my session has no meter session', () => {
      parallel({ sessionId: null, usageId: 10, meterName: 'Heartbeats', creditsPerUnit: 30, chargeCredits: null });
      render(<LiveSessionBilling {...props} />);
      expect(screen.getByText('1 EUR')).toBeInTheDocument();
      expect(screen.queryByText(en.live.estimateWaiting)).not.toBeInTheDocument();
    });

    it('still waits for the reading of a meter session that is my own', () => {
      parallel({ sessionId: 's10', usageId: 10, meterName: 'Heartbeats', creditsPerUnit: 30, chargeCredits: null });
      render(<LiveSessionBilling {...props} />);
      expect(screen.getByText(en.live.estimateWaiting)).toBeInTheDocument();
    });
  });

  // ATT-1449: the API leaves the billing factor of someone else's session out unless the viewer may see it.
  describe("someone else's session", () => {
    const theirs = {
      userId: 2,
      user: { id: 2, username: 'Bo' },
      startTime: '2026-09-28T10:00:00Z',
      creditsPerUsage: 100,
    };

    it('shows no estimate without its billing factor, never one with the 100 fallback', () => {
      mock(null, null);
      // No billingFactor key at all, as the API answers a viewer who may not see it.
      vi.mocked(useResourceUsageGetActiveSession).mockReturnValue({
        data: { usage: { id: 10, ...theirs } },
      } as unknown as ReturnType<typeof useResourceUsageGetActiveSession>);
      render(<LiveSessionBilling {...props} />);
      expect(screen.getByText(en.live.sessionTime)).toBeInTheDocument();
      expect(document.querySelector('[data-cy="live-bill-estimate"]')).toBeNull();
      expect(screen.queryByText('1 EUR')).not.toBeInTheDocument();
    });

    it('shows the estimate when the viewer was given its billing factor', () => {
      mock({ ...theirs, billingFactor: 50 }, null);
      render(<LiveSessionBilling {...props} />);
      expect(screen.getByText('0.5 EUR')).toBeInTheDocument();
    });
  });

  it('renders nothing for a redacted session that has no user', () => {
    mock({ startTime: '2026-09-28T10:00:00Z', user: undefined }, null);
    vi.mocked(useGetResourceMeteringLive).mockReturnValue({
      data: { meters: [{ id: 1, name: 'Heartbeats', creditsPerUnit: 30, session: null }] },
    } as unknown as ReturnType<typeof useGetResourceMeteringLive>);
    const { container } = render(<LiveSessionBilling {...props} />);
    expect(container).toBeEmptyDOMElement();
    expect(useGetResourceMeteringLive).toHaveBeenCalledWith(
      { path: { resourceId: 7 } },
      undefined,
      expect.objectContaining({ enabled: false }),
    );
  });

  it('shows only my own session on a machine with parallel sessions', () => {
    mock(null, null);
    vi.mocked(useResourceUsageGetActiveSession).mockReturnValue({
      data: {
        usage: { id: 5, userId: 2, startTime: '2026-09-28T10:00:00Z' },
        usages: [{ id: 5, userId: 2, startTime: '2026-09-28T10:00:00Z' }],
        maxParallelSessions: 3,
      },
    } as ReturnType<typeof useResourceUsageGetActiveSession>);
    const { container } = render(<LiveSessionBilling {...props} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the live meter value, the exact energy cost and an estimate of the whole bill', () => {
    mock(
      {
        startTime: '2026-09-28T10:00:00Z',
        creditsPerUsage: 100,
        sessionDurationCreditsPerMinute: 10,
        billingFactor: 100,
      },
      { latestValue: '1.5', chargeCredits: 45, latestObservedAt: '2026-09-28T10:03:00Z' },
    );
    render(<LiveSessionBilling {...props} />);

    expect(screen.getByText('1.5')).toBeInTheDocument();
    // energy 45 minor units => 0.45
    expect(screen.getByText('0.45 EUR')).toBeInTheDocument();
    // 100 + 10 * ceil(3.5 min) + 45 = 185 minor units => 1.85
    expect(screen.getByText('1.85 EUR')).toBeInTheDocument();
    expect(screen.getByText('0:03:30')).toBeInTheDocument();
  });

  it('applies the usage billing factor to the estimate', () => {
    mock(
      {
        startTime: '2026-09-28T10:00:00Z',
        creditsPerUsage: 0,
        sessionDurationCreditsPerMinute: 0,
        billingFactor: 50,
      },
      { latestValue: '1.5', chargeCredits: 45, latestObservedAt: null },
    );
    render(<LiveSessionBilling {...props} />);
    // Settlement rounds the discount: 45 - round(45 * 50 / 100) = 22 minor units.
    expect(screen.getByText('0.22 EUR')).toBeInTheDocument();
  });

  it('does not combine meter readings from another usage with the displayed bill', () => {
    mock(
      { id: 10, startTime: '2026-09-28T10:00:00Z', creditsPerUsage: 100 },
      { usageId: 11, latestValue: '1.5', chargeCredits: 45 },
    );
    render(<LiveSessionBilling {...props} />);
    expect(screen.queryByText('Heartbeats')).not.toBeInTheDocument();
    expect(screen.queryByText('1.5')).not.toBeInTheDocument();
    expect(screen.getByText(en.live.estimateWaiting)).toBeInTheDocument();
  });

  it('preserves every cent in large captured rates', () => {
    mock(
      { startTime: '2026-09-28T10:00:00Z' },
      { creditsPerUnit: Number.MAX_SAFE_INTEGER, latestValue: '0', chargeCredits: 0 },
    );
    render(<LiveSessionBilling {...props} />);
    expect(screen.getByText('90,071,992,547,409.91 EUR per measured value')).toBeInTheDocument();
  });

  it('uses the captured name and rate after a meter is renamed and repriced', () => {
    mock({ startTime: '2026-09-28T10:00:00Z' }, { latestValue: '0', chargeCredits: 0, creditsPerUnit: 0 });
    render(<LiveSessionBilling {...props} />);
    expect(screen.getByText('Heartbeats')).toBeInTheDocument();
    expect(screen.getByText('Heartbeats session rate')).toBeInTheDocument();
    expect(screen.getByText('0 EUR per measured value')).toBeInTheDocument();
    expect(screen.queryByText('Renamed meter')).not.toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  it('shows captured free-meter terms and unavailable evidence when initialization was skipped', () => {
    mock(
      { startTime: '2026-09-28T10:00:00Z' },
      { sessionId: null, creditsPerUnit: 0, latestValue: null, chargeCredits: null },
    );
    render(<LiveSessionBilling {...props} />);
    expect(screen.getByText('Heartbeats')).toBeInTheDocument();
    expect(screen.getByText('Heartbeats session rate')).toBeInTheDocument();
    expect(screen.getByText('0 EUR per measured value')).toBeInTheDocument();
    expect(screen.getByText('Reading unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Renamed meter')).not.toBeInTheDocument();
    expect(screen.queryByText(en.live.meterWaiting)).not.toBeInTheDocument();
    expect(screen.queryByText(en.live.estimate)).not.toBeInTheDocument();
  });

  it('matches exact settlement for a large charge at a half-credit boundary', () => {
    mock(
      { startTime: '2026-09-28T10:00:00Z', billingFactor: 50 },
      {
        latestValue: '9007199254740991',
        chargeCredits: Number.MAX_SAFE_INTEGER,
      },
    );
    render(<LiveSessionBilling {...props} minorUnit={0} />);
    expect(screen.getByText('4,503,599,627,370,495 EUR')).toBeInTheDocument();
  });

  it('shows an unavailable estimate when the combined meter charges exceed the supported range', () => {
    mock(
      { startTime: '2026-09-28T10:00:00Z', creditsPerUsage: 1 },
      {
        latestValue: '9007199254740991',
        chargeCredits: Number.MAX_SAFE_INTEGER,
      },
    );
    render(<LiveSessionBilling {...props} />);
    expect(screen.getByText(en.live.estimateUnavailable)).toBeInTheDocument();
  });

  it('says it is waiting for the first reading instead of showing a zero', () => {
    mock(
      {
        startTime: '2026-09-28T10:00:00Z',
        creditsPerUsage: 0,
        sessionDurationCreditsPerMinute: 0,
        billingFactor: 100,
      },
      { latestValue: null, chargeCredits: null, latestObservedAt: null },
    );
    render(<LiveSessionBilling {...props} />);
    expect(screen.getByText(en.live.meterWaiting)).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    expect(screen.getByText(en.live.estimateWaiting)).toBeInTheDocument();
    expect(screen.queryByText('0 EUR')).not.toBeInTheDocument();
  });

  it('keeps the aggregate unavailable until the live response arrives', () => {
    mock({ startTime: '2026-09-28T10:00:00Z', creditsPerUsage: 100 }, null);
    vi.mocked(useGetResourceMeteringLive).mockReturnValue({
      data: undefined,
    } as ReturnType<typeof useGetResourceMeteringLive>);
    render(<LiveSessionBilling {...props} />);
    expect(screen.getByText(en.live.estimateWaiting)).toBeInTheDocument();
    expect(screen.queryByText('1 EUR')).not.toBeInTheDocument();
  });

  it('keeps the estimate visible while paid captured meters have not loaded', () => {
    mock(
      {
        startTime: '2026-09-28T10:00:00Z',
        meterRates: [{ meterId: 1, name: 'Heartbeats', creditsPerUnit: 30 }],
      },
      null,
    );
    render(<LiveSessionBilling {...props} />);
    expect(screen.getByText(en.live.estimateWaiting)).toBeInTheDocument();
  });

  it('keeps the base estimate available when only a free meter reading is unavailable', () => {
    mock(
      { startTime: '2026-09-28T10:00:00Z', creditsPerUsage: 100 },
      { sessionId: null, creditsPerUnit: 0, latestValue: null, chargeCredits: null },
    );
    render(<LiveSessionBilling {...props} />);
    expect(screen.getByText('Reading unavailable')).toBeInTheDocument();
    expect(screen.getByText('1 EUR')).toBeInTheDocument();
    expect(screen.queryByText(en.live.estimateWaiting)).not.toBeInTheDocument();
  });

  it('queries tracking-only meters during a session', () => {
    mock(
      {
        startTime: '2026-09-28T10:00:00Z',
        creditsPerUsage: 5,
        sessionDurationCreditsPerMinute: 1,
      },
      null,
    );
    render(<LiveSessionBilling {...props} />);
    expect(useGetResourceMeteringLive).toHaveBeenCalledWith(
      { path: { resourceId: 7 } },
      undefined,
      expect.objectContaining({ enabled: true }),
    );
    expect(screen.queryByText(en.live.meter)).not.toBeInTheDocument();
  });

  describe('shared meters', () => {
    function shared(own: object) {
      vi.mocked(useResourceUsageGetActiveSession).mockReturnValue({
        data: {
          usage: { id: 5, userId: 2, startTime: '2026-09-28T10:00:00Z' },
          usages: [
            { id: 5, userId: 2, startTime: '2026-09-28T10:00:00Z' },
            { id: 10, userId: 1, user: { id: 1, username: 'Alex' }, startTime: '2026-09-28T10:01:00Z' },
          ],
          maxParallelSessions: 3,
        },
      } as unknown as ReturnType<typeof useResourceUsageGetActiveSession>);
      const base = { sessionId: 's', meterName: 'Energy', creditsPerUnit: 30 };
      vi.mocked(useGetResourceMeteringLive).mockReturnValue({
        data: {
          meters: [
            {
              id: 1,
              name: 'Energy',
              creditsPerUnit: 30,
              session: { ...base, usageId: 5, latestValue: '2.4', chargeCredits: 72 },
              sessions: [
                { ...base, usageId: 5, latestValue: '2.4', chargeCredits: 72 },
                { ...base, usageId: 10, ...own },
              ],
            },
          ],
        },
      } as unknown as ReturnType<typeof useGetResourceMeteringLive>);
    }

    it('shows my share of the meter, marked provisional while a segment is open', () => {
      shared({ latestValue: '0.8', chargeCredits: 24, shared: true, provisional: true });
      render(<LiveSessionBilling {...props} />);
      expect(screen.getByText(/0\.8 — your share|0,8 — your share/)).toBeInTheDocument();
      expect(screen.getByText(en.live.provisional)).toBeInTheDocument();
      expect(screen.getByText('Energy: your share of the cost so far')).toBeInTheDocument();
      expect(screen.getAllByText('0.24 EUR').length).toBeGreaterThan(0);
    });

    it('shows my share against the total so far and the segments, with the open one provisional', () => {
      const segment = (startedAt: string, endedAt: string, participants: number, share: string) => ({
        startedAt,
        endedAt,
        participants,
        totalQuantity: '0.6',
        totalCredits: 18,
        shareQuantity: share,
        shareCredits: 18 / participants,
      });
      shared({
        latestValue: '0.8',
        chargeCredits: 24,
        shared: true,
        provisional: true,
        segments: [
          segment('2026-09-28T10:01:00Z', '2026-09-28T10:02:00Z', 2, '0.3'),
          segment('2026-09-28T10:02:00Z', '2026-09-28T10:03:30Z', 1, '0.5'),
        ],
      });
      render(<LiveSessionBilling {...props} />);
      expect(screen.getByText(/0\.8 — your share of 1\.2 so far/)).toBeInTheDocument();
      expect(screen.getByText(en.live.provisional)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Breakdown: Energy' }));
      expect(document.querySelectorAll('[data-cy="allocation-segment"]')).toHaveLength(2);
      expect(screen.getByText('now')).toBeInTheDocument();
      expect(screen.getByText('(provisional)')).toBeInTheDocument();
      expect(
        screen.getByText(/^2 people · total 0\.6 \(0\.18 EUR\) · your share 0\.3 \(0\.09 EUR\)$/),
      ).toBeInTheDocument();
    });

    it('drops the provisional marker once the share is final', () => {
      shared({ latestValue: '0.8', chargeCredits: 24, shared: true, provisional: false });
      render(<LiveSessionBilling {...props} />);
      expect(screen.getByText(/ — your share/)).toBeInTheDocument();
      expect(screen.queryByText(en.live.provisional)).not.toBeInTheDocument();
    });
  });
});
