import type { Reservation } from '../lib/types';

export interface CalendarResource {
  id: number;
  name: string;
}

/** The resources the bookings belong to, by name. */
export function resourcesOf(items: readonly Reservation[]): CalendarResource[] {
  const byId = new Map<number, string>();
  for (const item of items) byId.set(item.resourceId, item.resourceName ?? `#${item.resourceId}`);
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
