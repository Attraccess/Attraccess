import type { HttpDeviceDefinitionInput } from '@attraccess/application-models';
import { projectAdministrationAuditEvent } from '../../../audit/policies/administration';
import { ACTOR, CustomDeviceRig, FakeHttpDevice } from '../testing/custom-device-rig.test-fixture';

describe('HttpDeviceTrialService', () => {
  let rig: CustomDeviceRig;
  let web: FakeHttpDevice;

  beforeEach(async () => {
    rig = new CustomDeviceRig();
    web = await new FakeHttpDevice().start();
  });

  afterEach(async () => {
    rig.stop();
    await web.stop();
  });

  const form = (password: string | null = 'pa55', baseUrl = web.url) =>
    ({
      connections: [
        { id: 'unfinished', baseUrl: '' },
        { id: 'web', baseUrl, login: { type: 'basic', username: 'me', password } },
      ],
      states: [
        { key: '' },
        { key: 'power', name: 'Power', type: 'number', path: 'power', source: { connectionId: 'web' } },
      ],
      actions: [
        {
          key: 'go',
          name: 'Go',
          arguments: [{ key: 'level', name: 'Level', type: 'number', max: 10 }],
          request: { connectionId: 'web', path: '/go/{{args.level}}' },
        },
      ],
    }) as Record<string, unknown>;

  /** The HTTP device the form makes when it is finished. */
  const finished = (): HttpDeviceDefinitionInput => {
    const { connections, states, actions } = form() as Record<'connections' | 'states' | 'actions', unknown[]>;
    return { connections: [connections[1]], states: [states[1]], actions } as HttpDeviceDefinitionInput;
  };

  describe('a connection', () => {
    it.each([
      [200, true, null],
      [404, true, null],
      [401, false, 'HTTP 401'],
    ])('answers with HTTP %s', async (status, works, reason) => {
      web.answer = (_request, response) => response.writeHead(status).end();
      const result = await rig.httpTrials.connection({ definition: form(), connectionId: 'web' });
      expect(result).toEqual({ works, reason, status });
      expect(web.requests[0].headers.authorization).toBe(`Basic ${Buffer.from('me:pa55').toString('base64')}`);
    });

    it('says why there is none', async () => {
      await web.stop();
      await expect(rig.httpTrials.connection({ definition: form(), connectionId: 'web' })).resolves.toEqual({
        works: false,
        reason: 'connection_refused',
        status: null,
      });
      await expect(rig.httpTrials.connection({ definition: form(null), connectionId: 'web' })).resolves.toMatchObject({
        works: false,
        reason: 'secret_missing',
      });
    });

    it('takes a stored secret only for the server it was entered for', async () => {
      const deviceId = await rig.addHttp(finished());
      const trial = { connectionId: 'web', deviceId };
      await rig.httpTrials.connection({ ...trial, definition: form(null) });
      expect(web.requests[0].headers.authorization).toBe(`Basic ${Buffer.from('me:pa55').toString('base64')}`);

      const other = await new FakeHttpDevice().start();
      await expect(rig.httpTrials.connection({ ...trial, definition: form(null, other.url) })).resolves.toMatchObject({
        works: false,
        reason: 'secret_missing',
      });
      expect(other.requests).toEqual([]);
      await other.stop();
    });
  });

  describe('a state', () => {
    it('answers what the device sent and the value in it', async () => {
      web.answer = (_request, response) => response.end('{"power":7}');
      await expect(rig.httpTrials.state({ definition: form(), stateKey: 'power' })).resolves.toMatchObject({
        raw: '{"power":7}',
        truncated: false,
        reading: { available: true, value: 7 },
      });
      const long = `{"other":"${'x'.repeat(30_000)}"}`;
      web.answer = (_request, response) => response.end(long);
      const { raw, ...rest } = await rig.httpTrials.state({ definition: form(), stateKey: 'power' });
      expect(raw).toHaveLength(20_000);
      expect(rest).toMatchObject({ truncated: true, reading: { available: false, reason: 'value_missing' } });
      web.answer = (_request, response) => response.writeHead(500).end('broken');
      await expect(rig.httpTrials.state({ definition: form(), stateKey: 'power' })).resolves.toMatchObject({
        raw: 'broken',
        reading: { available: false, reason: 'HTTP 500' },
      });
      await expect(rig.httpTrials.state({ definition: form(null), stateKey: 'power' })).resolves.toMatchObject({
        raw: null,
        reading: { reason: 'secret_missing' },
      });
    });
  });

  describe('an action', () => {
    it('runs once, answers what the device said and is recorded without secrets', async () => {
      web.answer = (_request, response) => response.end('{"ok":true}');
      const trial = { definition: form(), actionKey: 'go', deviceName: 'New laser' };
      await expect(rig.httpTrials.action({ ...trial, arguments: { level: 3 } }, ACTOR)).resolves.toEqual({
        outcome: 'confirmed',
        reason: null,
        data: { ok: true },
        truncated: false,
      });
      expect(web.requests.map(({ url }) => url)).toEqual(['/go/3']);
      const [{ action, subject, outcome, details }] = rig.recorded;
      expect({ action, outcome, details }).toEqual({
        action: 'custom_device.action_tested',
        outcome: 'succeeded',
        details: {
          deviceKind: 'http',
          deviceName: 'New laser',
          actionName: 'Go',
          target: web.url,
          actionOutcome: 'confirmed',
        },
      });
      const event = { action, actorId: 1, subjectType: subject.type, subjectId: subject.id as number, details };
      expect(projectAdministrationAuditEvent(event as never)).not.toBeNull();
    });

    it('records a failure of a saved device, and shortens a long answer', async () => {
      const deviceId = await rig.addHttp(finished(), 'Laser');
      rig.recorded.length = 0;
      web.answer = (_request, response) => response.writeHead(500).end('x'.repeat(30_000));
      const trial = { definition: form(null), deviceId, actionKey: 'go', arguments: { level: 1 } };
      const { data, ...rest } = await rig.httpTrials.action(trial, ACTOR);
      expect(rest).toEqual({ outcome: 'rejected', reason: 'HTTP 500', truncated: true });
      expect(data).toHaveLength(20_000);
      expect(rig.recorded).toMatchObject([{ outcome: 'failed', details: { deviceId, deviceName: 'Laser' } }]);
    });

    it('sends nothing when an argument does not fit', async () => {
      const trial = { definition: form(), actionKey: 'go', arguments: { level: 11 } };
      await expect(rig.httpTrials.action(trial, ACTOR)).rejects.toMatchObject({
        status: 400,
        response: { issues: [{ path: 'arguments.level' }] },
      });
      expect(web.requests).toEqual([]);
      expect(rig.recorded).toEqual([]);
    });

    it('operates a lock only once the person confirmed it, like the device page', async () => {
      const definition = { ...form(), type: 'lock' };
      const trial = { definition, actionKey: 'go', arguments: { level: 3 } };
      for (const confirmed of [undefined, false]) {
        await expect(rig.httpTrials.action({ ...trial, confirmed }, ACTOR)).rejects.toMatchObject({
          status: 400,
          response: {
            code: 'DEVICE_ACTION_NEEDS_CONFIRMATION',
            text: { en: expect.stringContaining('lock'), de: expect.stringContaining('Schloss') },
          },
        });
      }
      expect(web.requests).toEqual([]);
      expect(rig.recorded).toEqual([]);
      await expect(rig.httpTrials.action({ ...trial, confirmed: true }, ACTOR)).resolves.toMatchObject({
        outcome: 'confirmed',
      });
      expect(web.requests.map(({ url }) => url)).toEqual(['/go/3']);
    });

    it('operates a saved lock only once the person confirmed it, whatever type the form says', async () => {
      const deviceId = await rig.addHttp({ ...finished(), type: 'lock' }, 'Workshop door');
      rig.recorded.length = 0;
      const trial = { definition: { ...form(), type: 'plug' }, deviceId, actionKey: 'go', arguments: { level: 3 } };
      await expect(rig.httpTrials.action(trial, ACTOR)).rejects.toMatchObject({
        status: 400,
        response: { code: 'DEVICE_ACTION_NEEDS_CONFIRMATION' },
      });
      expect(web.requests).toEqual([]);
      expect(rig.recorded).toEqual([]);
      await expect(rig.httpTrials.action({ ...trial, confirmed: true }, ACTOR)).resolves.toMatchObject({
        outcome: 'confirmed',
      });
      const plug = await rig.addHttp({ ...finished(), type: 'plug' }, 'Plug');
      await expect(rig.httpTrials.action({ ...trial, deviceId: plug }, ACTOR)).resolves.toMatchObject({
        outcome: 'confirmed',
      });
    });

    it('records no text typed into an argument, even in a full address', async () => {
      const definition = form();
      (definition.actions as Record<string, unknown>[])[0] = {
        key: 'go',
        name: 'Go',
        arguments: [{ key: 'host', name: 'Host', type: 'text' }],
        request: { connectionId: null, path: 'http://{{args.host}}/go' },
      };
      const host = new URL(web.url).host;
      const trial = { definition, actionKey: 'go', arguments: { host } };
      await expect(rig.httpTrials.action(trial, ACTOR)).resolves.toMatchObject({ outcome: 'confirmed' });
      expect(web.requests.map(({ url }) => url)).toEqual(['/go']);
      expect(JSON.stringify(rig.recorded)).not.toContain(host);
    });
  });

  it('names the places of the whole form, and what is not there', async () => {
    const definition = form();
    (definition.states as Record<string, unknown>[])[1].path = 'a..b';
    await expect(rig.httpTrials.state({ definition, stateKey: 'power' })).rejects.toMatchObject({
      response: { issues: [{ path: 'states.1.path' }] },
    });
    await expect(rig.httpTrials.connection({ definition, connectionId: 'unfinished' })).rejects.toMatchObject({
      response: { issues: [{ path: 'connections.0.baseUrl' }] },
    });
    await expect(rig.httpTrials.state({ definition: form(), stateKey: 'gone' })).rejects.toMatchObject({
      response: { issues: [{ path: 'states' }] },
    });
  });

  it('rejects the fields of an MQTT device, each at its place in the whole form', async () => {
    const definition: Record<string, unknown> = { ...form(), serverId: 1, events: [] };
    (definition.states as Record<string, unknown>[])[1].source = { connectionId: 'web', topic: 'a/b' };
    const message = 'An HTTP device has no such field.';
    await expect(rig.httpTrials.state({ definition, stateKey: 'power' })).rejects.toMatchObject({
      status: 400,
      response: {
        issues: [
          { path: 'states.1.source.topic', message },
          { path: 'serverId', message },
          { path: 'events', message },
        ],
      },
    });
    expect(web.requests).toEqual([]);
  });
});
