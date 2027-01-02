/** What the controller's Settings card shows and asks for. Served by `GET controllers/:id/management`. */

export type SoftwareState = 'current' | 'updating' | 'failed' | 'unknown';

/** Why an update did not go through. `unconfirmed`: the controller was not reached after the switch began. */
export type SoftwareFailureReason = 'prepare' | 'start-failed' | 'not-reported' | 'interrupted' | 'unconfirmed';

export interface SoftwareFailure {
  reason: SoftwareFailureReason;
  /** True only when the controller confirmed that the old version runs again (or nothing was changed). */
  restored: boolean;
  /** Technical text for support. Never holds secrets. */
  details: string | null;
  /** ISO time. */
  at: string;
}

export interface ControllerSoftware {
  /** The version the controller reports. */
  running: string | null;
  /** The version this Attraccess installs. */
  desired: string | null;
  state: SoftwareState;
  /** Set while updating and after a failure. */
  from: string | null;
  to: string | null;
  failure: SoftwareFailure | null;
}

export interface ControllerConnectionStatus {
  state: 'idle' | 'changing' | 'failed';
  failure: { mqttServerName: string; restored: boolean; reason: SoftwareFailureReason } | null;
  /** MQTT logins Attraccess could not delete. */
  leftoverLogins: LeftoverLogin[];
}

export interface LeftoverLogin {
  /** The MQTT server's name. */
  server: string;
  username: string;
}

export interface ControllerManagement {
  /** `setup-required`: set up before updates and connection changes worked this way, or never set up by Attraccess. */
  access: 'ready' | 'setup-required';
  address: string | null;
  mqttServerId: number | null;
  /** Firmware number such as `31`. */
  firmware: string | null;
  model: string | null;
  software: ControllerSoftware;
  connection: ControllerConnectionStatus;
}

/** Body of `POST controllers/:id/connection`. */
export interface ConnectionChange {
  address: string;
  mqttServerId: number;
}

/** Why a removal is refused for now. Nothing is broken then, so Force delete is not offered. */
export const REMOVAL_BUSY = {
  operation: 'Another controller operation is active. Retry after it finishes.',
  setup: 'This controller is being set up. Stop the setup first.',
} as const;

/** Answer of `DELETE controllers/:id?force=`. */
export interface ControllerRemoval {
  leftoverLogins: LeftoverLogin[];
}

/** Answer of `POST controllers/:id/root-password`. */
export interface RootPassword {
  password: string;
}
