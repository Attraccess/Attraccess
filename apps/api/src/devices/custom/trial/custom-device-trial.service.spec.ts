import type { CustomDeviceDefinitionInput } from '@attraccess/application-models';
import { projectAdministrationAuditEvent } from '../../../audit/policies/administration';
import { eventually } from '../../testing/device-flow-rig.test-fixture';
import { ACTOR, BROKER, CustomDeviceRig, FakeHttpDevice } from '../testing/custom-device-rig.test-fixture';

describe('CustomDeviceTrialService', () => {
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
        { id: 'unfinished', kind: 'http', baseUrl: '' },
        { id: 'broker', kind: 'mqtt', serverId: BROKER },
        { id: 'web', kind: 'http', baseUrl, login: { type: 'basic', username: 'me', password } },
      ],
      states: [
        { key: '' },
        { key: 'power', name: 'Power', type: 'number', path: 'power', source: { kind: 'http', connectionId: 'web' } },
        { key: 'on', name: 'On', type: 'boolean', source: { kind: 'mqtt', connectionId: 'broker', topic: 'stat/on' } },
      ],
      events: [
        {
          key: 'opened',
          name: 'Opened',
          connectionId: 'broker',
          topic: 'door/+',
          match: { path: 'action', value: 'open' },
        },
      ],
      actions: [
        {
          key: 'go',
          name: 'Go',
          arguments: [{ key: 'level', name: 'Level', type: 'number', max: 10 }],
          request: { kind: 'http', connectionId: 'web', path: '/go/{{args.level}}' },
        },
      ],
    }) as Record<string, unknown>;

  /** The HTTP device the form makes when it is finished. */
  const finished = (): CustomDeviceDefinitionInput => {
    const { connections, states, actions } = form() as Record<'connections' | 'states' | 'actions', unknown[]>;
    return {
      connections: [connections[2]],
      states: [states[1]],
      actions,
    } as CustomDeviceDefinitionInput;
  };

  describe('a connection', () => {
    it.each([
      [200, true, null],
      [404, true, null],
      [401, false, 'HTTP 401'],
    ])('answers with HTTP %s', async (status, works, reason) => {
      web.answer = (_request, response) => response.writeHead(status).end();
      const result = await rig.trials.connection('http', { definition: form(), connectionId: 'web' });
      expect(result).toEqual({ works, reason, status });
      expect(web.requests[0].headers.authorization).toBe(`Basic ${Buffer.from('me:pa55').toString('base64')}`);
    });

    it('says why there is none', async () => {
      await web.stop();
      await expect(rig.trials.connection('http', { definition: form(), connectionId: 'web' })).resolves.toEqual({
        works: false,
        reason: 'connection_refused',
        status: null,
      });
      await expect(
        rig.trials.connection('http', { definition: form(null), connectionId: 'web' }),
      ).resolves.toMatchObject({
        works: false,
        reason: 'secret_missing',
      });
    });

    it('tries an MQTT server without leaving it connecting for ever', async () => {
      const trial = { definition: form(), connectionId: 'broker' };
      await expect(rig.trials.connection('mqtt', trial)).resolves.toMatchObject({ works: true });
      rig.broker.disconnect(BROKER);
      await expect(rig.trials.connection('mqtt', trial)).resolves.toMatchObject({
        works: false,
        reason: 'broker_disconnected',
      });
      expect(rig.broker.connects).toEqual([
        [BROKER, false],
        [BROKER, false],
      ]);
    });

    it('takes a stored secret only for the server it was entered for', async () => {
      const deviceId = await rig.add(finished());
      const trial = { connectionId: 'web', deviceId };
      await rig.trials.connection('http', { ...trial, definition: form(null) });
      expect(web.requests[0].headers.authorization).toBe(`Basic ${Buffer.from('me:pa55').toString('base64')}`);

      const other = await new FakeHttpDevice().start();
      await expect(
        rig.trials.connection('http', { ...trial, definition: form(null, other.url) }),
      ).resolves.toMatchObject({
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
      await expect(rig.trials.state('http', { definition: form(), stateKey: 'power' })).resolves.toMatchObject({
        raw: '{"power":7}',
        truncated: false,
        reading: { available: true, value: 7 },
      });
      const long = `{"other":"${'x'.repeat(30_000)}"}`;
      web.answer = (_request, response) => response.end(long);
      const { raw, ...rest } = await rig.trials.state('http', { definition: form(), stateKey: 'power' });
      expect(raw).toHaveLength(20_000);
      expect(rest).toMatchObject({ truncated: true, reading: { available: false, reason: 'value_missing' } });
      web.answer = (_request, response) => response.writeHead(500).end('broken');
      await expect(rig.trials.state('http', { definition: form(), stateKey: 'power' })).resolves.toMatchObject({
        raw: 'broken',
        reading: { available: false, reason: 'HTTP 500' },
      });
      await expect(rig.trials.state('http', { definition: form(null), stateKey: 'power' })).resolves.toMatchObject({
        raw: null,
        reading: { reason: 'secret_missing' },
      });
    });

    it('takes the message the broker keeps, or waits for one', async () => {
      const trial = { definition: form(), stateKey: 'on', seconds: 1 };
      await expect(rig.trials.state('mqtt', trial)).resolves.toMatchObject({
        raw: null,
        reading: { reason: 'not_reported' },
      });
      rig.broker.send(BROKER, 'stat/on', 'ON', true);
      await expect(rig.trials.state('mqtt', trial)).resolves.toMatchObject({
        raw: 'ON',
        reading: { available: true, value: true, observedAt: null, freshness: 'unknown' },
      });
      expect(rig.broker.filters(BROKER)).toEqual([]);
      rig.broker.disconnect(BROKER);
      await expect(rig.trials.state('mqtt', trial)).resolves.toMatchObject({
        reading: { reason: 'broker_disconnected' },
      });
    });

    it('answers at once what is already known of the topic', async () => {
      const release = rig.topics.listen(BROKER, 'stat/on', null, () => undefined);
      rig.broker.send(BROKER, 'stat/on', 'OFF');
      await expect(rig.trials.state('mqtt', { definition: form(), stateKey: 'on' })).resolves.toMatchObject({
        reading: { value: false, freshness: 'fresh' },
      });
      release();
    });
  });

  it('waits for an event and shows messages that are none', async () => {
    const waiting = rig.trials.event('mqtt', { definition: form(), eventKey: 'opened', seconds: 5 });
    await eventually(() => expect(rig.broker.filters(BROKER)).toEqual(['door/+']));
    rig.broker.send(BROKER, 'door/a', { action: 'closed' });
    rig.broker.send(BROKER, 'door/b', { action: 'open' });
    await expect(waiting).resolves.toMatchObject({
      event: { topic: 'door/b', text: '{"action":"open"}', retained: false },
      reason: null,
      ignored: [{ topic: 'door/a' }],
    });
    await expect(rig.trials.event('mqtt', { definition: form(), eventKey: 'opened', seconds: 1 })).resolves.toEqual({
      event: null,
      reason: 'no_reply',
      ignored: [],
    });
  });

  describe('an action', () => {
    it('runs once, answers what the device said and is recorded without secrets', async () => {
      web.answer = (_request, response) => response.end('{"ok":true}');
      const trial = { definition: form(), actionKey: 'go', deviceName: 'New laser' };
      await expect(rig.trials.action('http', { ...trial, arguments: { level: 3 } }, ACTOR)).resolves.toEqual({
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
      const deviceId = await rig.add(finished(), 'Laser');
      rig.recorded.length = 0;
      web.answer = (_request, response) => response.writeHead(500).end('x'.repeat(30_000));
      const trial = { definition: form(null), deviceId, actionKey: 'go', arguments: { level: 1 } };
      const { data, ...rest } = await rig.trials.action('http', trial, ACTOR);
      expect(rest).toEqual({ outcome: 'rejected', reason: 'HTTP 500', truncated: true });
      expect(data).toHaveLength(20_000);
      expect(rig.recorded).toMatchObject([{ outcome: 'failed', details: { deviceId, deviceName: 'Laser' } }]);
    });

    it('sends nothing when an argument does not fit', async () => {
      const trial = { definition: form(), actionKey: 'go', arguments: { level: 11 } };
      await expect(rig.trials.action('http', trial, ACTOR)).rejects.toMatchObject({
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
        await expect(rig.trials.action('http', { ...trial, confirmed }, ACTOR)).rejects.toMatchObject({
          status: 400,
          response: {
            code: 'DEVICE_ACTION_NEEDS_CONFIRMATION',
            text: { en: expect.stringContaining('lock'), de: expect.stringContaining('Schloss') },
          },
        });
      }
      expect(web.requests).toEqual([]);
      expect(rig.recorded).toEqual([]);
      await expect(rig.trials.action('http', { ...trial, confirmed: true }, ACTOR)).resolves.toMatchObject({
        outcome: 'confirmed',
      });
      expect(web.requests.map(({ url }) => url)).toEqual(['/go/3']);
    });
  });

  it('names the places of the whole form, and what is not there', async () => {
    const definition = form();
    (definition.states as Record<string, unknown>[])[1].path = 'a..b';
    await expect(rig.trials.state('http', { definition, stateKey: 'power' })).rejects.toMatchObject({
      response: { issues: [{ path: 'states.1.path' }] },
    });
    await expect(rig.trials.connection('http', { definition, connectionId: 'unfinished' })).rejects.toMatchObject({
      response: { issues: [{ path: 'connections.0.baseUrl' }] },
    });
    await expect(rig.trials.event('mqtt', { definition, eventKey: 'gone' })).rejects.toMatchObject({
      response: { issues: [{ path: 'events' }] },
    });
  });

  it('tries only what the kind of the device allows', async () => {
    await expect(rig.trials.state('http', { definition: form(), stateKey: 'on' })).rejects.toMatchObject({
      status: 400,
      response: {
        issues: expect.arrayContaining([
          { path: 'states.2.source.kind', message: 'An HTTP device works over HTTP only.' },
        ]),
      },
    });
    await expect(rig.trials.event('http', { definition: form(), eventKey: 'opened' })).rejects.toMatchObject({
      response: { issues: expect.arrayContaining([expect.objectContaining({ path: 'events.0' })]) },
    });
    await expect(rig.trials.state('mqtt', { definition: form(), stateKey: 'power' })).rejects.toMatchObject({
      response: { issues: expect.arrayContaining([{ path: 'states.1.source.kind', message: expect.any(String) }]) },
    });
    expect(web.requests).toEqual([]);
  });
});
