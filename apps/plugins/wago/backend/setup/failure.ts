import { SETUP_FAILURE_CODES, type SetupFailure, type SetupFailureCode, type SetupStep } from '../../shared/setup';
import { ControllerCommandError } from '../ssh/session';
import { WagoSshError, type WagoSshFailure } from '../ssh/ssh-errors';

/** A failure with a known reason. It carries no controller output, so it is safe to show and to log. */
export class SetupError extends Error {
  /** What had been read from the controller before the failure. */
  controller?: SetupFailure['controller'];

  constructor(
    readonly code: SetupFailureCode,
    readonly exitCode: number | null = null,
  ) {
    super(`WAGO setup failed: ${code}`);
  }
}

const SSH_CODES: Record<WagoSshFailure, SetupFailureCode> = {
  authentication: 'password-refused',
  sudo: 'login-rights',
  'host-key-changed': 'controller-unreachable',
  refused: 'controller-unreachable',
  unreachable: 'controller-unreachable',
  'connection-lost': 'controller-unreachable',
  'tools-missing': 'step-failed',
};

/** Messages of the shared controller scripts, matched as whole fixed phrases. */
const SCRIPT_MESSAGES: [string, SetupFailureCode][] = [
  ['Insufficient runtime storage', 'not-enough-storage'],
  ['Another runtime transaction holds the controller lock', 'controller-busy'],
  ['Runtime tool unavailable', 'controller-tools'],
  ['Unsupported Docker boot medium', 'sd-card'],
  ['Unsupported firmware Docker version', 'controller-tools'],
  ['codesys-', 'codesys-stop-failed'],
  ['docker-', 'docker-start-timeout'],
  ['unsupported-firmware', 'unsupported-firmware'],
  ['Runtime supervisor', 'service-not-started'],
  ['Runtime image load failed', 'service-not-started'],
  ['Incomplete runtime upload', 'transfer-failed'],
];

function codeOfOutput(output: string): SetupFailureCode | null {
  const printed = /^WAGO_SETUP_FAIL=([a-z0-9-]+)$/m.exec(output)?.[1];
  if (printed && (SETUP_FAILURE_CODES as readonly string[]).includes(printed)) return printed as SetupFailureCode;
  return SCRIPT_MESSAGES.find(([message]) => output.includes(message))?.[1] ?? null;
}

/** The reason code of anything a setup step threw. Output, messages and stacks are never passed on. */
export function setupError(error: unknown, fallback: SetupFailureCode = 'step-failed'): SetupError {
  if (error instanceof SetupError) return error;
  if (error instanceof WagoSshError) return new SetupError(SSH_CODES[error.failure]);
  if (error instanceof ControllerCommandError)
    return new SetupError(codeOfOutput(error.output) ?? fallback, error.exitCode);
  return new SetupError(fallback);
}

export function setupFailure(error: unknown, step: SetupStep, now = new Date()): SetupFailure {
  const { code, exitCode, controller } = setupError(error);
  return { code, step, exitCode, at: now.toISOString(), ...(controller ? { controller } : {}) };
}
