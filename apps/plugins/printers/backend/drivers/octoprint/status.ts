// Turns what OctoPrint says (REST or push) into the plugin's snapshot.
import {
  EMPTY_TEMPERATURES,
  NO_HANDLING,
  sameText,
  type Capability,
  type PrinterFault,
  type PrinterSnapshot,
  type PrinterState,
  type PrinterTemperatures,
} from '../contract';
import { asNumber, asObject, asText, baseName, clampPercent } from '../shared/values';
import type { JobInfo, ProgressInfo, StateInfo, Temperatures } from './api-types';

export type Outcome = 'finished' | 'cancelled' | 'failed';

export interface OctoStatus {
  state: StateInfo | null;
  job: JobInfo | null;
  progress: ProgressInfo | null;
  temperatures: Temperatures | null;
}

export const EMPTY_STATUS: OctoStatus = { state: null, job: null, progress: null, temperatures: null };

const flag = (state: StateInfo | null, name: string): boolean => state?.flags?.[name] === true;

/**
 * OctoPrint runs, but no printer is connected to it: it is switched off, or the cable is out (`Offline`, `Offline after
 * error: …`). An error of a printer that is still connected is one to look after.
 */
export const printerAway = (state: StateInfo | null): boolean =>
  flag(state, 'closedOrError') && (!flag(state, 'error') || /^offline/i.test(asText(state?.text) ?? ''));

/** What the printer is doing right now; null when it is not printing and nothing is wrong. */
export function activity(state: StateInfo | null): PrinterState | null {
  if (flag(state, 'error') || flag(state, 'closedOrError')) return 'error';
  if (flag(state, 'paused') || flag(state, 'pausing')) return 'paused';
  if (['printing', 'cancelling', 'finishing', 'resuming'].some((name) => flag(state, name)))
    return asText(state?.text)?.startsWith('Starting') ? 'preparing' : 'printing';
  return null;
}

/**
 * OctoPrint is just `Operational` again after a job; how it ended comes from its events, or, when those were missed,
 * from the progress: a completed print keeps 100 %, a cancelled one loses it.
 */
export class OutcomeTracker {
  private outcome: Outcome | null = null;
  private printing = false;
  private seen = false;

  event(type: unknown, payload: unknown): void {
    if (type === 'PrintStarted') this.outcome = null;
    else if (type === 'PrintDone') this.outcome = 'finished';
    else if (type === 'PrintCancelled') this.outcome = 'cancelled';
    else if (type === 'PrintFailed' && this.outcome !== 'cancelled')
      this.outcome = asObject(payload)?.reason === 'cancelled' ? 'cancelled' : 'failed';
  }

  /** The state to report for the latest status. */
  apply(status: OctoStatus): PrinterState | null {
    if (!status.state?.flags) return null;
    const current = activity(status.state);
    const completion = asNumber(status.progress?.completion);
    const printing = current !== null && current !== 'error';
    if (printing && !this.printing) this.outcome = null;
    else if (!current && this.printing) this.outcome ??= (completion ?? 0) >= 100 ? 'finished' : 'cancelled';
    else if (!current && !this.seen && (completion ?? 0) >= 100) this.outcome = 'finished';
    this.seen = true;
    this.printing = printing;
    return current ?? this.outcome ?? 'idle';
  }
}

export function temperaturesOf(temperatures: Temperatures | null): PrinterTemperatures {
  const read = (name: string, key: 'actual' | 'target') => asNumber(asObject(temperatures?.[name])?.[key]);
  return {
    ...EMPTY_TEMPERATURES,
    nozzle: read('tool0', 'actual'),
    nozzleTarget: read('tool0', 'target'),
    bed: read('bed', 'actual'),
    bedTarget: read('bed', 'target'),
    chamber: read('chamber', 'actual'),
  };
}

export const toolCount = (temperatures: Temperatures | null): number =>
  Object.keys(temperatures ?? {}).filter((name) => /^tool\d+$/.test(name)).length;

function faultsOf(status: OctoStatus, state: PrinterState | null): PrinterFault[] {
  if (state !== 'error') return [];
  const text = asText(status.state?.error) ?? asText(status.state?.text) ?? 'The printer reports an error';
  return [{ code: 'octoprint.error', severity: 'serious', text: sameText(text) }];
}

export function buildSnapshot(
  status: OctoStatus,
  state: PrinterState | null,
  info: { capabilities: ReadonlySet<Capability>; controllable: boolean; version: string | null },
): PrinterSnapshot {
  const { job, progress } = status;
  const fileName = asText(job?.file?.name, 400) ?? asText(job?.file?.path, 400);
  const path = job?.file?.origin === 'local' ? asText(job.file.path, 1000) : null;
  const completion = asNumber(progress?.completion);
  const show = fileName !== null && state !== null && state !== 'idle';
  const seconds = (value: unknown) => {
    const number = asNumber(value);
    return show && number !== null ? Math.round(number) : null;
  };
  return {
    online: true,
    state,
    progress: show ? clampPercent(state === 'finished' ? 100 : completion) : null,
    remainingSeconds: seconds(progress?.printTimeLeft),
    elapsedSeconds: seconds(progress?.printTime),
    layer: null,
    totalLayers: null,
    job: fileName ? { id: null, fileName: baseName(fileName), filePath: path } : null,
    temperatures: temperaturesOf(status.temperatures),
    light: null,
    materials: [],
    ...NO_HANDLING,
    measuredGrams: null,
    faults: faultsOf(status, state),
    controllable: info.controllable,
    capabilities: info.capabilities,
    diagnostics: {
      'octoprint.state': asText(status.state?.text, 100),
      'octoprint.version': info.version,
    },
  };
}

/** Grams from the weights OctoPrint gives per tool; null when it gives none. */
export function weightOf(filament: Record<string, { weight?: unknown } | null> | null | undefined): number | null {
  const weights = Object.values(asObject(filament) ?? {})
    .map((tool) => asNumber(asObject(tool)?.weight))
    .filter((weight): weight is number => weight !== null && weight > 0);
  return weights.length ? Math.round(weights.reduce((sum, weight) => sum + weight, 0) * 100) / 100 : null;
}
