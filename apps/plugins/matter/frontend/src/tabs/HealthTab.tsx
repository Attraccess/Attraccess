import { useNodes } from '../devices/useNodes';
import { useFabricStatus } from '../fabric/useFabricStatus';
import { CapabilitiesHealthCard } from '../health/CapabilitiesHealthCard';
import { CompatibilityHealthCard } from '../health/CompatibilityHealthCard';
import { ConnectionHealthCard } from '../health/ConnectionHealthCard';
import { DeviceHealthCard } from '../health/DeviceHealthCard';
import { FabricHealthCard } from '../health/FabricHealthCard';
import { StorageHealthCard } from '../health/StorageHealthCard';
import { ThreadHealthCard } from '../health/ThreadHealthCard';
import { useMatterPermissions } from '../permissions';
import { useMatterErrorText } from '../useMatterErrorText';

/**
 * Health: connection, compatibility, storage, fabric, device health and capabilities on one page, each linking to the
 * tab where it can be fixed. Visible with `matter.devices.read` or `thread.network.read`; the Matter cards need the
 * first (a request the user would get a 403 for is not sent), the Thread card the second. The connection cards follow
 * the page's status poll; the fabric status is read again while the browser tab is visible.
 */
export function HealthTab() {
  const { canRead, canReadThread } = useMatterPermissions();
  const fabric = useFabricStatus(canRead);
  const errorText = useMatterErrorText();
  const fabricError = fabric.error === null ? null : errorText(fabric.failure);
  // Follows the `devices` live topic, which also signals health changes.
  const nodes = useNodes(canRead);
  return (
    <div className="mt:grid mt:grid-cols-1 mt:gap-4 mt:md:grid-cols-2" data-cy="matter-health-tab">
      {canRead && (
        <>
          <ConnectionHealthCard />
          <StorageHealthCard status={fabric.data} error={fabricError} loading={fabric.loading} />
          <FabricHealthCard status={fabric.data} error={fabricError} loading={fabric.loading} />
          <DeviceHealthCard
            nodes={nodes.data?.nodes ?? null}
            error={nodes.error === null ? null : errorText(nodes.failure, (code) => `devices.liveError.${code}`)}
            loading={nodes.loading}
          />
          <CompatibilityHealthCard />
          <CapabilitiesHealthCard />
        </>
      )}
      {canReadThread && <ThreadHealthCard />}
    </div>
  );
}
