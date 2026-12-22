import type { BookableHours } from './time';

export type ReservationStatus =
  'pending' | 'confirmed' | 'rejected' | 'cancelled' | 'expired' | 'no_show' | 'completed';
export type WhoCanBook = 'can-start' | 'managers-only' | 'any-user';

/** A span of time, as ISO 8601 instants. */
export interface TimeSpan {
  startTime: string;
  endTime: string;
}

/** The new time a holder asked for; taken like the booking itself until a manager decides. */
export interface ReservationChange extends TimeSpan {
  id: number;
  requestedAt: string | null;
}

export interface Reservation {
  id: number;
  resourceId: number;
  resourceName: string | null;
  startTime: string;
  endTime: string;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  status: ReservationStatus;
  mine: boolean;
  userId: number | null;
  userName: string | null;
  note: string | null;
  createdAt: string | null;
  endedEarlyAt: string | null;
  cancelledBy: number | null;
  cancelReason: string | null;
  decidedBy: number | null;
  decisionReason: string | null;
  decidedAt: string | null;
  checkedInAt: string | null;
  canCancel: boolean;
  canEndEarly: boolean;
  canKeep: boolean;
  /** The 48 h reminder asked "Are you still coming?" and the holder has not answered yet. */
  awaitsConfirmation: boolean;
  canDecide: boolean;
  canChange: boolean;
  /** The booking is running: only its end can change. */
  endOnly: boolean;
  /** Raised with every change; sent back with a decision, so nobody approves a time they did not see. */
  changeCount: number;
  change: ReservationChange | null;
  canDecideChange: boolean;
  canWithdrawChange: boolean;
}

export interface BookingSuggestion extends TimeSpan {
  kind: 'next' | 'laterToday' | 'tomorrow' | 'later' | 'day';
}

/** First step of booking: durations, suggested free times and the caller's own bookings. Days are `YYYY-MM-DD`. */
export interface BookingOptions {
  enabled: boolean;
  timezone: string;
  now: string;
  today: string;
  lastDay: string;
  canBook: { allowed: boolean; reason: string | null };
  approvalRequired: boolean;
  maxActiveBookingsPerUser: number;
  ownBookings: Reservation[];
  presetMinutes: number[];
  minDurationMinutes: number;
  maxDurationMinutes: number;
  timeStepMinutes: number;
  durationMinutes: number;
  suggestions: BookingSuggestion[];
  preselected: number;
  /** Maintenance from now to the last bookable day. Bookings may overlap it: it only warns. */
  maintenance: MaintenanceSpan[];
}

export type DayMark = 'none' | 'some' | 'mostly';

export interface BookingMonth {
  today: string;
  lastDay: string;
  days: { date: string; mark: DayMark }[];
}

export type SegmentKind = 'free' | 'reserved' | 'maintenance' | 'unavailable' | 'own';

export interface DaySegment extends TimeSpan {
  kind: SegmentKind;
}

/** One day as a bar of free and taken times, with every free start for a duration. */
export interface BookingDay {
  date: string;
  today: string;
  lastDay: string;
  previousDay: string | null;
  nextDay: string | null;
  barStart: string;
  barEnd: string;
  segments: DaySegment[];
  /** Maintenance over the bar; times inside it can be booked. */
  maintenance: MaintenanceSpan[];
  durationMinutes: number;
  starts: string[];
  startTime: string | null;
  shorterMinutes: number | null;
  longerMinutes: number | null;
  longestMinutes: number | null;
}

export interface BookingRules {
  approvalRequired: boolean;
  timeStepMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  maxAdvanceDays: number;
  minLeadMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  maxActiveBookingsPerUser: number;
  whoCanBook: WhoCanBook;
  checkInEnabled: boolean;
  checkInGraceMinutes: number;
  earlyCheckInMinutes: number;
  bookableHours: BookableHours;
}

export interface MaintenanceSpan {
  startTime: string;
  endTime: string | null;
}

export interface Availability {
  resourceId: number;
  enabled: boolean;
  timezone: string;
  isManager: boolean;
  canBook: { allowed: boolean; reason: string | null };
  rules: BookingRules;
  reservations: Reservation[];
  maintenance: MaintenanceSpan[];
  /** Effective session limit: how many bookings may overlap; 1 for exclusive resources. */
  slots: number;
}

export interface ManagedReservationList {
  items: Reservation[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ResourceSettings {
  resourceId: number;
  /** A door: its bookings need no check-in. */
  isDoor: boolean;
  enabled: boolean;
  approvalRequired: boolean;
  timeStepMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  maxAdvanceDays: number;
  minLeadMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  maxActiveBookingsPerUser: number;
  whoCanBook: WhoCanBook;
  confirmWindowMinutes: number;
  checkInEnabled: boolean;
  checkInGraceMinutes: number;
  earlyCheckInMinutes: number;
  handoverReminderMinutes: number;
  bookableHours: BookableHours;
}

export type ResourceSettingsValues = Omit<ResourceSettings, 'resourceId' | 'isDoor'>;

export interface IcalSelection {
  resourceIds: number[];
  groupIds: number[];
  introduced: boolean;
  maintained: boolean;
  ownOnly: boolean;
}

export interface IcalFeed {
  id: number;
  name: string;
  selection: IcalSelection;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  tokenPrefix: string;
}

export interface IcalFeedSecret {
  feed: IcalFeed;
  url: string;
  token: string;
}

export interface NamedEntity {
  id: number;
  name: string;
}
