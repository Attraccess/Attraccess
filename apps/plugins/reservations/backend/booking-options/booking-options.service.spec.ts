import { withNearestFree } from '../api/nearest-free';
import { type Harness, createHarness, principal } from '../testing/harness.test-utils';
import { localDateText, localMinutesOfDay, parseLocalDate } from '../time/zone';

const alice = principal(10);
const bob = principal(11);
const manager = principal(99);
const ZONE = 'Europe/Berlin';

const day = (text: string) => {
  const parsed = parseLocalDate(text);
  if (!parsed) throw new Error(text);
  return parsed;
};
/** Berlin time in summer. */
const local = (text: string) => new Date(`${text}:00+02:00`);
const clock = (date: Date) => {
  const minutes = localMinutesOfDay(date, ZONE);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
};
const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error) => error.code ?? String(error),
  );

describe('BookingOptionsService', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness(); // Monday, 1 June 2026, 10:00 in Berlin
    h.makeManager(99, 1);
    await h.enable(1);
  });
  afterEach(() => h.close());

  const book = (actor: typeof alice, from: string, to: string) =>
    h.reservations.create(actor, { resourceId: 1, startTime: local(from), endTime: local(to) });
  const dayPlan = (date: string, durationMinutes = 60, extra = {}, actor = alice) =>
    h.bookingOptions.day(actor, 1, { day: day(date), durationMinutes, ...extra });
  const suggestions = async (minutes?: number, actor = alice) => {
    const options = await h.bookingOptions.options(actor, 1, minutes);
    return options.suggestions.map(({ kind, start }) => `${kind} ${start.toISOString().slice(5, 10)} ${clock(start)}`);
  };

  describe('suggestions', () => {
    it('offers the next time, this evening, and tomorrow early and late; this evening is chosen', async () => {
      const options = await h.bookingOptions.options(alice, 1);
      expect(await suggestions()).toEqual([
        'next 06-01 10:00',
        'laterToday 06-01 18:00',
        'tomorrow 06-01 00:00', // 00:00 in Berlin is the evening before in UTC
        'tomorrow 06-02 12:00',
      ]);
      expect(options).toMatchObject({ preselected: 1, durationMinutes: 60, presets: [30, 60, 120, 240] });
      expect(options.canBook).toEqual({ allowed: true, reason: null });
    });

    it('follows opening hours, other bookings and the duration', async () => {
      const weekdays = { start: '09:00', end: '20:00' };
      await h.enable(1, {
        bookableHours: { mon: [weekdays], tue: [weekdays], wed: [weekdays], thu: [weekdays], fri: [weekdays] },
      });
      await book(bob, '2026-06-01T10:00', '2026-06-01T14:00');
      await book(bob, '2026-06-01T18:00', '2026-06-01T19:30');
      // No hour is left this evening, so the next free time is chosen.
      expect(await suggestions(60)).toEqual([
        'next 06-01 14:00',
        'tomorrow 06-02 09:00',
        'tomorrow 06-02 12:00',
        'later 06-03 13:00',
      ]);
      expect((await h.bookingOptions.options(alice, 1, 60)).preselected).toBe(0);
      expect(await suggestions(30)).toContain('laterToday 06-01 19:30');
    });

    it('never offers two times that overlap, also across midnight', async () => {
      h.setNow(local('2026-06-01T17:30'));
      expect(await suggestions()).toEqual([
        'next 06-01 17:30',
        'laterToday 06-01 18:30',
        'tomorrow 06-01 00:00',
        'tomorrow 06-02 12:00',
      ]);
      h.setNow(local('2026-06-01T23:30'));
      expect(await suggestions()).toEqual([
        'next 06-01 23:30',
        'tomorrow 06-01 00:30',
        'tomorrow 06-02 12:00',
        'later 06-03 13:00',
      ]);
    });

    it('looks up to the last bookable day, however far that is', async () => {
      await h.enable(1, {
        maxAdvanceDays: 365,
        maxActiveBookingsPerUser: 0,
        bookableHours: { sat: [{ start: '10:00', end: '11:00' }] },
      });
      for (let saturday = new Date('2026-06-06T00:00:00Z'); saturday < new Date('2026-10-01');) {
        const date = saturday.toISOString().slice(0, 10);
        await book(bob, `${date}T10:00`, `${date}T11:00`);
        saturday = new Date(saturday.getTime() + 7 * 86_400_000);
      }
      expect(await suggestions()).toEqual([
        'next 10-03 10:00',
        'later 10-10 10:00',
        'later 10-17 10:00',
        'later 10-24 10:00',
      ]);
    });

    it('says so when nothing is free', async () => {
      await h.enable(1, { maxAdvanceDays: 3, bookableHours: { sun: [{ start: '10:00', end: '11:00' }] } });
      expect(await h.bookingOptions.options(alice, 1)).toMatchObject({ suggestions: [], preselected: -1 });
    });

    it.each([
      ['an open end', null],
      ['an expected end that passed (open end for the host)', null],
      ['a known end ahead', local('2026-06-20T00:00')],
      ['a finished one in the past', local('2026-05-02T00:00')],
    ])('is not reduced by maintenance with %s', async (_name, endTime) => {
      const before = await suggestions();
      const started =
        endTime && endTime < local('2026-06-01T00:00') ? local('2026-05-01T00:00') : local('2026-05-30T00:00');
      h.state.maintenance.push({ maintenanceId: 1, resourceId: 1, startTime: started, endTime, reason: null });
      expect(await suggestions()).toEqual(before);
      const options = await h.bookingOptions.options(alice, 1);
      expect(options.canBook).toEqual({ allowed: true, reason: null });
      expect(options.suggestions).toHaveLength(4);
      const month = await h.bookingOptions.month(alice, 1, { year: 2026, month: 6, durationMinutes: 60 });
      expect(month.days.filter(({ mark }) => mark !== 'none').length).toBeGreaterThan(20);
      const nearest = await h.bookingOptions.nearest(alice, 1, {
        start: local('2026-06-02T10:00'),
        durationMinutes: 60,
      });
      expect(nearest).toEqual(local('2026-06-02T10:00'));
    });

    it('lists the maintenance that comes, so a client can warn about a chosen time', async () => {
      h.state.maintenance.push(
        {
          maintenanceId: 1,
          resourceId: 1,
          startTime: local('2026-06-03T09:00'),
          endTime: local('2026-06-03T12:00'),
          reason: null,
        },
        { maintenanceId: 2, resourceId: 1, startTime: local('2026-06-10T00:00'), endTime: null, reason: null },
      );
      const options = await h.bookingOptions.options(alice, 1);
      expect(options.maintenance).toEqual([
        { startTime: local('2026-06-03T09:00'), endTime: local('2026-06-03T12:00') },
        { startTime: local('2026-06-10T00:00'), endTime: null },
      ]);
    });

    describe('for a chosen day', () => {
      const onDay = async (date: string, minutes?: number, actor = alice) => {
        const options = await h.bookingOptions.options(actor, 1, minutes, day(date));
        return options.suggestions.map(({ start }) => `${start.toISOString().slice(5, 10)} ${clock(start)}`);
      };

      it('offers the earliest start and the first from noon, 15:00 and 18:00, the first one chosen', async () => {
        const options = await h.bookingOptions.options(alice, 1, undefined, day('2026-06-03'));
        expect(options.suggestions.map(({ start }) => clock(start))).toEqual(['00:00', '12:00', '15:00', '18:00']);
        expect(options.suggestions.every(({ kind }) => kind === 'day')).toBe(true);
        expect(options.preselected).toBe(0);
      });

      it('skips what is taken and what would overlap an earlier suggestion', async () => {
        await h.enable(1, { maxDurationMinutes: 1440 });
        await book(bob, '2026-06-03T00:00', '2026-06-03T12:30');
        await book(bob, '2026-06-03T16:00', '2026-06-03T18:30');
        expect(await onDay('2026-06-03', 120)).toEqual(['06-03 12:30', '06-03 18:30']);
        expect(await onDay('2026-06-03', 30)).toEqual(['06-03 12:30', '06-03 15:00', '06-03 18:30']);
      });

      it('takes the first start from each hour on that overlaps no earlier suggestion', async () => {
        await h.enable(1, { bookableHours: {} });
        const options = await h.bookingOptions.options(alice, 1, 240, day('2026-06-03'));
        // 15:00 overlaps 12:00-16:00, 18:00 overlaps 16:00-20:00.
        expect(options.suggestions.map(({ start }) => clock(start))).toEqual(['00:00', '12:00', '16:00', '20:00']);
      });

      it('counts the hours in local time on the day the clocks go back', async () => {
        await h.enable(1, { bookableHours: {}, maxAdvanceDays: 365 });
        const options = await h.bookingOptions.options(alice, 1, 60, day('2026-10-25'));
        expect(options.suggestions.map(({ start }) => clock(start))).toEqual(['00:00', '12:00', '15:00', '18:00']);
        // Summer time at midnight, winter time from 03:00 on.
        expect(options.suggestions.map(({ start }) => start.toISOString())).toEqual([
          '2026-10-24T22:00:00.000Z',
          '2026-10-25T11:00:00.000Z',
          '2026-10-25T14:00:00.000Z',
          '2026-10-25T17:00:00.000Z',
        ]);
      });

      it('starts at now plus the lead time on today and offers nothing for a day that is over or too far ahead', async () => {
        await h.enable(1, { minLeadMinutes: 60, maxAdvanceDays: 3 });
        expect((await onDay('2026-06-01'))[0]).toBe('06-01 11:00');
        expect(await onDay('2026-05-31')).toEqual([]);
        expect(await onDay('2026-06-20')).toEqual([]);
      });

      it('follows opening hours, and is not reduced by maintenance', async () => {
        await h.enable(1, { bookableHours: { wed: [{ start: '09:00', end: '20:00' }] } });
        h.state.maintenance.push({
          maintenanceId: 1,
          resourceId: 1,
          startTime: local('2026-06-03T08:00'),
          endTime: null,
          reason: null,
        });
        expect(await onDay('2026-06-03')).toEqual(['06-03 09:00', '06-03 12:00', '06-03 15:00', '06-03 18:00']);
      });

      it('says a shorter time helps when the day has room for the shortest preset only', async () => {
        await h.enable(1, { bookableHours: { wed: [{ start: '09:00', end: '09:45' }] } });
        const options = await h.bookingOptions.options(alice, 1, 60, day('2026-06-03'));
        expect(options).toMatchObject({ suggestions: [], shorterHelps: true, preselected: -1 });
      });

      it('leaves the answer without a day as it was', async () => {
        const without = await h.bookingOptions.options(alice, 1);
        expect(without.suggestions.map(({ kind }) => kind)).toEqual(['next', 'laterToday', 'tomorrow', 'tomorrow']);
      });
    });

    it('offers no times to someone who reached the limit, but lists their bookings here', async () => {
      await h.enable(1, { maxActiveBookingsPerUser: 2 });
      const later = await book(alice, '2026-06-03T10:00', '2026-06-03T11:00');
      const sooner = await book(alice, '2026-06-02T10:00', '2026-06-02T11:00');
      await book(bob, '2026-06-04T10:00', '2026-06-04T11:00');
      const options = await h.bookingOptions.options(alice, 1);
      expect(options.canBook).toEqual({ allowed: false, reason: 'USER_BOOKING_LIMIT' });
      expect(options.suggestions).toEqual([]);
      expect(options.ownBookings.map((r) => r.id)).toEqual([sooner.id, later.id]);
    });
  });

  describe('day', () => {
    it('shows the opening hours with everything that is taken, and picks the start closest to noon', async () => {
      await h.enable(1, { bookableHours: { tue: [{ start: '08:00', end: '18:00' }], thu: [] } });
      await book(bob, '2026-06-02T11:00', '2026-06-02T13:30');
      await book(alice, '2026-06-02T15:00', '2026-06-02T16:00');
      h.state.maintenance.push({
        maintenanceId: 1,
        resourceId: 1,
        startTime: local('2026-06-02T17:00'),
        endTime: local('2026-06-02T19:00'),
        reason: null,
      });
      const plan = await dayPlan('2026-06-02');
      expect([clock(plan.bar.start), clock(plan.bar.end)]).toEqual(['08:00', '18:00']);
      expect(plan.segments.map((s) => `${clock(s.start)}-${clock(s.end)} ${s.kind}`)).toEqual([
        '08:00-11:00 free',
        '11:00-13:30 reserved',
        '13:30-15:00 free',
        '15:00-16:00 own',
        '16:00-17:00 free',
        '17:00-18:00 maintenance',
      ]);
      // 13:30 and 10:30 are not free for an hour around noon except 13:30 (90 min away) and 10:00 (120 min away).
      expect(plan.start && clock(plan.start)).toBe('13:30');
      expect(plan).toMatchObject({ longestMinutes: 90, longerMinutes: 75, shorterMinutes: 45 });
      expect(plan.starts.map(clock)).toContain('16:00');
      // Maintenance is drawn, and said, but nothing in it is refused: 17:00 stays a free start.
      expect(plan.maintenance).toEqual([{ startTime: local('2026-06-02T17:00'), endTime: local('2026-06-02T19:00') }]);
      expect(plan.starts.map(clock)).toContain('17:00');
      expect(plan.starts.map(clock)).not.toContain('10:15');
      // Only Tuesdays are open.
      expect(plan.previousDay).toBeNull();
      expect(plan.nextDay && localDateText(plan.nextDay)).toBe('2026-06-09');
    });

    it('draws maintenance only over time that is otherwise free: an open end hides no booking', async () => {
      await h.enable(1, { bookableHours: {}, minLeadMinutes: 0 });
      h.state.maintenance.push({
        maintenanceId: 1,
        resourceId: 1,
        startTime: local('2026-05-20T00:00'),
        endTime: null,
        reason: null,
      });
      await book(bob, '2026-06-02T11:00', '2026-06-02T13:00');
      await book(alice, '2026-06-02T15:00', '2026-06-02T16:00');
      const plan = await dayPlan('2026-06-02');
      expect(plan.segments.map((s) => `${clock(s.start)}-${clock(s.end)} ${s.kind}`)).toEqual([
        '00:00-11:00 maintenance',
        '11:00-13:00 reserved',
        '13:00-15:00 maintenance',
        '15:00-16:00 own',
        '16:00-00:00 maintenance',
      ]);
      const today = await dayPlan('2026-06-01');
      // What is over stays "unavailable" under the maintenance too.
      expect(today.segments.map((s) => s.kind)).toEqual(['unavailable', 'maintenance']);
      expect(clock(today.segments[0].start)).toBe('00:00');
    });

    it('lists the maintenance a booking that starts on the day reaches after its end', async () => {
      await h.enable(1, { bookableHours: {} });
      h.state.maintenance.push({
        maintenanceId: 1,
        resourceId: 1,
        startTime: local('2026-06-03T00:30'),
        endTime: local('2026-06-03T02:00'),
        reason: null,
      });
      const window = { startTime: local('2026-06-03T00:30'), endTime: local('2026-06-03T02:00') };
      expect((await dayPlan('2026-06-02', 120)).maintenance).toEqual([window]);
      expect((await dayPlan('2026-06-02', 30)).maintenance).toEqual([]);
      expect((await dayPlan('2026-06-02', 120)).segments.map(({ kind }) => kind)).toEqual(['free']);
    });

    it('keeps the wanted time of day', async () => {
      const plan = await dayPlan('2026-06-03', 60, { nearMinutes: 15 * 60 + 20 });
      expect(plan.start && clock(plan.start)).toBe('15:15');
    });

    it('marks what is over, too soon and too far ahead, and stops the arrows there', async () => {
      await h.enable(1, { minLeadMinutes: 120, maxAdvanceDays: 2 });
      const today = await dayPlan('2026-06-01');
      expect(today.segments.map((s) => `${clock(s.start)} ${s.kind}`)).toEqual(['00:00 unavailable', '12:00 free']);
      expect(today.previousDay).toBeNull();
      // The last day can be booked up to the same time of day, not further.
      const last = await dayPlan('2026-06-03', 60, { nearMinutes: 18 * 60 });
      expect(last.segments.map((s) => `${clock(s.start)} ${s.kind}`)).toEqual(['00:00 free', '10:00 unavailable']);
      expect(last.start && clock(last.start)).toBe('10:00');
      expect(last.nextDay).toBeNull();
    });

    it('has room for a booking over several days', async () => {
      await h.enable(1, { timeStepMinutes: 60, minDurationMinutes: 60, maxDurationMinutes: 10080 });
      const plan = await dayPlan('2026-06-02', 4320);
      expect(plan.durationMinutes).toBe(4320);
      expect(plan.longestMinutes).toBe(10080);
    });

    it.each([
      ['2026-03-29', 23, '03:00'],
      ['2026-10-25', 25, '02:00'],
    ])('%s: a day of %i hours keeps the local time grid', async (date, hours, around) => {
      await h.enable(1, { maxAdvanceDays: 730, timeStepMinutes: 60, minDurationMinutes: 60 });
      h.setNow(`${date.slice(0, 4)}-01-10T08:00:00Z`);
      const plan = await dayPlan(date, 60, { nearMinutes: 2 * 60 });
      expect((plan.bar.end.getTime() - plan.bar.start.getTime()) / 3_600_000).toBe(hours);
      expect(plan.starts).toHaveLength(hours);
      expect(plan.start && clock(plan.start)).toBe(around);
      for (const start of plan.starts) {
        const endTime = new Date(start.getTime() + 3_600_000);
        expect(
          await codeOf(
            h.reservations.create(principal(1000 + (start.getTime() % 997)), {
              resourceId: 1,
              startTime: start,
              endTime,
            }),
          ),
        ).toBe('ok');
      }
    });
  });

  it('offers nothing while reservations are switched off', async () => {
    await h.enable(1, { enabled: false });
    expect((await dayPlan('2026-06-02')).starts).toEqual([]);
    const { days } = await h.bookingOptions.month(alice, 1, { year: 2026, month: 6, durationMinutes: 60 });
    expect(new Set(days.map(({ mark }) => mark))).toEqual(new Set(['none']));
  });

  describe('month', () => {
    const marks = async (month: number, durationMinutes = 60) => {
      const plan = await h.bookingOptions.month(alice, 1, { year: 2026, month, durationMinutes });
      return Object.fromEntries(plan.days.map(({ day: date, mark }) => [localDateText(date), mark]));
    };

    it('marks days by how much is free for the duration', async () => {
      await h.enable(1, {
        maxAdvanceDays: 10,
        maxDurationMinutes: 1440,
        bookableHours: {
          mon: [{ start: '08:00', end: '18:00' }],
          tue: [{ start: '08:00', end: '18:00' }],
          wed: [{ start: '08:00', end: '18:00' }],
        },
      });
      await book(bob, '2026-06-02T08:00', '2026-06-02T14:00');
      await book(bob, '2026-06-03T08:00', '2026-06-03T18:00');
      const june = await marks(6);
      expect(june['2026-06-01']).toBe('mostly'); // what is over does not count against today
      expect(june['2026-06-02']).toBe('some');
      expect(june['2026-06-03']).toBe('none');
      expect(june['2026-06-04']).toBe('none'); // closed
      expect(june['2026-06-08']).toBe('mostly');
      expect(june['2026-06-15']).toBe('none'); // too far ahead
      expect((await marks(6, 300))['2026-06-02']).toBe('none');
      expect(Object.keys(june)).toHaveLength(30);
    });

    it('weighs the last bookable day by the whole day', async () => {
      await h.enable(1, { maxAdvanceDays: 3 }); // until 4 June, 10:00
      const june = await marks(6);
      expect(june['2026-06-03']).toBe('mostly');
      expect(june['2026-06-04']).toBe('some');
      expect(june['2026-06-05']).toBe('none');
    });

    it('agrees with the day view on every day', async () => {
      await book(bob, '2026-06-05T09:00', '2026-06-05T13:00');
      for (const [date, mark] of Object.entries(await marks(6))) {
        const plan = await dayPlan(date);
        expect([date, plan.starts.length > 0]).toEqual([date, mark !== 'none']);
      }
    });
  });

  describe('shared machines', () => {
    it('says reserved only where no slot is free, or where the person has a booking', async () => {
      h.setLimit(1, 2);
      await book(bob, '2026-06-02T10:00', '2026-06-02T14:00');
      await book(principal(12), '2026-06-02T12:00', '2026-06-02T13:00');
      await book(alice, '2026-06-02T16:00', '2026-06-02T17:00');
      const kinds = (plan: Awaited<ReturnType<typeof dayPlan>>) =>
        plan.segments.filter((s) => s.kind !== 'free').map((s) => `${clock(s.start)}-${clock(s.end)} ${s.kind}`);
      expect(kinds(await dayPlan('2026-06-02'))).toEqual(['12:00-13:00 reserved', '16:00-17:00 own']);
      expect(kinds(await dayPlan('2026-06-02', 60, {}, principal(13)))).toEqual(['12:00-13:00 reserved']);
    });
  });

  describe('changing a booking', () => {
    it('treats its own time as free and other bookings as taken', async () => {
      const mine = await book(alice, '2026-06-02T10:00', '2026-06-02T12:00');
      await book(bob, '2026-06-02T13:00', '2026-06-02T14:00');
      const plan = await dayPlan('2026-06-02', 120, { reservationId: mine.id, nearMinutes: 10 * 60 });
      expect(plan.start && clock(plan.start)).toBe('10:00');
      expect(plan.longestMinutes).toBe(180);
      expect(plan.starts.map(clock)).toEqual(expect.arrayContaining(['11:00', '09:45']));
      expect(plan.starts.map(clock)).not.toContain('11:15');
    });

    it('only moves the end of a running booking and shows the day it ends on', async () => {
      await h.enable(1, { maxDurationMinutes: 2880, timeStepMinutes: 60, minDurationMinutes: 60 });
      const mine = await book(alice, '2026-06-01T22:00', '2026-06-02T02:00');
      h.setNow(local('2026-06-02T00:30'));
      const plan = await dayPlan('2026-06-01', 240, { reservationId: mine.id });
      expect(localDateText(plan.day)).toBe('2026-06-02');
      expect(plan.start).toEqual(mine.startTime);
      expect(plan).toMatchObject({ previousDay: null, nextDay: null, longerMinutes: 300, shorterMinutes: 180 });
      const shortest = await dayPlan('2026-06-01', 180, { reservationId: mine.id });
      expect(shortest.shorterMinutes).toBeNull(); // would end before now
    });

    it('lets a manager plan for the holder without calling the holder’s bookings their own', async () => {
      const first = await book(alice, '2026-06-02T10:00', '2026-06-02T12:00');
      await book(alice, '2026-06-02T14:00', '2026-06-02T15:00');
      const plan = await dayPlan('2026-06-02', 60, { reservationId: first.id }, manager);
      expect(plan.segments.map((s) => s.kind)).toEqual(['free', 'reserved', 'free']);
      expect(await codeOf(dayPlan('2026-06-02', 60, { reservationId: first.id }, bob))).toBe('RESERVATION_NOT_FOUND');
      expect(
        await codeOf(
          h.bookingOptions.day(alice, 2, { day: day('2026-06-02'), durationMinutes: 60, reservationId: first.id }),
        ),
      ).toBe('RESERVATION_NOT_FOUND');
    });
  });

  describe('nearest free time', () => {
    it('is offered with the refusal, on the same day first', async () => {
      await book(bob, '2026-06-02T18:00', '2026-06-02T19:00');
      const work = () => book(alice, '2026-06-02T18:00', '2026-06-02T19:00');
      const nearest = { start: local('2026-06-02T18:00'), durationMinutes: 60 };
      const error = await withNearestFree(work, async () => {
        const startTime = await h.bookingOptions.nearest(alice, 1, nearest);
        return startTime && { startTime, durationMinutes: 60 };
      }).catch((e) => e);
      expect(error.getResponse()).toMatchObject({
        code: 'OVERLAP',
        nearestFree: { startTime: local('2026-06-02T19:00').toISOString() },
      });
    });

    it('is the closest one even when that is on the day before or after', async () => {
      const nearest = (start: string) =>
        h.bookingOptions.nearest(alice, 1, { start: local(start), durationMinutes: 60 });
      await book(bob, '2026-06-02T20:00', '2026-06-03T00:00');
      expect(await nearest('2026-06-02T23:00')).toEqual(local('2026-06-03T00:00'));
      await book(bob, '2026-06-05T00:00', '2026-06-05T03:00');
      expect(await nearest('2026-06-05T00:00')).toEqual(local('2026-06-04T23:00'));
    });

    it('is never the time the booking has already', async () => {
      const mine = await book(alice, '2026-06-02T10:00', '2026-06-02T11:00');
      await book(bob, '2026-06-02T11:00', '2026-06-02T12:00');
      const query = { start: local('2026-06-02T10:30'), durationMinutes: 60, reservationId: mine.id };
      expect(await h.bookingOptions.nearest(alice, 1, query)).toEqual(local('2026-06-02T09:45'));
    });

    it('goes to the closest other day when the day is full', async () => {
      await h.enable(1, { maxDurationMinutes: 1440 });
      await book(bob, '2026-06-03T00:00', '2026-06-04T00:00');
      const start = await h.bookingOptions.nearest(alice, 1, {
        start: local('2026-06-03T18:00'),
        durationMinutes: 60,
      });
      expect(start).toEqual(local('2026-06-04T00:00'));
    });
  });

  it('offers exactly the starts that booking accepts', async () => {
    await h.enable(1, {
      timeStepMinutes: 30,
      minDurationMinutes: 30,
      minLeadMinutes: 90,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 20,
      maxActiveBookingsPerUser: 0,
      bookableHours: {
        mon: [
          { start: '07:00', end: '13:15' },
          { start: '14:00', end: '24:00' },
        ],
        tue: [{ start: '00:00', end: '05:00' }],
      },
    });
    h.setLimit(1, 2);
    await book(bob, '2026-06-01T15:00', '2026-06-01T17:00');
    await book(alice, '2026-06-01T20:00', '2026-06-01T21:00');
    await book(principal(12), '2026-06-01T16:00', '2026-06-01T18:30');
    for (const minutes of [30, 90, 240]) {
      for (const date of ['2026-06-01', '2026-06-02']) {
        const offered = new Set((await dayPlan(date, minutes)).starts.map((start) => start.getTime()));
        for (let i = 0; i < 48; i += 1) {
          const startTime = new Date(local(`${date}T00:00`).getTime() + i * 30 * 60_000);
          const endTime = new Date(startTime.getTime() + minutes * 60_000);
          const code = await codeOf(h.reservations.create(alice, { resourceId: 1, startTime, endTime }));
          expect([startTime.toISOString(), minutes, code === 'ok']).toEqual([
            startTime.toISOString(),
            minutes,
            offered.has(startTime.getTime()),
          ]);
          if (code === 'ok') await h.tables.reservations.delete({ startTime, userId: 10 });
        }
      }
    }
  });

  it('offers no booking across two opening times that touch, and both up to the seam', async () => {
    const tue = [
      { start: '08:00', end: '12:00' },
      { start: '12:00', end: '16:00' },
    ];
    await h.enable(1, { bookableHours: { tue }, timeStepMinutes: 60, minDurationMinutes: 60 });
    const starts = async (minutes: number) => (await dayPlan('2026-06-02', minutes)).starts.map(clock);
    expect(await starts(60)).toEqual(['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00']);
    expect(await starts(120)).toEqual(['08:00', '09:00', '10:00', '12:00', '13:00', '14:00']);
    expect(await codeOf(book(alice, '2026-06-02T11:00', '2026-06-02T13:00'))).not.toBe('ok');
  });

  it('offers the opening time after one that ends in the hour the clock skips', async () => {
    h.setNow('2027-03-26T09:00:00Z');
    const sun = [
      { start: '00:00', end: '02:30' },
      { start: '03:00', end: '08:00' },
    ];
    await h.enable(1, { bookableHours: { sun } });
    expect((await dayPlan('2027-03-28')).starts.map(clock)).toContain('03:00');
    const startTime = new Date('2027-03-28T01:00:00Z');
    const endTime = new Date('2027-03-28T02:00:00Z');
    expect(await codeOf(h.reservations.create(alice, { resourceId: 1, startTime, endTime }))).toBe('ok');
  });

  it('offers and accepts the minute that has just begun only when nobody has to approve it', async () => {
    h.setNow(new Date(local('2026-06-01T11:00').getTime() + 30_000));
    expect((await dayPlan('2026-06-01')).starts.map(clock)[0]).toBe('11:00');
    await h.enable(1, { approvalRequired: true });
    expect((await dayPlan('2026-06-01')).starts.map(clock)[0]).not.toBe('11:00');
    expect(await codeOf(book(alice, '2026-06-01T11:00', '2026-06-01T12:00'))).toBe('IN_THE_PAST');
    await h.enable(1, { approvalRequired: false });
    expect(await codeOf(book(alice, '2026-06-01T11:00', '2026-06-01T12:00'))).toBe('ok');
  });
});
