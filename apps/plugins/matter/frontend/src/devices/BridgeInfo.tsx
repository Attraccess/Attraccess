import { useMatterTranslations } from '../i18n';
import type { EndpointView } from './api';
import { ReachabilityChip } from './ReachabilityChip';

/**
 * The bridge relation of an endpoint, from the data the sidecar reports: a bridged device says which bridge it sits
 * behind, what it reports itself as, and whether the bridge reaches it. The aggregator (the bridge itself) needs nothing
 * here: its card title and explanation already say it is the bridge. Full compound semantics come with ATT-1007.
 */
export function BridgeInfo({ endpoint, bridgeName }: Readonly<{ endpoint: EndpointView; bridgeName: string }>) {
  const { t } = useMatterTranslations();
  if (!endpoint.bridged) return null;
  const { nodeLabel, productName, vendorName } = endpoint.bridged;
  // The part's own name is its title; this says what the bridged device is where the title does not.
  const product = [vendorName, productName].filter(Boolean).join(' ');
  const reportedAs = (nodeLabel === endpoint.label ? '' : nodeLabel) || product || null;
  return (
    <span className="mt:flex mt:flex-wrap mt:items-center mt:gap-2 mt:text-sm" data-cy="matter-bridge-behind">
      <span>{t('devices.bridge.behind', { bridge: bridgeName })}</span>
      {reportedAs && (
        <span className="mt:text-muted" data-cy="matter-bridged-as">
          {t('devices.bridge.reportedAs', { name: reportedAs })}
        </span>
      )}
      <ReachabilityChip reachable={endpoint.bridged.reachable} />
    </span>
  );
}
