import { LicenseError } from '../../../../license/license.service';
import type { LicenseService } from '../../../../license/license.service';
import { AttractapEventType } from '../../websocket.types';
import { AttractapSessionHandler } from './session.handler';

/** ATT-1570: who is told the running cost of a session with the live usage stats. */
describe('live usage stats: running cost', () => {
  const cost = { state: 'amount', total: '7,09 EUR', rows: [] };

  const ask = async (options: { billing?: boolean; licensed?: boolean; signOutMeanwhile?: boolean } = {}) => {
    const state: { verifiedUserId?: number; billing: boolean } = {
      verifiedUserId: 1,
      billing: options.billing ?? true,
    };
    const socket = { state, sendMessage: jest.fn().mockResolvedValue(undefined) };
    const costOf = jest.fn().mockImplementation(async () => {
      if (options.signOutMeanwhile) state.verifiedUserId = undefined;
      return cost;
    });
    const handler = Object.create(AttractapSessionHandler.prototype);
    Object.assign(handler, {
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
      resourceActionGuard: { validateResourceAction: jest.fn().mockResolvedValue(true) },
      usersService: { findOne: jest.fn().mockResolvedValue({ id: 1 }) },
      resourceUsageService: {
        getActiveSession: jest.fn().mockResolvedValue({ id: 99, userId: 1, startTime: new Date() }),
      },
      meteringService: { getLive: jest.fn().mockResolvedValue({ meters: [] }) },
      operatingAttributionService: { getForResource: jest.fn().mockResolvedValue({ attributions: [] }) },
      billingService: { getConfiguration: jest.fn().mockResolvedValue({ currency: 'EUR', minorUnit: 2 }) },
      costs: { costOf },
      licenseService: {
        verifyLicense: jest.fn().mockImplementation(async () => {
          if (options.licensed === false) throw new LicenseError('not licensed');
        }),
      } satisfies Pick<LicenseService, 'verifyLicense'>,
    });
    await handler.handleResourceUsageStats(socket, { payload: { resourceId: 10, requestId: 7 } });
    const stats = socket.sendMessage.mock.calls
      .map(([event]) => event.data)
      .find((data) => data.type === AttractapEventType.RESOURCE_USAGE_STATS);
    return { costOf, stats };
  };

  it('sends the cost to a reader that can show it', async () => {
    expect((await ask()).stats.payload.usage).toMatchObject({ id: 99, cost });
  });

  it.each([
    ['older firmware', { billing: false }],
    ['an installation without the billing license', { licensed: false }],
  ])('neither calculates nor sends it for %s', async (_name, options) => {
    const { costOf, stats } = await ask(options);
    expect(stats.payload.usage).not.toHaveProperty('cost');
    expect(costOf).not.toHaveBeenCalled();
  });

  it('sends nothing when the person signed out meanwhile', async () => {
    expect((await ask({ signOutMeanwhile: true })).stats).toBeUndefined();
  });
});
