/** A lease deadline as epoch milliseconds; no deadline (no lease) is 0, which every `now` has passed. */
export function leaseEnd(leaseUntil: Date | null | undefined): number {
  return leaseUntil ? leaseUntil.getTime() : 0;
}
