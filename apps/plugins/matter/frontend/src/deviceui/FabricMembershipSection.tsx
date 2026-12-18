import { RemoveFromFabric } from '../devices/RemoveFromFabric';
import { ShareSection } from '../devices/ShareSection';
import { useMatterPermissions } from '../permissions';

/**
 * Taking the device out of the fabric (with the forced removal for a device that cannot be reached) and sharing it with
 * another ecosystem. Needs `matter.devices.commission`. The host's Delete removes the device the same way, without the
 * forced variant.
 */
export function FabricMembershipSection({
  nodeId,
  name,
  onChanged,
}: Readonly<{ nodeId: string; name: string; onChanged: () => void }>) {
  const { canCommission } = useMatterPermissions();
  if (!canCommission) return null;
  return (
    <div className="mt:flex mt:flex-col mt:gap-4">
      <RemoveFromFabric nodeId={nodeId} name={name} onChanged={onChanged} />
      <ShareSection nodeId={nodeId} name={name} />
    </div>
  );
}
