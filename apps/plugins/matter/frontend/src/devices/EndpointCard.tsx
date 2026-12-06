import { Chip } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import type { EndpointView } from './api';
import { BridgeInfo } from './BridgeInfo';
import type { EndpointCardOptions } from './EndpointTreeProps';
import { LabelForm } from './LabelForm';
import { StateEntries } from './StateEntries';
import { profileKey, showsProfileChip } from './endpointType';
import { useEndpointLabel } from './useEndpointLabel';

/**
 * One part (endpoint): its own name from the device, else its everyday type with its number ("Socket (part 1)"); a
 * named part shows that type too. A part the device lets be renamed gets the name editor (endpoint 0 is the device
 * itself and is renamed at the top of the page), others show their name read-only. A utility part (root, bridge, power
 * source, software updates) says what it is for. Raw device types and cluster IDs are in the Diagnostics section.
 */
export function EndpointCard({
  endpoint,
  nodeId,
  bridgeName,
  canEdit,
  canRead,
  testControls,
  onRenamed,
  onStateLoaded,
}: Readonly<{ endpoint: EndpointView } & EndpointCardOptions>) {
  const { t } = useMatterTranslations();
  const { numbered, explanation } = useEndpointLabel();
  const typed = numbered(endpoint);
  const name = endpoint.label;
  // The editor writes the part's NodeLabel (Bridged Device Basic Information). `label` falls back to a Fixed or User
  // Label, which is the part's name but not what the editor writes: it shows only as the placeholder.
  const nodeLabel = endpoint.bridged?.nodeLabel ?? null;
  const utility = explanation(endpoint);
  const editable = canEdit && endpoint.labelWritable && endpoint.endpointId !== 0;
  // The profile says what the part can do; shown only when it adds to the type label ("Socket" + "Switch").
  const showProfile = showsProfileChip(endpoint);
  return (
    // Not a Card: the name field would share the Card's fill and be invisible (ATT-294 / ATT-834).
    <section
      className="mt:flex mt:flex-col mt:gap-3 mt:rounded-xl mt:border mt:border-separator mt:p-4"
      data-cy="matter-endpoint"
      data-endpoint-id={endpoint.endpointId}
    >
      <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
        <h4 className="mt:min-w-0 mt:break-words mt:font-semibold" data-cy="matter-endpoint-name">
          {name || typed}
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
      {utility && !editable && (
        <p className="mt:text-sm mt:text-muted" data-cy="matter-endpoint-explanation">
          {utility}
        </p>
      )}
      <BridgeInfo endpoint={endpoint} bridgeName={bridgeName} />
      {editable && (
        <LabelForm
          nodeId={nodeId}
          endpointId={endpoint.endpointId}
          current={nodeLabel}
          placeholder={nodeLabel ? undefined : (name ?? undefined)}
          title={t('devices.label.part')}
          help={t('help.field.partName')}
          idPrefix={`matter-endpoint-${endpoint.endpointId}`}
          onSaved={onRenamed}
        />
      )}
      <StateEntries
        nodeId={nodeId}
        endpointId={endpoint.endpointId}
        enabled={canRead}
        testControls={testControls}
        onLoaded={onStateLoaded}
      />
    </section>
  );
}
