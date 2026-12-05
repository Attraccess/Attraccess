import { Chip } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import type { MatterEndpointDetail } from './api';
import { BridgeInfo } from './BridgeInfo';
import type { EndpointCardOptions } from './EndpointTreeProps';
import { FlowUsage } from './FlowUsage';
import { MetadataForm } from './MetadataForm';
import { StateEntries } from './StateEntries';
import { profileKey, showsProfileChip } from './endpointType';
import { useEndpointLabel } from './useEndpointLabel';

/**
 * One part (endpoint): its name, else its everyday type with its number ("Socket (part 1)"); a named part shows that
 * type label too. The profile chip only when it says something the type label does not. A utility part (root, bridge,
 * power source, software updates) says what it is for and is not renamed, unless it is the node's only part or already
 * has a name: then it gets the rename form in place of its "Nothing to name here" explanation. Raw device types and
 * cluster IDs are in the Diagnostics section, not here.
 */
export function EndpointCard({
  endpoint,
  bridgeName,
  canEdit,
  canRead,
  testControls,
  showFlowUsage,
  onRename,
  onStateLoaded,
  soleEndpoint = false,
}: Readonly<{ endpoint: MatterEndpointDetail } & EndpointCardOptions>) {
  const { t } = useMatterTranslations();
  const { label, explanation } = useEndpointLabel();
  const typed = label(endpoint);
  const name = endpoint.metadata.displayName;
  const utility = explanation(endpoint);
  // The node's only part, or a utility part that already has a name (so it can be changed or cleared), keeps the form.
  const renamable = !utility || soleEndpoint || name !== null;
  // Whoever sees no rename form (a read-only user included) gets the explanation.
  const showsForm = canEdit && renamable;
  // The profile says what the part can do; shown only when it adds to the type label ("Socket" + "Switch").
  const showProfile = showsProfileChip(endpoint);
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
            {t(profileKey(endpoint.profile))}
          </Chip>
        )}
      </div>
      {utility && !showsForm && (
        <p className="mt:text-sm mt:text-muted" data-cy="matter-endpoint-explanation">
          {utility}
        </p>
      )}
      <BridgeInfo endpoint={endpoint} bridgeName={bridgeName} />
      {showsForm && (
        <MetadataForm
          value={endpoint.metadata}
          fields={['displayName']}
          idPrefix={`matter-endpoint-${endpoint.endpointId}`}
          part
          onSave={(changes) => onRename(endpoint.id, changes)}
        />
      )}
      <StateEntries endpointRef={endpoint.id} enabled={canRead} testControls={testControls} onLoaded={onStateLoaded} />
      {showFlowUsage && <FlowUsage endpointRef={endpoint.id} />}
    </section>
  );
}
