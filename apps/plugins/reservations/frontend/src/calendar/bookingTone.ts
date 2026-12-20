import type { ReservationStatus } from '../lib/types';

/** Calendar colours by status: confirmed in the accent colour, requests in warning, ended or refused ones muted. */
export function bookingTone(status: ReservationStatus): string {
  if (status === 'confirmed') return 'rv:bg-accent-soft rv:text-accent-soft-foreground';
  if (status === 'pending') return 'rv:bg-warning-soft rv:text-warning-soft-foreground rv:border rv:border-dashed';
  if (status === 'completed') return 'rv:bg-default-soft rv:text-default-soft-foreground';
  return 'rv:bg-default-soft rv:text-muted rv:line-through';
}
