// An OctoPrint for tests: the REST API and SockJS's websocket, in the shapes OctoPrint 2.0 answers with.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';
import type { PrinterState } from '../contract';
import type { FakeJob, FakePrinter } from '../testing/fake-printer';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);
const API_KEY = 'fake-octoprint-key-0123456789';
const UUID = '0b10136d-eae7-43ab-ac8f-b7b44c12aef1';

export interface FakeOctoPrintOptions {
  permissions?: string[];
  snapshotUrl?: string;
  /** False: the websocket is refused, as behind a proxy that does not pass it. */
  push?: boolean;
  /** Print heads. */
  tools?: number;
}

interface StoredFile {
  data: Buffer;
  date: number;
}

export async function startFakeOctoPrint(options: FakeOctoPrintOptions = {}) {
  const files = new Map<string, StoredFile>();
  const jobs = new Map<string, FakeJob>();
  const sockets = new Set<Socket>();
  const clients = new Set<WebSocket>();
  const requests: { method: string; path: string; apiKey: string | null }[] = [];
  const keyRequests = new Map<string, 'pending' | 'granted' | 'denied'>();
  let snapshotUrl = options.snapshotUrl;
  let redirect: string | null = null;
  let port = 0;

  let printing: 'no' | 'printing' | 'paused' = 'no';
  let last: PrinterState = 'idle';
  let connected = true;
  let file: string | null = null;
  let completion: number | null = null;
  let temperature = { tool0: { actual: 21.5, target: 0 }, bed: { actual: 21.3, target: 0 } };
  const more = Object.fromEntries(
    Array.from({ length: (options.tools ?? 1) - 1 }, (_, index) => [`tool${index + 1}`, { actual: 21, target: 0 }]),
  );
  /** What was asked of the print head, tools, bed and as G-code. */
  const handled: { path: string; body: Record<string, unknown> }[] = [];

  const stateInfo = () => ({
    text: !connected
      ? 'Offline'
      : printing === 'printing'
        ? 'Printing'
        : printing === 'paused'
          ? 'Paused'
          : 'Operational',
    error: '',
    flags: {
      operational: connected,
      printing: printing === 'printing',
      cancelling: false,
      pausing: false,
      paused: printing === 'paused',
      resuming: false,
      finishing: false,
      closedOrError: !connected,
      error: false,
      ready: connected && printing === 'no',
    },
  });

  const jobInfo = () => ({
    file: {
      name: file,
      display: file,
      path: file,
      origin: file ? 'local' : null,
      size: file ? (files.get(file)?.data.length ?? 1000) : null,
    },
    filament: file ? { tool0: { length: 1500, volume: 3.6, weight: jobs.get(file)?.grams ?? null } } : null,
    estimatedPrintTime: file ? (jobs.get(file)?.durationSeconds ?? 600) : null,
  });

  const progressInfo = () => ({
    completion,
    printTime: completion === null ? null : Math.round(completion * 6),
    printTimeLeft: completion === null ? null : Math.round((100 - completion) * 6),
  });

  const emit = (message: Record<string, unknown>) => {
    for (const client of clients) if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(message));
  };
  const current = (type = 'current') => ({
    [type]: {
      state: stateInfo(),
      job: jobInfo(),
      progress: progressInfo(),
      temps: [
        { time: Math.round(Date.now() / 1000), ...temperature, ...more, chamber: { actual: null, target: null } },
      ],
      logs: [],
      messages: [],
    },
  });
  const push = () => emit(current());
  const event = (type: string, payload: Record<string, unknown> = {}) =>
    emit({ event: { type, payload: { name: file, path: file, origin: 'local', ...payload } } });

  const print = (job: FakeJob) => {
    jobs.set(job.fileName, job);
    file = job.fileName;
    printing = 'printing';
    completion = 0;
    temperature = { tool0: { actual: 210, target: 210 }, bed: { actual: 60, target: 60 } };
    event('PrintStarted');
    push();
  };

  const end = (state: 'finished' | 'cancelled' | 'failed', events: boolean) => {
    printing = 'no';
    last = state;
    completion = state === 'finished' ? 100 : null;
    temperature = { tool0: { actual: 200, target: 0 }, bed: { actual: 59, target: 0 } };
    if (events) {
      if (state === 'finished') event('PrintDone');
      else {
        if (state === 'cancelled') event('PrintCancelled');
        event('PrintFailed', { reason: state === 'cancelled' ? 'cancelled' : 'error' });
      }
    }
    push();
  };

  const send = (response: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) => {
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const no = (response: ServerResponse, status: number, error: string) => send(response, status, { error });

  const readBody = async (request: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  };

  const fileEntry = (path: string, stored: StoredFile) => ({
    name: path.split('/').pop(),
    display: path.split('/').pop(),
    path,
    type: 'machinecode',
    typePath: ['machinecode', 'gcode'],
    origin: 'local',
    size: stored.data.length,
    date: stored.date,
    gcodeAnalysis: {
      estimatedPrintTime: jobs.get(path)?.durationSeconds ?? 600,
      filament: { tool0: { length: 1500, volume: 0 } },
    },
  });

  /** Folders nest their files, as OctoPrint answers with `recursive=true`. */
  const listing = () => {
    const root: unknown[] = [];
    const folders = new Map<string, unknown[]>();
    for (const [path, stored] of files) {
      const slash = path.lastIndexOf('/');
      if (slash < 0) root.push(fileEntry(path, stored));
      else {
        const folder = path.slice(0, slash);
        if (!folders.has(folder)) {
          folders.set(folder, []);
          root.push({ name: folder, path: folder, type: 'folder', children: folders.get(folder) });
        }
        folders.get(folder)?.push(fileEntry(path, stored));
      }
    }
    return root;
  };

  const upload = async (request: IncomingMessage, response: ServerResponse) => {
    const body = await readBody(request);
    const boundary = `--${(request.headers['content-type'] ?? '').split('boundary=')[1]}`;
    const head = body.indexOf('\r\n\r\n');
    const name = /filename="([^"]*)"/.exec(body.subarray(0, head).toString('utf8'))?.[1];
    if (!name) return no(response, 400, 'No file to upload');
    const data = body.subarray(head + 4, body.indexOf(`\r\n${boundary}`, head));
    files.set(name, { data, date: Math.round(Date.now() / 1000) });
    return send(response, 201, { done: true, files: { local: { name, path: name, origin: 'local' } } });
  };

  const jobCommand = (command: string, action: string | undefined, response: ServerResponse) => {
    if (!connected || printing === 'no') return no(response, 409, 'Printer is neither printing nor paused');
    if (command === 'cancel') end('cancelled', true);
    else {
      printing = action === 'pause' ? 'paused' : 'printing';
      event(action === 'pause' ? 'PrintPaused' : 'PrintResumed');
      push();
    }
    return send(response, 204);
  };

  const appKeys = async (request: IncomingMessage, response: ServerResponse, path: string) => {
    if (path === '/plugin/appkeys/probe') return send(response, 204);
    if (path === '/plugin/appkeys/request' && request.method === 'POST') {
      const token = `token${keyRequests.size}_-x`;
      keyRequests.set(token, 'pending');
      const base = `http://${request.headers.host}`;
      return send(
        response,
        201,
        { app_token: token, auth_dialog: `${base}/plugin/appkeys/auth/${token}` },
        { Location: `${base}/plugin/appkeys/request/${token}` },
      );
    }
    const decision = keyRequests.get(path.split('/').pop() ?? '');
    if (decision === 'granted') return send(response, 200, { api_key: API_KEY });
    return decision === 'pending' ? send(response, 202, {}) : no(response, 404, 'Not found');
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://fake');
    const path = decodeURIComponent(url.pathname);
    const key = request.headers['x-api-key'];
    requests.push({ method: request.method ?? '', path, apiKey: typeof key === 'string' ? key : null });
    if (redirect) return send(response, 302, {}, { Location: redirect });
    if (path.startsWith('/webcam')) {
      response.writeHead(200, { 'Content-Type': 'image/jpeg' });
      return response.end(JPEG);
    }
    if (path.startsWith('/plugin/appkeys/')) return appKeys(request, response, path);
    if (key !== API_KEY) return no(response, 403, "You don't have the permission to access the requested resource.");
    const route = `${request.method} ${path}`;
    const permissions = options.permissions ?? ['STATUS', 'PRINT', 'FILES_UPLOAD', 'FILES_LIST'];
    if (route === 'GET /api/version')
      return send(response, 200, { api: '0.1', server: '2.0.2', text: 'OctoPrint 2.0.2' });
    if (route === 'GET /api/currentuser') return send(response, 200, { name: 'jan', groups: [], permissions });
    if (route === 'POST /api/login') return send(response, 200, { name: 'jan', session: 'SESSION123', permissions });
    if (route === 'GET /api/settings')
      return send(response, 200, {
        appearance: { name: 'Prusa i3' },
        plugins: { discovery: { upnpUuid: UUID } },
        webcam: { webcamEnabled: true, snapshotUrl: snapshotUrl ?? `http://localhost:${port}/webcam/?action=snapshot` },
      });
    if (route === 'GET /api/printerprofiles')
      return send(response, 200, { profiles: { _default: { current: true, model: 'i3 MK3' } } });
    if (route === 'GET /api/job')
      return send(response, 200, { job: jobInfo(), progress: progressInfo(), state: stateInfo().text });
    if (route === 'GET /api/printer')
      return connected
        ? send(response, 200, { state: stateInfo(), temperature: { ...temperature, ...more } })
        : no(response, 409, 'Printer is not operational');
    if (route === 'POST /api/job') {
      const body = JSON.parse((await readBody(request)).toString()) as { command: string; action?: string };
      return jobCommand(body.command, body.action, response);
    }
    if (/^POST \/api\/printer\/(printhead|tool|bed|command)$/.test(route)) {
      if (!permissions.includes('CONTROL')) return no(response, 403, 'No permission');
      if (!connected || printing === 'printing') return no(response, 409, 'Printer is printing');
      const body = JSON.parse((await readBody(request)).toString()) as Record<string, unknown>;
      handled.push({ path, body });
      if (body['command'] === 'target') {
        const targets = body['targets'] as { tool0: number } | undefined;
        temperature = {
          tool0: { ...temperature.tool0, ...(targets ? { target: targets.tool0 } : {}) },
          bed: { ...temperature.bed, ...(targets ? {} : { target: Number(body['target']) }) },
        };
        push();
      }
      return send(response, 204);
    }
    if (route === 'GET /api/files/local') return send(response, 200, { files: listing() });
    if (route === 'POST /api/files/local') return upload(request, response);
    if (path.startsWith('/api/files/local/')) {
      const name = path.slice('/api/files/local/'.length);
      const stored = files.get(name);
      if (!stored) return no(response, 404, 'File not found');
      if (request.method === 'GET') return send(response, 200, fileEntry(name, stored));
      if (request.method === 'DELETE') {
        if (printing !== 'no' && file === name) return no(response, 409, 'Trying to delete a file that is in use');
        files.delete(name);
        return send(response, 204);
      }
      const body = JSON.parse((await readBody(request)).toString()) as { command: string; print?: boolean };
      if (body.command !== 'select') return no(response, 400, 'Unknown command');
      if (body.print && (printing !== 'no' || !connected)) return no(response, 409, 'Printer is busy');
      if (body.print) print({ fileName: name });
      return send(response, 204);
    }
    return no(response, 404, 'Not found');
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
      if (request.url !== '/sockjs/websocket' || options.push === false) {
        socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      websockets.handleUpgrade(request, socket, head, (client) => {
        client.send(JSON.stringify({ connected: { version: '2.0.2' } }));
        client.on('message', (data) => {
          const message = JSON.parse(String(data)) as { auth?: string };
          // Without a session OctoPrint sends no status to the socket.
          if (message.auth !== 'jan:SESSION123') return;
          clients.add(client);
          client.send(JSON.stringify(current('history')));
        });
        client.on('close', () => clients.delete(client));
      });
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;
  };
  const shut = async () => {
    listening = false;
    for (const socket of sockets) socket.destroy();
    clients.clear();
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

  return {
    config,
    wrongConfig: { ...config, secrets: { apiKey: 'wrong-key-9876543210' } },
    serial: UUID,
    apiKey: API_KEY,
    requests,
    handled,
    print,
    progress(percent: number) {
      completion = percent;
      push();
    },
    finish: () => end('finished', true),
    fail: () => end('failed', true),
    /** Ends the job without any event, as when the connection missed it. */
    endSilently: (state: 'finished' | 'cancelled') => end(state, false),
    /** The serial connection between OctoPrint and the printer. */
    connectPrinter(on: boolean) {
      connected = on;
      printing = 'no';
      push();
    },
    decide(decision: 'granted' | 'denied') {
      for (const token of keyRequests.keys()) keyRequests.set(token, decision);
    },
    redirectTo: (url: string | null) => {
      redirect = url;
    },
    webcam: (url: string) => {
      snapshotUrl = url;
    },
    raw: (text: string) => {
      for (const client of clients) client.send(text);
    },
    async setOffline(offline: boolean) {
      if (offline) await shut();
      else await listen();
    },
    state: (): PrinterState => (!connected ? 'error' : printing === 'no' ? last : printing),
    files: () => [...files.keys()],
    light: () => null,
    stop: shut,
  } satisfies FakePrinter & Record<string, unknown>;
}

export type FakeOctoPrint = Awaited<ReturnType<typeof startFakeOctoPrint>>;
