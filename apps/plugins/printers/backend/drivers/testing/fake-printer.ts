// What a fake printer of a brand offers to the driver suite and to other tests of the plugin.
import type { DriverConfig, DriverId, PrinterState } from '../contract';

export interface FakeJob {
  fileName: string;
  /** Filament of the whole job. */
  grams?: number;
  durationSeconds?: number;
}

export interface FakePrinter {
  /** Reaches the fake with the right credentials. */
  config: DriverConfig;
  /** Same address, wrong credentials. */
  wrongConfig: DriverConfig;
  serial: string | null;
  /** The printer starts a print by itself (as from its own screen). */
  print(job: FakeJob): void;
  /** Percent done of the running print. */
  progress(percent: number): void;
  finish(): void;
  fail(): void;
  /** Stops answering, or answers again with the same state. */
  setOffline(offline: boolean): Promise<void>;
  /** What the fake is doing, as the printer itself would say. */
  state(): PrinterState;
  /** Names of the stored files. */
  files(): string[];
  /** Null for a brand or fake without a light. */
  light(): boolean | null;
  stop(): Promise<void>;
}

export interface DriverFixture {
  driverId: DriverId;
  start(): Promise<FakePrinter>;
}
