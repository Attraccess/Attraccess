import { Chip } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import type { MatterEndpointDetail } from './api';
import { BridgeInfo } from './BridgeInfo';
import type { EndpointCardOptions } from './EndpointTreeProps';
import { FlowUsage } from './FlowUsage';
import { MetadataForm } from './MetadataForm';
import { StateEntries } from './StateEntries';
import { useEndpointLabel } from './useEndpointLabel';

/**
 * One part (endpoint): its name, else its everyday type with its number ("Socket (part 1)"); a named part shows that
 * type label too. The profile chip only when it says something the type label does not. A utility part (root, bridge,
 * power source, software updates) says what it is for and is not renamed, unless it is the node's only part. Raw
 * device types and cluster IDs are in the Diagnostics section, not here.
 */
export function EndpointCard({
  endpoint,
  bridgeName,
  canEdit,
  canRead,
  showFlowUsage,
  onRename,
  onStateLoaded,
  soleEndpoint = false,
}: Readonly<{ endpoint: MatterEndpointDetail } & EndpointCardOptions>) {
  const { t } = useMatterTranslations();
  const { label, typeLabel, explanation } = useEndpointLabel();
  const typed = label(endpoint);
  const name = endpoint.metadata.displayName;
  const utility = explanation(endpoint);
  const profile = t(`profile.${endpoint.profile}`);
  // The profile says what the part can do; shown only when it adds to the type label ("Socket" + "Switch").
  const showProfile = endpoint.profile !== 'generic' && profile !== typeLabel(endpoint);
  return (
    // Not a Card: the rename field would share the Card's fill and be invisible (ATT-294 / ATT-834).
    <section
      className="mt:flex mt:flex-col mt:gap-3 mt:rounded-xl mt:border mt:border-separator mt:p-4"
      data-cy="matter-endpoint"
      data-endpoint-id={endpoint.endpointId}
    >
      <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
        <h4 className="mt:min-w-0 mt:break-words mt:font-semibold" data-cy="matter-endpoint-name">
          {name ?? typed}
        </h4>
        {name && (
          <span className="mt:text-sm mt:text-muted" data-cy="matter-endpoint-type">
            {typed}
          </span>
        )}
        {showProfile && (
          <Chip size="sm" variant="soft" data-cy="matter-endpoint-profile">
            {profile}
          </Chip>
        )}
      </div>
      {utility && (
        <p className="mt:text-sm mt:text-muted" data-cy="matter-endpoint-explanation">
          {utility}
        </p>
      )}
      <BridgeInfo endpoint={endpoint} bridgeName={bridgeName} />
      {canEdit && (!utility || soleEndpoint) && (
        <MetadataForm
          value={endpoint.metadata}
          fields={['displayName']}
          idPrefix={`matter-endpoint-${endpoint.endpointId}`}
          part
          onSave={(changes) => onRename(endpoint.id, changes)}
        />
      )}
      <StateEntries endpointRef={endpoint.id} enabled={canRead} onLoaded={onStateLoaded} />
      {showFlowUsage && <FlowUsage endpointRef={endpoint.id} />}
    </section>
  );
}
