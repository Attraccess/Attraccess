import { CONTROLLER_CLOCK_TOLERANCE_MS } from '../../../shared/clock';
import { STALE_AFTER_MS } from '../../controllers/presence';

/** Which messages of a controller are admitted: its ATT-979 envelope against what was already heard from it. */
export function sourceTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,3})?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match || Number(match[4] ?? 0) > 23 || Number(match[5] ?? 0) > 59) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const offset =
    match[2] === 'Z' ? 0 : (match[3] === '+' ? 1 : -1) * (Number(match[4]) * 60 + Number(match[5])) * 60_000;
  return new Date(time + offset).toISOString().slice(0, 19) === match[1] ? time : null;
}
export type Freshness = 'missing' | 'invalid' | 'future' | 'stale' | 'fresh';
export function freshness(timestamp: string | null | undefined, now = Date.now(), maxAge = STALE_AFTER_MS): Freshness {
  if (!timestamp) return 'missing';
  const time = sourceTime(timestamp);
  if (time === null) return 'invalid';
  if (time > now + CONTROLLER_CLOCK_TOLERANCE_MS) return 'future';
  return now - time > maxAge ? 'stale' : 'fresh';
}
export interface DiagnosticStream {
  activeStream?: string;
  lastSourceTime: number;
  retiredStreams: string[];
  watermarks: Record<string, { sequence: number; timestamp: number }>;
  /** Too many restarts to tell a new message from a replayed one. */
  trackingExhausted: boolean;
}
export function emptyStream(): DiagnosticStream {
  return { lastSourceTime: 0, retiredStreams: [], watermarks: {}, trackingExhausted: false };
}
export function canonicalEnvelope(data: Record<string, unknown>, category: string) {
  return 'timestamp' in data || 'streamId' in data || (category !== 'heartbeat' && 'sequence' in data);
}
export function validEnvelope(data: Record<string, unknown>, now: number): boolean {
  const time = sourceTime(data.timestamp);
  return (
    time !== null &&
    time <= now + CONTROLLER_CLOCK_TOLERANCE_MS &&
    typeof data.streamId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.streamId) &&
    Number.isSafeInteger(data.sequence) &&
    (data.sequence as number) >= 1
  );
}
/**
 * Call only after envelope and category payload validation. Never updates watermarks on rejection.
 * `anyFirstState`: the first stream heard may also start with an old or disconnected state.
 */
export function admitEnvelope(
  state: DiagnosticStream,
  data: Record<string, unknown>,
  category: string,
  now: number,
  { anyFirstState = false, maxRetired = 16 } = {},
): 'accepted' | 'restart' | 'rejected' {
  const stream = (data.streamId as string).toLowerCase();
  const timestamp = sourceTime(data.timestamp) as number;
  const sequence = data.sequence as number;
  if (state.retiredStreams.includes(stream) || state.trackingExhausted) return 'rejected';
  const restart = state.activeStream !== stream;
  if (restart && !(anyFirstState && state.activeStream === undefined && category === 'state')) {
    // A stream may only start with a message that would not already count as stale.
    if (
      !(category === 'heartbeat' || (category === 'state' && data.connected === true)) ||
      now - timestamp > STALE_AFTER_MS ||
      timestamp < state.lastSourceTime
    )
      return 'rejected';
  }
  if (restart && state.retiredStreams.length >= maxRetired) {
    state.trackingExhausted = true;
    return 'rejected';
  }
  const previous = restart ? undefined : state.watermarks[category];
  if (previous && (sequence <= previous.sequence || timestamp < previous.timestamp)) return 'rejected';
  if (restart) {
    if (state.activeStream) state.retiredStreams.push(state.activeStream);
    state.activeStream = stream;
    state.watermarks = {};
  }
  state.watermarks[category] = { sequence, timestamp };
  state.lastSourceTime = Math.max(state.lastSourceTime, timestamp);
  return restart ? 'restart' : 'accepted';
}
