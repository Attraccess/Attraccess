import { BillingTransactionStatus } from '@attraccess/application-models';
import { SumupTransactionEventType } from '../../../billing/dto/sumup/sumup-transaction-callback.dto';
import { SumUpService } from '../../../billing/sumup/sumup.service';
import { BillingConnection, createBillingDatabase } from './billing-persistence.test-fixture';

const mockTransactionsGet = jest.fn();
jest.mock('@sumup/sdk', () => ({
  ...jest.requireActual('@sumup/sdk'),
  SumUp: jest.fn().mockImplementation(() => ({ transactions: { get: mockTransactionsGet } })),
}));

type Database = Awaited<ReturnType<typeof createBillingDatabase>>;

const PREFIX = 'sumup_topup_transaction';
const { Pending, Failed, Completed } = BillingTransactionStatus;

describe('SumUp top-ups on real PostgreSQL', () => {
  let db: Database;
  let main: BillingConnection;

  beforeAll(async () => {
    db = await createBillingDatabase();
    main = await db.connect();
  }, 120_000);

  afterAll(async () => {
    await db.close();
  });

  it('lists only the pending top-ups, with their creation time', async () => {
    const { user, resource } = await db.seed(db.primary, 'listing');
    const usage = await db.seedUsage(db.primary, user.id, resource.id);
    const insert = (externalReference: string | undefined, status = Pending, resourceUsageId?: number) =>
      main.ledger.insertTransaction({ userId: user.id, amount: 100, status, externalReference, resourceUsageId });
    const topUp = await insert(`${PREFIX}:abc`);
    const withoutId = await insert(PREFIX);
    await insert(undefined, Pending, usage.id);
    await insert('other:abc');
    await insert('sumupXtopup_transaction:abc');
    await insert(`${PREFIX}:paid`, Completed);
    await insert(`${PREFIX}:gone`, Failed);

    const listed = await main.ledger.listPendingTransactionsByReferencePrefix(PREFIX);

    expect(listed.map(({ id }) => id).sort((a, b) => a - b)).toEqual([topUp.id, withoutId.id]);
    for (const row of listed) expect(Math.abs(row.createdAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it('credits a top-up once that was marked failed and is paid after all', async () => {
    const { user } = await db.seed(db.primary, 'late');
    const { id } = await main.ledger.insertTransaction({
      userId: user.id,
      amount: 500,
      status: Pending,
      externalReference: `${PREFIX}:late`,
    });
    const other = await db.connectIndependent();

    await main.ledger.updateTransactionStatus(id, Pending, Failed);
    expect(await main.ledger.getBalance(user.id)).toBe(0);

    const results = await Promise.all(
      [main, other].map((connection) => connection.ledger.updateTransactionStatus(id, Failed, Completed)),
    );

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await main.ledger.getBalance(user.id)).toBe(500);
  });

  describe('a later SumUp report on a credited top-up', () => {
    const notifyTransactionUpdate = jest.fn();
    const record = jest.fn();
    let service: SumUpService;

    beforeAll(() => {
      service = new SumUpService(
        { getEncryptedApiKey: async () => 'encrypted', getMerchantCode: async () => 'M123' } as never,
        { decrypt: () => 'api-key' } as never,
        {} as never,
        main.ledger,
        { notifyTransactionUpdate } as never,
        main.service,
        {} as never,
        { time: (_target: string, _operation: string, call: () => unknown) => call() } as never,
        { record } as never,
      );
    });

    /** A 50.00 top-up that SumUp's callback has credited. */
    const creditedTopUp = async (name: string) => {
      const { user } = await db.seed(db.primary, name);
      const { id } = await main.ledger.insertTransaction({
        userId: user.id,
        amount: 5000,
        status: Pending,
        externalReference: `${PREFIX}:${name}`,
      });
      await report(name, 'SUCCESSFUL');
      expect(await main.ledger.getBalance(user.id)).toBe(5000);
      notifyTransactionUpdate.mockClear();
      record.mockClear();
      return { id, userId: user.id };
    };

    const report = async (reference: string, status: string) => {
      mockTransactionsGet.mockResolvedValue({ status });
      await service.handleTransactionCallback({
        event_type: SumupTransactionEventType.SoloTransactionUpdated,
        payload: { client_transaction_id: reference },
      });
    };

    const expectUntouched = async (topUp: { id: number; userId: number }, balance: number) => {
      expect(await main.ledger.getBalance(topUp.userId)).toBe(balance);
      expect((await main.ledger.findTransactionRecord(topUp.id))?.status).toBe(Completed);
      expect(notifyTransactionUpdate).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
    };

    it.each(['REFUNDED', 'CANCELLED', 'FAILED', 'PENDING', 'SUCCESSFUL'])(
      'keeps the credit when SumUp says %s',
      async (status) => {
        const topUp = await creditedTopUp(`later-${status}`);

        await report(`later-${status}`, status);

        await expectUntouched(topUp, 5000);
      },
    );

    it.each([
      ['all of it', 5000, 0],
      ['a part of it', 2000, 3000],
    ])('takes nothing off again after %s was refunded in Attraccess', async (name, refunded, balance) => {
      const topUp = await creditedTopUp(name);
      await main.service.refundTransaction(topUp.userId, topUp.id, { amount: refunded });
      expect(await main.ledger.getBalance(topUp.userId)).toBe(balance);
      notifyTransactionUpdate.mockClear();

      await report(name, 'REFUNDED');

      await expectUntouched(topUp, balance);
    });
  });
});
