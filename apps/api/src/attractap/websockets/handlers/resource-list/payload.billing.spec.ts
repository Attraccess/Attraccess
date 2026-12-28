import { registerResourceListServiceFixture } from './service.test-fixture';
import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from '../../../../settings/server-settings';
import type { MachinePrices } from '../billing/reader-prices.service';

/** ATT-1570: who gets prices in the resource list, and how much they add to the message. */
describe('resource list payload: billing', () => {
  const fixture = registerResourceListServiceFixture();
  const capable = { verifiedUserId: 1, billing: true };
  const prices = { currency: jest.fn(), pricesOf: jest.fn() };
  const machine: MachinePrices = { perUsage: 100, perMinute: 25, perOperatingMinute: 0, meters: [], items: [] };

  beforeEach(() => {
    prices.currency.mockReset().mockResolvedValue({ currency: 'EUR', minorUnit: 2 });
    prices.pricesOf.mockReset().mockResolvedValue(new Map([[10, machine]]));
    Object.assign(fixture.service as object, { prices });
  });

  afterEach(() => useServerSettings(SERVER_SETTINGS_DEFAULTS));

  async function send(state: Record<string, unknown>) {
    fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
    const socket = fixture.createMockSocket({ state });
    await fixture.service.sendResourceListToSocket(socket);
    return socket.sendMessage.mock.calls[0][0].data.payload;
  }

  it('gives a capable reader the currency and the short price of its signed-in person', async () => {
    const payload = await send(capable);

    expect(payload.billing).toEqual({ currency: 'EUR' });
    expect(payload.resources[0].price).toEqual({ use: '1,00 EUR', min: '0,25 EUR' });
  });

  it.each([
    ['nobody is signed in', { verifiedUserId: null, billing: true }],
    ['the reader did not announce the capability', { verifiedUserId: 1 }],
  ])('sends nothing about billing when %s', async (_case, state) => {
    const payload = await send(state);

    expect(payload).not.toHaveProperty('billing');
    expect(payload.resources[0]).not.toHaveProperty('price');
    expect(prices.pricesOf).not.toHaveBeenCalled();
  });

  it('sends nothing about billing without the license', async () => {
    fixture.licenseService.verifyLicense.mockRejectedValue(new Error('not licensed'));

    const payload = await send(capable);

    expect(payload).not.toHaveProperty('billing');
    expect(payload.resources[0]).not.toHaveProperty('price');
  });

  it('sends nothing about billing while it is hidden', async () => {
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, hideBilling: true });

    const payload = await send(capable);

    expect(payload).not.toHaveProperty('billing');
    expect(payload.resources[0]).not.toHaveProperty('price');
    expect(prices.pricesOf).not.toHaveBeenCalled();
  });

  it('keeps maintenance requests off when only billing is licensed', async () => {
    fixture.licenseService.verifyLicense.mockImplementation(async ({ modules }: { modules: string[] }) => {
      if (modules.includes('maintenance')) throw new Error('not licensed');
      return {};
    });

    const payload = await send(capable);

    expect(payload.resources[0]).toMatchObject({ canRequestMaintenance: false, price: { use: '1,00 EUR' } });
  });

  it('sends prices and the sessions elsewhere to a reader that shows both', async () => {
    fixture.resourceUsageService.getActiveSessionsOfUser.mockResolvedValue([
      {
        id: 41,
        userId: 1,
        user: { username: 'active-user' },
        resourceId: 99,
        resource: { id: 99, name: 'Table saw', askMaintenanceCheckOnSessionEnd: false },
        startTime: new Date(),
      },
    ]);

    const payload = await send({ ...capable, sessionOverview: true });

    expect(payload.billing).toEqual({ currency: 'EUR' });
    expect(payload.resources[0].price).toEqual({ use: '1,00 EUR', min: '0,25 EUR' });
    expect(payload.sessionsElsewhere).toMatchObject({ total: 1, sessions: [{ id: 41, resourceName: 'Table saw' }] });
  });

  it('hides the price of a machine the person may not see', async () => {
    fixture.listVisibility.filterVisible.mockResolvedValue([]);

    expect((await send(capable)).resources[0]).not.toHaveProperty('price');
  });

  it('adds at most 150 bytes per machine, even with the largest prices', async () => {
    const largest = { ...machine, perUsage: 999_999_999, perMinute: 999_999_999, perOperatingMinute: 999_999_999 };
    prices.pricesOf.mockResolvedValue(
      new Map([[10, { ...largest, meters: [{ name: 'x', creditsPerUnit: 1 }], items: [{ name: 'y', credits: 1 }] }]]),
    );
    (fixture.service as unknown as { usersService: { findOne: jest.Mock } }).usersService.findOne.mockResolvedValue({
      id: 1,
      username: 'user-1',
      billingFactor: 1000,
    });

    const { price } = (await send(capable)).resources[0];

    expect(price).toMatchObject({ meter: true, items: true, factor: 1000 });
    expect(Buffer.byteLength(JSON.stringify({ price }))).toBeLessThanOrEqual(150);
  });
});
