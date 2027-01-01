// Material systems as printers report them, for the fake printer and the parsing tests.
import type { Report } from './report';

interface Tray {
  type?: string;
  color?: string;
  /** With a tag: identified by the printer. */
  tagged?: boolean;
  remain?: number;
}

/** `info` with the unit's type; bits 4 to 7 say how drying goes. */
export const UNIT = { ams: '10001001', lite: '10001002', pro: '10001003', ht: '10002004' } as const;

export const tray = (
  id: number | string,
  { type = '', color = '00000000', tagged = false, remain = -1 }: Tray = {},
) => ({
  id: String(id),
  tray_type: type,
  tray_color: color,
  tag_uid: tagged ? '4A811FAD00000100' : '0000000000000000',
  tray_uuid: tagged ? 'F0B7C0E0F52E4400AB4F80BAC6238448' : '0'.repeat(32),
  remain,
  nozzle_temp_min: tagged ? '190' : '0',
  nozzle_temp_max: tagged ? '230' : '0',
  drying_temp: tagged ? '55' : '0',
  drying_time: tagged ? '8' : '0',
});

export const unit = (id: number, info: string, trays: Report[], extra: Report = {}): Report => ({
  id: String(id),
  info,
  humidity: '2',
  humidity_raw: '37',
  temp: '23.5',
  dry_time: 0,
  dry_sf_reason: [],
  tray: trays,
  ...extra,
});

/** Slot 1 ABS grey, slot 2 ABS black, slot 3 empty, slot 4 PLA with a tag. */
export const fourTrays = (): Report[] => [
  tray(0, { type: 'ABS', color: 'C1C1C1FF' }),
  tray(1, { type: 'ABS', color: '161616FF' }),
  tray(2),
  tray(3, { type: 'PLA', color: 'A3D8E1FF', tagged: true, remain: 6 }),
];

const material = (units: Report[], extra: Report = {}): Report => ({
  ams: units,
  ams_exist_bits: '1',
  tray_exist_bits: 'b',
  tray_now: '255',
  tray_tar: '255',
  ...extra,
});

const NEW_FIRMWARE = { cfg: 'C03017DA19', aux: '2001004', stat: '640258000', fun: '4035FF18FFF9CB7', fun2: '1177' };

const head = (id: number, slot = 65535) => ({ id, snow: slot, star: slot, temp: 22 });
export const heads = (...slots: number[]): Report => ({ extruder: { info: slots.map((slot, id) => head(id, slot)) } });

/** Whole reports of printers with their material systems. */
export const SETUPS = {
  /** An A1 mini with nothing but the spool holder. */
  spool: { vt_tray: tray(254, { type: 'PLA', color: 'FFFFFFFF' }), ams: { ams: [], tray_now: '255', tray_tar: '255' } },
  ams: { ams: material([unit(0, UNIT.ams, fourTrays(), { humidity_raw: undefined })]) },
  lite: { ams: material([unit(0, UNIT.lite, fourTrays())]) },
  /** An H2S: the external spool has the id 255 and says nothing about itself. */
  pro: {
    ...NEW_FIRMWARE,
    vt_tray: undefined,
    vir_slot: [tray(255)],
    device: heads(65535),
    ams: material([unit(0, UNIT.pro, fourTrays())]),
  },
  ht: {
    ...NEW_FIRMWARE,
    vt_tray: undefined,
    vir_slot: [tray(255)],
    device: heads(65535),
    ams: material([unit(0, UNIT.pro, fourTrays()), unit(128, UNIT.ht, [tray(0, { type: 'PA', color: '00FF00FF' })])]),
  },
  twoNozzles: {
    ...NEW_FIRMWARE,
    vt_tray: undefined,
    vir_slot: [tray(254), tray(255)],
    device: heads(65535, 65535),
    ams: material([unit(0, UNIT.pro, fourTrays())]),
  },
} satisfies Record<string, Report>;
export type Setup = keyof typeof SETUPS;
