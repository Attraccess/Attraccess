import type { RuntimeUpdatePhase, RuntimeUpdateRecord } from './contracts';

/** The new runtime is replacing the old one: commands wait until the update is verified and accepted. */
const SWITCHING: readonly RuntimeUpdatePhase[] = ['activating', 'verifying', 'accepting'];

export function isSwitchingOver(record: Pick<RuntimeUpdateRecord, 'phase'> | null): boolean {
  return !!record && SWITCHING.includes(record.phase);
}

/**
 * The image the controller's runtime has to run right now, or undefined when whatever it runs keeps working. A
 * pending, blocked or failed update never stops the installed runtime: only the switch-over asks for the new image,
 * and a rollback for the previous one.
 */
export function requiredRuntimeImage(record: RuntimeUpdateRecord | null): string | undefined {
  if (isSwitchingOver(record)) return record?.desiredImageId;
  if (record?.phase === 'recovering' || record?.phase === 'recovery_required')
    return record.previousImageId ?? undefined;
  return undefined;
}
