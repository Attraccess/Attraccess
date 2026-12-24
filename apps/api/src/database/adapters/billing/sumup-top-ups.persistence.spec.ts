import { BillingTransactionStatus } from '@attraccess/application-models';
import { BillingConnection, createBillingDatabase } from './billing-persistence.test-fixture';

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
});
