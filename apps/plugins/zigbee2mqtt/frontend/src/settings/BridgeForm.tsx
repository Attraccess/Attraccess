// The manual way to a connection: MQTT server and base topic.
import { Button, ErrorAlert, SelectableCardList, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { createBridge, updateBridge, type Bridge, type MqttServer } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { AffectedFlows } from './AffectedFlows';

interface Props {
  servers: MqttServer[];
  /** The connection being edited; a new one without it. */
  bridge?: Bridge;
  onSaved(): void;
  onCancel(): void;
}

export function BridgeForm({ servers, bridge, onSaved, onCancel }: Props) {
  const { t } = useZigbeeTranslations();
  const [serverId, setServerId] = useState(bridge?.mqttServerId ?? (servers.length === 1 ? servers[0].id : null));
  const [baseTopic, setBaseTopic] = useState(bridge?.baseTopic ?? 'zigbee2mqtt');
  const [name, setName] = useState(bridge?.name ?? '');
  const [asking, setAsking] = useState(false);
  const serverLabel = useId();
  const save = useMutation({
    mutationFn: () => {
      const input = { mqttServerId: serverId as number, baseTopic, name };
      return bridge ? updateBridge(bridge.id, input) : createBridge(input);
    },
    onSuccess: onSaved,
    // Why it failed is shown in the form.
    onError: () => setAsking(false),
  });
  /** Another place has other devices: the ones known now go. */
  const moves = bridge !== undefined && (serverId !== bridge.mqttServerId || baseTopic.trim() !== bridge.baseTopic);

  return (
    <form
      className="zz:flex zz:flex-col zz:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (moves) setAsking(true);
        else save.mutate();
      }}
    >
      <div className="zz:flex zz:flex-col zz:gap-1">
        <Label id={serverLabel}>{t('connections.server')}</Label>
        <SelectableCardList
          aria-labelledby={serverLabel}
          items={servers}
          getItemId={(server) => String(server.id)}
          renderItem={(server) => <span>{server.name}</span>}
          getItemTextValue={(server) => server.name}
          selectionMode="single"
          selectedId={serverId === null ? null : String(serverId)}
          onSelectionChange={(id) => setServerId(id === null ? null : Number(id))}
        />
      </div>
      <TextField value={baseTopic} onChange={setBaseTopic} isRequired>
        <Label>{t('connections.topic')}</Label>
        <Input autoComplete="off" data-cy="zigbee-base-topic" />
        <Description>{t('connect.topicHint')}</Description>
        <FieldError />
      </TextField>
      <TextField value={name} onChange={setName}>
        <Label>{t('connections.name')}</Label>
        <Input autoComplete="off" />
        <Description>{t('connect.nameHint')}</Description>
      </TextField>
      <ErrorAlert error={save.error} />
      <div className="zz:flex zz:justify-end zz:gap-2">
        <Button variant="secondary" onPress={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button
          type="submit"
          isDisabled={serverId === null || !baseTopic.trim()}
          isPending={save.isPending}
          data-cy="zigbee-save-connection"
        >
          {bridge ? t('common.save') : t('connect.connect')}
        </Button>
      </div>
      {moves && (
        <StatusDialog
          isOpen={asking}
          onClose={() => setAsking(false)}
          status="warning"
          title={t('connections.moveTitle')}
          action={{
            label: t('common.save'),
            onPress: () => save.mutate(),
            isPending: save.isPending,
            'data-cy': 'zigbee-move-confirm',
          }}
          data-cy="zigbee-move"
        >
          <div className="zz:flex zz:flex-col zz:gap-2">
            <p>{t('connections.moveText')}</p>
            <AffectedFlows deviceIds={bridge.deviceIds} />
          </div>
        </StatusDialog>
      )}
    </form>
  );
}
