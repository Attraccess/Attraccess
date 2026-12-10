import { ResourceBillingInfo } from '../../resourceBillingInfo';
import { RecentSessionsCard } from '../RecentSessionsCard';

/** Balance, prices and cost estimate, then the viewer's last sessions. */
export function YouBody({ resourceId }: Readonly<{ resourceId: number }>) {
  return (
    <div className="flex flex-col gap-4">
      <ResourceBillingInfo resourceId={resourceId} />
      <RecentSessionsCard resourceId={resourceId} />
    </div>
  );
}
