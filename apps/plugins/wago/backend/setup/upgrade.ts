/** Setups an earlier Attraccess left unfinished cannot be continued: they become failed setups with "Try again". */
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import type { SetupFailure } from '../../shared/setup';
import type { WagoService } from '../controllers/service';
import type { WagoStorage } from '../storage';

const STATES = ['running', 'failed', 'stopped', 'completed'];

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
    const revoked = state === 'revoked';
    await storage.commissioningSessions.update(
      { id: row.id },
      {
        state: revoked ? 'stopped' : 'failed',
        failure: revoked ? null : JSON.stringify(failure),
        pairingCode: null,
        updatedAt: now,
      },
    );
  }
}
