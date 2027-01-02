// The parts of OctoPrint's answers the driver reads. Everything is untrusted, so each value is checked where it is used.
export interface StateInfo {
  text?: unknown;
  error?: unknown;
  flags?: Record<string, unknown>;
}

export interface JobInfo {
  file?: { name?: unknown; path?: unknown; origin?: unknown };
  filament?: Record<string, { weight?: unknown } | null> | null;
  estimatedPrintTime?: unknown;
}

export interface ProgressInfo {
  completion?: unknown;
  printTime?: unknown;
  printTimeLeft?: unknown;
}

export type Temperatures = Record<string, { actual?: unknown; target?: unknown } | null | unknown>;

export interface FileEntry {
  name?: unknown;
  path?: unknown;
  type?: unknown;
  size?: unknown;
  date?: unknown;
  children?: unknown;
  gcodeAnalysis?: {
    estimatedPrintTime?: unknown;
    filament?: Record<string, { weight?: unknown } | null>;
  };
}

export interface CurrentUser {
  name?: unknown;
  permissions?: unknown;
}

export interface Settings {
  appearance?: { name?: unknown };
  plugins?: { discovery?: { upnpUuid?: unknown } };
  webcam?: {
    webcamEnabled?: unknown;
    snapshotUrl?: unknown;
    webcams?: { compat?: { snapshot?: unknown } | null }[];
  };
}
