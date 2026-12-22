// Typed helpers for the plugin's own backend (`/api/reservations/*`) and the few host
// endpoints it needs (resource and group lists). The SDK client supplies the host's API
// origin and the session cookie; its error class drops the machine-readable `code` the
// reservations API returns, so requests go through the client's raw `fetch` here.
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import type {
  Availability,
  BookingDay,
  BookingMonth,
  BookingOptions,
  IcalFeed,
  IcalFeedSecret,
  IcalSelection,
  NamedEntity,
  Reservation,
  ReservationStatus,
  ResourceSettings,
  ResourceSettingsValues,
  TimeSpan,
} from './lib/types';

export const api = createPluginApiClient('/api/reservations');
const hostApi = createPluginApiClient('');

export class ReservationsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly count?: number,
    readonly fieldErrors?: { field: string; message: string }[],
    /** When the time is taken: the nearest free time of the same length, null when there is none around. */
    readonly nearestFree?: TimeSpan | null,
  ) {
    super(message);
    this.name = 'ReservationsApiError';
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;
interface Options {
  method?: string;
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
}

function withQuery(path: string, query?: Query): string {
  const params = new URLSearchParams();
  Object.entries(query ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  });
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

async function call<T>(client: ReturnType<typeof createPluginApiClient>, path: string, options: Options): Promise<T> {
  const response = await client.fetch(withQuery(path, options.query), {
    method: options.method,
    signal: options.signal,
    headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const body = (parsed ?? {}) as {
      code?: string;
      message?: string | string[];
      count?: number;
      errors?: { field: string; message: string }[];
      nearestFree?: TimeSpan | null;
    };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new ReservationsApiError(
      message ?? `Request failed (HTTP ${response.status}).`,
      response.status,
      body.code,
      body.count,
      body.errors,
      body.nearestFree,
    );
  }
  return parsed as T;
}

const request = <T>(path: string, options: Options = {}) => call<T>(api, path, options);

export const getAvailability = (resourceId: number, from: Date, to: Date, signal?: AbortSignal) =>
  request<Availability>(`/resources/${resourceId}/availability`, {
    query: { from: from.toISOString(), to: to.toISOString() },
    signal,
  });

/** With `date` (`YYYY-MM-DD`) the suggestions are for that day only. */
export const getBookingOptions = (resourceId: number, durationMinutes?: number, signal?: AbortSignal, date?: string) =>
  request<BookingOptions>(`/resources/${resourceId}/booking/options`, { query: { durationMinutes, date }, signal });

/** `reservationId` is set to change that booking: its own time then counts as free. */
export interface BookingMonthQuery {
  resourceId: number;
  month: string;
  durationMinutes: number;
  reservationId?: number;
}

export const getBookingMonth = ({ resourceId, ...query }: BookingMonthQuery, signal?: AbortSignal) =>
  request<BookingMonth>(`/resources/${resourceId}/booking/month`, { query, signal });

export interface BookingDayQuery {
  resourceId: number;
  date: string;
  durationMinutes: number;
  /** Wanted local start, `HH:mm`. */
  near?: string;
  reservationId?: number;
}

export const getBookingDay = ({ resourceId, ...query }: BookingDayQuery, signal?: AbortSignal) =>
  request<BookingDay>(`/resources/${resourceId}/booking/day`, { query: { ...query }, signal });

export const listMine = (scope: 'upcoming' | 'past', status?: ReservationStatus) =>
  request<Reservation[]>('/mine', { query: { scope, status } });

export type CalendarScope = 'mine' | 'all';

export interface CalendarAnswer {
  items: Reservation[];
  /** More bookings overlap the range than one answer holds. */
  truncated: boolean;
}

export const getCalendar = (scope: CalendarScope, from: string, to: string, signal?: AbortSignal) =>
  request<CalendarAnswer>('/calendar', { query: { scope, from, to }, signal });

/** Pending bookings and open time changes of the managed resources, earliest first. */
export const listAwaitingDecision = (signal?: AbortSignal) =>
  request<Reservation[]>('/manage/awaiting-decision', { signal });

let manageAccessInFlight: Promise<{ isManager: boolean }> | null = null;

/**
 * Whether the caller manages any resource. Concurrent callers (the sidebar probe on an auth change
 * and the pages' query) share one request; {@link resetManageAccess} drops it when the user changes.
 */
export function getManageAccess(): Promise<{ isManager: boolean }> {
  manageAccessInFlight ??= request<{ isManager: boolean }>('/manage/access').finally(() => {
    manageAccessInFlight = null;
  });
  return manageAccessInFlight;
}

/** Forget a probe still in flight, so a new user never receives the previous user's answer. */
export function resetManageAccess(): void {
  manageAccessInFlight = null;
}

export const getReservation = (id: number) => request<Reservation>(`/${id}`);

export interface CreateReservationInput {
  resourceId: number;
  startTime: string;
  durationMinutes: number;
  note?: string;
}

export const createReservation = (input: CreateReservationInput) =>
  request<Reservation>('', { method: 'POST', body: input });

/** What is left out stays as it is. */
export interface ChangeReservationInput {
  startTime?: string;
  durationMinutes?: number;
  note?: string;
  /** `changeCount` of the booking on screen: a newer change is answered with CHANGED_MEANWHILE instead of overwritten. */
  changeCount?: number;
}

export const changeReservation = (id: number, input: ChangeReservationInput) =>
  request<Reservation>(`/${id}`, { method: 'PATCH', body: input });

export type ReservationAction =
  'cancel' | 'end-early' | 'keep' | 'approve' | 'reject' | 'approve-change' | 'reject-change' | 'withdraw-change';

/**
 * The actions the booking lists offer, each asked in a confirmation dialog first. "keep" is not one: it answers the
 * "Are you still coming?" question, which is already on screen.
 */
export type AskedAction = Exclude<ReservationAction, 'keep'>;

type Actionable = Pick<Reservation, 'id' | 'changeCount' | 'change'>;

/** Path and body per action. They say which version was looked at, so a newer one is never decided or ended unseen. */
const ACTIONS: Record<ReservationAction, { path: string; body?: (on: Actionable, reason?: string) => unknown }> = {
  cancel: { path: 'cancel', body: (on, reason) => ({ reason, changeCount: on.changeCount }) },
  'end-early': { path: 'end-early', body: (on) => ({ changeCount: on.changeCount }) },
  keep: { path: 'keep' },
  approve: { path: 'approve', body: (on, reason) => ({ reason, changeCount: on.changeCount }) },
  reject: { path: 'reject', body: (on, reason) => ({ reason, changeCount: on.changeCount }) },
  'approve-change': { path: 'change/approve', body: (on, reason) => ({ reason, changeId: on.change?.id }) },
  'reject-change': { path: 'change/reject', body: (on, reason) => ({ reason, changeId: on.change?.id }) },
  'withdraw-change': { path: 'change/withdraw', body: (on) => ({ changeId: on.change?.id }) },
};

export const reservationAction = (reservation: Actionable, action: ReservationAction, reason?: string) =>
  request<Reservation>(`/${reservation.id}/${ACTIONS[action].path}`, {
    method: 'POST',
    body: ACTIONS[action].body?.(reservation, reason || undefined),
  });

export const getPendingDecision = (resourceId: number, signal?: AbortSignal) =>
  request<Reservation | null>(`/resources/${resourceId}/pending-decision`, { signal });

export const getManagerAccess = (resourceId: number) =>
  request<{ isManager: boolean }>(`/resources/${resourceId}/manager-access`);

export const getResourceSettings = (resourceId: number) =>
  request<ResourceSettings>(`/resources/${resourceId}/settings`);

export const getFutureBookingsCount = (resourceId: number) =>
  request<{ count: number }>(`/resources/${resourceId}/settings/future-bookings-count`);

export const updateResourceSettings = (
  resourceId: number,
  values: Partial<ResourceSettingsValues> & { cancelFutureBookings?: boolean },
) =>
  request<{ settings: ResourceSettings; cancelledBookings: number }>(`/resources/${resourceId}/settings`, {
    method: 'PUT',
    body: values,
  });

export interface GlobalSettings {
  /** The server's time zone (`TZ`). */
  timezone: string;
}

export const getGlobalSettings = () => request<GlobalSettings>('/settings/global');

export const listFeeds = () => request<IcalFeed[]>('/ical/feeds');
export const createFeed = (input: { name: string; selection: IcalSelection }) =>
  request<IcalFeedSecret>('/ical/feeds', { method: 'POST', body: input });
export const updateFeed = (id: number, input: { name?: string; selection?: IcalSelection }) =>
  request<IcalFeed>(`/ical/feeds/${id}`, { method: 'PATCH', body: input });
export const regenerateFeed = (id: number) =>
  request<IcalFeedSecret>(`/ical/feeds/${id}/regenerate`, { method: 'POST' });
export const revokeFeed = (id: number) => request<unknown>(`/ical/feeds/${id}`, { method: 'DELETE' });

// Host endpoints used by the feed form and the manage filter.
export async function searchHostResources(search: string): Promise<NamedEntity[]> {
  const result = await call<{ data: NamedEntity[] }>(hostApi, '/api/resources', {
    query: { limit: 50, page: 1, search },
  });
  return result.data;
}

export const listHostGroups = () => call<NamedEntity[]>(hostApi, '/api/resource-groups', {});
