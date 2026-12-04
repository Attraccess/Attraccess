// What a door usage did (lock, unlock, unlatch or open), with its icon
// FEATURE: the usage history sorts by its time and duration columns across all pages
import { Resource, ResourceUsage } from '@attraccess/react-query-client';
import { TFunction } from '@attraccess/plugins-frontend-ui';
import { DoorOpenIcon, LockIcon, UnlockIcon } from 'lucide-react';

export function DoorAction({
  session,
  resource,
  t,
}: Readonly<{ session: ResourceUsage; resource: Resource; t: TFunction }>) {
  // An access-only door has a single action, Open, stored as a door unlock.
  const actionKey = resource.accessOnly && session.usageAction === 'door.unlock' ? 'door.open' : session.usageAction;
  return (
    <div className="flex items-center gap-2 flex-row flex-grow w-full">
      {session.usageAction === 'door.lock' && <LockIcon />}
      {actionKey === 'door.unlock' && <UnlockIcon />}
      {(actionKey === 'door.unlatch' || actionKey === 'door.open') && <DoorOpenIcon />}
      {t('rows.door.action.' + actionKey)}
    </div>
  );
}
