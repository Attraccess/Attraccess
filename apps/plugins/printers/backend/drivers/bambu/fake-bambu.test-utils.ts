// A Bambu Lab printer as far as the driver sees one: MQTT, implicit FTPS and the camera port.
import type { TLSSocket } from 'node:tls';
import type { PrinterState } from '../contract';
import type { FakeJob, FakePrinter } from '../testing/fake-printer';
import { cameraFrame, cameraLogin } from './camera';
import { heads, type Setup, SETUPS } from './fake-ams.test-utils';
import { FakeFtps } from './fake-ftps.test-utils';
import { FakeMqtt, type FakeRequest } from './fake-mqtt.test-utils';
import { createFakeCertificate, type FakeCertificate, FakeListener } from './fake-net.test-utils';

export const FAKE_PICTURE = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

export interface FakeBambuOptions {
  /** The prefix decides the model: `030` is an A1 mini. */
  serial?: string;
  /** `print.fun`; left out as on older firmware. */
  fun?: string;
  /** The material system; without it an empty holder of older firmware. */
  setup?: Setup;
}

type Print = Record<string, unknown>;

export class FakeBambu implements FakePrinter {
  readonly serial: string;
  readonly accessCode = 'fake1234';
  readonly requests: FakeRequest[] = [];
  readonly mqtt: FakeMqtt;
  readonly ftps: FakeFtps;
  /** Commands are answered with this; null: not answered at all. */
  answer: Print | null = { result: 'success', reason: '' };
  /** Nothing is said, though the connections stay. */
  mute = false;
  private readonly camera: FakeListener;
  private print_: Print;
  private sent: Print = {};

  private constructor(
    readonly certificate: FakeCertificate,
    options: FakeBambuOptions,
  ) {
    this.serial = options.serial ?? '030FAKE0000001';
    this.print_ = {
      gcode_state: 'IDLE',
      mc_percent: 0,
      mc_remaining_time: 0,
      layer_num: 0,
      total_layer_num: 0,
      stg_cur: 255,
      print_error: 0,
      hms: [],
      subtask_name: '',
      gcode_file: '',
      task_id: '0',
      subtask_id: '0',
      nozzle_temper: 21.5,
      nozzle_target_temper: 0,
      bed_temper: 20,
      bed_target_temper: 0,
      chamber_temper: 5,
      lights_report: [{ node: 'chamber_light', mode: 'off' }],
      ams: { ams: [], ams_exist_bits: '0', tray_exist_bits: '0' },
      vt_tray: { id: '254', tray_type: 'PLA', tray_color: 'FFFFFFFF' },
      home_flag: 0,
      ams_status: 0,
      ...(options.setup ? structuredClone(SETUPS[options.setup]) : {}),
      ...(options.fun === undefined ? {} : { fun: options.fun }),
    };
    this.mqtt = new FakeMqtt(
      () => certificate,
      this.serial,
      () => this.accessCode,
      (request) => this.handle(request),
    );
    this.ftps = new FakeFtps(
      () => certificate,
      () => this.accessCode,
    );
    this.camera = new FakeListener(
      () => certificate,
      (socket) => this.serveCamera(socket),
    );
  }

  static async start(options: FakeBambuOptions = {}): Promise<FakeBambu> {
    const fake = new FakeBambu(await createFakeCertificate(), options);
    await fake.listen();
    return fake;
  }

  private async listen(): Promise<void> {
    await Promise.all([this.mqtt.listen(), this.ftps.listen(), this.camera.listen()]);
  }

  get config() {
    return {
      host: '127.0.0.1',
      port: this.mqtt.port,
      options: { serial: this.serial, ftpPort: String(this.ftps.port), cameraPort: String(this.camera.port) },
      secrets: { accessCode: this.accessCode },
      pinnedCertificate: this.certificate.fingerprint as string | null,
    };
  }

  get wrongConfig() {
    return { ...this.config, secrets: { accessCode: 'wrong000' } };
  }

  /** Sends what changed since the last report, as a printer does. */
  push(changes: Print = {}): void {
    Object.assign(this.print_, changes);
    const delta = Object.fromEntries(
      Object.entries(this.print_).filter(([key, value]) => JSON.stringify(this.sent[key]) !== JSON.stringify(value)),
    );
    this.sent = structuredClone(this.print_);
    if (!this.mute && Object.keys(delta).length) {
      this.mqtt.report({ print: { ...delta, command: 'push_status', msg: 1 } });
    }
  }

  print(job: FakeJob): void {
    this.push({
      gcode_state: 'RUNNING',
      subtask_name: job.fileName,
      gcode_file: job.fileName,
      print_error: 0,
      mc_percent: 0,
      mc_remaining_time: Math.round((job.durationSeconds ?? 600) / 60),
      stg_cur: 0,
      layer_num: 1,
      total_layer_num: 100,
      nozzle_temper: 220,
      bed_temper: 60,
    });
  }

  progress(percent: number): void {
    this.push({ mc_percent: percent });
  }

  finish(): void {
    this.push({ gcode_state: 'FINISH', mc_percent: 100, mc_remaining_time: 0 });
  }

  fail(): void {
    this.push({ gcode_state: 'FAILED', print_error: 0x07008011 });
  }

  async setOffline(offline: boolean): Promise<void> {
    if (!offline) return this.listen();
    await Promise.all([this.mqtt.close(), this.ftps.close(), this.camera.close()]);
  }

  state(): PrinterState {
    const states: Record<string, PrinterState> = {
      IDLE: 'idle',
      PREPARE: 'preparing',
      RUNNING: 'printing',
      PAUSE: 'paused',
      FINISH: 'finished',
      FAILED: this.print_['print_error'] === 0x0300400c ? 'cancelled' : 'failed',
    };
    return states[this.print_['gcode_state'] as string];
  }

  files(): string[] {
    return [...this.ftps.files.keys()].map((path) => path.split('/').pop() as string);
  }

  light(): boolean {
    return (this.print_['lights_report'] as { mode: string }[])[0].mode === 'on';
  }

  stop(): Promise<void> {
    return this.setOffline(true);
  }

  private handle(request: FakeRequest): void {
    this.requests.push(request);
    if (this.mute) return;
    const { group, body } = request;
    const command = body['command'];
    if (command === 'pushall') {
      this.sent = structuredClone(this.print_);
      return this.mqtt.report({ print: { ...this.print_, command: 'push_status', msg: 0 } });
    }
    if (command === 'get_version') {
      return this.mqtt.report({ info: { command, sequence_id: body['sequence_id'], module: [] } });
    }
    if (!this.answer) return;
    this.mqtt.report({ [group]: { command, sequence_id: body['sequence_id'], ...this.answer } });
    if (this.answer['result'] !== 'success') return;
    if (command === 'pause') this.push({ gcode_state: 'PAUSE' });
    if (command === 'resume') this.push({ gcode_state: 'RUNNING' });
    if (command === 'stop') this.push({ gcode_state: 'FAILED', print_error: 0x0300400c });
    if (command === 'ledctrl') {
      this.push({ lights_report: [{ node: 'chamber_light', mode: body['led_mode'] }] });
    }
    this.handling(body);
    if (command === 'project_file') this.print({ fileName: body['subtask_name'] as string });
    if (command === 'gcode_file') this.print({ fileName: (body['param'] as string).split('/').pop() as string });
  }

  /** Filament and movement: a change of filament only begins, `endChange` ends it. */
  private handling(body: Record<string, unknown>): void {
    const command = body['command'];
    if (command === 'ams_change_filament') this.push({ ams_status: 0x0102 });
    if (command === 'back_to_center' || (command === 'gcode_line' && body['param'] === 'G28\n'))
      this.push({ home_flag: 7 });
    if (command === 'ams_filament_setting') this.setTray(body);
    if (command === 'gcode_line') {
      const heat = /^M(104|140) S(\d+)\n$/.exec(String(body['param']));
      if (heat) this.push({ [heat[1] === '104' ? 'nozzle_target_temper' : 'bed_target_temper']: Number(heat[2]) });
    }
    if (command === 'set_bed_temp') this.push({ bed_target_temper: body['temp'] });
    if (command === 'ams_control') this.push({ print_error: 0, ams_status: 0x0105 });
    if (command === 'ams_filament_drying') {
      const on = body['mode'] === 1;
      this.changeUnit(Number(body['ams_id']), (unit) => ({
        ...unit,
        info: String(unit['info']).replace(/.(.)$/, `${on ? 2 : 0}$1`),
        dry_time: on ? Number(body['duration']) * 60 : 0,
      }));
    }
  }

  /** The filament of this slot is in the print head now; null: nothing is. */
  endChange(slot: number | null): void {
    const ams = this.print_['ams'] as Print;
    const packed =
      slot === null ? 65535 : slot === 254 ? 0xff00 : slot >= 128 ? slot << 8 : ((slot >> 2) << 8) | (slot & 3);
    this.push({
      ams_status: 0,
      hw_switch_state: slot === null ? 0 : 1,
      ams: { ...ams, tray_now: String(slot ?? 255), tray_tar: String(slot ?? 255) },
      ...(this.print_['device'] ? { device: heads(packed) } : {}),
    });
  }

  changeUnit(id: number, change: (unit: Print) => Print): void {
    const ams = this.print_['ams'] as Print & { ams: Print[] };
    this.push({ ams: { ...ams, ams: ams.ams.map((unit) => (unit['id'] === String(id) ? change(unit) : unit)) } });
  }

  private setTray(body: Record<string, unknown>): void {
    const change = (tray: Print): Print => ({ ...tray, tray_type: body['tray_type'], tray_color: body['tray_color'] });
    if (body['ams_id'] === 255) {
      if (this.print_['vir_slot']) this.push({ vir_slot: (this.print_['vir_slot'] as Print[]).map(change) });
      else this.push({ vt_tray: change(this.print_['vt_tray'] as Print) });
      return;
    }
    this.changeUnit(Number(body['ams_id']), (unit) => ({
      ...unit,
      tray: (unit['tray'] as Print[]).map((tray) => (tray['id'] === String(body['slot_id']) ? change(tray) : tray)),
    }));
  }

  private serveCamera(socket: TLSSocket): void {
    socket.once('data', (packet: Buffer) => {
      if (!packet.equals(cameraLogin(this.accessCode))) return void socket.destroy();
      const frame = cameraFrame(FAKE_PICTURE);
      // In two pieces, as a network delivers.
      socket.write(frame.subarray(0, 10));
      setTimeout(() => socket.write(frame.subarray(10)), 10);
    });
  }
}
