import { READER_UI_SCREEN_LIMITS } from '@attraccess/plugins-backend-sdk';
import { type BackgroundServices, createBackgroundServices } from '../testing/background-services.test-utils';
import { type Harness, createHarness, principal } from '../testing/harness.test-utils';
import { TestReader } from '../testing/reader.test-utils';

const ALICE = 10;

/** Berlin time in summer. */
const local = (text: string) => new Date(`${text}:00+02:00`);

describe('booking at a reader, rare situations', () => {
  let h: Harness;
  let p: BackgroundServices;

  beforeEach(async () => {
    h = await createHarness(); // Monday, 1 June 2026, 10:00 in Berlin
    p = createBackgroundServices(h);
    await h.enable(1);
    await h.settings.warmUp();
  });
  afterEach(() => h.close());

  const reader = (language: 'en' | 'de' = 'en') => new TestReader(h, p, { userId: ALICE, language });
  const book = (from: Date, to: Date) =>
    h.reservations.create(principal(ALICE), { resourceId: 1, startTime: from, endTime: to });

  it.each(['en', 'de'] as const)('fits a booking over days on its button, whatever its day (%s)', async (language) => {
    await h.enable(1, { maxAdvanceDays: 730, maxDurationMinutes: 3 * 1440, maxActiveBookingsPerUser: 0 });
    for (let week = 1; week < 85; week += 3) {
      const from = new Date(local('2026-06-01T23:30').getTime() + week * 8 * 86_400_000);
      const { id } = await book(from, new Date(from.getTime() + 3 * 86_400_000));
      const [button] = (await reader(language).page()).filter((node) => node.t === 'button' && node.id === 'booking');
      expect(button.t === 'button' && button.text.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxButtonChars);
      await h.reservations.cancel(principal(ALICE), id);
    }
  });

  it.each(['Wartung', 'Maintenance', 'In use', 'Available'])(
    'opens the booking of a machine that is called "%s"',
    async (name) => {
      jest.spyOn(h.directory, 'getResource').mockResolvedValue({ id: 1, name, isDoor: false });
      const { id } = await book(local('2026-06-02T14:00'), local('2026-06-02T15:00'));
      expect((await reader('de').tapPage('booking', id)).texts()[0]).toBe(`Maschine: ${name}`);
    },
  );

  it('asks before it takes a requested time back, and keeps the request on "no"', async () => {
    const { id } = await book(local('2026-06-02T14:00'), local('2026-06-02T15:00'));
    await h.enable(1, { approvalRequired: true });
    const open = () => h.changeRequests.findOpen(id, h.clock());
    await h.changes.change(principal(ALICE), id, { startTime: local('2026-06-02T16:00') });
    const r = await (await reader().tapPage('booking', id)).tap('withdraw');
    expect(r.screen?.title).toBe('Withdraw the change?');
    await r.tap('keep');
    expect(r.screen?.key).toBe('booking');
    expect(await open()).not.toBeNull();
    await r.tap('withdraw');
    // Meanwhile another time was asked for, at the web: that one was never shown here.
    await h.changes.change(principal(ALICE), id, { startTime: local('2026-06-02T18:00') });
    await r.tap('confirm');
    expect(r.notice).toBe('Your booking changed in the meantime. Please look at it again.');
    expect(await open()).toMatchObject({ startTime: local('2026-06-02T18:00') });
  });

  it('does not offer to ask for the same new time again', async () => {
    const { id } = await book(local('2026-06-02T14:00'), local('2026-06-02T15:00'));
    await h.enable(1, { approvalRequired: true });
    await h.changes.change(principal(ALICE), id, { startTime: local('2026-06-02T16:00') });
    const r = await (await reader().tapPage('booking', id)).tap('change');
    await r.send('bar', 16 * 60 + 30);
    expect(r.texts()).toContain('New time waiting for approval');
    expect(r.buttons().find((b) => b.id === 'save')?.disabled).toBe(true);
    await r.send('bar', 17 * 60 + 30);
    expect(r.buttons().find((b) => b.id === 'save')?.disabled).toBeFalsy();
  });
});
