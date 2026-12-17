import { useCallback } from 'react';
import type { CustomDeviceDefinition } from '@attraccess/application-models';
import { useMqttDevicesCreateOne, useMqttDevicesUpdateOne, type CustomDeviceDto } from '@attraccess/react-query-client';
import { useRefreshDevices } from '../../../../devices/shared/useRefreshDevices';
import { addTopic, EMPTY_DEFINITION, type TopicUse } from './topicDefinition';

/** Adds a topic to a MQTT device, or to a new one when only a name is given. */
export function useSaveTopicToDevice() {
  const { mutateAsync: create } = useMqttDevicesCreateOne<CustomDeviceDto>();
  const { mutateAsync: update } = useMqttDevicesUpdateOne<CustomDeviceDto>();
  const refresh = useRefreshDevices();

  return useCallback(
    async (device: Pick<CustomDeviceDto, 'id' | 'name' | 'definition'> | { name: string }, use: TopicUse) => {
      const current = 'id' in device ? (device.definition as CustomDeviceDefinition) : EMPTY_DEFINITION;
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
