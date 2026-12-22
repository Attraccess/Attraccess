import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import {
  getAvailability,
  getBookingDay,
  getBookingMonth,
  getBookingOptions,
  getGlobalSettings,
  getManageAccess,
  getManagerAccess,
  getPendingDecision,
  getReservation,
  listFeeds,
  getCalendar,
  listAwaitingDecision,
  listMine,
  type BookingDayQuery,
  type BookingMonthQuery,
  type CalendarScope,
} from '../api';
import { browserTimeZone } from './time';
import type { ReservationStatus } from './types';

export const ROOT_KEY = 'reservations';

export const keys = {
  availability: (resourceId: number, from: string, to: string) => [ROOT_KEY, 'availability', resourceId, from, to],
  bookingOptions: (resourceId: number, durationMinutes?: number, date?: string) => [
    ROOT_KEY,
    'booking-options',
    resourceId,
    durationMinutes ?? 'default',
    date ?? 'any',
  ],
  bookingMonth: (query: BookingMonthQuery) => [ROOT_KEY, 'booking-month', query],
  bookingDay: (query: BookingDayQuery | null) => [ROOT_KEY, 'booking-day', query],
  pending: (resourceId: number) => [ROOT_KEY, 'pending-decision', resourceId],
  mine: (scope: string, status?: string) => [ROOT_KEY, 'mine', scope, status ?? 'all'],
  calendar: (scope: CalendarScope, from: string, to: string) => [ROOT_KEY, 'calendar', scope, from, to],
  awaitingDecision: () => [ROOT_KEY, 'awaiting-decision'],
  reservation: (id: number) => [ROOT_KEY, 'reservation', id],
  feeds: () => [ROOT_KEY, 'feeds'],
  managerAccess: (resourceId: number) => [ROOT_KEY, 'manager-access', resourceId],
};

/** Refreshes every reservation-related query after a change. */
export function useInvalidateReservations() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: [ROOT_KEY] }), [client]);
}

/** `keepPrevious` keeps showing the last range while the next one loads (day/week navigation). */
export function useAvailability(resourceId: number, from: Date, to: Date, enabled = true, keepPrevious = false) {
  const fromIso = from.toISOString();
  const toIso = to.toISOString();
  return useQuery({
    queryKey: keys.availability(resourceId, fromIso, toIso),
    queryFn: ({ signal }) => getAvailability(resourceId, new Date(fromIso), new Date(toIso), signal),
    staleTime: 15_000,
    retry: false,
    enabled,
    placeholderData: keepPrevious ? keepPreviousData : undefined,
  });
}

/**
 * Suggested free times, presets and own bookings; the last answer stays visible while another duration or day loads.
 * With a `date` the suggestions are the free times of that day.
 */
export function useBookingOptions(resourceId: number, durationMinutes?: number, date?: string) {
  return useQuery({
    queryKey: keys.bookingOptions(resourceId, durationMinutes, date),
    queryFn: ({ signal }) => getBookingOptions(resourceId, durationMinutes, signal, date),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useBookingMonth(query: BookingMonthQuery) {
  return useQuery({
    queryKey: keys.bookingMonth(query),
    queryFn: ({ signal }) => getBookingMonth(query, signal),
    staleTime: 15_000,
    retry: false,
  });
}

/** One day of the time picker; null while no day is shown. The last day stays visible while the next one loads. */
export function useBookingDay(query: BookingDayQuery | null) {
  return useQuery({
    queryKey: keys.bookingDay(query),
    queryFn: ({ signal }) => getBookingDay(query as BookingDayQuery, signal),
    enabled: query !== null,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

const hostApi = createPluginApiClient('');

/** The resource's display name from the host API; undefined until known (or when it cannot be read). */
export function useResourceName(resourceId: number): string | undefined {
  const query = useQuery({
    queryKey: [ROOT_KEY, 'resource-name', resourceId],
    queryFn: async ({ signal }) => {
      const response = await hostApi.fetch(`/api/resources/${resourceId}`, { signal });
      if (!response.ok) throw new Error(`Request failed (HTTP ${response.status}).`);
      return ((JSON.parse(await response.text()) as { name?: string }).name ?? null) as string | null;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  return query.data ?? undefined;
}

/**
 * The keep-or-free question after the holder's session ended during an active booking. Callers
 * enable it only while the viewer holds a booking of this resource that runs right now (the only
 * time the server can hold such a question); then one tiny GET every 5 s while the tab is
 * visible, plus a refetch on focus, so the question appears within seconds of stopping.
 */
export function usePendingDecision(resourceId: number, enabled: boolean) {
  return useQuery({
    queryKey: keys.pending(resourceId),
    queryFn: ({ signal }) => getPendingDecision(resourceId, signal),
    enabled,
    refetchInterval: enabled ? 5_000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 5_000,
    retry: false,
  });
}

export function useMyReservations(scope: 'upcoming' | 'past', status?: ReservationStatus) {
  return useQuery({ queryKey: keys.mine(scope, status), queryFn: () => listMine(scope, status), retry: false });
}

/** The bookings of a calendar period; the last period stays visible while the next one loads. */
export function useCalendar(scope: CalendarScope, from: Date, to: Date) {
  const fromIso = from.toISOString();
  const toIso = to.toISOString();
  return useQuery({
    queryKey: keys.calendar(scope, fromIso, toIso),
    queryFn: ({ signal }) => getCalendar(scope, fromIso, toIso, signal),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

/** What waits for a manager's decision; only fetched for managers. */
export function useAwaitingDecision(enabled: boolean) {
  return useQuery({
    queryKey: keys.awaitingDecision(),
    queryFn: ({ signal }) => listAwaitingDecision(signal),
    enabled,
    retry: false,
  });
}

export function useReservation(id: number) {
  return useQuery({
    queryKey: keys.reservation(id),
    queryFn: () => getReservation(id),
    enabled: Number.isInteger(id) && id > 0,
    retry: false,
  });
}

export function useFeeds() {
  return useQuery({ queryKey: keys.feeds(), queryFn: listFeeds, retry: false });
}

export function useManagerAccess(resourceId: number) {
  return useQuery({
    queryKey: keys.managerAccess(resourceId),
    queryFn: () => getManagerAccess(resourceId),
    staleTime: 60_000,
    retry: false,
  });
}

/**
 * The plugin timezone for pages that list reservations without an availability payload. Null while
 * it loads, so callers can wait instead of formatting in another zone; the browser's zone if it
 * cannot be read.
 */
export function usePluginTimezone(): string | null {
  const query = useQuery({
    queryKey: [ROOT_KEY, 'global-settings'],
    queryFn: getGlobalSettings,
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (query.data) return query.data.timezone;
  return query.isError ? browserTimeZone() : null;
}

/** True when the user may manage reservations of at least one resource. */
export function useIsManagerAnywhere(): boolean {
  const query = useQuery({
    queryKey: [ROOT_KEY, 'manage-access'],
    queryFn: getManageAccess,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return query.data?.isManager === true;
}
