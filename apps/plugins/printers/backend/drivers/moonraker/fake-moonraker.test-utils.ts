// A Moonraker for tests: the HTTP API and the websocket, in the shapes the real one answers with. It trusts nobody,
// so every request needs the API key or a one-shot token.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';
import type { PrinterState } from '../contract';
import type { FakeJob, FakePrinter } from '../testing/fake-printer';
import type { ObjectStatus } from './api-types';
import { changerObjects, runScript, type FakeChanger } from './fake-klipper.test-utils';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);
const API_KEY = 'fake-moonraker-key-0123456789';

export interface FakeMoonrakerOptions {
  light?: 'power' | 'pin' | 'none';
  webcamUrl?: string;
  filamentTotal?: number;
  changer?: FakeChanger;
  /** The highest temperatures in Klipper's configuration. */
  maxTemperatures?: { extruder: number; heater_bed: number };
  /** A second print head, which is the active one. */
  secondExtruder?: { temperature: number; max: number };
}

interface StoredFile {
  data: Buffer;
  modified: number;
}

export async function startFakeMoonraker(options: FakeMoonrakerOptions = {}) {
  const light = options.light ?? 'power';
  const files = new Map<string, StoredFile>();
  const jobs = new Map<string, FakeJob>();
  const tokens = new Set<string>();
  const sockets = new Set<Socket>();
  const subscribers = new Set<WebSocket>();
  const requests: { method: string; path: string; apiKey: string | null }[] = [];
  let klippy = 'ready';
  let reason = 'MCU shutdown: Timer too close\nMore text';
  let lightOn = false;
  let redirect: string | null = null;
  let webcamUrl = options.webcamUrl;
  let port = 0;
  const scripts: string[] = [];
  /** How long a script takes, and what becomes of it: `ignored` is logged and answered as if all were well. */
  let scriptMs = 0;
  let scriptResult: 'done' | 'ignored' | 'refused' = 'done';

  const objects: ObjectStatus = {
    print_stats: {
      filename: '',
      state: 'standby',
      message: '',
      print_duration: 0,
      total_duration: 0,
      filament_used: 0,
    },
    virtual_sdcard: { progress: 0, is_active: false },
    display_status: { progress: 0, message: null },
    extruder: { temperature: 21.5, target: 0 },
    heater_bed: { temperature: 21.3, target: 0 },
    toolhead: { extruder: 'extruder', homed_axes: '' },
    pause_resume: { is_paused: false },
    'temperature_sensor chamber_temp': { temperature: 25 },
    ...(light === 'pin' ? { 'output_pin caselight': { value: 0 } } : {}),
    ...(options.secondExtruder
      ? {
          extruder1: { temperature: options.secondExtruder.temperature, target: 0 },
          toolhead: { extruder: 'extruder1', homed_axes: '' },
        }
      : {}),
    ...changerObjects(options.changer ?? 'none'),
  };

  const broadcast = (method: string, params?: unknown[]) => {
    for (const client of subscribers)
      if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ jsonrpc: '2.0', method, params }));
  };

  /** Changes fields and tells the subscribers only those, as Klipper does. */
  const change = (patch: ObjectStatus) => {
    const delta: ObjectStatus = {};
    for (const [name, fields] of Object.entries(patch)) {
      const changed = Object.entries(fields).filter(([key, value]) => objects[name]?.[key] !== value);
      if (!changed.length) continue;
      delta[name] = Object.fromEntries(changed);
      objects[name] = { ...objects[name], ...delta[name] };
    }
    if (Object.keys(delta).length) broadcast('notify_status_update', [delta, Date.now() / 1000]);
  };

  const print = (job: FakeJob) => {
    jobs.set(job.fileName, job);
    change({
      print_stats: { filename: job.fileName, state: 'printing', message: '', print_duration: 1, filament_used: 1 },
      virtual_sdcard: { progress: 0, is_active: true },
      display_status: { progress: 0 },
      extruder: { temperature: 210, target: 210 },
      heater_bed: { temperature: 60, target: 60 },
      pause_resume: { is_paused: false },
    });
  };

  const active = () => ['printing', 'paused'].includes(String(objects.print_stats.state));

  const end = (state: string, message = '') =>
    change({
      print_stats: { state, message },
      virtual_sdcard: { is_active: false },
      extruder: { target: 0 },
      heater_bed: { target: 0 },
      pause_resume: { is_paused: false },
    });

  const metadataOf = (name: string) => {
    const job = jobs.get(name);
    if (!job && !files.has(name)) return null;
    return {
      filename: name,
      estimated_time: job?.durationSeconds ?? 1800,
      filament_total: options.filamentTotal ?? 10_000,
      filament_weight_total: job?.grams ?? 30,
      filament_type: 'PLA;PETG',
      slicer: 'PrusaSlicer',
    };
  };

  const webcams = () => [
    {
      name: 'cam',
      enabled: true,
      snapshot_url: webcamUrl ?? `http://localhost:${port}/webcam/?action=snapshot`,
      stream_url: '/webcam/?action=stream',
    },
  ];

  const send = (response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    response.end(JSON.stringify(body));
  };
  const ok = (response: ServerResponse, result: unknown) => send(response, 200, { result });
  const no = (response: ServerResponse, status: number, message: string) =>
    send(response, status, { error: { code: status, message } });

  const readBody = async (request: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  };

  const upload = async (request: IncomingMessage, response: ServerResponse) => {
    const body = await readBody(request);
    const boundary = `--${(request.headers['content-type'] ?? '').split('boundary=')[1]}`;
    let start = body.indexOf(boundary);
    while (start >= 0) {
      const next = body.indexOf(boundary, start + boundary.length);
      if (next < 0) break;
      const part = body.subarray(start + boundary.length + 2, next - 2);
      const split = part.indexOf('\r\n\r\n');
      const name = /filename="([^"]*)"/.exec(part.subarray(0, split).toString('utf8'))?.[1];
      if (name) {
        const data = part.subarray(split + 4);
        files.set(name, { data, modified: Date.now() / 1000 });
        return send(response, 201, {
          item: { path: name, root: 'gcodes', modified: Date.now() / 1000, size: data.length, permissions: 'rw' },
          print_started: false,
          print_queued: false,
          action: 'create_file',
        });
      }
      start = next;
    }
    return no(response, 400, 'no file');
  };

  const printCommand = (command: string, name: string, response: ServerResponse) => {
    const state = objects.print_stats.state;
    if (klippy !== 'ready') return no(response, 503, 'Klippy host not connected');
    if (command === 'start') {
      if (active() || !files.has(name)) return no(response, 400, 'cannot start');
      print({ fileName: name });
    } else if (command === 'pause' && state === 'printing')
      change({ print_stats: { state: 'paused' }, pause_resume: { is_paused: true } });
    else if (command === 'resume' && state === 'paused')
      change({ print_stats: { state: 'printing' }, pause_resume: { is_paused: false } });
    else if (command === 'cancel' && active()) end('cancelled');
    else return no(response, 400, `${command} is not possible`);
    return ok(response, 'ok');
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://fake');
    const key = request.headers['x-api-key'];
    requests.push({
      method: request.method ?? '',
      path: url.pathname,
      apiKey: typeof key === 'string' ? key : null,
    });
    if (redirect) return send(response, 302, {}, { Location: redirect });
    if (url.pathname.startsWith('/webcam/')) {
      response.writeHead(200, { 'Content-Type': 'image/jpeg' });
      return response.end(JPEG);
    }
    if (key !== API_KEY) return no(response, 401, 'Unauthorized');
    const route = `${request.method} ${url.pathname}`;
    if (route === 'GET /server/info')
      return ok(response, { klippy_connected: klippy !== 'disconnected', klippy_state: klippy });
    if (route === 'GET /printer/info')
      return ok(response, {
        state: klippy,
        state_message: klippyMessage(),
        hostname: 'voron',
        software_version: 'v0.12',
      });
    if (route === 'GET /machine/system_info')
      return ok(response, {
        system_info: {
          cpu_info: { serial_number: 'b898bdb4' },
          network: { wlan0: { mac_address: 'b8:27:eb:00:11:22', ip_addresses: [] } },
        },
      });
    if (route === 'GET /access/oneshot_token') {
      const token = `T${tokens.size}TOKEN`;
      tokens.add(token);
      return ok(response, token);
    }
    if (route === 'GET /printer/objects/query') {
      const { extruder, heater_bed: bed } = options.maxTemperatures ?? { extruder: 290, heater_bed: 120 };
      const second = options.secondExtruder ? { extruder1: { max_temp: options.secondExtruder.max } } : {};
      const settings = { extruder: { max_temp: extruder }, heater_bed: { max_temp: bed }, ...second };
      const names = [...url.searchParams.keys()];
      return ok(response, {
        status: Object.fromEntries(
          names.map((name) => [name, name === 'configfile' ? { settings } : (objects[name] ?? {})]),
        ),
      });
    }
    if (route === 'GET /machine/device_power/devices')
      return light === 'power'
        ? ok(response, { devices: [{ device: 'case_light', status: lightOn ? 'on' : 'off', type: 'gpio' }] })
        : no(response, 404, 'Not Found');
    if (route === 'POST /machine/device_power/device') {
      const device = url.searchParams.get('device') ?? '';
      lightOn = url.searchParams.get('action') === 'on';
      broadcast('notify_power_changed', [{ device, status: lightOn ? 'on' : 'off' }]);
      return ok(response, { [device]: lightOn ? 'on' : 'off' });
    }
    if (route === 'GET /server/webcams/list') return ok(response, { webcams: webcams() });
    if (route === 'GET /server/files/list')
      return ok(
        response,
        [...files].map(([path, file]) => ({
          path,
          modified: file.modified,
          size: file.data.length,
          permissions: 'rw',
        })),
      );
    if (route === 'GET /server/files/metadata') {
      const value = metadataOf(url.searchParams.get('filename') ?? '');
      return value ? ok(response, value) : no(response, 404, 'Metadata not available');
    }
    if (route === 'POST /server/files/upload') return upload(request, response);
    if (request.method === 'DELETE' && url.pathname.startsWith('/server/files/gcodes/')) {
      const name = decodeURIComponent(url.pathname.slice('/server/files/gcodes/'.length));
      return files.delete(name)
        ? ok(response, { item: { path: name, root: 'gcodes' }, action: 'delete_file' })
        : no(response, 404, 'File not found');
    }
    const command = /^\/printer\/print\/(start|pause|resume|cancel)$/.exec(url.pathname)?.[1];
    if (command && request.method === 'POST')
      return printCommand(command, url.searchParams.get('filename') ?? '', response);
    if (route === 'POST /printer/gcode/script') {
      const script = url.searchParams.get('script') ?? '';
      scripts.push(script);
      if (scriptMs) await new Promise((resolve) => setTimeout(resolve, scriptMs));
      if (scriptResult === 'ignored') return ok(response, 'ok');
      const changes = scriptResult === 'refused' ? null : runScript(objects, script);
      if (!changes) return no(response, 400, 'Unknown command');
      if (changes['output_pin caselight']) lightOn = changes['output_pin caselight']['value'] === 1;
      change(changes);
      return ok(response, 'ok');
    }
    return no(response, 404, 'Not Found');
  };

  const klippyMessage = () => (klippy === 'ready' ? 'Printer is ready' : reason);

  const rpc = (socket: WebSocket, data: string) => {
    const message = JSON.parse(data) as { id: number; method: string; params?: { objects?: Record<string, unknown> } };
    const answer = (result: unknown) => socket.send(JSON.stringify({ jsonrpc: '2.0', result, id: message.id }));
    switch (message.method) {
      case 'server.info':
        return answer({ klippy_connected: klippy !== 'disconnected', klippy_state: klippy });
      case 'printer.info':
        return answer({ state: klippy, state_message: klippyMessage(), hostname: 'voron' });
      case 'printer.objects.list':
        return answer({ objects: Object.keys(objects) });
      case 'printer.objects.subscribe': {
        subscribers.add(socket);
        const wanted = Object.keys(message.params?.objects ?? {});
        return answer({
          eventtime: Date.now() / 1000,
          status: Object.fromEntries(wanted.map((name) => [name, objects[name] ?? {}])),
        });
      }
      default:
        return socket.send(
          JSON.stringify({ jsonrpc: '2.0', error: { code: -32601, message: 'Method not found' }, id: message.id }),
        );
    }
  };

  let server: Server;
  let listening = false;
  const websockets = new WebSocketServer({ noServer: true });
  const listen = async () => {
    if (listening) return;
    listening = true;
    server = createServer((request, response) => {
      handle(request, response).catch(() => response.destroy());
    });
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
    });
    server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url ?? '/', 'http://fake');
      if (url.pathname !== '/websocket' || !tokens.delete(url.searchParams.get('token') ?? '')) {
        socket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      websockets.handleUpgrade(request, socket, head, (client) => {
        client.on('message', (data) => rpc(client, String(data)));
        client.on('close', () => subscribers.delete(client));
      });
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;
  };
  const shut = async () => {
    listening = false;
    for (const socket of sockets) socket.destroy();
    subscribers.clear();
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  await listen();

  const config = {
    host: '127.0.0.1',
    port,
    options: {},
    secrets: { apiKey: API_KEY },
    pinnedCertificate: null,
  };
  const states: Record<string, PrinterState> = {
    standby: 'idle',
    printing: 'printing',
    paused: 'paused',
    complete: 'finished',
    cancelled: 'cancelled',
    error: 'failed',
  };

  return {
    config,
    wrongConfig: { ...config, secrets: { apiKey: 'wrong-key-9876543210' } },
    serial: 'b898bdb4',
    requests,
    scripts,
    /** How the next scripts go. */
    script(result: typeof scriptResult, ms = 0) {
      scriptResult = result;
      scriptMs = ms;
    },
    print,
    change,
    progress(percent: number) {
      const share = percent / 100;
      change({
        virtual_sdcard: { progress: share },
        display_status: { progress: share },
        print_stats: { print_duration: 1 + share * 100, filament_used: share * (options.filamentTotal ?? 10_000) },
      });
    },
    finish() {
      change({ virtual_sdcard: { progress: 1 }, display_status: { progress: 1 } });
      end('complete');
    },
    fail: () => end('error', 'Extruder not hot enough'),
    /** Klipper stops (`shutdown`), goes away or comes back, while Moonraker keeps running. */
    klippy(state: 'ready' | 'shutdown' | 'disconnected', message = reason) {
      klippy = state;
      reason = message;
      broadcast(`notify_klippy_${state}`);
    },
    redirectTo: (url: string | null) => {
      redirect = url;
    },
    webcam: (url: string) => {
      webcamUrl = url;
    },
    /** Sends raw text to every subscriber. */
    raw: (text: string) => {
      for (const client of subscribers) client.send(text);
    },
    dropConnections: () => {
      for (const socket of sockets) socket.destroy();
    },
    async setOffline(offline: boolean) {
      if (offline) await shut();
      else await listen();
    },
    state: (): PrinterState => (klippy === 'ready' ? states[String(objects.print_stats.state)] : 'error'),
    files: () => [...files.keys()],
    light: () => (light === 'none' ? null : lightOn),
    stop: shut,
  } satisfies FakePrinter & Record<string, unknown>;
}

export type FakeMoonraker = Awaited<ReturnType<typeof startFakeMoonraker>>;
