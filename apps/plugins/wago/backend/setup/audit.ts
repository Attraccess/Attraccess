/** Who set a controller up or stopped it, in the audit log. */
import { randomUUID } from 'node:crypto';
import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';

export async function auditSetup(
  context: PluginContext,
  principal: PluginAuditPrincipal | null,
  id: number,
  action: 'setup' | 'setup_stop',
  outcome: 'attempted' | 'succeeded' | 'failed',
  operationId: string = randomUUID(),
): Promise<void> {
  // Never invent an actor for a record that has none.
  if (!principal) return;
  try {
    const receipt = await context.audit?.record({
      action: `wago.commissioning.${action}`,
      operationId,
      principal,
      outcome,
      subject: { type: 'wago.commissioning', id },
      details: {},
    });
    if (receipt?.status !== 'recorded') context.logger.warn('WAGO audit storage unavailable');
  } catch {
    context.logger.warn('WAGO audit storage unavailable');
  }
}

export function storedPrincipal(value: string | null | undefined): PluginAuditPrincipal | null {
  try {
    const principal = JSON.parse(value ?? 'null') as PluginAuditPrincipal | null;
    return principal && Number.isSafeInteger(principal.userId) ? principal : null;
  } catch {
    return null;
  }
}
