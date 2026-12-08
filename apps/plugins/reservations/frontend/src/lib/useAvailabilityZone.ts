import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { ROOT_KEY } from './queries';
import { browserTimeZone } from './time';

const ZONE_KEY = [ROOT_KEY, 'availability-zone'];

/**
 * The plugin timezone as last reported by an availability answer (the browser's until then). It is
 * remembered in the query client, so the card and the section summary ask for the same ranges.
 */
export function useAvailabilityZone(): [string, (reported: string) => void] {
  const client = useQueryClient();
  const [zone, setZone] = useState(() => client.getQueryData<string>(ZONE_KEY) ?? browserTimeZone());
  const learn = useCallback(
    (reported: string) => {
      client.setQueryData(ZONE_KEY, reported);
      setZone(reported);
    },
    [client],
  );
  return [zone, learn];
}
