import { type BackgroundServices, createBackgroundServices } from '../testing/background-services.test-utils';
import { type Harness, createHarness, principal } from '../testing/harness.test-utils';
import { TestReader } from '../testing/reader.test-utils';

const ALICE = 10;

/** Berlin time in summer. */
const local = (text: string) => new Date(`${text}:00+02:00`);

describe('booking at a reader, the review before booking or changing', () => {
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
  const book = (from: string, to: string) =>
    h.reservations.create(principal(ALICE), { resourceId: 1, startTime: local(from), endTime: local(to) });
  const live = () => h.store.findLiveForUser(ALICE, 1, h.clock());
  const times = async () =>
    (await live()).map((b) => `${b.startTime.toISOString().slice(5, 16)} ${(+b.endTime - +b.startTime) / 60000}`);
  const maintenance = (from: string, to: string | null) =>
    h.state.maintenance.push({
      maintenanceId: h.state.maintenance.length + 1,
      resourceId: 1,
      startTime: local(from),
      endTime: to ? local(to) : null,
      reason: null,
    });
  const change = async (id: number, language: 'en' | 'de' = 'en') =>
    (await reader(language).tapPage('booking', id)).tap('change');
  const warns = (r: TestReader) => r.texts().some((text) => text.startsWith('Maintenance'));

  it('does not warn about a maintenance the time only touches', async () => {
    maintenance('2026-06-01T09:00', '2026-06-01T10:00');
    maintenance('2026-06-01T11:00', '2026-06-01T12:00');
    const r = await (await reader().tapPage('reserve')).send('day', 1);
    expect(r.selected()).toEqual(['1 h', '10:00-11:00']);
    await r.tap('reserve');
    expect(r.screen?.key).toBe('review');
    expect(warns(r)).toBe(false);
  });

  it('warns when an own booking moves into a maintenance, and changes nothing before the confirm', async () => {
    const { id } = await book('2026-06-02T14:00', '2026-06-02T15:00');
    maintenance('2026-06-02T15:30', null);
    const r = await change(id);
    await r.send('bar', 16 * 60 + 30);
    await r.tap('save');
    expect(r.screen).toMatchObject({ key: 'review', title: 'Save this new time?' });
    expect(r.texts()).toEqual([
      '16:00-17:00',
      'Tue 2 Jun, Resource 1',
      'Maintenance from Tue 2 Jun, 15:30, no known end. The resource may not be usable then.',
    ]);
    expect(r.buttons().map((b) => b.text)).toEqual(['Back', 'Save new time']);
    expect(await times()).toEqual(['06-02T12:00 60']);
    await r.back();
    expect(r.screen).toMatchObject({ key: 'time', title: 'Change booking' });
    expect(r.texts()).toContain('Tue 2 Jun, 16:00-17:00');
    await r.book('save');
    expect(r.texts()[0]).toBe('New time saved');
    expect(await times()).toEqual(['06-02T14:00 60']);
  });

  it('says that a waiting booking keeps waiting with its new time', async () => {
    await h.enable(1, { approvalRequired: true });
    const { id } = await book('2026-06-02T14:00', '2026-06-02T15:00');
    expect((await live())[0].status).toBe('pending');
    const r = await change(id);
    await r.send('bar', 16 * 60 + 30);
    await r.tap('save');
    expect(r.screen?.title).toBe('Save this new time?');
    expect(r.texts()).toContain('This booking is still waiting for approval, also with the new time.');
    expect(r.buttons().map((b) => b.text)).toEqual(['Back', 'Save new time']);
    await r.tap('confirm');
    expect(await times()).toEqual(['06-02T14:00 60']);
    expect((await live())[0].status).toBe('pending');
  });

  it('asks in German too, for a request and for a new time', async () => {
    const { id } = await book('2026-06-02T14:00', '2026-06-02T15:00');
    await h.enable(1, { approvalRequired: true });
    const r = await (await reader('de').tapPage('reserve')).send('day', 3);
    await r.tap('reserve');
    expect(r.screen?.title).toBe('Diese Zeit anfragen?');
    expect(r.texts()).toContain('Eine verwaltende Person muss diese Buchung genehmigen, bevor sie gültig wird.');
    expect(r.buttons().map((b) => b.text)).toEqual(['Zurück', expect.stringMatching(/^\d\d:\d\d anfragen$/)]);
    const moved = await change(id, 'de');
    await moved.send('bar', 16 * 60 + 30);
    await moved.tap('save');
    expect(moved.screen?.title).toBe('Diese neue Zeit anfragen?');
    expect(moved.texts()).toContain(
      'Eine verwaltende Person muss die neue Zeit genehmigen. Bis dahin behalten Sie Di 2. Juni, 14:00-15:00.',
    );
    expect(moved.buttons().map((b) => b.text)).toEqual(['Zurück', 'Neue Zeit anfragen']);
  });

  describe('running booking', () => {
    let id: number;
    beforeEach(async () => {
      ({ id } = await book('2026-06-01T10:00', '2026-06-01T12:00'));
    });

    it('does not warn about a maintenance that is over when its end moves', async () => {
      maintenance('2026-06-01T10:15', '2026-06-01T10:45');
      h.setNow('2026-06-01T09:05:00Z'); // 11:05 local
      const r = await change(id);
      await r.send('bar', 13 * 60);
      await r.tap('save');
      expect(r.screen).toMatchObject({ key: 'review', title: 'Save this new time?' });
      expect(r.texts()[0]).toBe('10:00-13:00');
      expect(warns(r)).toBe(false);
    });

    it('warns about a maintenance in the time it adds', async () => {
      maintenance('2026-06-01T10:15', '2026-06-01T10:45');
      maintenance('2026-06-01T12:30', '2026-06-01T13:30');
      h.setNow('2026-06-01T09:05:00Z');
      const r = await change(id);
      await r.send('bar', 13 * 60);
      await r.tap('save');
      expect(r.texts()).toContain(
        'Maintenance from Mon 1 Jun, 12:30 until about Mon 1 Jun, 13:30. The resource may not be usable then.',
      );
    });
  });
});
