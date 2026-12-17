import { StandardModal } from '@attraccess/plugins-frontend-ui';
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  TextField,
} from '@heroui/react';
import { useState } from 'react';
import { useStartTranslations } from './useStartTranslations';

interface AddFoundDeviceDialogProps {
  /** What the device calls itself; the name starts as this. */
  deviceName: string;
  isPending: boolean;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

/** Asks what the device found on an MQTT server is called in Attraccess. */
export function AddFoundDeviceDialog({
  deviceName,
  isPending,
  onSubmit,
  onClose,
}: Readonly<AddFoundDeviceDialogProps>) {
  const { t } = useStartTranslations();
  const [name, setName] = useState(deviceName);
  const isMissing = name.trim() === '';
  const submit = () => !isMissing && onSubmit(name.trim());

  return (
    <StandardModal
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      size="sm"
    >
      <ModalHeader>
        <ModalHeading>{t('find.nameTitle')}</ModalHeading>
      </ModalHeader>
      <ModalBody>
        <TextField
          autoFocus
          value={name}
          onChange={setName}
          isRequired
          isInvalid={isMissing}
          validationBehavior="aria"
          onKeyDown={(event) => event.key === 'Enter' && submit()}
        >
          <Label>{t('find.nameLabel')}</Label>
          <Input autoComplete="off" data-cy="device-found-name" />
          <Description>{t('find.nameHint')}</Description>
          {isMissing && <FieldError>{t('find.nameMissing')}</FieldError>}
        </TextField>
      </ModalBody>
      <ModalFooter>
        <Button variant="ghost" onPress={onClose}>
          {t('find.cancel')}
        </Button>
        <Button
          variant="primary"
          isPending={isPending}
          isDisabled={isMissing}
          onPress={submit}
          data-cy="device-found-confirm"
        >
          {t('find.confirm')}
        </Button>
      </ModalFooter>
    </StandardModal>
  );
}
