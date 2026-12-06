import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Chip, Spinner } from '@heroui/react';
import { useEffect } from 'react';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';
import type { CapabilityState, EndpointStateView, StateEntryView } from './api';
import { CapabilityItem } from './CapabilityItem';
import type { TestControlsAccess } from './EndpointTreeProps';
import { ReadNowButton } from './ReadNowButton';
import { isRawStateKey } from './stateFormat';
import { StateEntry } from './StateEntry';
import { useEndpointState } from './useEndpointState';

/** The clusters (state key prefixes) whose values a matched capability already shows. */
function coveredClusters(capabilities: readonly CapabilityState[]): Set<string> {
  return new Set(
    capabilities.flatMap((capability) =>
      capability.values.flatMap((value) => (value.raw ? [value.raw.stateKey.split('.')[0]] : [])),
    ),
  );
}

/** State entries no capability shows (a lock's state, say), without raw attribute IDs. */
function remainingStates(states: readonly StateEntryView[], capabilities: readonly CapabilityState[]) {
  const covered = coveredClusters(capabilities);
  return states.filter((entry) => !isRawStateKey(entry.stateKey) && !covered.has(entry.stateKey.split('.')[0]));
}

/**
 * The current state of one endpoint: its capabilities (standard profiles) with normalized values, units, support,
 * tested and freshness markers, then any other named state entries. Follows the `device-state` topic; while that
 * topic is unavailable a small "not live" chip says so (the page-level alert explains it). Every state it loads goes
 * to `onLoaded` (Diagnostics shows its provenance from it).
 */
export function StateEntries({
  nodeId,
  endpointId,
  enabled,
  testControls,
  onLoaded,
}: Readonly<{
  nodeId: string;
  endpointId: number;
  enabled: boolean;
  testControls: TestControlsAccess | null;
  onLoaded: (endpointId: number, state: EndpointStateView) => void;
}>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const state = useEndpointState(nodeId, endpointId, enabled);
  useEffect(() => {
    if (state.data) onLoaded(endpointId, state.data);
  }, [endpointId, state.data, onLoaded]);
  if (state.loading) return <Spinner size="sm" />;
  if (state.error) {
    return (
      <StatusAlert status="danger" title={t('devices.state.loadError')} data-cy="matter-state-error">
        {errorText(state.failure, (code) => `devices.liveError.${code}`)}
      </StatusAlert>
    );
  }
  const capabilities = state.data?.capabilities ?? [];
  const states = remainingStates(state.data?.states ?? [], capabilities);
  return (
    <div className="mt:flex mt:flex-col mt:gap-2" data-cy="matter-state-entries">
      {state.stale && (
        <div>
          <Chip size="sm" variant="soft" color="warning" data-cy="matter-state-live-stale">
            {t('devices.state.notLive')}
          </Chip>
        </div>
      )}
      {capabilities.length > 0 && (
        <ul className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-capabilities">
          {capabilities.map((capability) => (
            <CapabilityItem
              key={capability.key}
              capability={capability}
              nodeId={nodeId}
              endpointId={endpointId}
              testControls={testControls}
              stateVersion={state.data}
            />
          ))}
        </ul>
      )}
      {states.length > 0 && (
        <ul className="mt:flex mt:flex-col mt:gap-1">
          {states.map((entry) => (
            <StateEntry key={entry.stateKey} entry={entry} />
          ))}
        </ul>
      )}
      {capabilities.some((capability) => capability.values.some((value) => value.raw !== null)) && (
        <ReadNowButton nodeId={nodeId} endpointId={endpointId} onRead={state.refetch} />
      )}
      {capabilities.length === 0 && states.length === 0 && (
        <p className="mt:text-sm mt:text-muted" data-cy="matter-state-none">
          {t('devices.state.none')}
        </p>
      )}
    </div>
  );
}
