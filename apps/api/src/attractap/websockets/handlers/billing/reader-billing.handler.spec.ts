import { LicenseError } from '../../../../license/license.service';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { BillingTransactionStatus } from '@attraccess/application-models';
import { AttractapEventType } from '../../websocket.types';
import { AttractapBillingHandler } from './billing.handler';
import { ReaderTopUpsService, TOP_UP_CHECK_INTERVAL_MS, TOP_UP_WATCH_MS } from './reader-top-ups.service';

describe('AttractapBillingHandler for readers with capabilities.billing', () => {
  const sumUp = {
    getIsEnabled: jest.fn(),
    getReaders: jest.fn(),
    hasLinkedReaders: jest.fn(),
    topUpWithReader: jest.fn(),
    checkTopUp: jest.fn(),
  };
  const billing = { getBalance: jest.fn(), getConfiguration: jest.fn(), hasRunningSession: jest.fn() };
  const license = { verifyLicense: jest.fn() };
  const users = { findOne: jest.fn() };
  const visibility = { canSee: jest.fn() };
  const guard = { validateResourceAction: jest.fn() };
  const prices = { currency: jest.fn(), pricesOfMachine: jest.fn() };
  const cardSessions = { resume: jest.fn() };

  let handler: AttractapBillingHandler;
  let socket: any;

  const request = (payload: Record<string, unknown>) => ({ payload: { requestId: 5, ...payload } }) as any;
  const payloads = (type: AttractapEventType) =>
    socket.sendMessage.mock.calls
      .map(([message]: any) => message.data)
      .filter((data: any) => data.type === type)
      .map((data: any) => data.payload);
  const signOut = () => {
    socket.state.verifiedUserId = null;
    handler.endReaderSession(socket);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    sumUp.getIsEnabled.mockResolvedValue(true);
    sumUp.hasLinkedReaders.mockResolvedValue(true);
    sumUp.getReaders.mockResolvedValue([
      { id: 'new', name: 'Neu', status: 'processing' },
      { id: 'r1', name: 'Werkstatt', status: 'paired' },
    ]);
    sumUp.topUpWithReader.mockResolvedValue({ id: 77, userId: 7, amount: 2000 });
    sumUp.checkTopUp.mockResolvedValue(BillingTransactionStatus.Pending);
    billing.getBalance.mockResolvedValue(2450);
    billing.getConfiguration.mockResolvedValue({ currency: 'EUR', minorUnit: 2 });
    billing.hasRunningSession.mockResolvedValue(false);
    license.verifyLicense.mockResolvedValue({});
    users.findOne.mockImplementation(async ({ id }: { id: number }) => ({ id, isDisabled: false, billingFactor: 50 }));
    visibility.canSee.mockResolvedValue(true);
    guard.validateResourceAction.mockResolvedValue(true);
    prices.currency.mockResolvedValue({ currency: 'EUR', minorUnit: 2 });
    prices.pricesOfMachine.mockResolvedValue({
      perUsage: 100,
      perMinute: 25,
      perOperatingMinute: 0,
      meters: [],
      items: [],
    });

    handler = new AttractapBillingHandler();
    Object.assign(handler as any, {
      logger: { warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
      sumUpService: sumUp,
      billingService: billing,
      licenseService: license,
      usersService: users,
      rbacService: { getEffectivePermissions: jest.fn().mockResolvedValue(new Set()) },
      listVisibility: visibility,
      resourceActionGuard: guard,
      prices,
      topUps: new ReaderTopUpsService(sumUp as never, billing as never, cardSessions as never),
    });
    socket = {
      id: 's',
      readerId: 42,
      readyState: 1,
      state: { verifiedUserId: 7, billing: true },
      sendMessage: jest.fn().mockResolvedValue(true),
    };
  });

  afterEach(() => jest.useRealTimers());

  describe('balance', () => {
    const balance = async (payload = {}) => {
      await handler.handleGetBalance(socket, request(payload));
      return payloads(AttractapEventType.BILLING_GET_BALANCE);
    };

    it('answers the signed-in person, whatever user the reader names', async () => {
      await expect(balance({ userId: 99 })).resolves.toEqual([
        {
          requestId: 5,
          balance: '24,50 EUR',
          negative: false,
          topUpAvailable: true,
          runningSession: false,
        },
      ]);
      expect(billing.getBalance).toHaveBeenCalledWith(7);
    });

    it('tells a negative balance and a running session', async () => {
      billing.getBalance.mockResolvedValue(-350);
      billing.hasRunningSession.mockResolvedValue(true);

      await expect(balance()).resolves.toMatchObject([{ balance: '-3,50 EUR', negative: true, runningSession: true }]);
    });

    it('sends nothing when somebody else signed in meanwhile', async () => {
      billing.getBalance.mockImplementation(async () => {
        socket.state.verifiedUserId = 8;
        return 2450;
      });

      await expect(balance()).resolves.toEqual([]);
    });

    it.each([
      ['BILLING_NOT_LICENSED', () => license.verifyLicense.mockRejectedValue(new LicenseError('no billing'))],
      ['USER_NOT_AUTHENTICATED', () => (socket.state.verifiedUserId = null)],
      ['USER_NOT_FOUND', () => users.findOne.mockResolvedValue({ id: 7, isDisabled: true })],
      ['BILLING_UNAVAILABLE', () => billing.getConfiguration.mockRejectedValue(new Error('database gone'))],
    ])('answers %s without an amount', async (error, arrange) => {
      arrange();

      await expect(balance()).resolves.toEqual([{ requestId: 5, error }]);
    });
  });

  describe('prices', () => {
    const table = async () => {
      await handler.handleGetPrices(socket, request({ resourceId: 10 }));
      return payloads(AttractapEventType.BILLING_GET_PRICES);
    };

    it('answers the table with the plain prices and the factor', async () => {
      await expect(table()).resolves.toEqual([
        {
          requestId: 5,
          resourceId: 10,
          rows: [
            { kind: 'use', amount: '1,00 EUR' },
            { kind: 'minute', amount: '0,25 EUR' },
          ],
          factor: 50,
        },
      ]);
    });

    it('hides a machine the person may not see', async () => {
      visibility.canSee.mockResolvedValue(false);

      await expect(table()).resolves.toEqual([{ requestId: 5, resourceId: 10, error: 'RESOURCE_NOT_FOUND' }]);
    });

    it('leaves a refused resource to the guard', async () => {
      guard.validateResourceAction.mockResolvedValue(false);

      await expect(table()).resolves.toEqual([]);
    });
  });

  describe('top-up', () => {
    const start = (payload: Record<string, unknown> = {}) =>
      handler.handleStartTopUp(socket, request({ amount: 20, cardSessionId: 'card', ...payload }));
    const answers = () => payloads(AttractapEventType.BILLING_TOPUP_START);
    const results = () => payloads(AttractapEventType.BILLING_TOPUP_RESULT);

    it('starts the payment at the paired terminal and names it', async () => {
      await start();

      expect(sumUp.topUpWithReader).toHaveBeenCalledWith(7, 'r1', 2000);
      expect(answers()).toEqual([{ requestId: 5, topUpId: 77, amount: '20,00 EUR', terminal: 'Werkstatt' }]);
    });

    it.each([
      [0, 20],
      [2, 2000],
      [3, 20_000],
    ])('converts whole units for a currency with %p decimals', async (minorUnit, credits) => {
      billing.getConfiguration.mockResolvedValue({ currency: 'XXX', minorUnit });

      await start();

      expect(sumUp.topUpWithReader).toHaveBeenCalledWith(7, 'r1', credits);
    });

    it.each([0, -5, 1.5, '20', null, 10_000_001])('refuses the amount %p', async (amount) => {
      await start({ amount });

      expect(answers()).toEqual([{ requestId: 5, error: 'INVALID_AMOUNT' }]);
      expect(sumUp.topUpWithReader).not.toHaveBeenCalled();
    });

    it.each([
      ['BILLING_NOT_LICENSED', () => license.verifyLicense.mockRejectedValue(new LicenseError('no billing'))],
      ['SUMUP_NOT_ENABLED', () => sumUp.getIsEnabled.mockResolvedValue(false)],
      ['NO_SUMUP_TERMINALS_AVAILABLE', () => sumUp.getReaders.mockResolvedValue([])],
      ['SUMUP_TOPUP_FAILED', () => sumUp.topUpWithReader.mockRejectedValue(new Error('busy'))],
    ])('answers %s and watches nothing', async (error, arrange) => {
      arrange();

      await start();
      await jest.advanceTimersByTimeAsync(TOP_UP_CHECK_INTERVAL_MS * 2);

      expect(answers()).toEqual([{ requestId: 5, error }]);
      expect(sumUp.checkTopUp).not.toHaveBeenCalled();
    });

    it('starts one payment for two taps', async () => {
      await Promise.all([start(), start(), start({ requestId: 6 })]);

      expect(sumUp.topUpWithReader).toHaveBeenCalledTimes(1);
      expect(answers()).toEqual(
        expect.arrayContaining([
          { requestId: 6, error: 'TOPUP_IN_PROGRESS' },
          expect.objectContaining({ requestId: 5, topUpId: 77 }),
        ]),
      );
      expect(answers()).toHaveLength(2);
    });

    it.each([
      ['a refusal', () => sumUp.topUpWithReader.mockRejectedValueOnce(new Error('busy'))],
      ['a payment', () => undefined],
    ])('starts the next top-up after %s', async (_case, arrange) => {
      arrange();
      await start();
      await start({ requestId: 6 });

      expect(sumUp.topUpWithReader).toHaveBeenCalledTimes(2);
      expect(answers().at(-1)).toMatchObject({ requestId: 6, topUpId: 77 });
    });

    it.each([
      ['signs out', signOut],
      ['makes room for somebody else', () => (socket.state.verifiedUserId = 8)],
    ])('asks for no money when the person %s before the terminal is chosen', async (_case, leave) => {
      const terminals = await sumUp.getReaders();
      sumUp.getReaders.mockImplementation(async () => {
        leave();
        return terminals;
      });
      await start();

      expect(sumUp.topUpWithReader).not.toHaveBeenCalled();
      expect(answers()).toEqual([]);
    });

    it('does not hold up the next person while a terminal leaves the one before without an answer', async () => {
      let answerFirst: (transaction: { id: number }) => void = () => undefined;
      sumUp.topUpWithReader.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)));
      const first = start();
      await jest.advanceTimersByTimeAsync(0);
      socket.state.verifiedUserId = 8;
      let answerSecond: (transaction: { id: number }) => void = () => undefined;
      sumUp.topUpWithReader.mockImplementationOnce(() => new Promise((resolve) => (answerSecond = resolve)));
      const second = start({ requestId: 6 });
      await jest.advanceTimersByTimeAsync(0);
      // The end of the first start leaves the lock of the second one alone.
      answerFirst({ id: 70 });
      await first;
      await start({ requestId: 7 });
      answerSecond({ id: 71 });
      await second;

      expect(sumUp.topUpWithReader).toHaveBeenCalledTimes(2);
      expect(answers()).toEqual([
        { requestId: 7, error: 'TOPUP_IN_PROGRESS' },
        expect.objectContaining({ requestId: 6, topUpId: 71 }),
      ]);
    });

    it('tells the reader once that the payment arrived, with the new balance', async () => {
      await start();
      await jest.advanceTimersByTimeAsync(TOP_UP_CHECK_INTERVAL_MS);
      expect(results()).toEqual([]);

      sumUp.checkTopUp.mockResolvedValue(BillingTransactionStatus.Completed);
      billing.getBalance.mockResolvedValue(4450);
      await jest.advanceTimersByTimeAsync(TOP_UP_CHECK_INTERVAL_MS * 3);

      expect(results()).toEqual([{ topUpId: 77, status: 'paid', amount: '20,00 EUR', balance: '44,50 EUR' }]);
      expect(cardSessions.resume).toHaveBeenCalledWith(socket, 'card', 7);
    });

    it('tells a declined payment without a balance', async () => {
      sumUp.checkTopUp.mockResolvedValue(BillingTransactionStatus.Failed);
      await start();
      await jest.advanceTimersByTimeAsync(TOP_UP_CHECK_INTERVAL_MS);

      expect(results()).toEqual([{ topUpId: 77, status: 'failed', amount: '20,00 EUR' }]);
    });

    it('keeps watching while SumUp does not know the payment yet, and gives up after two minutes', async () => {
      sumUp.checkTopUp.mockRejectedValue(new Error('404'));
      await start();
      await jest.advanceTimersByTimeAsync(TOP_UP_WATCH_MS + TOP_UP_CHECK_INTERVAL_MS * 2);
      const checks = sumUp.checkTopUp.mock.calls.length;
      expect(checks).toBeGreaterThan(30);

      await jest.advanceTimersByTimeAsync(TOP_UP_WATCH_MS);
      expect(sumUp.checkTopUp).toHaveBeenCalledTimes(checks);
      expect(results()).toEqual([]);
    });

    it('still tells a payment that arrives as the two minutes of the reader end', async () => {
      await start();
      await jest.advanceTimersByTimeAsync(120_000);
      sumUp.checkTopUp.mockResolvedValue(BillingTransactionStatus.Completed);
      await jest.advanceTimersByTimeAsync(TOP_UP_CHECK_INTERVAL_MS);

      expect(results()).toMatchObject([{ topUpId: 77, status: 'paid' }]);
    });

    it.each([
      ['the person signs out', signOut],
      ['somebody else signs in', () => (socket.state.verifiedUserId = 8)],
      ['the connection closes', () => (socket.readyState = 3)],
    ])('sends no result after %s', async (_case, leave) => {
      await start();
      leave();
      sumUp.checkTopUp.mockResolvedValue(BillingTransactionStatus.Completed);
      await jest.advanceTimersByTimeAsync(TOP_UP_WATCH_MS);

      expect(results()).toEqual([]);
    });

    it('sends no result when the person signs out during the check', async () => {
      sumUp.checkTopUp.mockImplementation(async () => {
        signOut();
        return BillingTransactionStatus.Completed;
      });
      await start();
      await jest.advanceTimersByTimeAsync(TOP_UP_WATCH_MS);

      expect(results()).toEqual([]);
    });

    it('does not watch a payment whose person signed out while it was started', async () => {
      sumUp.topUpWithReader.mockImplementation(async () => {
        signOut();
        return { id: 77 };
      });
      await start();
      await jest.advanceTimersByTimeAsync(TOP_UP_WATCH_MS);

      expect(answers()).toEqual([]);
      expect(sumUp.checkTopUp).not.toHaveBeenCalled();
    });
  });
});
