import { Button, StandardModal, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Input, Label, ModalBody, ModalFooter, ModalHeader, ModalHeading, TextField } from '@heroui/react';
import { type FormEvent, useRef, useState } from 'react';
import type { ControllerManagement } from '../../../shared/management';
import { useChangeConnectionMutation, useMqttServersQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { MqttServerField } from './MqttServerField';

interface ChangeConnectionDialogProps {
  controllerId: number;
  management: ControllerManagement;
  onClose: () => void;
}

/** IP address and MQTT server of a controller, saved together. Mounted while open, so it starts from the current values. */
export function ChangeConnectionDialog({ controllerId, management, onClose }: ChangeConnectionDialogProps) {
  const { t, tBackendMessage } = useWagoTranslations();
  const servers = useMqttServersQuery().data;
  const change = useChangeConnectionMutation(controllerId);
  const [address, setAddress] = useState(management.address ?? '');
  const [serverId, setServerId] = useState(management.mqttServerId);
  // Enter still submits the form while the request runs, also before the button shows it.
  const sent = useRef(false);
  const server = servers?.find((candidate) => candidate.id === serverId);
  const complete = !!server && !!address.trim();
  // Only a new address with the same server leaves the controller software running.
  const restarts = !(address.trim() !== (management.address ?? '') && serverId === management.mqttServerId);

  function save(event: FormEvent) {
    event.preventDefault();
    if (sent.current || !server || !complete) return;
    sent.current = true;
    change.mutate(
      { address: address.trim(), mqttServerId: server.id },
      {
        onSuccess: onClose,
        onError: () => {
          sent.current = false;
        },
      },
    );
  }

  return (
    <StandardModal
      isOpen
      onOpenChange={(open) => !open && !change.isPending && onClose()}
      backdropProps={{ isDismissable: false }}
    >
      <form onSubmit={save}>
        <ModalHeader>
          <ModalHeading>{t('management.connection.change')}</ModalHeading>
        </ModalHeader>
        <ModalBody className="wg:flex wg:flex-col wg:gap-4">
          <TextField value={address} onChange={setAddress} isRequired variant="secondary">
            <Label>{t('management.connection.address')}</Label>
            <Input />
          </TextField>
          <MqttServerField serverId={serverId} onChange={setServerId} />
          {restarts && <p className="wg:text-sm wg:text-muted">{t('management.connection.restartNote')}</p>}
          {change.error && (
            <StatusAlert status="danger" role="alert">
              {tBackendMessage(change.error.message)}
            </StatusAlert>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="tertiary" onPress={onClose} isDisabled={change.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" isPending={change.isPending} isDisabled={!complete}>
            {t('management.connection.save')}
          </Button>
        </ModalFooter>
      </form>
    </StandardModal>
  );
}
