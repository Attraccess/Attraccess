import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CalendarScope } from '../api';
import { addLocalDays, fromDateKey, toDateKey } from '../lib/time';
import { isCalendarView, type CalendarView } from './calendarPeriod';

export type CalendarLayout = 'rows' | 'single';
/** `active`: pending and confirmed bookings; `all`: every status; else one status. */
export type CalendarStatusFilter = string;

/** Where the last chosen layout is kept: it is the default the next time the calendar opens. */
export const LAYOUT_STORAGE_KEY = 'reservations.calendar.layout';

export interface CalendarParams {
  view: CalendarView;
  /** A day of the period shown, `YYYY-MM-DD`. */
  date: string;
  layout: CalendarLayout;
  scope: CalendarScope;
  /** A resource id, or `all`. */
  resource: string;
  status: CalendarStatusFilter;
}

/** A real day: `2026-13-05` or `2026-02-30` match the pattern but would break every formatter. */
function isDateKey(value: string): boolean {
  const day = fromDateKey(value);
  return day !== null && toDateKey(addLocalDays(day, 0)) === value;
}

const isLayout = (value: string | null): value is CalendarLayout => value === 'rows' || value === 'single';

function storedLayout(): CalendarLayout {
  try {
    const value = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    return isLayout(value) ? value : 'rows';
  } catch {
    return 'rows';
  }
}

function storeLayout(layout: CalendarLayout) {
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, layout);
  } catch {
    // Storage blocked: the choice still holds for this visit through the URL.
  }
}

/**
 * The calendar's view, date, layout, scope and filters, kept in the URL so a reload or a shared link shows the same
 * period. The layout without a URL value is the one the user chose last. Used by ReservationsCalendar.
 */
export function useCalendarParams(today: string, isManager: boolean) {
  const [search, setSearch] = useSearchParams();
  const params = useMemo<CalendarParams>(() => {
    const view = search.get('view');
    const date = search.get('date') ?? '';
    const layout = search.get('layout');
    return {
      view: isCalendarView(view) ? view : 'week',
      date: isDateKey(date) ? date : today,
      layout: isLayout(layout) ? layout : storedLayout(),
      scope: isManager && search.get('scope') === 'all' ? 'all' : 'mine',
      resource: search.get('resource') ?? 'all',
      status: search.get('status') ?? 'active',
    };
  }, [search, today, isManager]);

  const update = useCallback(
    (patch: Partial<CalendarParams>) => {
      if (patch.layout) storeLayout(patch.layout);
      setSearch(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(patch)) next.set(key, String(value));
          return next;
        },
        { replace: true },
      );
    },
    [setSearch],
  );

  return { params, update };
}
