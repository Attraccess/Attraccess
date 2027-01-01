import { Button, StandardModal, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  Input,
  Label,
  ListBox,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  Select,
  TextField,
} from '@heroui/react';
import { type FormEvent, useState } from 'react';
import type { ControllerManagement } from '../../../shared/management';
import { useChangeConnectionMutation, useMqttServersQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';

interface ChangeConnectionDialogProps {
  controllerId: number;
  management: ControllerManagement;
  onClose: () => void;
}

/** IP address and MQTT server of a controller, saved together. Mounted while open, so it starts from the current values. */
export function ChangeConnectionDialog({ controllerId, management, onClose }: ChangeConnectionDialogProps) {
  const { t, tBackendMessage } = useWagoTranslations();
  const servers = useMqttServersQuery().data ?? [];
  const change = useChangeConnectionMutation(controllerId);
  const [address, setAddress] = useState(management.address ?? '');
  const [serverId, setServerId] = useState(management.mqttServerId);
  // Only a new address with the same server leaves the controller software running.
  const restarts = !(address.trim() !== (management.address ?? '') && serverId === management.mqttServerId);

  function save(event: FormEvent) {
    event.preventDefault();
    if (serverId === null || !address.trim()) return;
    change.mutate({ address: address.trim(), mqttServerId: serverId }, { onSuccess: onClose });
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
          <Select
            variant="secondary"
            value={serverId === null ? null : String(serverId)}
            onChange={(value) => setServerId(value === null ? null : Number(value))}
          >
            <Label>{t('management.connection.server')}</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {servers.map((server) => (
                  <ListBox.Item key={server.id} id={String(server.id)} textValue={server.name}>
                    {server.name}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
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
          <Button type="submit" isPending={change.isPending} isDisabled={serverId === null || !address.trim()}>
            {t('management.connection.save')}
          </Button>
        </ModalFooter>
      </form>
    </StandardModal>
  );
}
