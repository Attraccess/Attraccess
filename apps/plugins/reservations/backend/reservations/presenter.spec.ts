import type { ReservationRow } from '../storage/reservation-table';
import { presentReservation, type Viewer } from './presenter';

const NOW = new Date('2026-06-02T08:00:00.000Z');
const HOLDER = 10;

const row = (overrides: Partial<ReservationRow> = {}): ReservationRow =>
  ({
    id: 1,
    resourceId: 1,
    userId: HOLDER,
    startTime: new Date('2026-06-03T08:00:00.000Z'),
    endTime: new Date('2026-06-03T10:00:00.000Z'),
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    status: 'confirmed',
    note: null,
    createdAt: new Date('2026-05-20T08:00:00.000Z'),
    endedEarlyAt: null,
    cancelledBy: null,
    cancelReason: null,
    decidedBy: null,
    decisionReason: null,
    decidedAt: null,
    checkedInAt: null,
    checkedInUsageId: null,
    keptAt: null,
    confirmationSentAt: null,
    stillNeededSentAt: new Date('2026-06-01T08:00:00.000Z'),
    reminder24hSentAt: null,
    handoverSentAt: null,
    overrunSentAt: null,
    noShowNotifiedAt: null,
    expiredNotifiedAt: null,
    changeCount: 0,
    changedAt: null,
    ...overrides,
  }) as ReservationRow;

const viewer = (userId: number, managerOf: number[] = []): Viewer => ({
  userId,
  isManager: (resourceId) => managerOf.includes(resourceId),
  seesResource: () => true,
  seesHolderName: () => false,
});

const awaits = (reservation: ReservationRow, who: Viewer = viewer(HOLDER)) =>
  presentReservation(reservation, who, {
    now: NOW,
    resourceName: 'Laser',
    userName: 'Alice',
    change: null,
    enabled: true,
  }).awaitsConfirmation;

describe('presentReservation awaitsConfirmation', () => {
  it('is true for the holder of a confirmed booking whose reminder was sent and not answered', () => {
    expect(awaits(row())).toBe(true);
  });

  it('stays false before the reminder was sent', () => {
    expect(awaits(row({ stillNeededSentAt: null }))).toBe(false);
  });

  it('turns false once the holder confirmed', () => {
    expect(awaits(row({ keptAt: new Date('2026-06-01T09:00:00.000Z') }))).toBe(false);
  });

  it('turns false once the booking started, and stays true until then', () => {
    expect(awaits(row({ startTime: new Date(NOW.getTime() + 60_000) }))).toBe(true);
    expect(awaits(row({ startTime: NOW, endTime: new Date('2026-06-02T10:00:00.000Z') }))).toBe(false);
  });

  it.each(['pending', 'cancelled', 'rejected', 'expired', 'no_show', 'completed'] as const)(
    'is false for a %s booking',
    (status) => {
      expect(awaits(row({ status }))).toBe(false);
    },
  );

  it('is false after a time change, which clears the reminder and the answer', () => {
    expect(awaits(row({ stillNeededSentAt: null, keptAt: null, changeCount: 1 }))).toBe(false);
  });

  it('is false for everyone but the holder, managers of the resource included', () => {
    expect(awaits(row(), viewer(11))).toBe(false);
    expect(awaits(row(), viewer(99, [1]))).toBe(false);
  });
});
