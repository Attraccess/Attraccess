// Tells a sink only about changes that matter to somebody, so that a printer that repeats itself costs nothing further
// on.
import { isActive, type Capability, type PrinterSnapshot } from '../contract';

const whole = (value: number | null): number | null => (value === null ? null : Math.round(value));

/** A temperature that wavers by a tenth, a second that passes or the signal strength is no news. */
const serialise = ({ temperatures, ...snapshot }: PrinterSnapshot): string =>
  JSON.stringify({
    ...snapshot,
    temperatures: Object.values(temperatures).map(whole),
    remainingSeconds: snapshot.remainingSeconds === null ? null : Math.ceil(snapshot.remainingSeconds / 60),
    measuredGrams: snapshot.measuredGrams === null ? null : Math.round(snapshot.measuredGrams * 10),
    elapsedSeconds: undefined,
    diagnostics: undefined,
    capabilities: [...snapshot.capabilities].sort(),
  });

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

  /**
   * The computer beside the printer answers, the printer does not: it is switched off or unplugged. A print that was
   * running ended with it, which is told before the printer counts as offline.
   */
  away(capabilities: ReadonlySet<Capability>): void {
    if (this.current.online && isActive(this.current.state))
      this.publish({ ...this.current, state: 'failed', faults: [] });
    this.publish({ ...this.current, capabilities, online: false });
  }
}
