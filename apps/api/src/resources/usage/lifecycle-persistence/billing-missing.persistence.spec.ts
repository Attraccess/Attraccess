import { BillingTransaction, Resource, ResourceUsage } from '@attraccess/database-entities';
import { BillingTransactionStatus } from '@attraccess/application-models';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { LicenseError } from '../../../license/license.service';
import { usageInternals } from '../sessions/fixtures/compose.test-fixture';

jest.setTimeout(60_000);

/** A session is charged only if billing was available both when it started and when it ended. */
describe('Sessions while the billing module is missing', () => {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();
  let billingAvailable: boolean;

  const bills = () => scope.source.getRepository(BillingTransaction).find();
  const session = () => scope.source.getRepository(ResourceUsage).findOneByOrFail({ resourceId: 1 });
  const start = () => scope.usage.startSession(1, scope.users[0], { formSubmissions: [] } as never);
  const end = () => scope.usage.endSession(1, scope.users[0], {});

  beforeEach(async () => {
    await resetTestFixture(scope);
    await scope.source.getRepository(Resource).update(1, { allowTakeOver: false });
    billingAvailable = true;
    const { licenseService } = usageInternals(scope.usage).lifecycle as unknown as {
      licenseService: { verifyLicense: () => Promise<void> };
    };
    licenseService.verifyLicense = async () => {
      if (!billingAvailable) throw new LicenseError('billing is not licensed');
    };
  });

  afterEach(async () => {
    await closeLifecycleFixture(scope);
    jest.restoreAllMocks();
  });

  it('starts and ends without a balance check, bill or notification', async () => {
    billingAvailable = false;
    await start();
    expect(await session()).toMatchObject({ creditsPerUsage: 0, sessionDurationCreditsPerMinute: 0 });
    await end();

    expect((await session()).endTime).not.toBeNull();
    expect(await bills()).toEqual([]);
    expect(scope.billing.validateResourceUsageStart).not.toHaveBeenCalled();
    expect(scope.billing.chargeForResourceUsage).not.toHaveBeenCalled();
    expect(scope.billing.notifyResourceUsageCharge).not.toHaveBeenCalled();
  });

  it('does not charge a session started without billing and ended with it', async () => {
    billingAvailable = false;
    await start();
    billingAvailable = true;
    await end();

    expect(await bills()).toEqual([]);
    expect(scope.billing.chargeForResourceUsage).not.toHaveBeenCalled();
  });

  it('discards the pending bill of a session ended without billing', async () => {
    await start();
    expect(await bills()).toHaveLength(1);
    billingAvailable = false;
    await end();

    expect(await bills()).toEqual([]);
    expect(scope.billing.chargeForResourceUsage).not.toHaveBeenCalled();
    expect(scope.billing.notifyResourceUsageCharge).not.toHaveBeenCalled();
  });

  it('still charges with billing at start and end', async () => {
    await start();
    await end();

    expect(await bills()).toEqual([expect.objectContaining({ status: BillingTransactionStatus.Completed })]);
  });
});
