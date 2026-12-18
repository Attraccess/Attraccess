import { Button } from '@heroui/react';
import { Trash2Icon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { useFormTranslations } from '../useFormTranslations';

interface RemoveConnectionProps {
  name: string;
  onRemove: () => void;
}

/** Removes an address of an HTTP device. Only offered while no state or action goes to it. */
export function RemoveConnection({ name, onRemove }: Readonly<RemoveConnectionProps>) {
  const { t } = useFormTranslations();
  const { clearIssues } = useDeviceForm();
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      aria-label={t('connections.remove', { name })}
      onPress={() => {
        clearIssues();
        onRemove();
      }}
      data-cy="device-remove-connection"
    >
      <Trash2Icon className="size-4" />
    </Button>
  );
}
