import type { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { forkUsageInstance, usageInternals } from '../sessions/fixtures/compose.test-fixture';
import { someoneWaitsForALock } from '../sessions/fixtures/switch-signals.test-fixture';

type LifecycleScope = ReturnType<typeof createUsageLifecyclePersistenceAroundExternalFlowsFixture>;

/** A gate a change passes (`pass`) and waits at until `release`; `entered` resolves once it waits there. */
export function gate() {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let enter!: () => void;
  const entered = new Promise<void>((resolve) => (enter = resolve));
  const pass = () => {
    enter();
    return released;
  };
  return { entered, release, pass };
}

/** Parks the next flow run inside the flow; `entered` resolves once the change is waiting there. */
export function parkNextFlow(scope: LifecycleScope) {
  const parked = gate();
  scope.flow.runFlow.mockImplementationOnce(parked.pass);
  return parked;
}

/**
 * Holds the transaction that records `action` open, with every row it locked or changed until then. Both ways of
 * changing the project record through the same audit mock.
 */
export function parkTransactionAt(scope: LifecycleScope, action: string) {
  const parked = gate();
  const { audit } = usageInternals(scope.usage).projectSwitch as unknown as { audit: { record: jest.Mock } };
  audit.record.mockImplementation(async (event: { action: string }) => {
    if (event.action === action) await parked.pass();
  });
  return parked;
}

/** Another API instance on the same database, with its own queue and no common turn: it sees only the database. */
export function otherInstance(scope: LifecycleScope) {
  return forkUsageInstance(scope.usage, (turns) =>
    Reflect.set(turns, 'sessionChangeQueue', new (Reflect.get(turns, 'sessionChangeQueue').constructor)()),
  );
}

/** Resolves once `racing` has settled or waits for a row lock of a parked change, whichever comes first. */
export async function settledOrBlocked(scope: LifecycleScope, racing: Promise<unknown>) {
  let settled = false;
  void racing.finally(() => (settled = true));
  const blocked = () => someoneWaitsForALock(scope.source);
  for (let tries = 0; tries < 200 && !settled && !(await blocked()); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
