import { useResourceUsageStartReadiness } from '@attraccess/react-query-client';

export interface StartReadinessReason {
  code: string;
  meterId?: number;
  meterName?: string;
  problems?: string[];
}

export interface StartReadiness {
  ready: boolean;
  /** Only filled for viewers with `resources.update`. */
  reasons: StartReadinessReason[];
}

/** Whether a session start would be refused because of the resource's setup. */
export function useStartReadiness(resourceId: number): StartReadiness | undefined {
  const { data } = useResourceUsageStartReadiness({ path: { resourceId } }, undefined, {
    // Meter and flow changes raise no event for every cause, so the answer is asked again now and then.
    refetchInterval: 15_000,
  });
  return data;
}
