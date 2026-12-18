import { projectAdministrationAuditEvent } from '../../../audit/policies/administration';
import { eventually } from '../../testing/device-flow-rig.test-fixture';
import { ACTOR, BROKER, CustomDeviceRig } from '../testing/custom-device-rig.test-fixture';

describe('MqttDeviceTrialService', () => {
  let rig: CustomDeviceRig;

  beforeEach(() => {
    rig = new CustomDeviceRig();
  });

  afterEach(() => rig.stop());

  const form = () =>
    ({
      serverId: BROKER,
      states: [{ key: '' }, { key: 'on', name: 'On', type: 'boolean', source: { topic: 'stat/on' } }],
      events: [{ key: 'opened', name: 'Opened', topic: 'door/+', match: { path: 'action', value: 'open' } }],
      actions: [
        {
          key: 'go',
          name: 'Go',
          arguments: [{ key: 'level', name: 'Level', type: 'number', max: 10 }],
          request: { topic: 'cmnd/{{args.level}}', payload: 'GO' },
        },
      ],
    }) as Record<string, unknown>;

  it('tries the server without leaving it connecting for ever', async () => {
    const trial = { definition: form() };
    await expect(rig.mqttTrials.connection(trial)).resolves.toMatchObject({ works: true });
    rig.broker.disconnect(BROKER);
    await expect(rig.mqttTrials.connection(trial)).resolves.toMatchObject({
      works: false,
      reason: 'broker_disconnected',
    });
    expect(rig.broker.connects).toEqual([
      [BROKER, false],
      [BROKER, false],
    ]);
  });

  describe('a state', () => {
    it('takes the message the broker keeps, or waits for one', async () => {
      const trial = { definition: form(), stateKey: 'on', seconds: 1 };
      await expect(rig.mqttTrials.state(trial)).resolves.toMatchObject({
        raw: null,
        reading: { reason: 'not_reported' },
      });
      rig.broker.send(BROKER, 'stat/on', 'ON', true);
      await expect(rig.mqttTrials.state(trial)).resolves.toMatchObject({
        raw: 'ON',
        reading: { available: true, value: true, observedAt: null, freshness: 'unknown' },
      });
      expect(rig.broker.filters(BROKER)).toEqual([]);
      rig.broker.disconnect(BROKER);
      await expect(rig.mqttTrials.state(trial)).resolves.toMatchObject({
        reading: { reason: 'broker_disconnected' },
      });
    });

    it('answers at once what is already known of the topic', async () => {
      const release = rig.topics.listen(BROKER, 'stat/on', null, () => undefined);
      rig.broker.send(BROKER, 'stat/on', 'OFF');
      await expect(rig.mqttTrials.state({ definition: form(), stateKey: 'on' })).resolves.toMatchObject({
        reading: { value: false, freshness: 'fresh' },
      });
      release();
    });
  });

  it('waits for an event and shows messages that are none', async () => {
    const waiting = rig.mqttTrials.event({ definition: form(), eventKey: 'opened', seconds: 5 });
    await eventually(() => expect(rig.broker.filters(BROKER)).toEqual(['door/+']));
    rig.broker.send(BROKER, 'door/a', { action: 'closed' });
    rig.broker.send(BROKER, 'door/b', { action: 'open' });
    await expect(waiting).resolves.toMatchObject({
      event: { topic: 'door/b', text: '{"action":"open"}', retained: false },
      reason: null,
      ignored: [{ topic: 'door/a' }],
    });
    await expect(rig.mqttTrials.event({ definition: form(), eventKey: 'opened', seconds: 1 })).resolves.toEqual({
      event: null,
      reason: 'no_reply',
      ignored: [],
    });
  });

  describe('an action', () => {
    it('publishes once and is recorded', async () => {
      const trial = { definition: form(), actionKey: 'go', deviceName: 'New plug', arguments: { level: 3 } };
      await expect(rig.mqttTrials.action(trial, ACTOR)).resolves.toMatchObject({ outcome: 'sent' });
      expect(rig.broker.published).toMatchObject([{ topic: 'cmnd/3' }]);
      const [{ action, subject, outcome, details }] = rig.recorded;
      expect({ action, outcome, details }).toMatchObject({
        action: 'custom_device.action_tested',
        outcome: 'succeeded',
        details: { deviceKind: 'mqtt', deviceName: 'New plug', actionName: 'Go', target: 'cmnd/3' },
      });
      const event = { action, actorId: 1, subjectType: subject.type, subjectId: subject.id as number, details };
      expect(projectAdministrationAuditEvent(event as never)).not.toBeNull();
    });

    it('records the topic without a text typed into it; numbers and choices stay', async () => {
      const definition = form();
      definition.actions = [
        {
          key: 'open',
          name: 'Open',
          arguments: [
            { key: 'code', name: 'Code', type: 'text' },
            { key: 'level', name: 'Level', type: 'number' },
            { key: 'side', name: 'Side', type: 'choice', options: [{ value: 'left', name: 'Left' }] },
          ],
          request: { topic: 'door/{{args.code}}/{{args.level}}/{{args.side}}/open', payload: 'GO' },
        },
      ];
      const trial = { definition, actionKey: 'open', arguments: { code: '4711', level: 2, side: 'left' } };
      await expect(rig.mqttTrials.action(trial, ACTOR)).resolves.toMatchObject({ outcome: 'sent' });
      expect(rig.broker.published).toMatchObject([{ topic: 'door/4711/2/left/open' }]);
      expect(rig.recorded).toMatchObject([{ details: { target: 'door/…/2/left/open' } }]);
      expect(JSON.stringify(rig.recorded)).not.toContain('4711');
    });

    it('operates a saved lock only once the person confirmed it, whatever type the form says', async () => {
      const { states, actions } = form();
      const deviceId = await rig.addMqtt({
        type: 'lock',
        serverId: BROKER,
        states: [(states as never[])[1]],
        actions,
      } as never);
      rig.recorded.length = 0;
      const trial = { definition: { ...form(), type: 'plug' }, deviceId, actionKey: 'go', arguments: { level: 3 } };
      await expect(rig.mqttTrials.action(trial, ACTOR)).rejects.toMatchObject({
        status: 400,
        response: { code: 'DEVICE_ACTION_NEEDS_CONFIRMATION' },
      });
      expect(rig.broker.published).toEqual([]);
      await expect(rig.mqttTrials.action({ ...trial, confirmed: true }, ACTOR)).resolves.toMatchObject({
        outcome: 'sent',
      });
    });

    it('sends nothing when an argument does not fit', async () => {
      const trial = { definition: form(), actionKey: 'go', arguments: { level: 11 } };
      await expect(rig.mqttTrials.action(trial, ACTOR)).rejects.toMatchObject({
        status: 400,
        response: { issues: [{ path: 'arguments.level' }] },
      });
      expect(rig.broker.published).toEqual([]);
      expect(rig.recorded).toEqual([]);
    });
  });

  it('names the places of the whole form, and what is not there', async () => {
    const definition = form();
    (definition.states as Record<string, unknown>[])[1].path = 'a..b';
    await expect(rig.mqttTrials.state({ definition, stateKey: 'on' })).rejects.toMatchObject({
      response: { issues: [{ path: 'states.1.path' }] },
    });
    await expect(rig.mqttTrials.event({ definition: form(), eventKey: 'gone' })).rejects.toMatchObject({
      response: { issues: [{ path: 'events' }] },
    });
  });

  it('rejects the fields of an HTTP device, each at its place', async () => {
    const definition = { ...form(), connections: [{ id: 'web', baseUrl: 'http://x' }] };
    await expect(rig.mqttTrials.state({ definition, stateKey: 'on' })).rejects.toMatchObject({
      status: 400,
      response: { issues: [{ path: 'connections', message: 'An MQTT device has no such field.' }] },
    });
    expect(rig.broker.filters(BROKER)).toEqual([]);
  });
});
