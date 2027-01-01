// Which Bambu Lab model a printer is, from the first characters of its serial number or the code it announces.

export interface BambuModel {
  name: string;
  /** JPEG pictures on port 6000 (A1 and P1 series). The others stream H.264, which is not read. */
  camera: boolean;
  /** Has a chamber temperature sensor; the others report a meaningless number. */
  chamberSensor: boolean;
  /**
   * How a stored 3MF is started. `small` from `ftp:///`, `x1` from `file:///sdcard/`; `h2` from `ftp:///` with job ids
   * and the calibrations as numbers, which the firmware of the P2S and the H2 series insists on.
   */
  start: 'small' | 'x1' | 'h2';
  /** Two nozzles, each with a spool holder of its own. */
  dualNozzle?: boolean;
  /** The axis along which the bed moves; null for a model that is not known. */
  bedAxis: 'y' | 'z' | null;
  /** Dries filament only when its firmware says so (bit 5 of `print.fun2`). */
  dryingFlag: boolean;
  /** °C, from the data sheet, where it is below what may be asked of any printer; the firmware seldom tells. */
  maxBed: number | null;
}

const small = (name: string, bedAxis: 'y' | 'z', maxBed = 100): BambuModel => ({
  name,
  camera: true,
  chamberSensor: false,
  start: 'small',
  bedAxis,
  dryingFlag: true,
  maxBed,
});
const enclosed = (name: string, start: BambuModel['start'], dualNozzle = false): BambuModel => ({
  name,
  camera: false,
  chamberSensor: true,
  start,
  dualNozzle,
  bedAxis: 'z',
  dryingFlag: false,
  maxBed: null,
});

const BY_SERIAL_PREFIX: Record<string, BambuModel> = {
  '030': small('A1 mini', 'y', 80),
  '039': small('A1', 'y'),
  '01S': small('P1P', 'z'),
  '01P': small('P1S', 'z'),
  '00M': enclosed('X1 Carbon', 'x1'),
  '00W': enclosed('X1', 'x1'),
  '03W': enclosed('X1E', 'x1'),
  '22E': enclosed('P2S', 'h2'),
  '094': enclosed('H2D', 'h2', true),
  '093': enclosed('H2S', 'h2'),
  '31B': enclosed('H2C', 'h2', true),
  '239': enclosed('H2D Pro', 'h2', true),
};

const ANNOUNCED: Record<string, string> = {
  N1: 'A1 mini',
  N2S: 'A1',
  C11: 'P1P',
  C12: 'P1S',
  'BL-P001': 'X1 Carbon',
  'BL-P002': 'X1',
  C13: 'X1E',
  N7: 'P2S',
  O1D: 'H2D',
  O1S: 'H2S',
  O1C: 'H2C',
  O1E: 'H2D Pro',
};

/** An unknown printer is probably newer than this list: started like an H2, without a camera and a chamber value. */
const UNKNOWN: BambuModel = {
  name: '',
  camera: false,
  chamberSensor: false,
  start: 'h2',
  bedAxis: null,
  dryingFlag: false,
  maxBed: null,
};

export const modelOfSerial = (serial: string): BambuModel =>
  BY_SERIAL_PREFIX[serial.slice(0, 3).toUpperCase()] ?? UNKNOWN;

/** Whether a printer of this name has two nozzles. */
export const isDualNozzle = (name: string | null): boolean =>
  Object.values(BY_SERIAL_PREFIX).some((model) => model.dualNozzle && model.name === name);

export const announcedModel = (code: string): string => ANNOUNCED[code.toUpperCase()] ?? code;
