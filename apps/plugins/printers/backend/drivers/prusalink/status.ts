// Turns what `/api/v1/status` and `/api/v1/job` say into a snapshot, remembering how the last job ended.
import {
  isActive,
  NO_HANDLING,
  sameText,
  type Capability,
  type PrinterFault,
  type PrinterJob,
  type PrinterSnapshot,
  type PrinterState,
} from '../contract';
import { asNumber, asText, clampPercent } from '../shared/values';
import type { ApiInfo, ApiJob, ApiStatus } from './api-types';

const STATES: Record<string, PrinterState> = {
  IDLE: 'idle',
  READY: 'idle',
  BUSY: 'idle',
  PRINTING: 'printing',
  PAUSED: 'paused',
  FINISHED: 'finished',
  STOPPED: 'cancelled',
  ERROR: 'error',
  ATTENTION: 'paused',
};

export const jobId = (status: ApiStatus): number | null => asNumber(status.job?.id);

/** The job of `/api/v1/job`; null when it names no file (a print over the serial line). */
export function printerJob(job: ApiJob): PrinterJob | null {
  const short = asText(job.file?.name, 255);
  const fileName = asText(job.file?.display_name, 255) ?? short;
  if (!fileName) return null;
  const folder = asText(job.file?.path, 1000)?.replace(/^\/+|\/+$/g, '');
  const id = asNumber(job.id);
  return {
    id: id === null ? null : String(id),
    fileName,
    filePath: folder && short ? `${folder}/${short}` : null,
  };
}

function faults(state: string, status: ApiStatus): PrinterFault[] {
  const printer = status.printer?.status_printer;
  const message = printer?.ok === false ? asText(printer.message) : null;
  if (state === 'ERROR')
    return [
      {
        code: 'printer_error',
        severity: 'serious',
        text: message
          ? sameText(message)
          : { en: 'The printer reports an error.', de: 'Der Drucker meldet einen Fehler.' },
      },
    ];
  if (state === 'ATTENTION')
    return [
      {
        code: 'attention',
        severity: 'warning',
        text: message
          ? sameText(message)
          : { en: 'The printer needs attention.', de: 'Der Drucker braucht Aufmerksamkeit.' },
      },
    ];
  return [];
}

export interface StatusInput {
  status: ApiStatus;
  /** The job the status names, when known. */
  job: PrinterJob | null;
  info: ApiInfo | null;
  capabilities: ReadonlySet<Capability>;
  /** A cancel was accepted for the job before this status. */
  cancelRequested: boolean;
}

const isEnded = (state: PrinterState | null): boolean => state === 'finished' || state === 'cancelled';

function stateOf(previous: PrinterSnapshot, raw: string, input: StatusInput): PrinterState | null {
  if (raw === 'BUSY' && jobId(input.status) !== null) return 'preparing';
  const state = STATES[raw] ?? previous.state;
  if (state !== 'idle') return state;
  // A job that ends between two polls: the printer is idle again without having been seen finished or stopped.
  const hadJob = previous.job !== null || previous.progress !== null;
  if (isActive(previous.state) && hadJob) {
    // After a time without contact nobody knows how it ended, unless it was cancelled here.
    if (!previous.online && !input.cancelRequested) return state;
    return !input.cancelRequested && (previous.progress ?? 0) >= 99 ? 'finished' : 'cancelled';
  }
  // How a job ended stays until the next job.
  return isEnded(previous.state) ? previous.state : state;
}

/** The part of the snapshot that belongs to the current or just ended job. */
function jobPart(previous: PrinterSnapshot, state: PrinterState | null, input: StatusInput) {
  const { status } = input;
  const id = jobId(status);
  const terminal = isEnded(state);
  const current = isActive(state) || state === 'error';
  const sameJob = id === null || previous.job?.id === String(id);
  const keep = sameJob ? previous : null;
  const shown = current || terminal;
  const progress = shown ? (clampPercent(asNumber(status.job?.progress)) ?? keep?.progress ?? null) : null;
  return {
    job: input.job ?? ((current && sameJob) || terminal ? previous.job : null),
    progress: state === 'finished' ? 100 : progress,
    remainingSeconds: isActive(state) ? asNumber(status.job?.time_remaining) : null,
    elapsedSeconds: shown ? (asNumber(status.job?.time_printing) ?? keep?.elapsedSeconds ?? null) : null,
  };
}

const temperaturesOf = (status: ApiStatus): PrinterSnapshot['temperatures'] => ({
  nozzle: asNumber(status.printer?.temp_nozzle),
  nozzleTarget: asNumber(status.printer?.target_nozzle),
  bed: asNumber(status.printer?.temp_bed),
  bedTarget: asNumber(status.printer?.target_bed),
  chamber: null,
});

const diagnosticsOf = (raw: string, info: ApiInfo | null): PrinterSnapshot['diagnostics'] => ({
  'prusalink.state': raw || null,
  'prusalink.hostname': asText(info?.hostname),
  'prusalink.nozzleDiameter': asNumber(info?.nozzle_diameter),
  'prusalink.mmu': typeof info?.mmu === 'boolean' ? info.mmu : null,
});

export function toSnapshot(previous: PrinterSnapshot, input: StatusInput): PrinterSnapshot {
  const { status, info, capabilities } = input;
  const raw = asText(status.printer?.state, 40)?.toUpperCase() ?? '';
  const state = stateOf(previous, raw, input);
  return {
    online: true,
    state,
    ...jobPart(previous, state, input),
    layer: null,
    totalLayers: null,
    temperatures: temperaturesOf(status),
    light: null,
    materials: [],
    ...NO_HANDLING,
    measuredGrams: null,
    faults: faults(raw, status),
    controllable: true,
    capabilities,
    diagnostics: diagnosticsOf(raw, info),
  };
}
