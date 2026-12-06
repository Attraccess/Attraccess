import type { FeatureHandlers } from '../request-pipeline';
import type { inventoryHandlers as InventoryHandlers } from '../inventory/handlers';
import type { nodeHandlers as NodeHandlers } from '../nodes/handlers';
import type { SubscriptionMonitor } from '../subscriptions/monitor';
import type { FabricManager } from './manager';

/** The `fabric`, `inventory` and node operations, served from the running controller. */
export function fabricHandlers(manager: FabricManager, monitor?: SubscriptionMonitor): FeatureHandlers {
  // These modules load matter.js; they are required here, after the platform is loaded, so that importing the
  // sidecar alone (the unit tests) opens no matter.js.
  const { inventoryHandlers } = require('../inventory/handlers') as { inventoryHandlers: typeof InventoryHandlers };
  const { nodeHandlers } = require('../nodes/handlers') as { nodeHandlers: typeof NodeHandlers };
  return {
    ...inventoryHandlers(manager, monitor),
    ...nodeHandlers(manager),
    'fabric.get': () => manager.status(),
    'fabric.create': ({ body }) => manager.create((body as { label: string }).label),
  };
}
