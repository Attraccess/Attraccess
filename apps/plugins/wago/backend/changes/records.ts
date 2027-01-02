/** The stored changes of the controllers, one per kind, and their audit entries. */
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { openWagoStorage, type WagoControllerChangeRow } from '../storage';
import type { ChangeKind, ControllerChange, StoredChange } from './model';

const ACTIONS = { update: 'wago.runtime_update', connection: 'wago.network_change' } as const;

const stored = (row: WagoControllerChangeRow) =>
  ({
    controllerId: row.controllerId,
    kind: row.kind,
    state: row.state,
    value: JSON.parse(row.metadata),
    at: new Date(row.updatedAt).getTime(),
  }) as StoredChange;

export class WagoChangeRecords {
  constructor(private readonly context: PluginContext) {}

  private get table() {
    return openWagoStorage(this.context).controllerChanges;
  }

  async all(controllerId?: number): Promise<StoredChange[]> {
    return (await this.table.find(controllerId === undefined ? {} : { where: { controllerId } })).map(stored);
  }

  async read<K extends ChangeKind>(controllerId: number, kind: K): Promise<Extract<StoredChange, { kind: K }> | null> {
    const row = await this.table.findOne({ where: { controllerId, kind } });
    return row && (stored(row) as Extract<StoredChange, { kind: K }>);
  }

  async write(controllerId: number, { kind, value }: ControllerChange, state: StoredChange['state']): Promise<void> {
    await this.table.upsert(
      { controllerId, kind, state, metadata: JSON.stringify(value), updatedAt: new Date().toISOString() },
      { conflictOn: ['controllerId', 'kind'], update: ['state', 'metadata', 'updatedAt'] },
    );
  }

  async forget(controllerId: number, kind: ChangeKind): Promise<void> {
    await this.table.delete({ controllerId, kind });
  }

  /** False when there is no durable record of it. */
  async audit(
    controllerId: number,
    change: ControllerChange,
    outcome: 'attempted' | 'succeeded' | 'failed',
  ): Promise<boolean> {
    const { token, principal } = change.value;
    if (!principal) return false;
    const receipt = await this.context.audit.record({
      action: ACTIONS[change.kind],
      // One operation, whatever restarts happen while it runs.
      operationId: `${token.slice(0, 8)}-${token.slice(8, 12)}-4${token.slice(13, 16)}-8${token.slice(17, 20)}-${token.slice(20)}`,
      principal,
      outcome,
      subject: { type: 'wago.controller', id: controllerId },
      details: change.kind === 'update' ? updateDetails(change.value, outcome) : {},
    });
    return receipt.status === 'recorded';
  }
}

function updateDetails(
  { from, to, failure }: Extract<ControllerChange, { kind: 'update' }>['value'],
  outcome: string,
): Record<string, string> {
  return {
    runtimeVersion: to,
    ...(from ? { previousRuntimeVersion: from } : {}),
    ...(outcome === 'failed' && failure ? { failure: failure.reason } : {}),
  };
}
