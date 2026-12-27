/** Runs only so many pieces of work of the same kind at once; the others wait their turn in the order they came. */
export class AtMost {
  private readonly running = new Map<string, number>();
  private readonly waiting = new Map<string, (() => void)[]>();

  constructor(private readonly limit: number) {}

  async run<T>(kind: string, work: () => Promise<T>): Promise<T> {
    const running = this.running.get(kind) ?? 0;
    if (running < this.limit) this.running.set(kind, running + 1);
    // Whoever ends hands its place over, so nobody comes in between.
    else {
      const queue = this.waiting.get(kind) ?? [];
      this.waiting.set(kind, queue);
      await new Promise<void>((resolve) => queue.push(resolve));
    }
    try {
      return await work();
    } finally {
      const next = this.waiting.get(kind)?.shift();
      if (next) next();
      else {
        this.waiting.delete(kind);
        const left = (this.running.get(kind) ?? 1) - 1;
        if (left > 0) this.running.set(kind, left);
        else this.running.delete(kind);
      }
    }
  }
}
