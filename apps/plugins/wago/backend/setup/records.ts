/** The stored setups: what of a row the API shows, and the lookups several parts of the setup need. */
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { SETUP_STEPS, type SetupFailure, type SetupStep, type SetupView } from '../../shared/setup';
import type { WagoManagedRuntimeService } from '../runtime/managed/service';
import type { Credentials } from '../runtime/managed/contracts';
import type { WagoCommissioningSessionRow, WagoManagedAccessRow, WagoStorage } from '../storage';
import { isPlaceholderHostKey } from '../ssh/host-identity';
import type { LoginCandidates } from './login';

export const VERIFIER_PREFIX = 'encrypted:v1:';

export const setupStep = (value: string | null | undefined): SetupStep =>
  SETUP_STEPS.find((step) => step === value) ?? 'check';

export function setupView(row: WagoCommissioningSessionRow): SetupView {
  return {
    id: row.id,
    name: row.controllerName ?? row.targetHost,
    address: row.targetHost,
    state: row.state === 'completed' ? 'done' : row.state,
    step: setupStep(row.progressStep),
    stepStartedAt: row.stepStartedAt ?? row.createdAt,
    createdAt: row.createdAt,
    controllerId: row.managementControllerId ?? null,
    model: row.controllerModel ?? null,
    firmware: row.firmwareBaseline || null,
    erased: !!row.erasedAt,
    stopping: !!row.stopRequestedAt && row.state === 'running',
    leftovers: row.state === 'stopped' && !!row.erasedAt && !!row.failure,
    failure: row.failure ? (JSON.parse(row.failure) as SetupFailure) : null,
  };
}

export async function updateSetup(
  storage: WagoStorage,
  id: number,
  patch: Partial<Omit<WagoCommissioningSessionRow, 'id'>>,
): Promise<WagoCommissioningSessionRow> {
  await storage.commissioningSessions.update({ id }, { ...patch, updatedAt: new Date().toISOString() });
  const row = await storage.commissioningSessions.get(id);
  if (!row) throw new Error('The setup record is gone');
  return row;
}

/** The controller a lookup is about: where it answers, the host key it shows there, and its setup if it has one. */
export interface ControllerIdentity {
  host: string;
  fingerprint: string;
  setupId?: number;
}

/**
 * The access Attraccess kept for this controller, newest first. Its host key tells the controller, not its address:
 * another controller may have had that address before. Only WAGO's public placeholder key identifies nothing by itself.
 */
export async function retainedAccess(
  storage: WagoStorage,
  { host, fingerprint, setupId }: ControllerIdentity,
): Promise<WagoManagedAccessRow[]> {
  const rows = await storage.managedAccess.find({
    where: { fingerprint },
    orderBy: [{ field: 'sessionId', direction: 'desc' }],
  });
  return rows.filter((row) => row.host === host || row.sessionId === setupId || !isPlaceholderHostKey(fingerprint));
}

/** The temporary key of a setup, unless it has none or the server can no longer read it. */
export function setupKeyOf(context: PluginContext, row: WagoCommissioningSessionRow | null): string | null {
  try {
    return row?.setupKey ? context.secrets.decrypt(row.setupKey) : null;
  } catch {
    return null;
  }
}

export function retainedCredentials(context: PluginContext, row: WagoManagedAccessRow): Credentials | null {
  try {
    return JSON.parse(context.secrets.decrypt(row.encryptedCredentials)) as Credentials;
  } catch {
    return null;
  }
}

/** The login candidates Attraccess has of its own for a controller with this host key. */
export async function ownLogins(
  context: PluginContext,
  storage: WagoStorage,
  identity: ControllerIdentity,
): Promise<Pick<LoginCandidates, 'retained'> & { hardwareId: string | null }> {
  for (const row of await retainedAccess(storage, identity)) {
    const credentials = retainedCredentials(context, row);
    if (credentials)
      return {
        retained: { row, recoveryPassword: credentials.recoveryPassword },
        hardwareId: credentials.hardwareId,
      };
  }
  return { retained: null, hardwareId: null };
}

export type SetupServices = {
  context: PluginContext;
  storage: WagoStorage;
  managed: WagoManagedRuntimeService;
};
