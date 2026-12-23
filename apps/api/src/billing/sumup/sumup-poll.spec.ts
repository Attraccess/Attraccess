import { APIConnectionError, APITimeoutError, AuthenticationError, InternalServerError } from '@sumup/sdk';
import { NotFoundError, PermissionDeniedError, RateLimitError } from '@sumup/sdk';
import { BillingTransactionStatus } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import { SumupTransactionEventType } from '../dto/sumup/sumup-transaction-callback.dto';
import { FakeBillingLedgerStore } from '../testing/billing-store.fakes';
import { registerSumUpServiceFixture } from './service.test-fixture';
import { SUMUP_TOPUP_TRANSACTION_PREFIX } from './sumup.service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = new Date('2026-12-23T12:00:00.000Z').getTime();
const { Pending, Failed, Completed } = BillingTransactionStatus;

const apiError = <T>(type: new (...args: never[]) => T, status?: number): T =>
  Object.assign(Object.create(type.prototype), { message: `SumUp ${status}`, status });
const notFound = () => apiError(NotFoundError, 404);

describe('SumUpService pending top-up poll', () => {
  const fixture = registerSumUpServiceFixture();
  let ledger: FakeBillingLedgerStore;

  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    fixture.withApiKey();
    ledger = new FakeBillingLedgerStore();
    const store = fixture.ledgerStore;
    store.listPendingTransactionsByReferencePrefix.mockImplementation((prefix: string) =>
      ledger.listPendingTransactionsByReferencePrefix(prefix),
    );
    store.updateTransactionStatus.mockImplementation((id: number, from: never, to: never) =>
      ledger.updateTransactionStatus(id, from, to),
    );
    store.findTransactionByExternalReference.mockImplementation((reference: string) =>
      ledger.findTransactionByExternalReference(reference),
    );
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
  const webhook = (reference: string) =>
    fixture.service.handleTransactionCallback({
      event_type: SumupTransactionEventType.SoloTransactionUpdated,
      payload: { client_transaction_id: reference },
    });

  describe('expiry', () => {
    it('keeps a top-up SumUp does not know for the first day', async () => {
      const record = await topUp('a', 23 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValue(notFound());

      await poll();

      expect(record.status).toBe(Pending);
      expect(fixture.mockAuditService.record).not.toHaveBeenCalled();
    });

    it('fails it after a day, with a live update, an audit event and a log line', async () => {
      const log = jest.spyOn(Logger.prototype, 'log');
      const record = await topUp('a', 25 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValue(notFound());

      await poll();

      expect(record.status).toBe(Failed);
      expect(fixture.liveNotificationsService.notifyTransactionUpdate).toHaveBeenCalledTimes(1);
      expect(fixture.mockAuditService.record).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(`Top-up ${record.id} marked failed: SumUp does not know it after 25 hours`);
      expect(ledger.balances.get(1)).toBeUndefined();
    });

    it.each([
      ['401', apiError(AuthenticationError, 401)],
      ['403', apiError(PermissionDeniedError, 403)],
      ['429', apiError(RateLimitError, 429)],
      ['500', apiError(InternalServerError, 500)],
      ['timeout', apiError(APITimeoutError)],
      ['connection error', apiError(APIConnectionError)],
      ['generic error that mentions 404', new Error('404 Not Found')],
    ])('never expires on: %s', async (_case, error) => {
      const record = await topUp('a', 25 * HOUR);
      fixture.mockTransactionsGet.mockRejectedValue(error);

      await poll();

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

      expect(record.status).toBe(Pending);
      expect(fixture.mockTransactionsGet).not.toHaveBeenCalled();
    });

    it.each([
      ['PENDING', Pending],
      ['SUCCESSFUL', Completed],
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
