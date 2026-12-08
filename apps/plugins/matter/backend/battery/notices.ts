// The stored battery notices of a node (`batteryNotices`, keyed `<fabricId>:<nodeId>:<endpointId>`).
import type { MatterTables } from '../plugin-storage/access';
import { nodeKey } from '../devices/subject';

/** The node left the fabric: its batteries' notices go with it. */
export async function forgetBatteryNotices(tables: MatterTables, fabricId: string, nodeId: string): Promise<void> {
  await tables.batteryNotices.delete({ endpoint: { startsWith: `${nodeKey(fabricId, nodeId)}:` } });
}
