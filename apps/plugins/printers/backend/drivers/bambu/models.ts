// Which Bambu Lab model a printer is, from the first characters of its serial number or the code it announces.

export interface BambuModel {
  name: string;
  /** JPEG pictures on port 6000 (A1 and P1 series). The others stream H.264, which is not read. */
  camera: boolean;
  /** Has a chamber temperature sensor; the others report a meaningless number. */
  chamberSensor: boolean;
  /** Starts a stored 3MF from `ftp:///`, the others from `file:///sdcard/`. */
  ftpUrl: boolean;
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
  ftpUrl: true,
  bedAxis,
  dryingFlag: true,
  maxBed,
});
const enclosed = (name: string): BambuModel => ({
  name,
  camera: false,
  chamberSensor: true,
  ftpUrl: false,
  bedAxis: 'z',
  dryingFlag: false,
  maxBed: null,
});

const BY_SERIAL_PREFIX: Record<string, BambuModel> = {
  '030': small('A1 mini', 'y', 80),
  '039': small('A1', 'y'),
  '01S': small('P1P', 'z'),
  '01P': small('P1S', 'z'),
  '00M': enclosed('X1 Carbon'),
  '00W': enclosed('X1'),
  '03W': enclosed('X1E'),
  '22E': enclosed('P2S'),
  '094': enclosed('H2D'),
  '093': enclosed('H2S'),
  '31B': enclosed('H2C'),
  '239': enclosed('H2D Pro'),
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

/** An unknown printer is treated like an enclosed one without a camera and without a chamber value. */
const UNKNOWN: BambuModel = {
  name: '',
  camera: false,
  chamberSensor: false,
  ftpUrl: false,
  bedAxis: null,
  dryingFlag: false,
  maxBed: null,
};

export const modelOfSerial = (serial: string): BambuModel =>
  BY_SERIAL_PREFIX[serial.slice(0, 3).toUpperCase()] ?? UNKNOWN;

export const announcedModel = (code: string): string => ANNOUNCED[code.toUpperCase()] ?? code;
