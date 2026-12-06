import type { CommandOutcomePayload } from '@attraccess/matter-contract';
import type { FabricManager } from '../fabric/manager';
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
    fabricId: () => manager.status().fabricId,
    publish,
    logger,
  });
  return {
    'commands.invoke': ({ params, body, correlationId, signal }) =>
      invoker.invoke((params as { nodeId: string }).nodeId, body as CommandInput, correlationId, signal),
  };
}
