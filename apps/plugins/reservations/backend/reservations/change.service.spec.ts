import { type Harness, at, createHarness, principal } from '../testing/harness.test-utils';

const alice = principal(10);
const bob = principal(11);
const manager = principal(99);

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error) => error.code ?? String(error),
  );
/** 2 June 2026, hours in UTC (Berlin is two hours ahead). */
const june2 = (hour: number, minute = 0) => new Date(Date.UTC(2026, 5, 2, hour, minute));

describe('ReservationChangeService', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
    h.makeManager(99, 1);
  });
  afterEach(() => h.close());

  const book = (actor = alice, [from, to] = [10, 12], resourceId = 1) =>
    h.reservations.create(actor, { resourceId, startTime: june2(from), endTime: june2(to), note: 'PLA' });
  const move = (actor: typeof alice, id: number, from: number, to: number) =>
    h.changes.change(actor, id, { startTime: june2(from), endTime: june2(to) });
  const open = (id: number) => h.changeRequests.findOpen(id, h.clock());
  const audited = (action: string) =>
    (h.audit.record.mock.calls as unknown as [{ action: string; details: Record<string, unknown> }][])
      .map(([entry]) => entry)
      .filter((entry) => entry.action === `reservations.${action}`);

  describe('without approval', () => {
    beforeEach(() => h.enable(1));

    it('records who changed the note alone, without its text, and notifies nobody', async () => {
      const { id } = await book();
      await h.changes.change(manager, id, { note: 'secret' });
      expect(audited('changed').map((entry) => entry.details)).toEqual([
        expect.objectContaining({ noteChanged: true, byManager: true }),
      ]);
      expect(JSON.stringify(audited('changed'))).not.toContain('secret');
      await h.changes.change(manager, id, { note: 'secret' });
      expect(audited('changed')).toHaveLength(1);
      await h.reservations.flushNotifications();
      expect(h.notifier.onChanged).not.toHaveBeenCalled();
    });

    it('cancels and ends only the version the caller saw', async () => {
      const { id, changeCount } = await book();
      await move(alice, id, 9, 12);
      expect(await codeOf(h.reservations.cancel(alice, id, null, changeCount))).toBe('CHANGED_MEANWHILE');
      h.setNow(june2(10));
      expect(await codeOf(h.reservations.endEarly(alice, id, changeCount))).toBe('CHANGED_MEANWHILE');
      expect((await h.reservation(id)).status).toBe('confirmed');
      const seen = (await h.reservation(id)).changeCount;
      // The change arrives between the check and the write.
      const transition = h.store.transition.bind(h.store);
      jest.spyOn(h.store, 'transition').mockImplementationOnce(async (...args) => {
        await transition(id, ['confirmed'], { changeCount: seen + 1 });
        const ended = await transition(...args);
        expect(ended).toBeFalsy();
        return ended;
      });
      expect(await codeOf(h.reservations.endEarly(alice, id, seen))).toBe('CHANGED_MEANWHILE');
      expect(await h.store.transition(id, ['confirmed'], { changeCount: seen })).toBeTruthy();
      expect(await h.reservations.endEarly(alice, id, seen)).toMatchObject({ status: 'completed' });
    });

    it('moves, lengthens and shortens the same booking, and tells its holder each time', async () => {
      const { id } = await book();
      expect(await move(alice, id, 14, 16)).toMatchObject({
        id,
        startTime: june2(14),
        endTime: june2(16),
        note: 'PLA',
      });
      expect(await h.changes.change(alice, id, { durationMinutes: 180 })).toMatchObject({ endTime: june2(17) });
      expect(await h.changes.change(alice, id, { endTime: june2(15) })).toMatchObject({ endTime: june2(15) });
      await h.reservations.flushNotifications();
      expect(h.notifier.onChanged).toHaveBeenCalledTimes(3);
      expect(h.notifier.onChanged).toHaveBeenNthCalledWith(1, expect.objectContaining({ id, changeCount: 1 }), {
        previous: { startTime: june2(10), endTime: june2(12) },
        byHolder: true,
      });
      expect(audited('changed')[0].details).toMatchObject({
        oldStart: june2(10).toISOString(),
        newStart: june2(14).toISOString(),
        byManager: false,
      });
      expect(await h.tables.reservations.count({})).toBe(1);
    });

    it('keeps the duration when only the start is given, and may overlap its own old time', async () => {
      const { id } = await book();
      expect(await h.changes.change(alice, id, { startTime: june2(11) })).toMatchObject({
        startTime: june2(11),
        endTime: june2(13),
      });
    });

    it('records a change at a reader as such', async () => {
      const { id } = await book();
      await h.changes.change({ ...alice, viaReader: true }, id, { startTime: june2(14) });
      expect(audited('changed')[0].details).toMatchObject({ viaReader: true });
      expect(audited('created')[0].details).not.toHaveProperty('viaReader');
    });

    it('moves a booking into maintenance: it only warns, whether the end is known, planned or open', async () => {
      const { id } = await book();
      h.state.maintenance.push(
        { maintenanceId: 1, resourceId: 1, startTime: june2(18), endTime: june2(19), reason: null },
        { maintenanceId: 2, resourceId: 1, startTime: june2(20), endTime: null, reason: null },
      );
      expect(await codeOf(move(alice, id, 17, 19))).toBe('ok');
      expect(await codeOf(move(alice, id, 20, 21))).toBe('ok');
    });

    it('refuses a taken time and broken rules, and leaves the old booking as it was', async () => {
      const { id } = await book();
      await book(bob, [14, 16]);
      expect(await codeOf(move(alice, id, 13, 15))).toBe('OVERLAP');
      expect(await codeOf(h.changes.change(alice, id, { durationMinutes: 300 }))).toBe('DURATION_TOO_LONG');
      expect(await codeOf(h.changes.change(alice, id, { startTime: june2(13, 7) }))).toBe('OFF_TIME_STEP');
      expect(await codeOf(h.changes.change(alice, id, { startTime: at('2026-05-30T10:00:00') }))).toBe('IN_THE_PAST');
      expect(await h.reservation(id)).toMatchObject({
        startTime: june2(10),
        endTime: june2(12),
        changeCount: 0,
        status: 'confirmed',
      });
      await h.reservations.flushNotifications();
      expect(h.notifier.onChanged).not.toHaveBeenCalled();
    });

    it('does not check an unchanged start against lead time and advance again', async () => {
      const { id } = await book();
      await h.enable(1, { minLeadMinutes: 600 });
      h.setNow(june2(9));
      expect(await codeOf(h.changes.change(alice, id, { endTime: june2(13) }))).toBe('ok');
      expect(await codeOf(h.changes.change(alice, id, { startTime: june2(11) }))).toBe('LEAD_TIME_TOO_SHORT');
    });

    it('changes only the end of a running booking, and only to a future one', async () => {
      const { id } = await book();
      h.setNow(june2(10, 50));
      expect(await codeOf(move(alice, id, 11, 12))).toBe('ALREADY_STARTED');
      expect(await codeOf(h.changes.change(alice, id, { endTime: june2(10, 45) }))).toBe('IN_THE_PAST');
      expect(await h.changes.change(alice, id, { endTime: june2(11) })).toMatchObject({ endTime: june2(11) });
      expect(await h.changes.change(alice, id, { endTime: june2(13) })).toMatchObject({ endTime: june2(13) });
      h.setNow(june2(13));
      expect(await codeOf(h.changes.change(alice, id, { endTime: june2(14) }))).toBe('NOT_CHANGEABLE');
    });

    it('treats a booking with an early check-in as running', async () => {
      const { id } = await book();
      h.setNow(june2(9, 50));
      await h.reservations.markCheckedIn(id, 5, june2(9, 50));
      expect(await codeOf(move(alice, id, 14, 16))).toBe('ALREADY_STARTED');
    });

    it('answers strangers like an unknown booking and refuses finished ones', async () => {
      const { id } = await book();
      expect(await codeOf(move(bob, id, 14, 16))).toBe('RESERVATION_NOT_FOUND');
      await h.reservations.cancel(alice, id);
      expect(await codeOf(move(alice, id, 14, 16))).toBe('NOT_CHANGEABLE');
    });

    it('lets a holder who may no longer book only shorten', async () => {
      const { id } = await book();
      await h.enable(1, { whoCanBook: 'managers-only' });
      expect(await codeOf(move(alice, id, 14, 16))).toBe('NOT_ALLOWED_TO_BOOK');
      expect(await codeOf(h.changes.change(alice, id, { endTime: june2(11) }))).toBe('ok');
      await h.enable(1, { enabled: false });
      expect(await codeOf(h.changes.change(alice, id, { endTime: june2(10, 30) }))).toBe('RESERVATIONS_DISABLED');
    });

    it('changes the note alone without counting it as a change of the time', async () => {
      const { id } = await book();
      expect(await h.changes.change(alice, id, { note: '  ABS ' })).toMatchObject({ note: 'ABS', changeCount: 0 });
      expect(await h.changes.change(alice, id, { note: '' })).toMatchObject({ note: null });
    });

    it('starts the reminders over for a new start only', async () => {
      const { id } = await book();
      const sent = { keptAt: june2(0), reminder24hSentAt: june2(0), stillNeededSentAt: june2(0) };
      await h.tables.reservations.update({ id }, sent);
      expect(await h.changes.change(alice, id, { endTime: june2(13) })).toMatchObject(sent);
      expect(await move(alice, id, 14, 16)).toMatchObject({
        keptAt: null,
        reminder24hSentAt: null,
        stillNeededSentAt: null,
      });
    });

    it('ignores the booking itself for the limit per person', async () => {
      await h.enable(1, { maxActiveBookingsPerUser: 1 });
      const { id } = await book();
      expect(await codeOf(book(alice, [14, 15]))).toBe('USER_BOOKING_LIMIT');
      expect(await codeOf(move(alice, id, 14, 16))).toBe('ok');
    });

    it('keeps the buffers of a side that stays and takes today’s for a side that moves outwards', async () => {
      const { id } = await book();
      await h.enable(1, { bufferBeforeMinutes: 30, bufferAfterMinutes: 30 });
      const longer = await h.changes.change(alice, id, { endTime: june2(13) });
      expect(longer).toMatchObject({ bufferBeforeMinutes: 0, bufferAfterMinutes: 30 });
      await h.enable(1, { bufferBeforeMinutes: 0, bufferAfterMinutes: 60 });
      expect(await h.changes.change(alice, id, { endTime: june2(12) })).toMatchObject({ bufferAfterMinutes: 30 });
    });

    it('gives the last free slot to exactly one of a booking and two changes at the same moment', async () => {
      const first = await book(alice, [8, 9]);
      const second = await book(bob, [10, 11]);
      const results = await Promise.all([
        codeOf(move(alice, first.id, 14, 15)),
        codeOf(move(bob, second.id, 14, 15)),
        codeOf(book(principal(12), [14, 15])),
      ]);
      expect([...results].sort()).toEqual(['OVERLAP', 'OVERLAP', 'ok']);
      const taken = await h.occupancy.find({ resourceId: 1, from: june2(14), to: june2(15), now: h.clock() });
      expect(taken).toHaveLength(1);
      const all = await h.tables.reservations.count({});
      expect(all).toBe(results[2] === 'ok' ? 3 : 2);
    });

    it('does not overbook when two hosts change bookings on the same storage', async () => {
      const first = await book(alice, [8, 9]);
      const second = await book(bob, [10, 11]);
      const other = await createHarness({ share: h });
      const results = await Promise.all([
        codeOf(move(alice, first.id, 14, 15)),
        codeOf(other.changes.change(bob, second.id, { startTime: june2(14) })),
      ]);
      expect([...results].sort()).toEqual(['OVERLAP', 'ok']);
      await other.close();
    });

    it('loses against a cancellation that came first, without bringing the booking back', async () => {
      const { id } = await book();
      const load = h.reservations.load.bind(h.reservations);
      // The second read happens under the lock; the cancellation lands right after it.
      jest
        .spyOn(h.reservations, 'load')
        .mockImplementationOnce(load)
        .mockImplementationOnce(async (bookingId) => {
          const row = await load(bookingId);
          await h.tables.reservations.update({ id }, { status: 'cancelled' });
          return row;
        });
      expect(await codeOf(move(alice, id, 14, 16))).toBe('CHANGED_MEANWHILE');
      expect(await h.reservation(id)).toMatchObject({ status: 'cancelled', startTime: june2(10) });
    });
  });

  describe('with approval', () => {
    let id: number;
    beforeEach(async () => {
      await h.enable(1, { approvalRequired: true });
      id = (await book()).id;
      await h.reservations.approve(manager, id);
      await h.reservations.flushNotifications();
      jest.clearAllMocks();
    });

    it('keeps the old time and takes both until a manager approves, then moves in one step', async () => {
      const booking = await move(alice, id, 14, 16);
      expect(booking).toMatchObject({ status: 'confirmed', startTime: june2(10), endTime: june2(12) });
      expect(await codeOf(book(bob, [10, 12]))).toBe('OVERLAP');
      expect(await codeOf(book(bob, [15, 17]))).toBe('OVERLAP');
      await h.reservations.flushNotifications();
      expect(h.notifier.onChangeRequested).toHaveBeenCalledTimes(1);
      expect(h.notifier.onChanged).not.toHaveBeenCalled();

      const approved = await h.changes.approve(manager, id, { reason: 'fine' });
      expect(approved).toMatchObject({ startTime: june2(14), endTime: june2(16), decidedBy: 99 });
      expect(await open(id)).toBeNull();
      expect(await codeOf(book(bob, [10, 12]))).toBe('ok');
      await h.reservations.flushNotifications();
      expect(h.notifier.onChanged).toHaveBeenCalledWith(
        expect.objectContaining({ id }),
        expect.objectContaining({ viaApproval: true }),
      );
      expect(audited('change_approved')[0].details).toMatchObject({ newStart: june2(14).toISOString() });
    });

    it('keeps the booking when the change is rejected, and frees the requested time', async () => {
      await move(alice, id, 14, 16);
      expect(await h.changes.reject(manager, id, { reason: 'no' })).toMatchObject({ startTime: june2(10) });
      expect(await codeOf(book(bob, [14, 16]))).toBe('ok');
      await h.reservations.flushNotifications();
      expect(h.notifier.onChangeRejected).toHaveBeenCalledWith(expect.anything(), expect.anything(), { reason: 'no' });
      expect(await codeOf(h.changes.approve(manager, id))).toBe('NO_OPEN_CHANGE');
    });

    it('shortens at once, and that replaces an open request', async () => {
      await move(alice, id, 14, 16);
      expect(await h.changes.change(alice, id, { endTime: june2(11) })).toMatchObject({ endTime: june2(11) });
      expect(await open(id)).toBeNull();
      expect(await h.tables.changeRequests.findOne({ where: { reservationId: id } })).toMatchObject({
        status: 'replaced',
      });
    });

    it('replaces the open request with a newer one and refuses a decision on the old one', async () => {
      await move(alice, id, 14, 16);
      const first = await open(id);
      await move(alice, id, 16, 18);
      const second = await open(id);
      expect(second?.id).not.toBe(first?.id);
      expect(await codeOf(h.changes.approve(manager, id, { changeId: first?.id }))).toBe('CHANGED_MEANWHILE');
      expect(await h.changes.approve(manager, id, { changeId: second?.id })).toMatchObject({ startTime: june2(16) });
      expect(await h.tables.changeRequests.count({ reservationId: id })).toBe(2);
    });

    it('takes a request back when the holder withdraws it or picks the current time again', async () => {
      await move(alice, id, 14, 16);
      expect(await codeOf(h.changes.withdraw(manager, id))).toBe('FORBIDDEN');
      await h.changes.withdraw(alice, id);
      expect(await open(id)).toBeNull();
      await move(alice, id, 14, 16);
      await move(alice, id, 10, 12);
      expect(await open(id)).toBeNull();
      expect(audited('change_withdrawn')).toHaveLength(2);
    });

    it('refuses the request, and says so, when a manager picks the current time again', async () => {
      await move(alice, id, 14, 16);
      await move(manager, id, 10, 12);
      expect(await h.tables.changeRequests.findOne({ where: { reservationId: id } })).toMatchObject({
        status: 'rejected',
        decidedBy: 99,
      });
      expect(audited('change_withdrawn')).toHaveLength(0);
      await h.reservations.flushNotifications();
      expect(h.notifier.onChangeRejected).toHaveBeenCalledTimes(1);
    });

    it('only lets managers decide', async () => {
      await move(alice, id, 14, 16);
      expect(await codeOf(h.changes.approve(alice, id))).toBe('FORBIDDEN');
      expect(await codeOf(h.changes.approve(bob, id))).toBe('RESERVATION_NOT_FOUND');
    });

    it('applies a manager’s change of somebody else’s booking at once, recorded as their decision', async () => {
      await move(alice, id, 16, 18);
      expect(await move(manager, id, 14, 16)).toMatchObject({ startTime: june2(14), decidedBy: 99 });
      expect(await open(id)).toBeNull();
      await h.reservations.flushNotifications();
      expect(h.notifier.onChanged).toHaveBeenCalledWith(
        expect.objectContaining({ id }),
        expect.objectContaining({ byHolder: false }),
      );
    });

    it('sends a manager’s change of their own booking through approval', async () => {
      const own = await book(manager, [14, 15]);
      await h.reservations.approve(manager, own.id);
      expect(await move(manager, own.id, 16, 17)).toMatchObject({ startTime: june2(14) });
      expect(await open(own.id)).not.toBeNull();
    });

    it('changes a pending request in place, tells the managers again and refuses the outdated decision', async () => {
      const pending = await book(bob, [14, 15]);
      await h.reservations.flushNotifications();
      h.notifier.onPending.mockClear();
      const changed = await move(bob, pending.id, 16, 17);
      expect(changed).toMatchObject({ status: 'pending', startTime: june2(16) });
      await h.reservations.flushNotifications();
      expect(h.notifier.onPending).toHaveBeenCalledTimes(1);
      expect(await codeOf(h.reservations.approve(manager, pending.id, { changeCount: 0 }))).toBe('CHANGED_MEANWHILE');
      expect(await codeOf(h.reservations.approve(manager, pending.id, { changeCount: 1 }))).toBe('ok');
    });

    it('counts a booking with an open request once towards the limit per person', async () => {
      await h.enable(1, { maxActiveBookingsPerUser: 2 });
      await move(alice, id, 14, 16);
      expect(await codeOf(book(alice, [18, 19]))).toBe('ok');
    });

    it('lapses when the booking or the requested time starts, and tells the holder once', async () => {
      await move(alice, id, 14, 16);
      h.setNow(june2(10));
      expect(await codeOf(h.changes.approve(manager, id))).toBe('NO_OPEN_CHANGE');
      expect(await codeOf(book(bob, [14, 16]))).toBe('ok'); // no longer taken, even before the scheduler ran
      await h.changes.expireLapsed(h.clock());
      await h.changes.expireLapsed(h.clock());
      await h.reservations.flushNotifications();
      expect(h.notifier.onChangeClosed).toHaveBeenCalledTimes(1);
      expect(h.notifier.onChangeClosed).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        cause: 'expired',
      });
    });

    it('can extend a running booking until its old end', async () => {
      h.setNow(june2(11));
      expect(await h.changes.change(alice, id, { endTime: june2(13) })).toMatchObject({ endTime: june2(12) });
      expect(await codeOf(book(bob, [12, 13]))).toBe('OVERLAP');
      h.setNow(june2(11, 59));
      expect(await h.changes.approve(manager, id)).toMatchObject({ endTime: june2(13) });
    });

    it('refuses an approval when the booking started early with another start than requested', async () => {
      await move(alice, id, 14, 16);
      h.setNow(june2(9, 50));
      await h.reservations.markCheckedIn(id, 5, june2(9, 50));
      expect(await codeOf(h.changes.approve(manager, id))).toBe('ALREADY_STARTED');
    });

    it('approves a request into maintenance that was planned meanwhile', async () => {
      await move(alice, id, 14, 16);
      h.state.maintenance.push({
        maintenanceId: 1,
        resourceId: 1,
        startTime: june2(15),
        endTime: null,
        reason: null,
      });
      expect(await codeOf(h.changes.approve(manager, id))).toBe('ok');
      expect(await open(id)).toBeNull();
      expect(await h.reservation(id)).toMatchObject({ startTime: june2(14), endTime: june2(16) });
    });

    it('ends with the booking: cancelled, ended early or released', async () => {
      await move(alice, id, 14, 16);
      await h.reservations.cancel(alice, id);
      expect(await open(id)).toBeNull();
      expect(await codeOf(book(bob, [14, 16]))).toBe('ok');
      await h.reservations.flushNotifications();
      expect(h.notifier.onChangeClosed).not.toHaveBeenCalled();
    });

    it.each([
      ['ended early', () => h.reservations.endEarly(alice, id)],
      ['released as no-show', () => h.reservations.markNoShow(id)],
    ])('ends with a running booking that is %s', async (_how, finish) => {
      h.setNow(june2(11));
      await h.changes.change(alice, id, { endTime: june2(13) });
      expect(await open(id)).not.toBeNull();
      await finish();
      expect(await open(id)).toBeNull();
    });

    it('asks the managers once for the same time, but takes a new note', async () => {
      await move(alice, id, 14, 16);
      const first = await open(id);
      h.setNow(new Date(h.clock().getTime() + 60_000));
      await move(alice, id, 14, 16);
      await h.changes.change(alice, id, { startTime: june2(14), endTime: june2(16), note: 'ABS' });
      expect(await open(id)).toEqual(first);
      expect((await h.reservation(id)).note).toBe('ABS');
      await h.reservations.flushNotifications();
      expect(h.notifier.onChangeRequested).toHaveBeenCalledTimes(1);
      expect(audited('change_requested')).toHaveLength(1);
      expect(audited('changed')[0].details).toMatchObject({ noteChanged: true, byManager: false });
    });

    it('asks for no time that has started already: nobody could approve it', async () => {
      h.setNow(new Date(june2(8).getTime() + 30_000));
      expect(await codeOf(h.changes.change(alice, id, { startTime: june2(8) }))).toBe('IN_THE_PAST');
      // A manager decides right away, so the minute that has just begun is fine.
      expect(await codeOf(h.changes.change(manager, id, { startTime: june2(8) }))).toBe('ok');
    });

    it('ends when reservations are switched off and future bookings are cancelled', async () => {
      await move(alice, id, 14, 16);
      await h.admin.update(manager, 1, { enabled: false, cancelFutureBookings: true });
      expect(await open(id)).toBeNull();
    });

    it('tells the holder of a running booking that its extension ended when reservations are switched off', async () => {
      h.setNow(june2(11));
      await h.changes.change(alice, id, { endTime: june2(13) });
      await h.admin.update(manager, 1, { enabled: false, cancelFutureBookings: true });
      expect((await h.reservation(id)).status).toBe('confirmed');
      expect(await open(id)).toBeNull();
      await h.reservations.flushNotifications();
      expect(h.notifier.onChangeClosed).toHaveBeenCalledWith(expect.objectContaining({ id }), expect.anything(), {
        cause: 'disabled',
      });
      expect(audited('change_closed')[0].details).toMatchObject({ reason: 'reservations disabled' });
    });

    it('stays open when reservations are switched off and the bookings are kept', async () => {
      await move(alice, id, 14, 16);
      await h.admin.update(manager, 1, { enabled: false, cancelFutureBookings: false });
      expect(await h.changes.approve(manager, id)).toMatchObject({ startTime: june2(14) });
    });

    it('gives way before any booking when the machine loses slots', async () => {
      h.setLimit(1, 2);
      const other = await book(bob, [14, 16]);
      await h.reservations.approve(manager, other.id);
      await move(alice, id, 14, 16);
      h.setLimit(1, 1);
      expect(await h.reservations.cancelExcessBookings(1, 99)).toBe(0);
      expect(await open(id)).toBeNull();
      expect((await h.reservation(other.id)).status).toBe('confirmed');
      expect((await h.reservation(id)).status).toBe('confirmed');
      await h.reservations.flushNotifications();
      expect(h.notifier.onChangeClosed).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        cause: 'capacity',
      });
    });

    it('shows the requested time to holder, managers and (times only) everyone who sees the booking', async () => {
      await move(alice, id, 14, 16);
      const range: [Date, Date] = [june2(13), june2(17)];
      const seenBy = async (actor: typeof alice) => (await h.queries.availability(actor, 1, ...range)).reservations;
      expect(await seenBy(alice)).toMatchObject([{ id, canWithdrawChange: true, canDecideChange: false }]);
      expect(await seenBy(manager)).toMatchObject([{ id, canDecideChange: true }]);
      expect(await seenBy(bob)).toMatchObject([
        { id, userId: null, change: { startTime: june2(14).toISOString(), requestedAt: null }, canChange: false },
      ]);
      const pending = await h.queries.listManaged(manager, { status: 'pending', page: 1 });
      expect(pending.items.map((item) => item.id)).toEqual([id]);
    });
  });
});
