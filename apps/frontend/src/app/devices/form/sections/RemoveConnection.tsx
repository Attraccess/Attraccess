import { Button } from '@heroui/react';
import { Trash2Icon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { isConnectionUsed } from '../model/connectionUsers';
import type { DraftHttpConnection } from '../model/draft';
import { without } from '../model/replaced';
import { useFormTranslations } from '../useFormTranslations';

/** Removes an extra address of an HTTP device. Only there while no state, action or other part goes to it. */
export function RemoveConnection({ connection, name }: Readonly<{ connection: DraftHttpConnection; name: string }>) {
  const { t } = useFormTranslations();
  const { draft, change, clearIssues } = useDeviceForm();
  if (isConnectionUsed(draft, connection.id)) return null;
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      aria-label={t('connections.remove', { name })}
      onPress={() => {
        clearIssues();
        change((all) => ({ ...all, connections: without(all.connections, connection.uid) }));
      }}
      data-cy="device-remove-connection"
    >
      <Trash2Icon className="size-4" />
    </Button>
  );
}
