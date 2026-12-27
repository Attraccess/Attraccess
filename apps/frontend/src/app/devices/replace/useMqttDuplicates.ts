import { useDevicesGetMqttReplacements } from '@attraccess/react-query-client';
import { ZIGBEE_PROVIDER } from './replacePaths';

/** The MQTT devices that are probably Zigbee devices. Other providers have no page to replace one by their devices. */
export function useMqttDuplicates() {
  const { data, isLoading, refetch } = useDevicesGetMqttReplacements(undefined, undefined, { retry: false });
  const entries = data?.filter(({ target }) => target.provider === ZIGBEE_PROVIDER);
  return { entries, isLoading, refetch, undecided: entries?.filter(({ keptBoth }) => !keptBoth) };
}
