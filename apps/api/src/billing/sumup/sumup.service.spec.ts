import { NotFoundError } from '@sumup/sdk';
import { billingTransactionAuditEvent } from '../../audit/policies/billing';
import { registerSumUpServiceFixture } from './service.test-fixture';
import { SumupTransactionEventType } from '../dto/sumup/sumup-transaction-callback.dto';
import { BadRequestException } from '@nestjs/common';
import { MAX_BILLING_AMOUNT } from '../billing-amount';
import { SUMUP_TOPUP_TRANSACTION_PREFIX } from './sumup.service';
import { BillingTransactionStatus } from '@attraccess/application-models';

describe('SumUpService', () => {
  const fixture = registerSumUpServiceFixture();

  describe('setApiKey', () => {
    it('stores the encrypted API key and the merchant code together', async () => {
      fixture.mockSumUpGet.mockResolvedValue({ merchant_profile: { merchant_code: 'M123' } });
      fixture.encryptionService.encrypt.mockReturnValue('encrypted');

      await fixture.service.setApiKey('token');

      expect(fixture.credentialStore.saveCredentials).toHaveBeenCalledTimes(1);
      expect(fixture.credentialStore.saveCredentials).toHaveBeenCalledWith({
        encryptedApiKey: 'encrypted',
        merchantCode: 'M123',
      });
    });

    it.each([
      ['merchant_profile is absent', { account: { username: 'x' }, personal_profile: { first_name: 'A' } }],
      [
        'merchant_profile carries no merchant_code',
        { account: { username: 'x' }, merchant_profile: { company_name: 'Attraccess' } },
      ],
    ])('throws and stores nothing when %s', async (_case, meResponse) => {
      fixture.mockSumUpGet.mockResolvedValue(meResponse);

      await expect(fixture.service.setApiKey('token')).rejects.toBeInstanceOf(BadRequestException);
      expect(fixture.credentialStore.saveCredentials).not.toHaveBeenCalled();
    });

    it('throws BadRequestException on invalid API key', async () => {
      fixture.mockSumUpGet.mockRejectedValue(new Error('invalid'));

      await expect(fixture.service.setApiKey('bad')).rejects.toBeInstanceOf(BadRequestException);
      expect(fixture.credentialStore.saveCredentials).not.toHaveBeenCalled();
    });
  });

  describe('getIsEnabled', () => {
    it('returns false when key missing', async () => {
      fixture.credentialStore.getEncryptedApiKey.mockResolvedValue(null);

      await expect(fixture.service.getIsEnabled()).resolves.toBe(false);
    });

    it('returns false when decryption fails', async () => {
      fixture.credentialStore.getEncryptedApiKey.mockResolvedValue('enc');
      fixture.encryptionService.decrypt.mockImplementation(() => {
        throw new Error('bad');
      });

      await expect(fixture.service.getIsEnabled()).resolves.toBe(false);
    });

    it('returns true when decryption succeeds', async () => {
      fixture.credentialStore.getEncryptedApiKey.mockResolvedValue('enc');
      fixture.encryptionService.decrypt.mockReturnValue('token');

      await expect(fixture.service.getIsEnabled()).resolves.toBe(true);
    });
  });

  describe('getMerchant', () => {
    it('returns merchant from SDK', async () => {
      fixture.withApiKey();
      fixture.mockMerchantsGet.mockResolvedValue(fixture.mockMerchant);

      const merchant = await fixture.service.getMerchant();
      expect(fixture.mockMerchantsGet).toHaveBeenCalledWith(fixture.merchantCode);
      expect(merchant).toEqual(fixture.mockMerchant);
    });
  });

  describe('getReaders', () => {
    it('lists readers for merchant', async () => {
      fixture.withApiKey();
      fixture.mockReadersList.mockResolvedValue({ items: [{ id: 'r1' }, { id: 'r2' }] });

      const readers = await fixture.service.getReaders();
      expect(fixture.mockReadersList).toHaveBeenCalledWith(fixture.merchantCode, { timeout: 8_000 });
      expect(readers).toEqual([{ id: 'r1' }, { id: 'r2' }]);
    });
  });

  describe('getReaders when SumUp is not configured', () => {
    it('returns an empty list without calling SumUp', async () => {
      fixture.credentialStore.getEncryptedApiKey.mockResolvedValue(null);

      await expect(fixture.service.getReaders()).resolves.toEqual([]);
      expect(fixture.mockReadersList).not.toHaveBeenCalled();
    });

    it('still fails when a stored API key cannot be decrypted', async () => {
      fixture.credentialStore.getEncryptedApiKey.mockResolvedValue('enc');
      fixture.encryptionService.decrypt.mockImplementation(() => {
        throw new Error('bad key');
      });

      await expect(fixture.service.getReaders()).rejects.toThrow('bad key');
      expect(fixture.mockReadersList).not.toHaveBeenCalled();
    });
  });

  describe('pairReader', () => {
    it('creates reader with uppercase pairing code', async () => {
      fixture.withApiKey();
      fixture.mockReadersCreate.mockResolvedValue({ id: 'rid' });

      const res = await fixture.service.pairReader('ab12', 'My Reader');
      expect(fixture.mockReadersCreate).toHaveBeenCalledWith(fixture.merchantCode, {
        pairing_code: 'AB12',
        name: 'My Reader',
      });
      expect(res).toEqual({ id: 'rid' });
    });

    it('wraps SDK error into BadRequestException with message preference', async () => {
      fixture.withApiKey();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const err: any = new Error('fallback');
      err.error = { message: 'Specific' };
      fixture.mockReadersCreate.mockRejectedValue(err);

      await expect(fixture.service.pairReader('code', 'name')).rejects.toEqual(new BadRequestException('Specific'));
    });
  });

  describe('removeReader', () => {
    it('swallows unexpected non-json response error', async () => {
      fixture.withApiKey();
      fixture.mockReadersDelete.mockRejectedValue(new Error('SumUpError: Unexpected non-json response'));

      await expect(fixture.service.removeReader('rid')).resolves.toBeUndefined();
    });

    it('rethrows other errors', async () => {
      fixture.withApiKey();
      fixture.mockReadersDelete.mockRejectedValue(new Error('Some other error'));

      await expect(fixture.service.removeReader('rid')).rejects.toBeInstanceOf(Error);
    });
  });

  describe('topUpWithReader', () => {
    it('rejects non-integer amount', async () => {
      await expect(fixture.service.topUpWithReader(1, 'rid', 12.34)).rejects.toEqual(
        new BadRequestException('Amount must be an integer (multiply by currency minor unit)'),
      );
    });

    it.each([0, -5, MAX_BILLING_AMOUNT + 1, Number.MAX_SAFE_INTEGER + 2, 1e20, Number.NaN])(
      'rejects the out-of-range amount %s before any checkout or write',
      async (amount) => {
        fixture.withApiKey();
        fixture.billingService.getConfiguration.mockResolvedValue({ currency: 'EUR', minorUnit: 2 });

        await expect(fixture.service.topUpWithReader(1, 'rid', amount)).rejects.toBeInstanceOf(BadRequestException);

        expect(fixture.mockReadersCreateCheckout).not.toHaveBeenCalled();
        expect(fixture.ledgerStore.insertTransaction).not.toHaveBeenCalled();
      },
    );

    it('creates checkout, saves transaction, and notifies', async () => {
      fixture.withApiKey();
      fixture.billingService.getConfiguration.mockResolvedValue({ currency: 'EUR', minorUnit: 2 });
      fixture.mockReadersCreateCheckout.mockResolvedValue({ data: { client_transaction_id: 'tx123' } });
      fixture.ledgerStore.insertTransaction.mockImplementation(async (t: object) => ({ id: 1, ...t }));

      const tx = await fixture.service.topUpWithReader(42, 'reader-1', 500);

      expect(fixture.mockReadersCreateCheckout).toHaveBeenCalledWith(
        fixture.merchantCode,
        'reader-1',
        expect.objectContaining({
          description: 'Attraccess Top-up',
          total_amount: { currency: 'EUR', value: 500, minor_unit: 2 },
          return_url: 'https://example.com/api/billing/top-up/sumup/callback',
        }),
      );
      expect(fixture.ledgerStore.insertTransaction).toHaveBeenCalledWith({
        userId: 42,
        amount: 500,
        externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}:tx123`,
        status: BillingTransactionStatus.Pending,
      });
      expect(fixture.liveNotificationsService.notifyTransactionUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1 }),
      );
      expect(fixture.mockAuditService.record).toHaveBeenCalledWith(
        billingTransactionAuditEvent({
          transactionId: 1,
          userId: 42,
          amount: 500,
          status: BillingTransactionStatus.Pending,
          source: 'sumup-topup',
        }),
      );
      expect(tx).toEqual(expect.objectContaining({ id: 1, userId: 42 }));
    });

    it('maps reader not found error', async () => {
      fixture.withApiKey();
      fixture.billingService.getConfiguration.mockResolvedValue({ currency: 'EUR', minorUnit: 2 });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const err: any = new Error('not found');
      err.status = 404;
      err.error = { errors: { detail: 'Not Found' } };
      fixture.mockReadersCreateCheckout.mockRejectedValue(err);

      await expect(fixture.service.topUpWithReader(1, 'rid', 100)).rejects.toEqual(
        new BadRequestException('READER_NOT_FOUND'),
      );
    });
  });

  describe('handleTransactionCallback', () => {
    it('ignores unrelated events', async () => {
      await expect(
        fixture.service.handleTransactionCallback({
          event_type: 'OTHER' as SumupTransactionEventType,
          payload: { client_transaction_id: 'tx' },
        }),
      ).resolves.toBeUndefined();
    });

    it('calls update by server on valid event', async () => {
      const spy = jest
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .spyOn<any, any>(fixture.service as any, 'updateTransactionStatusBySumupServer')
        .mockResolvedValue(undefined);
      await fixture.service.handleTransactionCallback({
        event_type: 'solo.transaction.updated' as SumupTransactionEventType,
        payload: { client_transaction_id: 'abc' },
      });
      expect(spy).toHaveBeenCalledWith('abc');
    });
  });

  describe('updateTransactionStatusBySumupServer (private)', () => {
    const callPrivate = async (id: string) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (fixture.service as any).updateTransactionStatusBySumupServer(id) as Promise<void>;

    beforeEach(() => {
      fixture.withApiKey();
    });

    it('throws when transaction not found', async () => {
      fixture.ledgerStore.findTransactionByExternalReference.mockResolvedValue(null);
      await expect(callPrivate('tx1')).rejects.toEqual(new BadRequestException('Sumup transaction not found'));
    });

    it('maps SUCCESSFUL to Completed and notifies', async () => {
      const transaction = {
        id: 10,
        userId: 42,
        amount: 500,
        externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}:tx1`,
        status: BillingTransactionStatus.Pending,
      };
      fixture.ledgerStore.findTransactionByExternalReference.mockResolvedValue(transaction);
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'SUCCESSFUL' });
      const completed = { ...transaction, status: BillingTransactionStatus.Completed };
      fixture.ledgerStore.updateTransactionStatus.mockResolvedValue(completed);

      await callPrivate('tx1');

      expect(fixture.ledgerStore.updateTransactionStatus).toHaveBeenCalledWith(
        10,
        BillingTransactionStatus.Pending,
        BillingTransactionStatus.Completed,
      );
      expect(fixture.liveNotificationsService.notifyTransactionUpdate).toHaveBeenCalledWith(completed);
      expect(fixture.mockAuditService.record).toHaveBeenCalledWith(
        billingTransactionAuditEvent({
          transactionId: 10,
          userId: 42,
          amount: 500,
          status: BillingTransactionStatus.Completed,
          previousStatus: BillingTransactionStatus.Pending,
          source: 'sumup-topup',
        }),
      );
    });

    it('maps FAILED to Failed', async () => {
      const transaction = {
        id: 11,
        externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}:tx2`,
        status: BillingTransactionStatus.Pending,
      };
      fixture.ledgerStore.findTransactionByExternalReference.mockResolvedValue(transaction);
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'FAILED' });
      fixture.ledgerStore.updateTransactionStatus.mockResolvedValue({
        ...transaction,
        status: BillingTransactionStatus.Failed,
      });

      await callPrivate('tx2');
      expect(fixture.ledgerStore.updateTransactionStatus).toHaveBeenCalledWith(
        11,
        BillingTransactionStatus.Pending,
        BillingTransactionStatus.Failed,
      );
    });

    it('keeps a transaction whose status SumUp reports unchanged', async () => {
      fixture.ledgerStore.findTransactionByExternalReference.mockResolvedValue({
        id: 12,
        status: BillingTransactionStatus.Pending,
      });
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'PENDING' });

      await callPrivate('tx3');

      expect(fixture.ledgerStore.updateTransactionStatus).not.toHaveBeenCalled();
      expect(fixture.liveNotificationsService.notifyTransactionUpdate).not.toHaveBeenCalled();
    });
  });

  it('publishes nothing when another result was stored first', async () => {
    fixture.withApiKey();
    fixture.ledgerStore.findTransactionByExternalReference.mockResolvedValue({
      id: 13,
      status: BillingTransactionStatus.Pending,
    });
    fixture.mockTransactionsGet.mockResolvedValue({ status: 'SUCCESSFUL' });
    fixture.ledgerStore.updateTransactionStatus.mockResolvedValue(null);

    await fixture.service.handleTransactionCallback({
      event_type: 'solo.transaction.updated' as SumupTransactionEventType,
      payload: { client_transaction_id: 'tx13' },
    });

    expect(fixture.liveNotificationsService.notifyTransactionUpdate).not.toHaveBeenCalled();
    expect(fixture.mockAuditService.record).not.toHaveBeenCalled();
  });

  describe('checkTopUp', () => {
    const transaction = (status: BillingTransactionStatus) => ({
      id: 20,
      userId: 42,
      amount: 2000,
      externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}:tx20`,
      status,
    });

    it('answers a stored result without asking SumUp', async () => {
      fixture.ledgerStore.findTransactionRecord.mockResolvedValue(transaction(BillingTransactionStatus.Completed));
      await expect(fixture.service.checkTopUp(20)).resolves.toBe(BillingTransactionStatus.Completed);
      expect(fixture.mockTransactionsGet).not.toHaveBeenCalled();
    });

    it('asks SumUp while the top-up is pending and answers what was stored', async () => {
      fixture.withApiKey();
      const pending = transaction(BillingTransactionStatus.Pending);
      const completed = transaction(BillingTransactionStatus.Completed);
      fixture.ledgerStore.findTransactionRecord.mockResolvedValueOnce(pending).mockResolvedValueOnce(completed);
      fixture.ledgerStore.updateTransactionStatus.mockResolvedValue(completed);
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'SUCCESSFUL' });
      await expect(fixture.service.checkTopUp(20)).resolves.toBe(BillingTransactionStatus.Completed);
      expect(fixture.mockTransactionsGet).toHaveBeenCalledWith(
        fixture.merchantCode,
        { client_transaction_id: 'tx20' },
        { timeout: 8_000 },
      );
    });

    it('answers null for an unknown transaction', async () => {
      fixture.ledgerStore.findTransactionRecord.mockResolvedValue(null);
      await expect(fixture.service.checkTopUp(99)).resolves.toBeNull();
    });
  });

  describe('hasLinkedReaders', () => {
    it('is false without SumUp', async () => {
      await expect(fixture.service.hasLinkedReaders()).resolves.toBe(false);
      expect(fixture.mockReadersList).not.toHaveBeenCalled();
    });

    it('asks SumUp once a minute, and again after a pairing', async () => {
      fixture.withApiKey();
      fixture.mockReadersList.mockResolvedValue({ items: [] });
      await expect(fixture.service.hasLinkedReaders()).resolves.toBe(false);
      await expect(fixture.service.hasLinkedReaders()).resolves.toBe(false);
      expect(fixture.mockReadersList).toHaveBeenCalledTimes(1);

      // A reader that asks while the pairing runs must not keep the old answer alive.
      fixture.mockReadersCreate.mockImplementation(async () => void (await fixture.service.hasLinkedReaders()));
      await fixture.service.pairReader('abc', 'Werkstatt');
      fixture.mockReadersList.mockResolvedValue({ items: [{ id: 'r1' }] });
      await expect(fixture.service.hasLinkedReaders()).resolves.toBe(true);
    });

    it('asks again after a minute, a removal and a new API key', async () => {
      jest.useFakeTimers();
      try {
        fixture.withApiKey();
        fixture.mockSumUpGet.mockResolvedValue({ merchant_profile: { merchant_code: 'M123' } });
        const answerWith = (items: unknown[]) => fixture.mockReadersList.mockResolvedValue({ items });
        answerWith([]);
        await expect(fixture.service.hasLinkedReaders()).resolves.toBe(false);

        answerWith([{ id: 'r1' }]);
        jest.advanceTimersByTime(61_000);
        await expect(fixture.service.hasLinkedReaders()).resolves.toBe(true);

        answerWith([]);
        await fixture.service.removeReader('r1');
        await expect(fixture.service.hasLinkedReaders()).resolves.toBe(false);

        answerWith([{ id: 'r2' }]);
        await fixture.service.setApiKey('another account');
        await expect(fixture.service.hasLinkedReaders()).resolves.toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('takes the terminals as linked for a while when SumUp does not answer in time', async () => {
      fixture.withApiKey();
      fixture.mockReadersList.mockRejectedValue(new Error('timeout'));
      await expect(fixture.service.hasLinkedReaders()).resolves.toBe(true);
      await expect(fixture.service.hasLinkedReaders()).resolves.toBe(true);
      expect(fixture.mockReadersList).toHaveBeenCalledTimes(1);
      // The reader gives up on the balance after ten seconds.
      expect(fixture.mockReadersList).toHaveBeenCalledWith(fixture.merchantCode, { timeout: 3_000 });
    });
  });

  describe('processPendingTransactions', () => {
    it('fails a reference without an id and asks SumUp about the others', async () => {
      const badRefTx = {
        id: 1,
        externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}`,
        status: BillingTransactionStatus.Pending,
      };
      const okTx = {
        id: 2,
        externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}:abc`,
        status: BillingTransactionStatus.Pending,
      };
      fixture.ledgerStore.listPendingTransactionsByReferencePrefix.mockResolvedValue(
        [badRefTx, okTx].map((tx) => ({ ...tx, createdAt: new Date() })),
      );
      fixture.withApiKey();
      fixture.mockTransactionsGet.mockResolvedValue({ status: 'PENDING' });
      fixture.ledgerStore.updateTransactionStatus.mockImplementation(
        async (id: number, _from: string, status: string) => ({
          id,
          status,
        }),
      );

      await fixture.service.processPendingTransactions();

      expect(fixture.ledgerStore.updateTransactionStatus).toHaveBeenCalledTimes(1);
      expect(fixture.ledgerStore.updateTransactionStatus).toHaveBeenCalledWith(
        1,
        BillingTransactionStatus.Pending,
        BillingTransactionStatus.Failed,
      );
      expect(fixture.mockTransactionsGet).toHaveBeenCalledTimes(1);
      expect(fixture.mockTransactionsGet.mock.calls[0][1]).toEqual({ client_transaction_id: 'abc' });
    });

    it('settles a paid top-up although SumUp does not know the one before it', async () => {
      fixture.withApiKey();
      fixture.ledgerStore.listPendingTransactionsByReferencePrefix.mockResolvedValue(
        ['abandoned', 'paid'].map((reference, index) => ({
          id: index + 1,
          externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}:${reference}`,
          status: BillingTransactionStatus.Pending,
          createdAt: new Date(),
        })),
      );
      fixture.mockTransactionsGet
        .mockRejectedValueOnce(new NotFoundError(404, null, new Response()))
        .mockResolvedValue({ status: 'SUCCESSFUL' });
      fixture.ledgerStore.updateTransactionStatus.mockResolvedValue(null);

      await fixture.service.processPendingTransactions();

      expect(fixture.ledgerStore.updateTransactionStatus.mock.calls).toEqual([
        [2, BillingTransactionStatus.Pending, BillingTransactionStatus.Completed],
      ]);
    });

    it('looks for pending top-ups on every run: another API instance may have started one', async () => {
      fixture.ledgerStore.listPendingTransactionsByReferencePrefix.mockResolvedValue([]);
      await fixture.service.processPendingTransactions();
      await fixture.service.processPendingTransactions();

      expect(fixture.ledgerStore.listPendingTransactionsByReferencePrefix).toHaveBeenCalledTimes(2);
    });
  });
});
