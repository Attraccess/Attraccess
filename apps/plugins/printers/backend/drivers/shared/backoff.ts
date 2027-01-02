// Waits that double up to a maximum, with a little jitter so that many printers do not reconnect at once.
export class Backoff {
  private next: number;

  constructor(
    private readonly minMs: number,
    private readonly maxMs: number,
  ) {
    this.next = minMs;
  }

  reset(): void {
    this.next = this.minMs;
  }

  delay(): number {
    const current = this.next;
    this.next = Math.min(this.maxMs, current * 2);
    return current + Math.floor(Math.random() * current * 0.1);
  }
}
