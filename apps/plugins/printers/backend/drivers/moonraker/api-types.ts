// The parts of Moonraker's answers the driver reads. Everything is untrusted, so each value is checked where it is used.
export type ObjectStatus = Record<string, Record<string, unknown>>;

export interface ServerInfo {
  klippy_connected?: unknown;
  klippy_state?: unknown;
}

export interface PrinterInfo {
  state?: unknown;
  state_message?: unknown;
  hostname?: unknown;
}

export interface SystemInfo {
  system_info?: {
    cpu_info?: { serial_number?: unknown };
    network?: Record<string, { mac_address?: unknown } | null>;
  };
}

export interface GcodeMetadata {
  estimated_time?: unknown;
  filament_total?: unknown;
  filament_weight_total?: unknown;
  filament_type?: unknown;
}

export interface WebcamEntry {
  enabled?: unknown;
  snapshot_url?: unknown;
}

export interface PowerDevice {
  device?: unknown;
  status?: unknown;
}

export interface FileEntry {
  path?: unknown;
  modified?: unknown;
  size?: unknown;
}

export interface Klippy {
  /** `ready`, `startup`, `shutdown`, `error`, `disconnected`. */
  state: string;
  message: string | null;
}

export type LightSource = { kind: 'power' | 'pin'; name: string };
