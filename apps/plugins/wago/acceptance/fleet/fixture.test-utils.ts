import type { MqttClient } from 'mqtt';
import { type Server, type Socket, createServer } from 'node:net';
import { join } from 'node:path';
import 'reflect-metadata';
import type { WagoTestStorage } from '../../backend/storage/testing';
import { DeviceFlowRig } from '../../../../api/src/devices/testing/device-flow-rig.test-fixture';
import { WagoDeviceProvider } from '../../backend/devices/device-provider.service';
import { WagoLiveState } from '../../backend/devices/live/live-state.service';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { WagoService } from '../../backend/controllers/service';
import { WagoRuntime, type Snapshot, validateSnapshot } from '../../cc100-runtime/src/runtime';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { writeFile } from 'node:fs/promises';
import { validateSnapshot as validateBackend } from '../../backend/configuration/model';

export const temporary = process.env.WAGO_FLEET_TEMP ?? '';
export const prefix = `fixture/${randomUUID()}`;
export const hardwareId = 'production-fleet-fixture';
export const base = `${prefix}/v1/controllers/${hardwareId}`;
export type Wire = {
  topic: string;
  payload: Buffer;
  body: {
    id: string;
    expiresAt: string;
    channelId: string;
    streamId: string;
    sequence: number;
    status: string;
    inputs?: Record<string, boolean>;
  };
};
/** A step of a flow that is over, with its result. */
export type Step = { flow: string; step: 'start' | 'read' | 'wait' | 'control'; result: Record<string, unknown> };
export const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export function required<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) throw new Error('Expected fixture evidence is missing');
  return value;
}
export async function eventually(assertion: () => void | Promise<void>, timeout = 6000): Promise<void> {
  const deadline = Date.now() + timeout;
  let last: unknown;
  do {
    try {
      await assertion();
      return;
    } catch (error) {
      last = error;
    }
    await delay(20);
  } while (Date.now() < deadline);
  throw last;
}

export class FleetFixtureState {
  storage!: WagoTestStorage;
  runtime!: WagoRuntime;
  backend!: WagoService;
  live!: WagoLiveState;
  provider!: WagoDeviceProvider;
  rig!: DeviceFlowRig;
  deviceClient!: MqttClient;
  backendClient!: MqttClient;
  observer!: MqttClient;
  server!: Server;
  snapshot!: Snapshot;
  controllerId!: number;
  modbusRaw = 12.375;
  holdAcknowledgement = false;
  heldAcknowledgement!: { topic: string; payload: unknown; release: () => Promise<void> } | undefined;
  sockets = new Set<Socket>();
  messages: Wire[] = [];
  processedAcknowledgements = new Set<string>();
  errors: unknown[] = [];
  warnings: string[] = [];
  steps: Step[] = [];
  modbusRequests: Buffer[] = [];
  din = join(temporary ?? '', 'din');
  dout = join(temporary ?? '', 'dout');
  statePath = join(temporary ?? '', 'runtime.json');
  query = (channelId: string, category = 'state') => ({ controllerId: this.controllerId, channelId, category });
  completed = (flow: string, step: Step['step']) =>
    this.steps.filter((entry) => entry.flow === flow && entry.step === step).map(({ result }) => result);
  wire = (suffix: string) => this.messages.filter((message) => message.topic === `${base}/${suffix}`);
  /** What the channel says now, and whether it counts. */
  known = (channelId: string, category = 'state') => {
    const sample = this.live.read(this.query(channelId, category));
    return sample && { value: sample.value, ...this.live.freshness(sample) };
  };

  /** A flow: a change of the source starts it, it reads the source, waits for it, then turns the output on. */
  async flow(id: string, source: { part: string; state: string }, condition: object, output: string): Promise<void> {
    const device = { provider: 'wago', deviceId: String(this.controllerId) };
    const done = (step: Step['step'], result: object) => this.steps.push({ flow: id, step, result: { ...result } });
    this.rig.run = async ({ nodeId, result }) => {
      if (nodeId !== id) return;
      done('start', result);
      done('read', await this.rig.reads.read({ ...device, ...source }));
      done('wait', await this.rig.waits.wait({ ...device, ...source, ...condition, timeout: 4 }));
      const control = { ...device, parts: [output], action: 'set', arg_value: true };
      const run = { nodeId: id, runId: randomUUID(), compile: (template: string) => template, scope: null };
      done('control', await this.rig.controls.control(control, run));
    };
    this.rig.addNode(ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED, { ...device, ...source }, id);
    await this.rig.save();
  }

  async endFlows(): Promise<void> {
    this.rig.nodes.splice(0);
    await this.rig.save();
  }
}

export async function prepareFleetHardware(state: FleetFixtureState): Promise<string> {
  const url = process.env.WAGO_FLEET_MQTT_URL;
  if (!temporary || !url || !/^mqtt:\/\/127\.0\.0\.1:\d+$/.test(url))
    throw new Error(
      'Run node apps/plugins/wago/scripts/test-production-fleet.mjs; only a runner-owned loopback broker is allowed',
    );
  jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'error').mockImplementation((error) => state.errors.push(error));
  await writeFile(state.din, '0');
  await writeFile(state.dout, '8'); // DO4 is unrelated to either flow and must survive read/modify/write.
  state.server = createServer((socket) => {
    state.sockets.add(socket);
    socket.on('close', () => state.sockets.delete(socket));
    socket.on('error', (error) => state.errors.push(error));
    let pending = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 7 && pending.length >= 6 + pending.readUInt16BE(4)) {
        const length = 6 + pending.readUInt16BE(4);
        const request = Buffer.from(pending.subarray(0, length));
        pending = pending.subarray(length);
        state.modbusRequests.push(request);
        // Explicit fixture map: unit 7, FC03, zero-based register 12, IEEE float32.
        if (request[6] !== 7 || request[7] !== 3 || request.readUInt16BE(8) !== 12 || request.readUInt16BE(10) !== 2) {
          state.errors.push(new Error(`Unexpected Modbus request ${request.toString('hex')}`));
          socket.destroy();
          return;
        }
        const response = Buffer.alloc(13);
        request.copy(response, 0, 0, 7);
        response.writeUInt16BE(7, 4);
        response[7] = 3;
        response[8] = 4;
        response.writeFloatBE(state.modbusRaw, 9);
        socket.end(response);
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    state.server.once('error', reject);
    state.server.listen(0, '127.0.0.1', resolve);
  });
  const address = state.server.address();
  if (!address || typeof address === 'string') throw new Error('Missing loopback Modbus port');
  state.snapshot = {
    version: 1,
    physicalPoints: [
      { id: 'di1', hardwareProfile: '751-9301', channel: 4 },
      { id: 'do1', hardwareProfile: '751-9301', channel: 0 },
      { id: 'do2', hardwareProfile: '751-9301', channel: 1 },
      { id: 'meter', hardwareProfile: 'modbus', channel: 0, modbus: { deviceId: 'meter', measurementId: 'power' } },
    ],
    logicalChannels: [
      {
        id: 'input',
        physicalPointId: 'di1',
        profile: 'generic-monitored-input',
        capabilities: ['input'],
        disconnectPolicy: { mode: 'hold' },
      },
      {
        id: 'input-load',
        physicalPointId: 'do1',
        profile: 'generic-digital-output',
        capabilities: ['output'],
        disconnectPolicy: { mode: 'hold' },
      },
      {
        id: 'meter-load',
        physicalPointId: 'do2',
        profile: 'generic-digital-output',
        capabilities: ['output'],
        disconnectPolicy: { mode: 'hold' },
      },
      {
        id: 'power',
        physicalPointId: 'meter',
        profile: 'generic-monitored-input',
        capabilities: ['input', 'measurement'],
        disconnectPolicy: { mode: 'hold' },
        measurement: { unit: 'watt', scale: 1, offset: 0, kind: 'live' },
      },
    ],
    modbus: {
      connections: [
        {
          id: 'tcp',
          transport: 'tcp',
          host: '127.0.0.1',
          port: address.port,
          timeoutMs: 1000,
          reconnectMs: 0,
          queueLimit: 4,
        },
      ],
      devices: [
        {
          id: 'meter',
          name: 'Loopback fixture only',
          connectionId: 'tcp',
          unitId: 7,
          profileId: 'fixture-map',
          profileVersion: 1,
        },
      ],
      profiles: [
        {
          id: 'fixture-map',
          name: 'Unqualified fixture register map',
          version: 1,
          actions: [],
          measurements: [
            {
              id: 'power',
              name: 'Power',
              functionCode: 3,
              address: 12,
              addressBase: 0,
              dataType: 'float32',
              byteOrder: 'big',
              wordOrder: 'big',
              scale: 1,
              offset: 0,
              unit: 'watt',
              kind: 'live',
              pollIntervalMs: 100,
            },
          ],
        },
      ],
    },
  };
  expect(validateSnapshot(state.snapshot)).toEqual([]);
  expect(validateBackend(state.snapshot)).toEqual([]);

  return url;
}
