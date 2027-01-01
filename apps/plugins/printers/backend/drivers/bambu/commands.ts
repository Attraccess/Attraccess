// The messages of the printer's MQTT interface, and reading its answers.
import { randomInt } from 'node:crypto';
import { EXTERNAL_SPOOL_SLOT, type HandlingCommand, PrinterError, type PrinterCommand } from '../contract';
import { baseName, asNumber, asText } from '../shared/values';
import { checkedPath, withoutExtension } from './files';
import type { BambuModel } from './models';
import { FIRST_AMS_HT } from './filament';
import type { Report } from './report';

export interface Request {
  /** `print` or `system`. */
  group: 'print' | 'system';
  body: Record<string, unknown> & { command: string };
}

export const pushAll = (): object => ({
  pushing: { sequence_id: '0', command: 'pushall', version: 1, push_target: 1 },
});

/** Cheap and answered on the report topic: shows that a quiet printer is still there. */
export const getVersion = (): object => ({ info: { sequence_id: '0', command: 'get_version' } });

export type StartCommand = Extract<PrinterCommand, { type: 'start' }>;

export interface StartedJob {
  fileName: string;
  filePath: string;
}

/** What the plugin calls slot 254 is, to the printer, the spool holder it reports. */
const externalId = (external: number | null) => external ?? EXTERNAL_SPOOL_SLOT;

/** Which unit and which tray of it a slot is: units of four, an AMS HT with an id of its own, the spool holder. */
function trayOf(slot: number, external: number | null): { ams_id: number; slot_id: number } {
  if (slot < 0) return { ams_id: 255, slot_id: 255 };
  if (slot === EXTERNAL_SPOOL_SLOT) return { ams_id: externalId(external), slot_id: 0 };
  return slot >= FIRST_AMS_HT ? { ams_id: slot, slot_id: 0 } : { ams_id: Math.floor(slot / 4), slot_id: slot % 4 };
}

/** What the P2S and the H2 series want to know beyond the others. */
function modernStart(fileName: string, model: BambuModel, external: number | null, mapping: number[] | undefined) {
  // Two spool holders are only told apart in `ams_mapping2`.
  const flat = (slot: number) => (slot !== EXTERNAL_SPOOL_SLOT ? slot : model.dualNozzle ? -1 : externalId(external));
  // The firmware takes a job with the ids of an earlier one for that one.
  const id = String(randomInt(1, 2 ** 31 - 1));
  return {
    file: fileName,
    project_id: id,
    subtask_id: id,
    task_id: id,
    bed_leveling: 1,
    auto_bed_leveling: 1,
    flow_cali: 0,
    extrude_cali_flag: 0,
    vibration_cali: 1,
    timelapse: 0,
    layer_inspect: 0,
    ...(mapping ? { ams_mapping: mapping.map(flat), ams_mapping2: mapping.map((slot) => trayOf(slot, external)) } : {}),
  };
}

export function startRequest(
  command: StartCommand,
  model: BambuModel,
  hasAms: boolean,
  /** The id of the spool holder, when the printer reports one. */
  externalSpool: number | null = null,
): { request: Request; job: StartedJob } {
  const path = checkedPath(command.path);
  const storedName = baseName(path);
  const fileName = command.name ?? storedName;
  if (storedName.toLowerCase().endsWith('.gcode')) {
    return {
      request: { group: 'print', body: { command: 'gcode_file', param: `/sdcard${path}` } },
      job: { fileName, filePath: path },
    };
  }
  const plate = command.plate ?? 1;
  if (!Number.isInteger(plate) || plate < 1) throw new PrinterError('invalid', 'no such plate');
  const mapping = command.materialMapping;
  const used = mapping?.filter((slot) => slot >= 0) ?? [];
  const external = used.length > 0 && used.every((slot) => slot === EXTERNAL_SPOOL_SLOT);
  if (!external && used.includes(EXTERNAL_SPOOL_SLOT)) {
    throw new PrinterError('invalid', 'external spool and AMS cannot be mixed');
  }
  const useAms = mapping ? used.length > 0 && !external : hasAms;
  return {
    request: {
      group: 'print',
      body: {
        command: 'project_file',
        param: `Metadata/plate_${plate}.gcode`,
        url: model.start === 'x1' ? `file:///sdcard${path}` : `ftp://${path}`,
        subtask_name: withoutExtension(fileName),
        project_id: '0',
        profile_id: '0',
        task_id: '0',
        subtask_id: '0',
        md5: '',
        bed_type: 'auto',
        timelapse: false,
        bed_levelling: true,
        flow_cali: false,
        vibration_cali: true,
        layer_inspect: false,
        use_ams: useAms,
        ...(useAms && mapping ? { ams_mapping: mapping } : {}),
        ...(model.start === 'h2'
          ? modernStart(storedName, model, externalSpool, mapping ?? (hasAms ? undefined : [EXTERNAL_SPOOL_SLOT]))
          : {}),
      },
    },
    job: { fileName, filePath: path },
  };
}

export type ControlCommand = Exclude<PrinterCommand, HandlingCommand | { type: 'start' }>;

export const isControl = (command: PrinterCommand): command is ControlCommand =>
  ['pause', 'resume', 'cancel', 'light'].includes(command.type);

export function controlRequest(command: ControlCommand): Request {
  if (command.type === 'light') {
    return {
      group: 'system',
      body: {
        command: 'ledctrl',
        led_node: 'chamber_light',
        led_mode: command.on ? 'on' : 'off',
        led_on_time: 500,
        led_off_time: 500,
        loop_times: 0,
        interval_time: 0,
      },
    };
  }
  const name = command.type === 'cancel' ? 'stop' : command.type;
  return { group: 'print', body: { command: name, param: '' } };
}

/** `err_code` of the refusals for unsigned commands while Developer Mode is off. */
const UNSIGNED_ERRORS = [84033543, 84033544, 84033545, 84033546, 84033547, 84033548];

export interface Answer {
  accepted: boolean;
  /** Refused because the command was not signed. */
  unsigned: boolean;
  /** The number of the error it was refused with. */
  errorCode: number | null;
}

/** The printer's answer to the request with this command and sequence id; null for any other report. */
export function readAnswer(payload: Report, request: Request, sequenceId: string): Answer | null {
  const body = payload[request.group] as Report | undefined;
  if (!body || body['command'] !== request.body.command || String(body['sequence_id']) !== sequenceId) return null;
  const result = asText(body['result'])?.toLowerCase();
  const errorCode = asNumber(body['err_code']);
  if (!result && !errorCode) return null;
  const accepted = result === 'success' && !errorCode;
  const reason = asText(body['reason'], 80);
  const unsigned =
    !accepted && (UNSIGNED_ERRORS.includes(errorCode ?? 0) || /verify failed|verification failed/i.test(reason ?? ''));
  return { accepted, unsigned, errorCode: accepted ? null : errorCode || null };
}
