import type { StoppedFlowRecord } from '@attraccess/application-models';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider, plugDescription } from '../../../devices/testing/fake-device-provider.test-fixture';
import { EncryptionService } from '../../../encryption/encryption.service';
import { FakeFlowGraphStore, FakeFlowResourceDirectory } from '../fixtures/fake-flow-graph-store.test-fixture';
import { flowsOfResource, GLOBAL_FLOWS, NamedFlowsService } from '../named-flows.service';
import { ResourceFlowsService } from '../resource-flows.service';
import { FlowRepairService } from './flow-repair.service';
import { noFlowEditSessions } from '../edit-session/no-edit-mode.test-fixture';

const ACTOR = { id: 1, authenticationMethod: 'session' } as const;
const encryption = new EncryptionService(new ConfigService({ app: { AUTH_SESSION_SECRET: 'a secret of this test' } }));

const canvas = {
  nodes: [
    {
      id: 'h',
      type: 'output.http.sendRequest',
      position: { x: 0, y: 0 },
      data: {
        url: 'http://me:geheim@host/x?token=geheim&a=1',
        headers: { Authorization: 'geheim' },
        body: '{"password": "geheim", "state": "on {{user.id}}"}',
      },
    },
  ],
  edges: [{ id: 'e', source: 'h', sourceHandle: 'output', target: 'h', targetHandle: 'input' }],
};
const stopped: StoppedFlowRecord = {
  stoppedAt: '2026-12-01T10:00:00.000Z',
  canvas: encryption.encrypt(JSON.stringify(canvas)),
  problems: [
    {
      nodeId: 'h',
      nodeName: null,
      nodeType: 'output.http.sendRequest',
      field: 'body',
      expression: 'this',
      code: 'dynamic_template',
      details: { name: 'this' },
    },
  ],
  receivers: [],
  deviceNodes: [],
};

describe('FlowRepairService', () => {
  let graph: FakeFlowGraphStore;
  let rig: DeviceFlowRig;
  let repairs: FlowRepairService;
  const owner = flowsOfResource(1);

  beforeEach(() => {
    graph = new FakeFlowGraphStore();
    const directory = new FakeFlowResourceDirectory();
    directory.addResource(1);
    graph.addFlow({ name: 'Laser', scope: 'resource', resourceId: 1, stopped: { stoppedAt: 'x', problemCount: 1 } });
    graph.stopped.set(1, stopped);
    graph.addFlow({ name: 'Fine', scope: 'resource', resourceId: 1 });
    rig = new DeviceFlowRig();
    const rules = new ResourceFlowsService(graph, directory, rig.schemas);
    const flows = new NamedFlowsService(
      graph,
      rules,
      { record: jest.fn() } as never,
      directory,
      new EventEmitter2(),
      encryption,
      noFlowEditSessions(),
    );
    repairs = new FlowRepairService(flows, rules, graph, encryption, rig.registry);
  });
  afterEach(() => rig.stop());

  it('shows the old flow with every login masked', async () => {
    const { stoppedAt, document, problems } = await repairs.get(owner, 1);
    expect(stoppedAt).toBe(stopped.stoppedAt);
    expect(problems).toEqual(stopped.problems);
    expect(document).not.toContain('geheim');
    expect(JSON.parse(document)).toEqual({
      nodes: [
        {
          ...canvas.nodes[0],
          data: {
            url: 'http://me:[redacted]@host/x?token=[redacted]&a=1',
            headers: { Authorization: '[redacted]' },
            body: '{"password": "[redacted]", "state": "on {{user.id}}"}',
          },
        },
      ],
      edges: canvas.edges,
    });
  });

  it('knows nothing of a flow that runs, or one of another owner', async () => {
    await expect(repairs.get(owner, 2)).rejects.toThrow('is not stopped');
    await expect(repairs.discard(owner, 2, ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    await expect(repairs.get(GLOBAL_FLOWS, 1)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('leaves the flow empty when the old one is discarded, and keeps it in the audit log without logins', async () => {
    await repairs.discard(owner, 1, ACTOR);
    expect(await graph.findFlow(1, owner)).toMatchObject({ stopped: null, enabled: true });
    expect(graph.auditEvents).toEqual([
      expect.objectContaining({
        action: 'resource_flow.updated',
        details: expect.objectContaining({ flowId: 1, flowName: 'Laser', removedNodeCount: 1, 'after.nodeCount': 0 }),
      }),
    ]);
    expect(JSON.stringify(graph.auditEvents)).not.toContain('geheim');
  });

  it('discards an empty flow without an entry in the audit log', async () => {
    graph.addFlow({ name: 'Global' });
    graph.stopped.set(3, { ...stopped, canvas: encryption.encrypt('{"nodes":[],"edges":[]}') });
    await repairs.discard(GLOBAL_FLOWS, 3, ACTOR);
    expect(graph.stopped.has(3)).toBe(false);
    expect(graph.auditEvents).toEqual([]);
  });

  describe('the prompt', () => {
    const request = { document: JSON.stringify(canvas), problems: stopped.problems, description: 'Tell the fan.' };

    it('holds the task, the flow, its problems, the nodes and the devices, but no login', async () => {
      rig.offer('fake', new FakeDeviceProvider());
      const prompt = await repairs.prompt(owner, request);
      expect(prompt).not.toContain('geheim');
      expect(prompt).toContain('Tell the fan.');
      expect(prompt).toContain('- node h (output.http.sendRequest), setting "body": The template uses all flow data');
      expect(prompt).toContain('"provider":"fake","deviceId":"plug"');
      expect(prompt).toContain('{"key":"level","name":"Level","type":"number","required":true,"min":0,"max":100}');
      expect(prompt).toContain('{"key":"mode","name":"Mode","type":"enum","values":["eco","full"]}');
      expect(prompt).toContain('"filters":[{"key":"kind","type":"choice","values":["short","long"]}]');
      expect(prompt).toContain('"type":"output.device.control"');
      expect(prompt).toContain('"type":"input.button"');
      // Old nodes must not be offered again.
      expect(prompt).not.toContain('"type":"output.mqtt.sendMessage"');
      expect(prompt).not.toContain('translations');
    });

    it('offers global flows only what works there, and leaves a place for the description', async () => {
      const prompt = await repairs.prompt(GLOBAL_FLOWS, { document: 'broken "token": "geheim"', problems: [] });
      expect(prompt).not.toContain('"type":"input.button"');
      expect(prompt).toContain('(Describe here what the flow should do.)');
      expect(prompt).toContain('broken "token": "[redacted]"');
      expect(prompt).toContain('None known.');
      expect(prompt).toContain('## Available devices\n\nNone.');
    });

    it('holds no login from the names of an action either', async () => {
      const plug = plugDescription();
      const [main, ...others] = plug.parts;
      const action = { ...main.actions[0], key: 'call', name: { en: 'GET http://me:geheim@h/x', de: 'x' } };
      const argument = { key: 'body', name: { en: '{"password": "geheim"}', de: 'x' }, type: 'text' as const };
      const actions = [...main.actions, { ...action, arguments: [argument] }];
      rig.offer('fake', new FakeDeviceProvider({ ...plug, parts: [{ ...main, actions }, ...others] }));
      const prompt = await repairs.prompt(owner, request);
      expect(prompt).toContain('GET http://me:[redacted]@h/x');
      expect(prompt).not.toContain('geheim');
    });

    it('lists the devices the flow names first, and says how many are left out', async () => {
      const devices = Array.from({ length: 103 }, (_, index) => ({
        ...plugDescription(`d${index}`),
        name: `Device ${String(index).padStart(3, '0')}`,
      }));
      rig.offer('fake', new FakeDeviceProvider(...devices));
      const silent = new FakeDeviceProvider();
      silent.disconnect();
      rig.offer('silent', silent);
      const prompt = await repairs.prompt(owner, {
        document: '{"nodes":[{"data":{"deviceId":"d102"}}]}',
        problems: [],
      });
      const section = prompt.slice(prompt.indexOf('## Available devices'), prompt.indexOf('## Templates'));
      const ids = [...section.matchAll(/"deviceId":"(d\d+)"/g)].map(([, id]) => id);
      expect(ids).toHaveLength(100);
      expect(ids.slice(0, 2)).toEqual(['d102', 'd0']);
      expect(section).toContain('3 more devices are not listed.');
    });
  });
});
