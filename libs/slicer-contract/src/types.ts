export type ProfileKind = 'machine' | 'process' | 'filament';

/** A profile value as OrcaSlicer writes it: a string or a list of strings. */
export type ProfileValue = string | string[];
export type ProfileValues = Record<string, ProfileValue>;

/** A profile to slice with: one that ships with OrcaSlicer, or an imported one, plus the changed settings. */
export interface ProfileSelection {
  /** Name of the built-in profile, or of the profile `content` inherits from. */
  name?: string;
  /** Vendor folder of the built-in profile, such as `BBL` or `Prusa`. */
  vendor?: string;
  /** An imported profile (OrcaSlicer's JSON export); its `inherits` is resolved by the sidecar. */
  content?: Record<string, unknown>;
  overrides?: ProfileValues;
}

export interface MachineProfileInfo {
  vendor: string;
  name: string;
  model: string;
  nozzle: number;
  defaultProcess: string | null;
  defaultFilaments: string[];
}

export interface MachineOptions {
  processes: { name: string; layerHeight: number | null; values?: ProfileValues }[];
  filaments: {
    name: string;
    type: string | null;
    /** What a Bambu Lab printer calls a spool of it, such as `GFA01`. */
    filamentId?: string | null;
    values?: ProfileValues;
  }[];
}

export interface SlicerVersion {
  sidecar: string;
  contract: string;
  orcaslicer: string;
}

export interface SliceLimits {
  timeoutSeconds: number;
  maxUnpackedBytes: number;
  maxTriangles: number;
}

export interface SliceHeader {
  machine: ProfileSelection;
  process: ProfileSelection;
  /** In the order the plate's extruder numbers count them. */
  filaments: ProfileSelection[];
  output: '3mf' | 'gcode';
  limits: SliceLimits;
}

export type SliceErrorCode =
  | 'unauthorized'
  | 'bad_request'
  | 'unknown_profile'
  | 'too_large'
  | 'too_complex'
  | 'busy'
  | 'timeout'
  | 'slicer_failed';

export interface SliceErrorBody {
  code: SliceErrorCode;
  message: string;
  /** OrcaSlicer's `return_code`, for `slicer_failed`. */
  returnCode?: number;
}
