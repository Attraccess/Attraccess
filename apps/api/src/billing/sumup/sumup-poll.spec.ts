import {
  APIConnectionError,
  APITimeoutError,
  AuthenticationError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
} from '@sumup/sdk';
import { BillingTransactionRecord, BillingTransactionStatus } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import { SumupTransactionEventType } from '../dto/sumup/sumup-transaction-callback.dto';
import { FakeBillingLedgerStore } from '../testing/billing-store.fakes';
import { registerSumUpServiceFixture } from './service.test-fixture';
import { SUMUP_TOPUP_TRANSACTION_PREFIX } from './sumup.service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = new Date('2026-12-23T12:00:00.000Z').getTime();
const { Pending, Failed, Completed } = BillingTransactionStatus;

const notFound = () => new NotFoundError(404, null, new Response());

describe('SumUpService pending top-up poll', () => {
  const fixture = registerSumUpServiceFixture();
  let ledger: FakeBillingLedgerStore;

  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    fixture.withApiKey();
    ledger = new FakeBillingLedgerStore();
    const store = fixture.ledgerStore;
    // Copies, as the database gives them: a row somebody else changes meanwhile stays as it was read.
    store.listPendingTransactionsByReferencePrefix.mockImplementation(async (prefix: string) =>
      (await ledger.listPendingTransactionsByReferencePrefix(prefix)).map((row) => ({ ...row })),
    );
    store.updateTransactionStatus.mockImplementation((id: number, from: never, to: never) =>
      ledger.updateTransactionStatus(id, from, to),
    );
    const copy = (row: BillingTransactionRecord | null) => row && { ...row };
    store.findTransactionByExternalReference.mockImplementation(async (reference: string) =>
      copy(await ledger.findTransactionByExternalReference(reference)),
    );
    store.findTransactionRecord.mockImplementation(async (id: number) => copy(await ledger.findTransactionRecord(id)));
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const topUp = async (reference: string, age: number) => {
    const record = await ledger.insertTransaction({
      userId: 1,
      amount: 500,
      status: Pending,
      externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}:${reference}`,
    });
    record.createdAt = new Date(Date.now() - age);
    return record;
  };
  const poll = () => fixture.service.processPendingTransactions();
  const asked = () => fixture.mockTransactionsGet.mock.calls.map((call) => call[1].client_transaction_id);
  const audited = () => fixture.mockAuditService.record.mock.calls.map(([event]) => event.details);
  /** Holds the next lookup until the test answers it. */
  const holdLookup = () => {
    let settle!: { resolve: (value: unknown) => void; reject: (error: Error) => void };
    fixture.mockTransactionsGet.mockReturnValueOnce(new Promise((resolve, reject) => (settle = { resolve, reject })));
    return settle;
  };
  const webhook = (reference: string) =>
    fixture.service.handleTransactionCallback({
      event_type: SumupTransactionEventType.SoloTransactionUpdated,
      payload: { client_transaction_id: reference },
    });

  describe('expiry', () => {
    it.each([
      ['23 hours', 23 * HOUR],
      ['exactly 24 hours', 24 * HOUR],
    ])('keeps a top-up SumUp does not know at %s', async (_case, age) => {
      const record = await topUp('a', age);
      fixture.mockTransactionsGet.mockRejectedValue(notFound());

      await poll();

      expect(asked()).toEqual(['a']);
      expect(record.status).toBe(Pending);
      expect(fixture.mockAuditService.record).not.toHaveBeenCalled();
    });

    it('fails it right after 24 hours', async () => {
      const record = await topUp('a', 24 * HOUR + 1);
      fixture.mockTransactionsGet.mockRejectedValue(notFound());

      await poll();

      expect(record.status).toBe(Failed);
    });

    it('leaves expiring to the poll: the webhook and a waiting reader do not', async () => {
      const record = await topUp('a', 25 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValue(notFound());

      await expect(webhook('a')).rejects.toThrow(NotFoundError);
      await expect(fixture.service.checkTopUp(record.id)).rejects.toThrow(NotFoundError);

      expect(record.status).toBe(Pending);
    });

    it('fails it after a day, with a live update, an audit event and a log line', async () => {
      const log = jest.spyOn(Logger.prototype, 'log');
      const record = await topUp('a', 25 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValue(notFound());

      await poll();

      expect(record.status).toBe(Failed);
      expect(fixture.liveNotificationsService.notifyTransactionUpdate).toHaveBeenCalledTimes(1);
      expect(audited()).toEqual([
        expect.objectContaining({ status: Failed, previousStatus: Pending, source: 'sumup-topup' }),
      ]);
      expect(log).toHaveBeenCalledWith(`Top-up ${record.id} marked failed: SumUp does not know it after 25 hours`);
      expect(ledger.balances.get(1)).toBeUndefined();
    });

    it.each([
      ['401', new AuthenticationError(401, null, new Response())],
      ['403', new PermissionDeniedError(403, null, new Response())],
      ['429', new RateLimitError(429, null, new Response())],
      ['500', new InternalServerError(500, null, new Response())],
      ['timeout', new APITimeoutError()],
      ['connection error', new APIConnectionError()],
      ['generic error that mentions 404', new Error('404 Not Found')],
    ])('never expires on: %s', async (_case, error) => {
      const record = await topUp('a', 25 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValue(error);

      await poll();

      expect(asked()).toEqual(['a']);
      expect(record.status).toBe(Pending);
    });

    it('never expires without an API key or when it cannot be decrypted', async () => {
      const record = await topUp('a', 25 * HOUR);
      fixture.credentialStore.getEncryptedApiKey.mockResolvedValueOnce(null);
      await poll();
      fixture.encryptionService.decrypt.mockImplementation(() => {
        throw new Error('bad key');
      });
      jest.advanceTimersByTime(HOUR);
      await poll();

      expect(fixture.encryptionService.decrypt).toHaveBeenCalled();
      expect(record.status).toBe(Pending);
      expect(fixture.mockTransactionsGet).not.toHaveBeenCalled();
    });

    it.each([
      ['PENDING', Pending],
      ['SUCCESSFUL', Completed],
      ['FAILED', Failed],
      ['CANCELLED', Failed],
      ['REFUNDED', Failed],
    ])('follows SumUp when it answers %s for an old top-up', async (status, expected) => {
      const record = await topUp('a', 25 * HOUR);
      fixture.mockTransactionsGet.mockResolvedValue({ status });

      await poll();

      expect(record.status).toBe(expected);
    });

    it('credits an expired top-up once when SumUp reports the payment later', async () => {
      const record = await topUp('a', 25 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValue(notFound());
      await poll();
      expect(record.status).toBe(Failed);

      fixture.mockTransactionsGet.mockResolvedValue({ status: 'SUCCESSFUL' });
      await Promise.all([webhook('a'), webhook('a')]);
      await webhook('a');

      expect(record.status).toBe(Completed);
      expect(ledger.balances.get(1)).toBe(500);
      expect(audited().map(({ status }) => status)).toEqual([Failed, Completed]);
    });

    it('waits again for a failed top-up when SumUp reports it as pending', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn');
      const record = await topUp('a', MINUTE);
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'FAILED' });
      await webhook('a');
      expect(record.status).toBe(Failed);

      fixture.mockTransactionsGet.mockResolvedValue({ status: 'PENDING' });
      await webhook('a');

      expect(record.status).toBe(Pending);
      expect(warn).not.toHaveBeenCalled();
    });

    it.each([
      ['credits a payment', 'SUCCESSFUL', Completed, 500],
      ['does not credit money paid back meanwhile', 'REFUNDED', Failed, undefined],
    ])('%s when the poll gave the top-up up during the webhook', async (_case, secondAnswer, status, balance) => {
      const record = await topUp('a', 25 * HOUR);
      const webhookLookup = holdLookup();
      fixture.mockTransactionsGet.mockRejectedValueOnce(notFound()).mockResolvedValue({ status: secondAnswer });
      const paid = webhook('a');
      await jest.advanceTimersByTimeAsync(0);
      await poll();
      expect(record.status).toBe(Failed);

      webhookLookup.resolve({ status: 'SUCCESSFUL' });
      await paid;

      expect(asked()).toHaveLength(3);
      expect(record.status).toBe(status);
      expect(ledger.balances.get(1)).toBe(balance);
    });

    it('leaves a top-up alone that was paid while the poll was asking', async () => {
      const log = jest.spyOn(Logger.prototype, 'log');
      const record = await topUp('a', 25 * HOUR);
      const pollLookup = holdLookup();
      const run = poll();
      await jest.advanceTimersByTimeAsync(0);
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'SUCCESSFUL' });
      await webhook('a');

      pollLookup.reject(notFound());
      await run;

      expect(record.status).toBe(Completed);
      expect(audited().map(({ status }) => status)).toEqual([Completed]);
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining('marked failed'));
    });
  });

  describe('webhook on a credited top-up', () => {
    const ignored = (id: number, status: string) =>
      `Ignored SumUp status ${status} for top-up ${id}: the top-up is already credited`;
    const credited = async () => {
      const record = await topUp('a', MINUTE);
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'SUCCESSFUL' });
      await webhook('a');
      fixture.mockAuditService.record.mockClear();
      fixture.liveNotificationsService.notifyTransactionUpdate.mockClear();
      return record;
    };

    it.each(['REFUNDED', 'CANCELLED', 'FAILED', 'PENDING'])('ignores %s and logs that', async (status) => {
      const warn = jest.spyOn(Logger.prototype, 'warn');
      const record = await credited();
      fixture.mockTransactionsGet.mockResolvedValue({ status });

      await webhook('a');

      expect(warn.mock.calls).toEqual([[ignored(record.id, status)]]);
      expect(record.status).toBe(Completed);
      expect(ledger.balances.get(1)).toBe(500);
      expect(fixture.liveNotificationsService.notifyTransactionUpdate).not.toHaveBeenCalled();
      expect(fixture.mockAuditService.record).not.toHaveBeenCalled();
    });

    it('does not warn about a repeated SUCCESSFUL', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn');
      await credited();

      await webhook('a');

      expect(warn).not.toHaveBeenCalled();
      expect(ledger.balances.get(1)).toBe(500);
    });
  });

  describe('runs', () => {
    it('does nothing while the previous run is still going', async () => {
      await topUp('a', MINUTE);
      let answer: (value: unknown) => void = () => undefined;
      fixture.mockTransactionsGet.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      const first = poll();

      await poll();

      expect(fixture.ledgerStore.listPendingTransactionsByReferencePrefix).toHaveBeenCalledTimes(1);
      answer({ status: 'PENDING' });
      await first;
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'PENDING' });
      await poll();
      expect(asked()).toEqual(['a', 'a']);
    });

    it('works again after a run that threw', async () => {
      fixture.ledgerStore.listPendingTransactionsByReferencePrefix.mockRejectedValueOnce(new Error('database down'));
      await expect(poll()).rejects.toThrow('database down');

      await poll();

      expect(fixture.ledgerStore.listPendingTransactionsByReferencePrefix).toHaveBeenCalledTimes(2);
    });

    it('gives up on an answer that never ends and goes on with the others', async () => {
      const stalled = await topUp('a', 25 * HOUR);
      const paid = await topUp('b', 25 * HOUR);
      holdLookup();
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'SUCCESSFUL' });

      const run = poll();
      await jest.advanceTimersByTimeAsync(8_000);
      await run;

      expect(stalled.status).toBe(Pending);
      expect(paid.status).toBe(Completed);
    });

    it('fails a reference without an id at once, also behind a backlog of old ones', async () => {
      for (let index = 0; index < 11; index++) await topUp(`old${index}`, 30 * HOUR);
      const withoutId = await topUp('', 20 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValue(new Error('down'));

      await poll();

      expect(withoutId.status).toBe(Failed);
      expect(asked()).toHaveLength(10);
    });

    it('settles the others when one row fails, also when storing its expiry fails', async () => {
      const broken = await topUp('a', 25 * HOUR);
      const paid = await topUp('b', 25 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValueOnce(notFound()).mockResolvedValue({ status: 'SUCCESSFUL' });
      fixture.ledgerStore.updateTransactionStatus.mockRejectedValueOnce(new Error('database down'));

      await poll();

      expect(broken.status).toBe(Pending);
      expect(paid.status).toBe(Completed);
    });

    it('checks a fresh top-up every run and an older one about once an hour, also after an error', async () => {
      await topUp('fresh', 14 * MINUTE);
      await topUp('old', 16 * MINUTE);
      fixture.mockTransactionsGet.mockRejectedValue(new Error('down'));

      await poll();
      jest.advanceTimersByTime(30_000);
      await poll();
      expect(asked()).toEqual(['fresh', 'old', 'fresh']);

      fixture.mockTransactionsGet.mockClear();
      jest.advanceTimersByTime(HOUR - 31_000);
      await poll();
      expect(asked()).toEqual([]);
      jest.advanceTimersByTime(1_000);
      await poll();
      expect(asked()).toEqual(['old']);
    });

    it('checks fresh rows first and at most 10 old ones per run, reaching the rest later', async () => {
      for (let index = 0; index < 23; index++) await topUp(`old${index}`, 30 * HOUR - index * MINUTE);
      await topUp('fresh', MINUTE);
      fixture.mockTransactionsGet.mockRejectedValue(new Error('down'));
      const old = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => `old${from + index}`);

      await poll();
      expect(asked()).toEqual(['fresh', ...old(0, 10)]);

      for (const expected of [old(10, 20), old(20, 23)]) {
        fixture.mockTransactionsGet.mockClear();
        await poll();
        expect(asked()).toEqual(['fresh', ...expected]);
      }
    });
  });
});
