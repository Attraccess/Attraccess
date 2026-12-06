import { SidecarClientError } from '../client/errors';
import type { CommandReason } from '../../shared/profiles';

/** What a failed `commands.invoke` request says about the command: provably not sent, or unknown. */
export type DispatchFailure = { result: 'not_sent' } | { result: 'uncertain'; reason: CommandReason };

/** Answers the sidecar (or the client) gives before any handler runs. */
const REFUSED_BEFORE_SENDING: ReadonlySet<string> = new Set([
  'validation_failed',
  'payload_too_large',
  'unauthorized',
  'forbidden_origin',
  'insecure_transport',
  'incompatible_release',
  'unsupported_wire_version',
  'unsupported_capability',
  'not_found',
  'method_not_allowed',
  'fabric_absent',
  'storage_unavailable',
]);

function neverSent(error: SidecarClientError): boolean {
  if (REFUSED_BEFORE_SENDING.has(error.code)) return true;
  // No HTTP status: no answer exists, and without `outcome` the connection was never established.
  if (error.status !== undefined) return false;
  if (error.kind === 'unavailable') return error.code === 'sidecar_unavailable' || error.code === 'network';
  return error.kind === 'aborted' || error.code === 'tls' || error.code === 'invalid_url';
}

/** Conservative: when in doubt the effect is unknown, never "not sent". */
export function classifyDispatchFailure(error: unknown): DispatchFailure {
  if (error instanceof SidecarClientError) {
    if (error.outcome !== 'uncertain' && neverSent(error)) return { result: 'not_sent' };
    if (error.kind === 'timeout') return { result: 'uncertain', reason: 'timeout' };
  }
  return { result: 'uncertain', reason: 'sidecar_lost_before_acceptance' };
}
