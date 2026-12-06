import type { CommandOutcomePayload } from '@attraccess/matter-contract';
import type { FabricManager } from '../fabric/manager';
import { deviceFactsOf } from '../inventory/facts';
import type { Logger } from '../logger';
import { findPeer, requireController } from '../nodes/peers';
import type { FeatureHandlers } from '../request-pipeline';
import { prepareInvoke } from './device-invoke';
import { CommandInvoker, type CommandInput } from './invoker';

/**
 * `commands.invoke`. It does not take the fabric gate: a command changes no fabric state, and one waiting behind a
 * commissioning would be sent long after its caller gave up.
 */
export function commandHandlers(
  manager: FabricManager,
  publish: (payload: CommandOutcomePayload, correlationId: string) => void,
  logger: Logger,
): FeatureHandlers {
  const invoker = new CommandInvoker({
    prepare: (nodeId, input) => prepareInvoke(findPeer(requireController(manager), nodeId), input),
    fabricId: () => manager.fabricId,
    publish: (payload, correlationId) => {
      let device;
      try {
        device = deviceFactsOf(findPeer(requireController(manager), payload.nodeId), payload.endpointId);
      } catch {
        // The node left, or Matter was paused meanwhile: the outcome is published without its facts.
      }
      publish({ ...payload, ...(device ? { device } : {}) }, correlationId);
    },
    logger,
  });
  return {
    'commands.invoke': ({ params, body, correlationId, signal }) =>
      invoker.invoke((params as { nodeId: string }).nodeId, body as CommandInput, correlationId, signal),
  };
}
