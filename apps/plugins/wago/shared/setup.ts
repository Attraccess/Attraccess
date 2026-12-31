/** What the controller setup API and the setup page share. */

/** The four steps the waiting screen shows, in order. */
export const SETUP_STEPS = ['check', 'prepare', 'install', 'connect'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** Typical minutes of each step on a CC100; the waiting screen computes the remaining time from them. */
export const SETUP_STEP_MINUTES: Record<SetupStep, number> = { check: 1, prepare: 5, install: 10, connect: 5 };

export type SetupState = 'running' | 'failed' | 'stopped' | 'done';

/** Every reason a setup can fail with. Anything unexpected is `step-failed`, with the step and exit code. */
export const SETUP_FAILURE_CODES = [
  'controller-unreachable',
  'not-a-wago-controller',
  'unsupported-model',
  'unsupported-firmware',
  'password-refused',
  'already-set-up',
  'reset-required',
  'login-rights',
  'controller-tools',
  'not-enough-storage',
  'mqtt-not-chosen',
  'mqtt-invalid',
  'mqtt-no-provisioner',
  'mqtt-localhost',
  'mqtt-unresolvable',
  'mqtt-unreachable',
  'mqtt-certificate',
  'runtime-missing',
  'codesys-stop-failed',
  'docker-start-timeout',
  'host-key-replacement',
  'clock',
  'transfer-failed',
  'service-not-started',
  'connect-timeout',
  'secure-access-failed',
  'controller-busy',
  'interrupted-by-update',
  'step-failed',
] as const;
export type SetupFailureCode = (typeof SETUP_FAILURE_CODES)[number];

export interface SetupFailure {
  code: SetupFailureCode;
  step: SetupStep;
  /** Exit code of the failed controller command, when there was one. */
  exitCode: number | null;
  /** ISO time of the failure. */
  at: string;
  /** What the failed check had already read from the controller. */
  controller?: { model: string; firmware: string };
}

export interface SetupView {
  id: number;
  name: string;
  address: string;
  state: SetupState;
  step: SetupStep;
  stepStartedAt: string;
  createdAt: string;
  /** Set once the controller is registered. */
  controllerId: number | null;
  model: string | null;
  firmware: string | null;
  /** The controller has been changed: stopping or failing no longer leaves it as it was. */
  erased: boolean;
  /** Stop was requested and is still being carried out. */
  stopping: boolean;
  /** Stopped without reaching the controller: it may still hold what was installed. */
  leftovers: boolean;
  failure: SetupFailure | null;
}

export interface FoundController {
  address: string;
  /** Unknown until a login has read it. */
  model: string | null;
  /** Name of the registered controller at this address, which cannot be set up again here. */
  registeredAs: string | null;
}

export interface SetupDiscovery {
  controllers: FoundController[];
  /** No network range could be worked out, so the user may enter one. */
  rangeUnknown: boolean;
}

export interface SetupCredentials {
  address: string;
  /** Left out: the factory login is used. */
  username?: string;
  password?: string;
}

export type SetupCheck =
  { ok: true; model: string; firmware: string } | { ok: false; failure: SetupFailure; name?: string };

export type SetupStart = { ok: true; setup: SetupView } | { ok: false; failure: SetupFailure; name?: string };
