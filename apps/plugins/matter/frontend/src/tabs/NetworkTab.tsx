import { FabricSection } from '../fabric/FabricSection';
import { useFabricSetup } from '../fabric-setup/FabricSetupContext';
import { useMatterPermissions } from '../permissions';

/**
 * Network: the controller fabric, the network of trust the devices join (status, storage, setup). Visible with
 * `matter.devices.read`; creating the fabric needs `matter.devices.manage`.
 */
export function NetworkTab() {
  const { canRead } = useMatterPermissions();
  const { adopt } = useFabricSetup();
  return (
    <div className="mt:flex mt:flex-col mt:gap-6" data-cy="matter-network-tab">
      {canRead && <FabricSection onFabricChanged={adopt} />}
    </div>
  );
}
