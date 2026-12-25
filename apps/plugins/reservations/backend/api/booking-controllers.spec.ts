import { ValidationPipe } from '@nestjs/common';
import {
  DualAuthGuard,
  EffectivePermissionsGuard,
  PluginResourceVisibleInterceptor,
} from '@attraccess/plugins-backend-sdk';
import { Harness, createHarness } from '../testing/harness.test-utils';
import { BookingOptionsController } from './booking-options.controller';
import { ChangeReservationBody } from './dto.request';
import { ReservationChangesController } from './reservation-changes.controller';
import { ReservationsController } from './reservations.controller';

const request = (userId: number) => ({ user: { id: userId, authenticationMethod: 'session' } }) as never;
/** Where `@ApiResponse` keeps its documentation (`DECORATORS.API_RESPONSE` of @nestjs/swagger). */
const API_RESPONSE = 'swagger/apiResponse';
const at = (hour: number) => `2026-06-02T${String(hour).padStart(2, '0')}:00:00.000Z`;

describe('booking controllers', () => {
  let h: Harness;
  let options: BookingOptionsController;
  let changes: ReservationChangesController;

  beforeEach(async () => {
    h = await createHarness();
    h.makeManager(99, 1);
    await h.enable(1);
    options = new BookingOptionsController(h.bookingOptions, h.queries);
    changes = new ReservationChangesController(h.changes, h.reservations, h.queries, h.bookingOptions);
  });
  afterEach(() => h.close());

  const book = (userId: number, from: number, to: number) =>
    h.reservations.create(
      { userId, authenticationMethod: 'session' },
      { resourceId: 1, startTime: new Date(at(from)), endTime: new Date(at(to)) },
    );

  it('needs a signed-in user or an API token, and hides machines the caller cannot see', () => {
    for (const controller of [BookingOptionsController, ReservationChangesController]) {
      expect(Reflect.getMetadata('__guards__', controller)).toEqual(
        expect.arrayContaining([DualAuthGuard, EffectivePermissionsGuard]),
      );
    }
    for (const name of ['getOptions', 'getMonth', 'getDay'] as const) {
      expect(Reflect.getMetadata('__interceptors__', BookingOptionsController.prototype[name])).toEqual([
        PluginResourceVisibleInterceptor,
      ]);
    }
  });

  it('serves suggestions, a month and a day without naming anybody', async () => {
    const mine = await book(10, 8, 9);
    await book(11, 12, 13);
    const found = await options.getOptions(1, undefined, undefined, request(10));
    expect(found).toMatchObject({
      enabled: true,
      timezone: 'Europe/Berlin',
      today: '2026-06-01',
      canBook: { allowed: true, reason: null },
      durationMinutes: 60,
      ownBookings: [{ id: mine.id, canChange: true }],
      suggestions: [
        { kind: 'next', startTime: '2026-06-01T08:00:00.000Z', endTime: '2026-06-01T09:00:00.000Z' },
        {},
        {},
        {},
      ],
      preselected: 1,
    });
    const month = await options.getMonth(1, '2026-06', '60', undefined, request(10));
    expect(month.days).toHaveLength(30);
    expect(month.days[1]).toEqual({ date: '2026-06-02', mark: 'mostly' });
    const day = await options.getDay(1, '2026-06-02', '60', '14:30', undefined, request(10));
    expect(day).toMatchObject({ date: '2026-06-02', startTime: '2026-06-02T13:00:00.000Z', previousDay: '2026-06-01' });
    expect(day.segments.map((segment) => segment.kind)).toEqual(['free', 'own', 'free', 'reserved', 'free']);
    expect(JSON.stringify(day)).not.toMatch(/user/i);
  });

  it.each([
    ['month', () => options.getMonth(1, '2026-13', '60', undefined, request(10))],
    ['duration', () => options.getMonth(1, '2026-06', undefined, undefined, request(10))],
    ['duration', () => options.getOptions(1, '99999999', undefined, request(10))],
    ['date', () => options.getDay(1, '2026-02-30', '60', undefined, undefined, request(10))],
    ['near', () => options.getDay(1, '2026-06-02', '60', '25:00', undefined, request(10))],
    ['reservationId', () => options.getDay(1, '2026-06-02', '60', undefined, 'x', request(10))],
    ['options date', () => options.getOptions(1, undefined, '2026-6-1', request(10))],
    ['options date', () => options.getOptions(1, undefined, '2026-02-30', request(10))],
  ])('refuses a bad %s', async (_field, call) => {
    await expect(call()).rejects.toMatchObject({ status: 400, code: 'INVALID_RANGE' });
  });

  it('no longer documents MAINTENANCE among the conflicts of booking and changing a time', () => {
    for (const handler of [ReservationsController.prototype.create, ReservationChangesController.prototype.change]) {
      const responses = Reflect.getMetadata(API_RESPONSE, handler) as Record<string, { description: string }>;
      expect(responses['409'].description).toContain('OVERLAP');
      expect(responses['409'].description).not.toContain('MAINTENANCE');
    }
  });

  it('changes a booking and keeps its id', async () => {
    const { id } = await book(10, 8, 9);
    const changed = await changes.change(id, { startTime: at(14), durationMinutes: 120 }, request(10));
    expect(changed).toMatchObject({ id, startTime: at(14), endTime: at(16), changeCount: 1, mine: true });
    await expect(changes.change(id, { startTime: at(15) }, request(11))).rejects.toMatchObject({ status: 404 });
  });

  it('answers a taken time with the nearest one that is free for this change', async () => {
    const { id } = await book(10, 8, 9);
    await book(11, 10, 12);
    const error = await changes.change(id, { startTime: at(10) }, request(10)).catch((e) => e);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({
      code: 'OVERLAP',
      nearestFree: { startTime: at(9), endTime: at(10) },
    });
  });

  it('answers a taken end of a running booking with the latest end it can have', async () => {
    const { id } = await book(10, 8, 9);
    h.setNow(new Date(at(8)).toISOString());
    await book(11, 10, 11);
    const error = await changes.change(id, { durationMinutes: 180 }, request(10)).catch((e) => e);
    expect(error.getResponse()).toMatchObject({
      code: 'OVERLAP',
      nearestFree: { startTime: at(8), endTime: at(10) },
    });
  });

  it('refuses a change that starts from an older version of the booking', async () => {
    const { id } = await book(10, 8, 9);
    await changes.change(id, { startTime: at(14), changeCount: 0 }, request(10));
    const stale = changes.change(id, { startTime: at(16), changeCount: 0 }, request(10));
    await expect(stale).rejects.toMatchObject({ code: 'CHANGED_MEANWHILE' });
    expect((await h.reservation(id))?.startTime).toEqual(new Date(at(14)));
  });

  it('asks for approval of a new time, and lets managers decide and the holder withdraw', async () => {
    await h.enable(1, { approvalRequired: true });
    const { id } = await book(10, 8, 9);
    await h.reservations.approve({ userId: 99, authenticationMethod: 'session' }, id);
    const ask = () => changes.change(id, { startTime: at(14) }, request(10));
    expect(await ask()).toMatchObject({
      startTime: at(8),
      change: { startTime: at(14), endTime: at(15) },
      canWithdrawChange: true,
      canDecideChange: false,
    });
    expect(await changes.withdraw(id, undefined, request(10))).toMatchObject({ change: null });
    await ask();
    expect(await changes.reject(id, { reason: 'no' }, request(99))).toMatchObject({ startTime: at(8), change: null });
    const changeId = (await ask()).change?.id;
    await expect(changes.approve(id, { changeId }, request(10))).rejects.toMatchObject({ status: 403 });
    expect(await changes.approve(id, { changeId }, request(99))).toMatchObject({ startTime: at(14), change: null });
    await expect(changes.approve(id, undefined, request(99))).rejects.toMatchObject({ status: 409 });
  });

  it('counts null as left out and refuses an end that contradicts the duration', async () => {
    const { id } = await book(10, 8, 9);
    const nothing = { startTime: null, endTime: null, durationMinutes: null } as never;
    expect(await changes.change(id, nothing, request(10))).toMatchObject({ startTime: at(8), endTime: at(9) });
    const contradiction = { endTime: at(11), durationMinutes: 60 };
    await expect(changes.change(id, contradiction, request(10))).rejects.toMatchObject({ status: 400 });
    const agreed = { startTime: at(10), endTime: at(11), durationMinutes: 60 };
    expect(await changes.change(id, agreed, request(10))).toMatchObject({ startTime: at(10), endTime: at(11) });
  });

  it('removes control characters from a note and keeps its line breaks', async () => {
    const { id } = await book(10, 8, 9);
    const changed = await changes.change(id, { note: 'PLA\u0000\u0007\nred' }, request(10));
    expect(changed.note).toBe('PLA\nred');
  });

  it('validates the body of a change', async () => {
    const run = (value: unknown) =>
      new ValidationPipe({ whitelist: true, transform: true }).transform(value, {
        type: 'body',
        metatype: ChangeReservationBody,
      });
    await expect(run({ startTime: 'tomorrow' })).rejects.toMatchObject({ status: 400 });
    await expect(run({ durationMinutes: 0 })).rejects.toMatchObject({ status: 400 });
    expect(await run({ startTime: at(8), userId: 1 })).not.toHaveProperty('userId');
  });
});
