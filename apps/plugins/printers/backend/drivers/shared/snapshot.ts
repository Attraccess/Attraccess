// Tells a sink only about real changes, so that a printer that repeats itself costs nothing further on.
import type { PrinterSnapshot } from '../contract';

const serialise = (snapshot: PrinterSnapshot): string =>
  JSON.stringify({ ...snapshot, capabilities: [...snapshot.capabilities].sort() });

export class SnapshotPublisher {
  private last: string | null = null;

  constructor(
    private current: PrinterSnapshot,
    private readonly sink: (snapshot: PrinterSnapshot) => void,
  ) {}

  get value(): PrinterSnapshot {
    return this.current;
  }

  publish(snapshot: PrinterSnapshot): void {
    this.current = snapshot;
    const serialised = serialise(snapshot);
    if (serialised === this.last) return;
    this.last = serialised;
    this.sink(snapshot);
  }

  offline(): void {
    this.publish({ ...this.current, online: false });
  }
}
