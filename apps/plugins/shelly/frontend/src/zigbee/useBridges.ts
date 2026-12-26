import { useQuery } from '@tanstack/react-query';
import { zigbeeApi, type Bridge } from './api';

/** How often it is asked again while no connection is online. */
const OFFLINE_POLL_MS = 5_000;

type Failure = Error & { status?: number };

export interface Bridges {
  list: Bridge[];
  /** Null without a failure, and when it is only the plugin that is missing. */
  error: Failure | null;
  /** Nobody answers at the routes of the Zigbee2MQTT plugin. */
  pluginMissing: boolean;
}

/**
 * The Zigbee2MQTT connections, asked again by itself until one is online. A failure is part of the answer, so that
 * asking again does not take away what the section shows.
 */
export function useBridges() {
  return useQuery({
    queryKey: ['shelly', 'zigbee-bridges'],
    queryFn: () =>
      zigbeeApi.bridges().then(
        (list): Bridges => ({ list, error: null, pluginMissing: false }),
        (error: Failure): Bridges => {
          const pluginMissing = error.status === 404;
          return { list: [], error: pluginMissing ? null : error, pluginMissing };
        },
      ),
    refetchInterval: ({ state: { data } }) =>
      !data || data.pluginMissing || data.list.some(({ status }) => status === 'online') ? false : OFFLINE_POLL_MS,
  });
}
