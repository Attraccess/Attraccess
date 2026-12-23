import {
  READER_UI_CAPABILITIES_NONE,
  READER_UI_SCREEN_LIMITS,
  type ReaderUiNode,
} from '@attraccess/plugins-backend-sdk';
import { type BackgroundServices, createBackgroundServices } from '../testing/background-services.test-utils';
import { type Harness, createHarness, principal } from '../testing/harness.test-utils';
import { SCREEN_READER, TILE_READER, TestReader } from '../testing/reader.test-utils';
import { parseLocalDate } from '../time/zone';

const ALICE = 10;
const BOB = 11;
const MANAGER = 99;

/** Berlin time in summer. */
const local = (text: string) => new Date(`${text}:00+02:00`);
const OPENING = { start: '08:00', end: '20:00' };
const WORKDAYS = { mon: [OPENING], tue: [OPENING], wed: [OPENING], thu: [OPENING], fri: [OPENING], sat: [], sun: [] };

describe('booking at a reader', () => {
  let h: Harness;
  let p: BackgroundServices;

  beforeEach(async () => {
    h = await createHarness(); // Monday, 1 June 2026, 10:00 in Berlin
    p = createBackgroundServices(h);
    await h.enable(1);
    await h.settings.warmUp();
    h.makeManager(MANAGER, 1);
  });
  afterEach(() => h.close());

  const reader = (userId: number | undefined = ALICE, language: 'en' | 'de' = 'en') =>
    new TestReader(h, p, { userId, language });
  const book = (userId: number, from: string, to: string) =>
    h.reservations.create(principal(userId), { resourceId: 1, startTime: local(from), endTime: local(to) });
  const live = (userId = ALICE) => h.store.findLiveForUser(userId, 1, h.clock());
  const times = async (userId = ALICE) =>
    (await live(userId)).map((b) => `${b.startTime.toISOString().slice(5, 16)} ${(+b.endTime - +b.startTime) / 60000}`);
  /** Reserve opens the calendar; a tap on the day (default: today) opens that day's suggestions. */
  const reserveOn = async (r: TestReader, day = 1) => {
    await r.tapPage('reserve');
    expect(r.screen?.key).toBe('calendar');
    return r.send('day', day);
  };
  /** The latest suggestion of the day, then "Other time": the time screen at 18:00. */
  const lateOther = async (r: TestReader) => (await r.tapText('18:00-19:00')).tap('other');
  /** The day bar of the open screen. */
  const timelineOf = (r: TestReader) => {
    const find = (node: ReaderUiNode): ReaderUiNode | undefined =>
      node.t === 'timeline' ? node : 'c' in node ? node.c.map(find).find(Boolean) : undefined;
    return r.screen ? find(r.screen.body) : undefined;
  };
  const buttonsOf = async (r: TestReader) =>
    (await r.page()).flatMap((n) => (n.t === 'button' ? [`${n.id}:${n.text}`] : []));

  describe('resource page', () => {
    it('offers Reserve and the own live bookings, nearest first, two of them directly', async () => {
      expect(await buttonsOf(reader())).toEqual(['reserve:Reserve']);
      await book(ALICE, '2026-06-03T14:00', '2026-06-03T15:00');
      await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      await book(BOB, '2026-06-02T09:00', '2026-06-02T10:00');
      expect(await buttonsOf(reader())).toEqual([
        'reserve:Reserve',
        'booking:Tue 2 Jun, 14:00-15:00',
        'booking:Wed 3 Jun, 14:00-15:00',
      ]);
      await book(ALICE, '2026-06-04T14:00', '2026-06-04T15:00');
      expect(await buttonsOf(reader(ALICE, 'de'))).toEqual([
        'reserve:Reservieren',
        'booking:Di 2. Juni, 14:00-15:00',
        'booking:Mi 3. Juni, 14:00-15:00',
        'bookings:Alle 3 Buchungen',
      ]);
    });

    it('shows nothing while signed out and nothing on readers without screens', async () => {
      const base = { readerId: 1, resourceId: 1, language: 'en' as const };
      expect(await p.readerScreens.getActions({ ...base, capabilities: SCREEN_READER })).toBeNull();
      expect(
        await p.readerScreens.getActions({ ...base, userId: ALICE, capabilities: READER_UI_CAPABILITIES_NONE }),
      ).toBeNull();
    });

    it('hides Reserve without the right, for hidden machines and while disabled; own bookings stay', async () => {
      await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const own = ['booking:Tue 2 Jun, 14:00-15:00'];
      await h.enable(1, { whoCanBook: 'can-start' });
      expect(await buttonsOf(reader())).toEqual(own);
      await h.enable(1);
      h.hideFrom(ALICE, 1);
      expect(await buttonsOf(reader())).toEqual(own);
      h.state.hiddenFrom.clear();
      await h.settings.update(1, { enabled: false });
      expect(await buttonsOf(reader())).toEqual(own);
      expect(await buttonsOf(reader(BOB))).toEqual([]);
      // While switched off the booking can still be cancelled, but not moved.
      const r = await reader().tapPage('booking', (await live())[0].id);
      expect(r.buttons().map((b) => b.id)).toEqual(['cancel']);
    });

    it('only shortens or cancels a booking once the right to book is gone', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      await h.enable(1, { whoCanBook: 'can-start' });
      const r = await reader().tapPage('booking', id);
      expect(r.buttons().map((b) => b.id)).toEqual(['change', 'cancel']);
      await r.tap('change');
      await r.send('bar', 16 * 60 + 30);
      expect(r.buttons().find((b) => b.id === 'save')?.disabled).toBe(true);
      await r.back();
      await r.tap('change');
      await r.tap('duration', 45);
      await r.book('save');
      expect(r.texts()[0]).toBe('New time saved');
      expect(await times()).toEqual(['06-02T12:00 45']);
    });

    it('shortens a long name visibly', async () => {
      jest.spyOn(h.directory, 'getResource').mockResolvedValue({ id: 1, name: 'M'.repeat(80), isDoor: false });
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      expect((await reader().tapPage('booking', id)).texts()[0]).toBe(`Machine: ${'M'.repeat(37)}...`);
    });

    it('promises no check-in for a door', async () => {
      h.state.doors.add(1);
      await h.enable(1);
      const r = await (await reserveOn(reader())).book('reserve');
      expect(r.texts()).toEqual(['Reserved for you', '10:00-11:00', 'Mon 1 Jun, Resource 1']);
      expect((await reader().tapPage('booking', (await live())[0].id)).texts()).toHaveLength(4);
    });
  });

  describe('resource page with tiles', () => {
    const tiles = (userId = ALICE, language: 'en' | 'de' = 'en') =>
      new TestReader(h, p, { userId, language, capabilities: TILE_READER });
    const tilesOf = async (r: TestReader) =>
      (await r.page()).map((n) => (n.t === 'button' ? [n.id, n.text, n.caption, n.variant] : [n.t]));

    it('has one tile: the calendar without a booking, otherwise the own bookings', async () => {
      expect(await tilesOf(tiles())).toEqual([['reserve', 'Reserve', undefined, 'secondary']]);
      expect((await tiles().tapPage('reserve')).screen?.key).toBe('calendar');
      await book(ALICE, '2026-06-03T14:00', '2026-06-03T15:00');
      expect(await tilesOf(tiles())).toEqual([['bookings', 'Reserve', '1 booking of yours', 'secondary']]);
      await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      expect(await tilesOf(tiles())).toEqual([['bookings', 'Reserve', '2 bookings of yours', 'secondary']]);
      expect(await tilesOf(tiles(ALICE, 'de'))).toEqual([
        ['bookings', 'Reservieren', '2 eigene Buchungen', 'secondary'],
      ]);
      const r = await tiles().tapPage('bookings');
      expect(r.buttons().map((b) => b.text)).toEqual([
        'Tue 2 Jun, 14:00-15:00',
        'Wed 3 Jun, 14:00-15:00',
        'New booking',
      ]);
      await r.tap('reserve');
      expect(r.screen?.key).toBe('calendar');
      await r.send('day', 1);
      expect(r.screen?.key).toBe('suggestions');
      await r.book('reserve');
      expect(r.texts()[0]).toBe('Reserved for you');
      expect(await live()).toHaveLength(3);
    });

    it('keeps paging, changing and cancelling behind the tile', async () => {
      await h.enable(1, { maxActiveBookingsPerUser: 0 });
      for (let day = 10; day < 18; day += 1) await book(ALICE, `2026-06-${day}T14:00`, `2026-06-${day}T15:00`);
      const r = await tiles().tapPage('bookings');
      await r.tap('page');
      expect(r.buttons().some((b) => b.id === 'reserve')).toBe(true);
      await r.tap('booking', (await live())[7].id);
      expect(r.buttons().map((b) => b.id)).toEqual(['change', 'cancel']);
      await r.back();
      expect(r.screen?.key).toBe('list');
      await r.back();
      expect(r.screen?.back).toBe('close');
    });

    it('offers no new booking at the limit or without the right, but still the own bookings', async () => {
      await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      await h.enable(1, { maxActiveBookingsPerUser: 1 });
      const full = await tiles().tapPage('bookings');
      expect(full.texts()[0]).toBe('You already have 1 booking');
      expect(full.buttons().map((b) => b.id)).toEqual(['booking']);

      await h.enable(1, { whoCanBook: 'can-start' });
      expect(await tilesOf(tiles())).toEqual([['bookings', 'Your bookings', '1 booking of yours', 'secondary']]);
      expect((await tiles().tapPage('bookings')).buttons().map((b) => b.id)).toEqual(['booking']);
      expect(await tilesOf(tiles(BOB))).toEqual([]);

      await h.enable(1);
      h.hideFrom(ALICE, 1);
      expect((await tilesOf(tiles()))[0][1]).toBe('Your bookings');
      expect((await tiles().tapPage('bookings')).buttons().map((b) => b.id)).toEqual(['booking']);
      h.state.hiddenFrom.clear();

      await h.settings.update(1, { enabled: false });
      expect((await tilesOf(tiles()))[0][1]).toBe('Your bookings');
      expect((await tiles().tapPage('bookings')).buttons().map((b) => b.id)).toEqual(['booking']);
    });
  });

  describe('suggestions', () => {
    it('books the preselected time with two taps and tells the holder', async () => {
      const r = await reserveOn(reader());
      expect(r.screen).toMatchObject({ key: 'suggestions', title: 'Reserve Resource 1' });
      expect(r.texts()[0]).toBe('Today, 1 Jun');
      expect(r.selected()).toEqual(['1 h', '10:00-11:00']);
      expect(r.buttons().map((b) => b.text)).toEqual([
        ...['30 min', '1 h', '2 h', '4 h'],
        ...['10:00-11:00', '12:00-13:00', '15:00-16:00', '18:00-19:00'],
        ...['Other time', 'Reserve 10:00'],
      ]);
      await r.book('reserve');
      expect(r.screen?.key).toBe('result');
      expect(r.texts().slice(0, 3)).toEqual(['Reserved for you', '10:00-11:00', 'Mon 1 Jun, Resource 1']);
      expect(await times()).toEqual(['06-01T08:00 60']);
      await h.reservations.flushNotifications();
      expect(h.notifier.onConfirmed).toHaveBeenCalledTimes(1);
      expect(h.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ details: expect.objectContaining({ viaReader: true }) }),
      );
      await r.tap('done');
      expect(r.screen).toBeNull();
    });

    it('offers exactly what the web gets, for every preset', async () => {
      await h.enable(1, { bookableHours: WORKDAYS });
      await book(BOB, '2026-06-01T18:00', '2026-06-01T19:30');
      const r = await reserveOn(reader());
      for (const minutes of [30, 60, 120, 240]) {
        await r.tap('duration', minutes);
        const web = await h.bookingOptions.options(
          principal(ALICE),
          1,
          minutes,
          parseLocalDate('2026-06-01') ?? undefined,
        );
        const state = r.screen?.state as { offers: { start: number }[]; pick: number };
        expect(state.offers.map((offer) => offer.start * 60_000)).toEqual(web.suggestions.map((s) => +s.start));
        expect(state.pick).toBe(web.preselected);
      }
    });

    it('says on the review, not before, that a manager has to approve the booking', async () => {
      await h.enable(1, { approvalRequired: true });
      const approval = 'A manager has to approve this booking before it becomes valid.';
      const r = await reserveOn(reader());
      // Before it the button says "Request" and nothing else takes room.
      expect(r.texts()).not.toContain(approval);
      expect(r.buttons().map((b) => b.text)).toContain('Request 10:15');
      await r.tap('reserve');
      expect(r.screen).toMatchObject({ key: 'review', title: 'Request this time?' });
      expect(r.texts()).toContain(approval);
      expect(r.buttons().map((b) => b.text)).toEqual(['Back', 'Request 10:15']);
      await r.tap('back');
      expect(r.screen?.key).toBe('suggestions');
      expect(r.buttons().map((b) => b.text)).toContain('Request 10:15');
      await r.tap('other');
      expect(r.texts()).not.toContain(approval);
      await r.tap('reserve');
      expect(r.texts()).toContain(approval);
      await r.tap('confirm');
      expect(r.screen?.key).toBe('result');
      expect((await live())[0].status).toBe('pending');
    });

    it('has a review without notes when nothing needs saying, and its back button leads where it came from', async () => {
      const r = await reserveOn(reader());
      await r.tap('reserve');
      expect(r.screen).toMatchObject({ key: 'review', title: 'Reserve this time?' });
      expect(r.texts()).toEqual(['10:00-11:00', 'Mon 1 Jun, Resource 1']);
      expect(await times()).toEqual([]);
      await r.back();
      expect(r.screen?.key).toBe('suggestions');
      expect(r.selected()).toEqual(['1 h', '10:00-11:00']);
      await r.tap('other');
      await r.tap('duration', r.buttons().find((b) => b.id === 'duration' && b.text === '+')?.value);
      await r.tap('reserve');
      expect(r.screen?.key).toBe('review');
      expect(r.texts()[0]).toBe('10:00-11:15');
      await r.tap('back');
      expect(r.screen?.key).toBe('time');
      expect(r.texts()).toContain('Mon 1 Jun, 10:00-11:15');
    });

    it('goes back from the review to the same offers with the chosen one still chosen, without a new search', async () => {
      const r = await reserveOn(reader());
      await r.tapText('18:00-19:00');
      await r.tap('reserve');
      expect(r.buttons().map((b) => b.text)).toEqual(['Back', 'Reserve 18:00']);
      // The offers it keeps for the way back stay well within the host's limit.
      expect(JSON.stringify(r.screen?.state).length).toBeLessThan(READER_UI_SCREEN_LIMITS.maxStateBytes / 4);
      h.storageCalls.length = 0;
      await r.back();
      expect(h.storageCalls).toEqual([]);
      expect(r.screen?.key).toBe('suggestions');
      expect(r.selected()).toEqual(['1 h', '18:00-19:00']);
      expect(r.buttons().map((b) => b.text)).toContain('Reserve 18:00');
      await r.book('reserve');
      expect(await times()).toEqual(['06-01T16:00 60']);
    });

    it('chooses another offer without a new search', async () => {
      const r = await reserveOn(reader());
      h.storageCalls.length = 0;
      await r.tap('offer', 3);
      expect(h.storageCalls).toEqual([]);
      expect(r.selected()).toEqual(['1 h', '18:00-19:00']);
      await r.book('reserve');
      expect(await times()).toEqual(['06-01T16:00 60']);
    });

    it('says so when nothing is free up to the last bookable day', async () => {
      await h.enable(1, { maxAdvanceDays: 2, maxDurationMinutes: 10_080 });
      await book(BOB, '2026-06-01T10:30', '2026-06-04T10:30');
      const r = await reserveOn(reader(ALICE, 'de'));
      expect(r.texts()).toContain('An diesem Tag ist für 1 Std. nichts frei.');
      expect(r.texts()).toContain('Versuchen Sie eine kürzere Dauer.');
      expect(r.screen?.actions).toBeUndefined();
      await r.tap('duration', 30);
      expect(r.selected()).toEqual(['30 min', '10:00-10:30']);
    });
  });

  it('suggests no shorter time when that is not free either', async () => {
    await h.enable(1, { maxAdvanceDays: 1, maxDurationMinutes: 10_080 });
    await book(BOB, '2026-06-01T10:00', '2026-06-05T10:00');
    const r = await reserveOn(reader());
    expect(r.texts()).toContain('Nothing free on this day for 1 h.');
    expect(r.texts()).not.toContain('Try a shorter time.');
  });

  describe('limit', () => {
    it('is said before a time is chosen, with the bookings that can make room', async () => {
      await h.enable(1, { maxActiveBookingsPerUser: 2 });
      await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const second = await book(ALICE, '2026-06-03T14:00', '2026-06-03T15:00');
      const r = await reader().tapPage('reserve');
      expect(r.screen?.key).toBe('list');
      expect(r.texts()[0]).toBe('You already have 2 bookings');
      await r.tap('booking', second.id);
      await r.back();
      expect(r.screen?.key).toBe('list');
      await r.tap('booking', second.id);
      await r.tap('cancel');
      await r.tap('confirm');
      expect(r.texts()[0]).toBe('Booking cancelled');
      expect((await reserveOn(reader())).screen?.key).toBe('suggestions');
    });

    it('is also said when it was reached on another device meanwhile', async () => {
      await h.enable(1, { maxActiveBookingsPerUser: 1 });
      const r = await reserveOn(reader());
      await book(ALICE, '2026-06-03T14:00', '2026-06-03T15:00');
      await r.book('reserve');
      expect(r.texts()[0]).toBe('You already have 1 booking');
      expect(await live()).toHaveLength(1);
    });

    it('lists many bookings in pages', async () => {
      await h.enable(1, { maxActiveBookingsPerUser: 0 });
      for (let i = 0; i < 10; i += 1) {
        await book(ALICE, `2026-06-${String(10 + i)}T14:00`, `2026-06-${String(10 + i)}T15:00`);
      }
      const r = await reader().tapPage('bookings');
      expect(r.buttons().filter((b) => b.id === 'booking')).toHaveLength(6);
      await r.tap('page');
      expect(r.buttons().filter((b) => b.id === 'booking')).toHaveLength(4);
      await r.back();
      expect(r.buttons().filter((b) => b.id === 'booking')).toHaveLength(6);
      expect(r.screen?.back).toBe('close');
    });
  });

  describe('other time', () => {
    beforeEach(() => h.enable(1, { bookableHours: WORKDAYS, maxAdvanceDays: 60 }));

    it('moves start and duration over taken times', async () => {
      await book(BOB, '2026-06-01T15:00', '2026-06-01T18:00');
      const r = await lateOther(await reserveOn(reader()));
      expect(r.texts()).toEqual(['Start', 'Duration', '18:00', '1 h', 'Mon 1 Jun, 18:00-19:00']);
      expect(r.find('timeline')).toMatchObject({ spanMinutes: 720, selected: [600, 660] });
      expect(r.arrowNode('day', 'previous').disabled).toBe(true);
      const minus = r.buttons().find((b) => b.id === 'start' && b.text === '-');
      await r.tap('start', minus?.value);
      expect(r.texts()).toContain('Mon 1 Jun, 14:00-15:00');
      // Nothing longer fits before the other booking.
      expect(
        r
          .buttons()
          .filter((b) => b.id === 'duration')
          .map((b) => b.disabled),
      ).toEqual([undefined, true]);
      await r.book('reserve');
      expect(await times()).toEqual(['06-01T12:00 60']);
    });

    it('snaps a tap on the bar to the nearest free start and keeps it on other days', async () => {
      await book(BOB, '2026-06-01T15:00', '2026-06-01T18:00');
      const r = await lateOther(await reserveOn(reader()));
      // The middle at 15:40 means a start at 15:10, which is taken: 14:00 is closer than 18:00.
      await r.send('bar', 8 * 60 - 20);
      expect(r.texts()).toContain('Mon 1 Jun, 14:00-15:00');
      await r.arrow('day', 'next');
      expect(r.texts()).toContain('Tue 2 Jun, 14:00-15:00');
      await r.tap('today');
      expect(r.buttons().find((b) => b.id === 'calendar')?.text).toBe('Today, 1 Jun');
      expect(r.buttons().find((b) => b.id === 'today')?.disabled).toBe(true);
    });

    it.each([
      ['in the middle of the day', 4 * 60 + 30, 'Mon 1 Jun, 12:00-13:00'],
      // Before 10:00 is already over.
      ['at the start of the bar, before the first free start', 0, 'Mon 1 Jun, 10:00-11:00'],
      ['at the end of the bar', 12 * 60, 'Mon 1 Jun, 19:00-20:00'],
      ['on a taken time, closer to the free time after it', 9 * 60, 'Mon 1 Jun, 18:00-19:00'],
    ])('puts the middle of the booking where the bar is tapped or let go: %s', async (_where, minute, chosen) => {
      await book(BOB, '2026-06-01T15:00', '2026-06-01T18:00');
      const r = await lateOther(await reserveOn(reader()));
      await r.send('bar', minute);
      expect(r.texts()).toContain(chosen);
    });

    it('lets a finger slide the booking along the bar, but not on a day without a free time', async () => {
      for (const from of ['10:30', '14:00', '18:00']) {
        await book(BOB, `2026-06-01T${from}`, `2026-06-01T${from === '18:00' ? 20 : Number(from.slice(0, 2)) + 4}:00`);
      }
      const r = await (await reserveOn(reader(), 2)).tap('other');
      expect(timelineOf(r)).toMatchObject({ drag: 'move' });
      await r.arrow('day', 'previous');
      expect(r.texts()).toContain('Nothing free on this day for 1 h.');
      expect(timelineOf(r)).toMatchObject({ t: 'timeline' });
      expect(timelineOf(r)).not.toHaveProperty('drag');
    });

    it('skips closed days with the arrows', async () => {
      h.setNow('2026-06-05T08:00:00Z'); // Friday
      const r = await (await reserveOn(reader(), 5)).tap('other');
      await r.arrow('day', 'next');
      expect(r.buttons().find((b) => b.id === 'calendar')?.text).toBe('Mon 8 Jun');
    });

    it('picks a day in the calendar, which carries the same marks as the web', async () => {
      const r = await lateOther(await reserveOn(reader()));
      await r.tap('calendar');
      expect(r.screen?.title).toBe('Pick a day for 1 h');
      const calendar = r.find('calendar');
      expect(calendar).toMatchObject({ lead: 0, today: 1, selected: 1 });
      const web = await h.bookingOptions.month(principal(ALICE), 1, { year: 2026, month: 6, durationMinutes: 60 });
      expect(calendar.days).toBe(web.days.map(({ mark }) => ({ none: '-', some: 's', mostly: 'm' })[mark]).join(''));
      expect(r.buttons().find((b) => b.id === 'today')?.disabled).toBe(true);
      await r.arrow('month', 'next');
      expect(r.find('calendar').today).toBeUndefined();
      // The last bookable day is in July.
      expect(r.arrowNode('month', 'next').disabled).toBe(true);
      await r.send('day', 10);
      expect(r.texts()).toContain('Fri 10 Jul, 18:00-19:00');
    });

    it('goes back step by step without losing the choice', async () => {
      const r = await lateOther(await reserveOn(reader()));
      await r.tap('calendar');
      await r.tap('months');
      expect(r.screen?.title).toBe('Pick a month');
      expect(r.texts()).toContain('You can book until Fri 31 Jul 2026');
      const months = r.buttons().filter((b) => b.id === 'month');
      expect(months.filter((b) => !b.disabled).map((b) => b.text)).toEqual(['Jun', 'Jul']);
      expect(months.find((b) => b.current)?.text).toBe('Jun');
      expect(months.find((b) => b.variant === 'primary')?.text).toBe('Jun');
      await r.tapText('Jul');
      expect(r.screen?.key).toBe('calendar');
      await r.back();
      expect(r.texts()).toContain('Mon 1 Jun, 18:00-19:00');
      await r.back();
      expect(r.screen?.key).toBe('suggestions');
    });

    it('names the end day of a booking over several days', async () => {
      await h.enable(1, { maxDurationMinutes: 10_080, bookableHours: {} });
      const r = await lateOther(await reserveOn(reader(ALICE, 'de')));
      for (const minutes of [1440, 2880]) await r.send('duration', minutes);
      expect(r.texts()).toContain('2 Tage');
      expect(r.texts()).toContain('Mo 1. Juni, 18:00 - Mi 3. Juni, 18:00');
    });

    it('says when the day has no room, and offers no booking', async () => {
      for (const from of ['10:30', '14:00', '18:00']) {
        await book(BOB, `2026-06-01T${from}`, `2026-06-01T${from === '18:00' ? 20 : Number(from.slice(0, 2)) + 4}:00`);
      }
      const r = await (await reserveOn(reader(), 2)).tap('other');
      await r.arrow('day', 'previous');
      expect(r.texts()).toContain('Nothing free on this day for 1 h.');
      expect(r.buttons().find((b) => b.id === 'reserve')?.disabled).toBe(true);
    });

    it('leads with one tap to the longest time there is room for', async () => {
      await book(BOB, '2026-06-01T10:30', '2026-06-01T14:30');
      await book(BOB, '2026-06-01T14:30', '2026-06-01T18:30');
      await book(BOB, '2026-06-01T19:00', '2026-06-01T20:00');
      const r = await (await reserveOn(reader(), 2)).tap('other');
      await r.arrow('day', 'previous');
      expect(r.texts()).toContain('Nothing free on this day for 1 h.');
      await r.tap('duration', 30);
      expect(r.texts()).toContain('Mon 1 Jun, 10:00-10:30');
    });

    it('shows maintenance and own bookings, but never a name', async () => {
      h.state.maintenance.push({
        maintenanceId: 1,
        resourceId: 1,
        startTime: local('2026-06-01T12:00'),
        endTime: local('2026-06-01T13:00'),
        reason: null,
      });
      await book(ALICE, '2026-06-01T14:00', '2026-06-01T15:00');
      await book(BOB, '2026-06-01T16:00', '2026-06-01T17:00');
      const r = await (await reserveOn(reader())).tap('other');
      const { cells, legend } = r.find('timeline');
      expect(new Set(cells)).toEqual(new Set(['x', 'f', 'm', 'o', 'r']));
      expect(legend.map(({ kind }) => kind)).toEqual(['free', 'reserved', 'maintenance', 'own', 'selected']);
      expect(JSON.stringify(r.screen)).not.toContain(`user${BOB}`);
    });
  });

  describe('when somebody was faster', () => {
    it('says so and offers the nearest free time, the same as the web', async () => {
      const r = await reserveOn(reader());
      await book(BOB, '2026-06-01T10:00', '2026-06-01T11:00');
      await r.book('reserve');
      expect(r.screen?.key).toBe('time');
      const nearest = await h.bookingOptions.nearest(principal(ALICE), 1, {
        start: local('2026-06-01T10:00'),
        durationMinutes: 60,
      });
      expect(nearest).toEqual(local('2026-06-01T11:00'));
      expect(r.texts()).toContain('10:00 was just taken. Nearest free time: 11:00.');
      expect(await live()).toEqual([]);
      await r.book('reserve');
      expect(await times()).toEqual(['06-01T09:00 60']);
    });

    it('gives the last free time to only one of two readers', async () => {
      const [a, b] = [await reserveOn(reader(ALICE)), await reserveOn(reader(BOB))];
      await Promise.all([a.book('reserve'), b.book('reserve')]);
      expect([a.screen?.key, b.screen?.key].sort()).toEqual(['result', 'time']);
      expect((await live(ALICE)).length + (await live(BOB)).length).toBe(1);
    });

    it('offers the next time when the chosen one has passed', async () => {
      const r = await reserveOn(reader());
      await r.tap('offer', 0);
      h.setNow('2026-06-01T08:20:00Z');
      await r.book('reserve');
      expect(r.texts()).toContain('10:00 is no longer possible. Nearest free time: 10:30.');
    });
  });

  it('names the allowed lengths when the rules changed meanwhile', async () => {
    const r = await lateOther(await reserveOn(reader(ALICE, 'de')));
    await h.enable(1, { maxDurationMinutes: 30 });
    await r.book('reserve');
    expect(r.texts()).toContain('Die Regeln wurden geändert: Eine Buchung dauert hier 15 min bis 30 min.');
    expect(await live()).toEqual([]);
    await r.book('reserve');
    expect(await times()).toEqual(['06-01T16:00 30']);
  });

  describe('day first', () => {
    it('opens the calendar for Reserve and for Reserve in the list, and closes the flow with Back', async () => {
      const r = await reader().tapPage('reserve');
      expect(r.screen).toMatchObject({ key: 'calendar', back: 'action' });
      expect(r.find('calendar').selected).toBeUndefined();
      await r.back();
      expect(r.screen).toBeNull();
      await book(ALICE, '2026-06-03T14:00', '2026-06-03T15:00');
      const list = await new TestReader(h, p, { userId: ALICE, capabilities: TILE_READER }).tapPage('bookings');
      await list.tap('reserve');
      expect(list.screen?.key).toBe('calendar');
    });

    it('shows the suggestions of the chosen day, goes back to the calendar and on to the time of that day', async () => {
      const r = await reserveOn(reader(), 3);
      expect(r.texts()[0]).toBe('Wed 3 Jun');
      expect(r.buttons().map((b) => b.text)).toEqual([
        ...['30 min', '1 h', '2 h', '4 h'],
        ...['00:00-01:00', '12:00-13:00', '15:00-16:00', '18:00-19:00'],
        ...['Other time', 'Reserve 00:00'],
      ]);
      await r.back();
      expect(r.screen?.key).toBe('calendar');
      expect(r.find('calendar').selected).toBe(3);
      await r.send('day', 4);
      await r.tap('duration', 120);
      expect(r.texts()[0]).toBe('Thu 4 Jun');
      await r.tapText('15:00-17:00');
      await r.tap('other');
      expect(r.screen?.key).toBe('time');
      expect(r.texts()).toContain('Thu 4 Jun, 15:00-17:00');
      await r.back();
      expect(r.screen?.key).toBe('suggestions');
      expect(r.texts()[0]).toBe('Thu 4 Jun');
    });

    it('goes to the time of the day with a tap on a day of the calendar opened from there', async () => {
      const r = await lateOther(await reserveOn(reader()));
      await r.tap('calendar');
      await r.send('day', 4);
      expect(r.screen?.key).toBe('time');
      await r.tap('calendar');
      await r.back();
      expect(r.screen?.key).toBe('time');
    });

    it('says when the chosen day has no room and keeps the calendar one tap away', async () => {
      await h.enable(1, { bookableHours: { tue: [{ start: '08:00', end: '08:30' }] } });
      const r = await reserveOn(reader(), 2);
      expect(r.texts()).toContain('Nothing free on this day for 1 h.');
      expect(r.screen?.actions).toBeUndefined();
      await r.back();
      expect(r.screen?.key).toBe('calendar');
    });
  });

  describe('maintenance', () => {
    const maintenance = (from: string, to: string | null) =>
      h.state.maintenance.push({
        maintenanceId: 1,
        resourceId: 1,
        startTime: local(from),
        endTime: to ? local(to) : null,
        reason: null,
      });
    const WARNING =
      'Maintenance from Mon 1 Jun, 11:00 until about Mon 1 Jun, 13:00. The resource may not be usable then.';

    it.each([
      ['an open end, or an overdue one (no known end for the host)', '2026-05-20T00:00', null],
      ['a running one with an end ahead', '2026-05-20T00:00', '2026-06-20T00:00'],
      ['a planned one', '2026-06-01T09:00', '2026-06-30T00:00'],
    ])('never hides a day or a time: %s', async (_name, from, to) => {
      maintenance(from, to);
      const r = await reader().tapPage('reserve');
      // Every weekday of June from today on keeps its free mark.
      expect(r.find('calendar').days.slice(0, 30)).not.toContain('-');
      await r.send('day', 1);
      expect(r.buttons().map((b) => b.text)).toContain('10:00-11:00');
    });

    it('warns on the review of the chosen time, from the suggestions and from the time screen, and still books', async () => {
      maintenance('2026-06-01T11:00', '2026-06-01T13:00');
      const r = await reserveOn(reader());
      await r.tapText('12:00-13:00');
      expect(r.texts()).not.toContain(WARNING);
      await r.tap('reserve');
      expect(r.screen?.key).toBe('review');
      expect(r.texts()).toContain(WARNING);
      await r.tap('back');
      expect(r.selected()).toEqual(['1 h', '12:00-13:00']);
      await r.tap('other');
      expect(r.texts()).not.toContain(WARNING);
      await r.tap('reserve');
      expect(r.texts()).toContain(WARNING);
      await r.tap('confirm');
      expect(r.texts()[0]).toBe('Reserved for you');
      expect(await times()).toEqual(['06-01T10:00 60']);
    });

    it('does not warn on the review of a time outside the maintenance', async () => {
      maintenance('2026-06-01T14:00', '2026-06-01T15:00');
      const r = await reserveOn(reader());
      await r.tap('reserve');
      expect(r.screen?.key).toBe('review');
      expect(r.texts().join(' ')).not.toContain('Maintenance');
    });

    it('keeps the screen within its size limit however many maintenance windows are planned', async () => {
      for (let day = 2; day <= 28; day++) {
        for (const hour of [1, 5, 9, 13, 17, 21]) {
          const date = `2026-06-${String(day).padStart(2, '0')}`;
          maintenance(`${date}T${String(hour).padStart(2, '0')}:00`, `${date}T${String(hour + 1).padStart(2, '0')}:00`);
        }
      }
      const r = await reserveOn(reader());
      expect(r.screen?.key).toBe('suggestions');
      expect(JSON.stringify(r.screen?.state).length).toBeLessThan(READER_UI_SCREEN_LIMITS.maxStateBytes);
    });

    it('names on the review the first window each offered time overlaps', async () => {
      const at = (minutes: number) =>
        `2026-06-01T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      for (let minute = 10 * 60 + 5; minute < 23 * 60; minute += 20) maintenance(at(minute), at(minute + 10));
      const r = await reserveOn(reader());
      await r.tap('duration', 240);
      const offers = r.buttons().filter((b) => b.id === 'offer');
      expect(offers.length).toBeGreaterThan(1);
      for (const offer of offers) {
        await r.tap('offer', offer.value);
        await r.tap('reserve');
        const hour = Number(offer.text.slice(0, 2));
        expect(r.texts()).toContain(
          `Maintenance from Mon 1 Jun, ${at(hour * 60 + 5).slice(11)} until about Mon 1 Jun, ${at(hour * 60 + 15).slice(11)}. The resource may not be usable then.`,
        );
        await r.tap('back');
        expect(r.selected()).toEqual(['4 h', offer.text]);
      }
    });

    it('warns on the review about maintenance after the end of the bar', async () => {
      await h.enable(1, { bookableHours: {} });
      maintenance('2026-06-02T00:30', '2026-06-02T02:00');
      const r = await (await reserveOn(reader())).tap('other');
      await r.send('duration', 120);
      await r.send('bar', 23 * 60 + 60);
      expect(r.texts()).toContain('Mon 1 Jun, 23:00 - Tue 2 Jun, 01:00');
      expect(r.texts().join(' ')).not.toContain('Maintenance');
      await r.tap('reserve');
      expect(r.texts()).toContain(
        'Maintenance from Tue 2 Jun, 00:30 until about Tue 2 Jun, 02:00. The resource may not be usable then.',
      );
    });

    it('warns on the review of the time that "just taken" moved to', async () => {
      maintenance('2026-06-01T11:00', '2026-06-01T12:00');
      const r = await reserveOn(reader());
      await book(BOB, '2026-06-01T10:00', '2026-06-01T11:00');
      await r.book('reserve');
      expect(r.texts()).toContain('10:00 was just taken. Nearest free time: 11:00.');
      await r.tap('reserve');
      expect(r.texts()).toContain(
        'Maintenance from Mon 1 Jun, 11:00 until about Mon 1 Jun, 12:00. The resource may not be usable then.',
      );
    });

    it('says "no known end" for an open-ended or overdue maintenance, in German too', async () => {
      maintenance('2026-06-01T09:00', null);
      const r = await (await reserveOn(reader(ALICE, 'de'))).tap('reserve');
      expect(r.screen?.title).toBe('Diese Zeit reservieren?');
      expect(r.texts()).toContain(
        'Wartung ab Mo 1. Juni, 09:00, Ende unbekannt. Die Ressource ist dann möglicherweise nicht nutzbar.',
      );
      expect(r.buttons().map((b) => b.text)).toEqual(['Zurück', '10:00 reservieren']);
    });

    it('does not say "taken" when maintenance was planned meanwhile: it books', async () => {
      const r = await reserveOn(reader());
      maintenance('2026-06-01T10:00', '2026-06-01T11:00');
      await r.book('reserve');
      expect(r.texts()[0]).toBe('Reserved for you');
    });
  });

  describe('own booking', () => {
    it('moves it: the old time stays visible until the new one is saved', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const r = await reader().tapPage('booking', id);
      expect(r.texts()).toEqual([
        'Machine: Resource 1',
        '14:00-15:00',
        'Tue 2 Jun (1 h)',
        'Confirmed',
        'Check in from 13:45 to 14:15 by starting the machine.',
      ]);
      await r.tap('change');
      expect(r.screen).toMatchObject({ key: 'time', title: 'Change booking' });
      expect(r.find('timeline').previous).toBeUndefined();
      expect(r.buttons().find((b) => b.id === 'save')?.disabled).toBe(true);
      await r.arrow('day', 'next');
      await r.arrow('day', 'previous');
      const plus = r.buttons().find((b) => b.id === 'start' && b.text === '+');
      await r.tap('start', plus?.value);
      expect(r.find('timeline')).toMatchObject({ previous: [840, 900], selected: [855, 915] });
      expect(await times()).toEqual(['06-02T12:00 60']);
      await r.book('save');
      expect(r.texts()[0]).toBe('New time saved');
      expect(await times()).toEqual(['06-02T12:15 60']);
      expect((await live())[0].id).toBe(id);
      await h.reservations.flushNotifications();
      expect(h.notifier.onChanged).toHaveBeenCalledTimes(1);
    });

    it('lets a finger slide a booking that has not started along the bar', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const r = await (await reader().tapPage('booking', id)).tap('change');
      expect(timelineOf(r)).toMatchObject({ drag: 'move' });
    });

    it('keeps the old time when the new one was taken', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const r = await (await reader().tapPage('booking', id)).tap('change');
      await r.send('bar', 16 * 60 + 30);
      await book(BOB, '2026-06-02T16:00', '2026-06-02T17:00');
      await r.book('save');
      expect(r.texts()).toContain('16:00 was just taken. Nearest free time: 17:00.');
      expect(await times()).toEqual(['06-02T12:00 60']);
    });

    it('asks a manager for a new time, shows the request and takes it back', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      await h.enable(1, { approvalRequired: true });
      const r = await (await reader().tapPage('booking', id)).tap('change');
      await r.send('bar', 16 * 60 + 30);
      const approval = 'A manager has to approve the new time. Until then you keep Tue 2 Jun, 14:00-15:00.';
      expect(r.texts()).not.toContain(approval);
      await r.tap('save');
      expect(r.screen).toMatchObject({ key: 'review', title: 'Request this new time?' });
      expect(r.texts()).toContain(approval);
      expect(r.buttons().map((b) => b.text)).toEqual(['Back', 'Request new time']);
      await r.tap('confirm');
      expect(r.texts()).toEqual([
        'Waiting for approval',
        '16:00-17:00',
        'Tue 2 Jun, Resource 1',
        'A manager decides. Until then you keep Tue 2 Jun, 14:00-15:00.',
      ]);
      expect(await times()).toEqual(['06-02T12:00 60']);
      const page = await reader().page();
      expect(page).toContainEqual(expect.objectContaining({ caption: 'New time waiting for approval' }));
      const again = await reader().tapPage('booking', id);
      expect(again.texts()).toContain('New time waiting for approval: Tue 2 Jun, 16:00-17:00');
      await again.tap('withdraw');
      expect(await h.changeRequests.findOpen(id, h.clock())).not.toBeNull();
      await again.tap('confirm');
      expect(again.texts()).toContain('Confirmed');
      expect(await h.changeRequests.findOpen(id, h.clock())).toBeNull();
    });

    it('does not overwrite a change somebody made in the meantime', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const r = await (await reader().tapPage('booking', id)).tap('change');
      await r.send('bar', 16 * 60 + 30);
      await h.changes.change(principal(ALICE), id, { startTime: new Date('2026-06-02T07:00:00Z') });
      await r.book('save');
      expect(r.notice).toBe('Your booking changed in the meantime. Please look at it again.');
      expect(await times()).toEqual(['06-02T07:00 60']);
    });

    it('does not cancel a booking that was moved in the meantime', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const r = await (await reader().tapPage('booking', id)).tap('cancel');
      await h.changes.change(principal(ALICE), id, { startTime: new Date('2026-06-02T07:00:00Z') });
      await r.tap('confirm');
      expect(r.notice).toBe('Your booking changed in the meantime. Please look at it again.');
      expect(await times()).toEqual(['06-02T07:00 60']);
    });

    it('shortening needs no approval', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      await h.enable(1, { approvalRequired: true });
      const r = await (await reader().tapPage('booking', id)).tap('change');
      await r.tap('duration', 45);
      await r.tap('save');
      expect(r.screen).toMatchObject({ key: 'review', title: 'Save this new time?' });
      expect(r.texts()).toEqual(['14:00-14:45', 'Tue 2 Jun, Resource 1']);
      expect(r.buttons().map((b) => b.text)).toEqual(['Back', 'Save new time']);
      await r.tap('confirm');
      expect(r.texts()[0]).toBe('New time saved');
    });

    it('always asks before it cancels', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const r = await (await reader(ALICE, 'de').tapPage('booking', id)).tap('cancel');
      expect(r.screen?.title).toBe('Diese Buchung stornieren?');
      expect(r.buttons().map((b) => [b.text, b.variant])).toEqual([
        ['Buchung behalten', 'secondary'],
        ['Buchung stornieren', 'danger'],
      ]);
      await r.tap('keep');
      expect(r.screen?.key).toBe('booking');
      expect(await live()).toHaveLength(1);
      await r.tap('cancel');
      await r.tap('confirm');
      expect(r.texts()[0]).toBe('Buchung storniert');
      expect(await live()).toEqual([]);
      await h.reservations.flushNotifications();
      expect(h.notifier.onCancelled).toHaveBeenCalledTimes(1);
    });
  });

  describe('running booking', () => {
    let id: number;
    beforeEach(async () => {
      ({ id } = await book(ALICE, '2026-06-01T10:00', '2026-06-01T12:00'));
      h.setNow('2026-06-01T09:05:00Z'); // 11:05 local
    });

    it('changes only its end, never to the past', async () => {
      const r = await (await reader().tapPage('booking', id)).tap('change');
      expect(r.screen?.title).toBe('Change end time');
      expect(r.buttons().map((b) => b.id)).toEqual(['duration', 'duration', 'save']);
      expect(timelineOf(r)).toMatchObject({ drag: 'end' });
      await r.send('bar', 10 * 60 + 15); // before now
      expect(r.texts()).toContain('Mon 1 Jun, 10:00-11:15');
      await r.send('bar', 13 * 60);
      await r.book('save');
      expect(r.texts()[0]).toBe('New time saved');
      expect(await times()).toEqual(['06-01T08:00 180']);
    });

    it('cannot run into the next booking', async () => {
      const r = await (await reader().tapPage('booking', id)).tap('change');
      await r.tap('duration', 135);
      await book(BOB, '2026-06-01T12:00', '2026-06-01T13:00');
      await r.book('save');
      expect(r.texts()).toContain('Somebody else has the time after 12:00.');
      expect(await times()).toEqual(['06-01T08:00 120']);
      // A tap far into the other booking goes as far as possible.
      await r.send('bar', 15 * 60);
      expect(r.texts()).toContain('Mon 1 Jun, 10:00-12:00');
    });

    it('ends now and frees the rest, after a question', async () => {
      const r = await reader().tapPage('booking', id);
      expect(r.buttons().map((b) => b.text)).toEqual(['Change end time', 'End now and free the rest']);
      await r.tap('end');
      expect(await live()).toHaveLength(1);
      await r.tap('confirm');
      expect(r.texts().slice(0, 2)).toEqual(['Booking ended', '10:00-11:05']);
      expect(await live()).toEqual([]);
    });
  });

  describe('rights and stale screens', () => {
    it("treats somebody else's booking as if it was not there", async () => {
      const { id } = await book(BOB, '2026-06-02T14:00', '2026-06-02T15:00');
      for (const userId of [ALICE, MANAGER]) {
        const r = reader(userId);
        await r.send('booking', id);
        expect(r.screen).toBeNull();
        expect(r.notice).toBe('Your booking changed in the meantime. Please look at it again.');
      }
      const forged = reader();
      forged.screen = { key: 'cancel', title: '', body: { t: 'col' }, state: { booking: id } };
      await forged.send('confirm');
      forged.screen = { key: 'time', title: '', body: { t: 'col' }, state: { booking: id, start: 1, minutes: 60 } };
      await forged.send('save');
      expect(forged.screen).toBeNull();
      expect(await live(BOB)).toHaveLength(1);
    });

    it('does not touch a booking of another resource', async () => {
      await h.enable(2);
      const { id } = await h.reservations.create(principal(ALICE), {
        resourceId: 2,
        startTime: local('2026-06-02T14:00'),
        endTime: local('2026-06-02T15:00'),
      });
      const r = reader();
      await r.send('booking', id);
      expect(r.screen).toBeNull();
    });

    it('closes with a reason when the right or the reservations went away', async () => {
      const r = await reserveOn(reader());
      await h.enable(1, { whoCanBook: 'can-start' });
      await r.book('reserve');
      expect(r.notice).toBe('You are not allowed to book here.');
      const other = await reserveOn(reader(MANAGER));
      await h.settings.update(1, { enabled: false });
      await other.book('reserve');
      expect(other.notice).toBe('Reservations are switched off here.');
    });

    it('says when the booking was cancelled elsewhere', async () => {
      const { id } = await book(ALICE, '2026-06-02T14:00', '2026-06-02T15:00');
      const r = await (await reader().tapPage('booking', id)).tap('cancel');
      await h.reservations.cancel(principal(ALICE), id);
      await r.tap('confirm');
      expect(r.notice).toMatch(/changed in the meantime/);
    });

    it('lets an unexpected failure reach the host', async () => {
      const r = await reserveOn(reader());
      jest.spyOn(h.reservations, 'create').mockRejectedValue(new Error('database down'));
      await expect(r.book('reserve')).rejects.toThrow('database down');
    });
  });

  it('keeps every time screen within the limits for 24 h days, also when the clocks change', async () => {
    await h.enable(1, { maxAdvanceDays: 200, timeStepMinutes: 5, minDurationMinutes: 5 });
    const r = await (await reserveOn(reader(ALICE, 'de'))).tap('other');
    await r.send('day', 20261025);
    const { spanMinutes, cells, ticks } = r.find('timeline');
    expect({ spanMinutes, cells: cells.length, last: ticks[ticks.length - 1] }).toEqual({
      spanMinutes: 1500,
      cells: 150,
      last: { at: 1440, label: '23:00' },
    });
    // Plus walks through the repeated hour instead of jumping over it.
    await r.send('start', Date.parse('2026-10-25T00:55:00Z') / 60_000);
    expect(r.texts()).toContain('02:55');
    const plus = r.buttons().find((b) => b.id === 'start' && b.text === '+');
    expect(plus?.value).toBe(Date.parse('2026-10-25T01:00:00Z') / 60_000);
    await r.tap('start', plus?.value);
    expect(r.texts()).toContain('02:00');
    expect(parseLocalDate('2026-10-25')).not.toBeNull();
  });
});
