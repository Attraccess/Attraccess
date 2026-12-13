import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { Trash2Icon } from 'lucide-react';
import { FlowsUsingDevice } from '../../shared/FlowsUsingDevice';
import { useDeviceForm } from '../DeviceFormContext';
import { useFormTranslations } from '../useFormTranslations';

interface RemoveItemProps {
  label: string;
  title: string;
  /** Flows may use it, so they are listed before it goes. */
  isSaved: boolean;
  uses: { state?: string; event?: string; action?: string };
  onRemove: () => void;
}

/** Removes a state, event, action or input from the form. What flows may use is only removed after asking. */
export function RemoveItem({ label, title, isSaved, uses, onRemove }: Readonly<RemoveItemProps>) {
  const { t } = useFormTranslations();
  const { deviceId } = useDeviceForm();
  if (!isSaved || deviceId === undefined) {
    return (
      <Button isIconOnly size="sm" variant="ghost" aria-label={label} onPress={onRemove}>
        <Trash2Icon className="size-4" />
      </Button>
    );
  }
  return (
    <ConfirmableButton
      label={<span className="sr-only">{label}</span>}
      icon={<Trash2Icon className="size-4" />}
      status="error"
      onConfirm={onRemove}
      confirm={{
        title,
        message: (
          <div className="flex flex-col gap-3">
            <FlowsUsingDevice provider={CUSTOM_DEVICE_PROVIDER} deviceId={deviceId} uses={uses} />
            <p>{t('removeSaved')}</p>
          </div>
        ),
        confirmLabel: t('confirmRemove'),
        'data-cy': 'device-remove-item-dialog',
        confirmDataCy: 'device-remove-item-confirm',
      }}
      buttonProps={{ isIconOnly: true, size: 'sm', variant: 'ghost' }}
    />
  );
}
