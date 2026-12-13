import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { Trash2Icon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { useConnectionNames } from '../fields/useConnectionNames';
import { connectionUsers } from '../model/connectionUsers';
import type { DraftConnection } from '../model/draft';
import { without } from '../model/replaced';
import { useFormTranslations } from '../useFormTranslations';

/** Removes a connection, after asking when something of the device still goes over it. */
export function RemoveConnection({ connection }: Readonly<{ connection: DraftConnection }>) {
  const { t } = useFormTranslations();
  const { draft, change, clearIssues } = useDeviceForm();
  const { names, availability } = connectionUsers(draft, connection.id);
  const label = t('connections.remove', { name: useConnectionNames()(connection) });
  const remove = () => {
    clearIssues();
    change((all) => ({ ...all, connections: without(all.connections, connection.uid) }));
  };

  if (names.length === 0 && !availability) {
    return (
      <Button isIconOnly size="sm" variant="ghost" aria-label={label} onPress={remove}>
        <Trash2Icon className="size-4" />
      </Button>
    );
  }
  return (
    <ConfirmableButton
      label={<span className="sr-only">{label}</span>}
      icon={<Trash2Icon className="size-4" />}
      status="error"
      onConfirm={remove}
      confirm={{
        title: t('connections.removeTitle'),
        message: (
          <>
            <p>{t('connections.removeUses')}</p>
            <ul className="list-disc pl-5 wrap-anywhere">
              {names.map((name, index) => (
                <li key={`${index}-${name}`}>{name}</li>
              ))}
              {availability && <li>{t('connections.removeAvailability')}</li>}
            </ul>
          </>
        ),
        confirmLabel: t('confirmRemove'),
      }}
      buttonProps={{ isIconOnly: true, size: 'sm', variant: 'ghost' }}
    />
  );
}
