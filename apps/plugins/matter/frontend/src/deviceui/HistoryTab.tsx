import { HistorySection } from '../devices/HistorySection';
import { useNodeDetail } from '../devices/useNodeDetail';
import { useMatterPermissions } from '../permissions';

/**
 * The device's actuation history from the audit log. It is readable also while the device is not in the fabric (any
 * more); the entries then name the device, which the page cannot show itself.
 */
export function HistoryTab({ nodeId }: Readonly<{ nodeId: string }>) {
  const { canRead } = useMatterPermissions();
  const detail = useNodeDetail(nodeId, canRead);
  return <HistorySection nodeId={nodeId} enabled={canRead} showSubject={!detail.data && !detail.loading} />;
}
