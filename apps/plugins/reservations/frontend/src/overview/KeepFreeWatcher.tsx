import { useAvailabilityAhead, WEEK_DAYS } from '../lib/useAvailabilityAhead';
import { KeepFreeDialog } from './KeepFreeDialog';

/**
 * Keeps the keep-or-free question on the resource page. It is its own `resource.overview`
 * contribution without a zone, because the card is only mounted while its section is open.
 */
export function KeepFreeWatcher({ resourceId }: Readonly<{ resourceId: number }>) {
  const { availability } = useAvailabilityAhead(resourceId, WEEK_DAYS);
  if (!availability?.enabled) return null;
  return (
    <KeepFreeDialog resourceId={resourceId} timezone={availability.timezone} reservations={availability.reservations} />
  );
}
