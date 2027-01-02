/** What work on a controller checks while it runs: whether it still holds the controller's lock, and when to stop. */
export interface CommissioningOperationGuard {
  assertOwned(): Promise<void>;
  readonly signal: AbortSignal;
  readonly deadline: number;
}
