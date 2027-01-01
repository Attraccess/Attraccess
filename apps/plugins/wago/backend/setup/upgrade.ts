/** Setups an earlier Attraccess left unfinished cannot be continued: they become failed setups with "Try again". */
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import type { SetupFailure } from '../../shared/setup';
import type { WagoService } from '../controllers/service';
import type { WagoStorage } from '../storage';

const STATES = ['running', 'failed', 'stopped', 'completed'];
/** Old states that were only reached once software was on the controller. */
const INSTALLED = [
  'awaiting_discovery',
  'awaiting_claim',
  'awaiting_verification',
  'claim_interrupted',
  'recovery_revocation_pending',
];

export async function closeUnfinishedSetups(
  context: PluginContext,
  storage: WagoStorage,
  wago: WagoService,
): Promise<void> {
  for (const row of await storage.commissioningSessions.find({})) {
    const state: string = row.state;
    if (STATES.includes(state)) continue;
    const now = new Date().toISOString();
    if (row.enrollmentId)
      await wago.revokeEnrollmentById(row.enrollmentId).catch(() => {
        context.logger.warn(`WAGO setup ${row.id}: the unused enrollment could not be revoked.`);
      });
    const failure: SetupFailure = { code: 'interrupted-by-update', step: 'check', exitCode: null, at: now };
    // Another setup finished this controller: what this one still had open is no longer needed.
    const over =
      state === 'revoked' ||
      !!(await storage.commissioningSessions.count({ hardwareId: row.hardwareId, state: 'completed' }));
    // The old setup held a token for as long as its preparation or installation was on the controller.
    const changed = INSTALLED.includes(state) || !!row.deliveryToken || !!row.dockerProvisionToken;
    await storage.commissioningSessions.update(
      // Another instance may have closed it, and somebody started it again since.
      { id: row.id, state: row.state },
      {
        state: over ? 'stopped' : 'failed',
        failure: over ? null : JSON.stringify(failure),
        pairingCode: null,
        erasedAt: row.erasedAt ?? (changed ? now : null),
        updatedAt: now,
      },
    );
  }
}
