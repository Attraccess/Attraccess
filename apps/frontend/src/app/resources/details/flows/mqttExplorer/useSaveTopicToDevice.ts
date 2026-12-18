import { useCallback } from 'react';
import type { MqttDeviceDefinition } from '@attraccess/application-models';
import { useMqttDevicesCreateOne, useMqttDevicesUpdateOne, type MqttDeviceDto } from '@attraccess/react-query-client';
import { useRefreshDevices } from '../../../../devices/shared/useRefreshDevices';
import { addTopic, emptyDefinition, type TopicUse } from './topicDefinition';

/** Adds a topic to a MQTT device, or to a new one when only a name is given. */
export function useSaveTopicToDevice() {
  const { mutateAsync: create } = useMqttDevicesCreateOne<MqttDeviceDto>();
  const { mutateAsync: update } = useMqttDevicesUpdateOne<MqttDeviceDto>();
  const refresh = useRefreshDevices();

  return useCallback(
    async (device: Pick<MqttDeviceDto, 'id' | 'name' | 'definition'> | { name: string }, use: TopicUse) => {
      const current = 'id' in device ? (device.definition as MqttDeviceDefinition) : emptyDefinition(use.serverId);
      const { definition, key } = addTopic(current, use);
      const body = { name: device.name, definition };
      if (!('id' in device)) {
        const { id } = await create({ body });
        await refresh();
        return { deviceId: id, key };
      }
      if (definition !== current) {
        // Secrets come as null, and null keeps the stored ones.
        await update({ path: { id: device.id }, body });
        await refresh();
      }
      return { deviceId: device.id, key };
    },
    [create, update, refresh],
  );
}
