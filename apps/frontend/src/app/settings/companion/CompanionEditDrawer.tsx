import {
  Description,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  FieldError,
  Form,
  Input,
  Label,
  NumberField,
  NumberFieldGroup,
  NumberFieldInput,
  TextField,
} from '@heroui/react';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { COMPANION_AUTO_LOGOFF_SECONDS } from '@attraccess/application-models';
import { Button, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  CompanionDevice,
  UseListCompanionDevicesKeyFn,
  useRenameCompanionDevice,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import en from './en.json';
import de from './de.json';

const { min, max } = COMPANION_AUTO_LOGOFF_SECONDS;

interface CompanionEditDrawerProps {
  device: CompanionDevice | null;
  onClose: () => void;
}

export function CompanionEditDrawer({ device, onClose }: CompanionEditDrawerProps) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [autoLogoffSeconds, setAutoLogoffSeconds] = useState<number>(COMPANION_AUTO_LOGOFF_SECONDS.default);
  const [startedDevice, setStartedDevice] = useState<CompanionDevice | null>(null);
  // Each time a device is picked, the fields start from its current values.
  if (device !== startedDevice) {
    setStartedDevice(device);
    if (device) {
      setName(device.name);
      setAutoLogoffSeconds(device.autoLogoffSeconds);
    }
  }

  const { mutate: save, isPending } = useRenameCompanionDevice(undefined, {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: UseListCompanionDevicesKeyFn() });
      onClose();
      toast.success({ title: t('devices.edit.success') });
    },
    onError: () => {
      toast.error({ title: t('devices.edit.error') });
    },
  });

  const isTimeValid = Number.isInteger(autoLogoffSeconds) && autoLogoffSeconds >= min && autoLogoffSeconds <= max;
  const isValid = !!name.trim() && isTimeValid;

  const handleSave = () => {
    if (!device || !isValid || isPending) return;
    save({ path: { id: device.id }, body: { name: name.trim(), autoLogoffSeconds } });
  };

  return (
    <StandardDrawer
      isOpen={!!device}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DrawerHeader>
        <DrawerHeading className="text-lg font-semibold">
          {t('devices.edit.title', { name: startedDevice?.name ?? '' })}
        </DrawerHeading>
      </DrawerHeader>
      <Form
        validationBehavior="aria"
        onSubmit={(event) => {
          event.preventDefault();
          handleSave();
        }}
        className="contents"
      >
        <DrawerBody className="flex flex-col gap-4">
          <TextField value={name} onChange={setName} isRequired autoFocus>
            <Label>{t('devices.edit.name')}</Label>
            <Input placeholder={t('devices.edit.namePlaceholder')} />
          </TextField>
          <NumberField
            value={autoLogoffSeconds}
            onChange={setAutoLogoffSeconds}
            minValue={min}
            maxValue={max}
            // Say that a time is out of range instead of silently saving the nearest allowed one.
            commitBehavior="validate"
            isInvalid={!isTimeValid}
            formatOptions={{ maximumFractionDigits: 0, useGrouping: false }}
            isRequired
          >
            <Label>{t('devices.edit.autoLogoff')}</Label>
            <NumberFieldGroup>
              <NumberFieldInput />
            </NumberFieldGroup>
            <Description>{t('devices.edit.autoLogoffHint', { min, max })}</Description>
            <FieldError>{t('devices.edit.autoLogoffError', { min, max })}</FieldError>
          </NumberField>
        </DrawerBody>
        <DrawerFooter>
          <Button variant="ghost" onPress={onClose}>
            {t('devices.edit.cancel')}
          </Button>
          <Button variant="primary" isDisabled={!isValid} isPending={isPending} type="submit">
            {t('devices.edit.save')}
          </Button>
        </DrawerFooter>
      </Form>
    </StandardDrawer>
  );
}
