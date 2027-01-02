/** Growing pauses between tries at a controller that did not get anywhere. */
const FIRST_MS = 30_000;
const LONGEST_MS = 30 * 60_000;

export class Backoff {
  private readonly waits = new Map<number, { tries: number; until: number }>();

  /** Counts a try that did not get anywhere and puts the next one off. Returns how many there were. */
  postpone(id: number): number {
    const tries = (this.waits.get(id)?.tries ?? 0) + 1;
    this.waits.set(id, { tries, until: Date.now() + Math.min(FIRST_MS * 2 ** (tries - 1), LONGEST_MS) });
    return tries;
  }

  waiting(id: number): boolean {
    return Date.now() < (this.waits.get(id)?.until ?? 0);
  }

  clear(id: number): void {
    this.waits.delete(id);
  }
}
