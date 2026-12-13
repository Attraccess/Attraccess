import { writeFile } from 'node:fs/promises';

import { join } from 'node:path';

import { controllerRow, revisionRow } from '../../backend/rows.test-utils';

import { hash } from '../src/runtime';
import { temporary } from './simulator-fixtures.test-utils';

import { hardwareId } from './simulator-fixtures.test-utils';
import { prefix } from './simulator-fixtures.test-utils';
import { base } from './simulator-fixtures.test-utils';
import { outputCommand } from './simulator-fixtures.test-utils';
import { snapshot } from './simulator-fixtures.test-utils';
import { eventually } from './simulator-fixtures.test-utils';

import { SimulatorFixture } from './simulator-harness.test-utils';
const flowTest = process.env.WAGO_INTEGRATION_LIFECYCLE_ONLY === '1' ? it.skip : it;
describe('isolated broker / executable simulator', () => {
  let fixture: SimulatorFixture;
  beforeEach(async () => {
    fixture = new SimulatorFixture();
    await fixture.setup();
  });
  afterEach(async () => {
    await fixture.cleanup();
  });
  flowTest(
    'routes an unmodified runtime measurement through the actual parser and live state to an output',
    async () => {
      const source = process.env.WAGO_INTEGRATION_LIVE_SOURCE!;
      // This intentionally fails when ATT-978 is absent or the producer contract
      // is incompatible. Never synthesize timestamp/sequence/measurement fields.
      const { WagoLiveState } = require(source);
      const { parseOperationalMessage } = require(process.env.WAGO_INTEGRATION_PROTOCOL_SOURCE!);
      const statePath = join(temporary, 'flow.json');
      const username = `wago-controller-${hardwareId}`;
      fixture.identities.set(username, {
        password: 'permanent',
        publish: [`${base}/#`],
        subscribe: [`${base}/commands`, `${base}/configuration/desired`],
      });
      await fixture.storage.tables.controllers.insert(
        controllerRow({
          id: 1,
          hardwareId,
          trustState: 'claimed',
          mqttServerId: 1,
          lastHeartbeatAt: new Date().toISOString(),
          compatibilityError: null,
        }),
      );
      await fixture.storage.tables.configurationRevisions.insert(
        revisionRow({
          id: 1,
          controllerId: 1,
          revision: 1,
          state: 'applied',
          snapshot: JSON.stringify(snapshot),
          contentHash: hash(snapshot),
        }),
      );
      await writeFile(
        statePath,
        JSON.stringify({
          simulatorHardwareId: hardwareId,
          credentials: { username, password: 'permanent' },
          operationalPrefix: prefix,
          accepted: { revision: 1, contentHash: hash(snapshot), snapshot },
          outputs: {},
          commandIds: [],
        }),
      );
      /** Every new measurement answers with a command, as a flow would. */
      const triggers: unknown[] = [];
      const live = new WagoLiveState(fixture.context);
      const level = { controllerId: 1, channelId: 'level', category: 'measurement' };
      try {
        live.onChange(() => {
          const sample = live.read(level);
          // The command's own state message changes nothing here.
          if (!sample || sample === triggers.at(-1)) return;
          triggers.push(sample);
          void fixture.mqtt.publishAsync(`${base}/commands`, JSON.stringify(outputCommand(`flow-${triggers.length}`)), {
            qos: 1,
          });
        });
        await live.onModuleInit();
        fixture.launch(statePath);
        await eventually(
          () => expect(fixture.messages.some((item) => item.topic === `${base}/measurements`)).toBe(true),
          'existing runtime measurement producer',
        );
        const measurement = fixture.messages.find((item) => item.topic === `${base}/measurements`)!;
        const firstMeasurement = JSON.parse(measurement.payload.toString());
        expect(firstMeasurement.timestamp).toBe(new Date(firstMeasurement.timestamp).toISOString());
        expect(firstMeasurement.streamId).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        );
        expect(firstMeasurement.sequence).toBe(1);
        expect(parseOperationalMessage(prefix, measurement.topic, measurement.payload)).toMatchObject({
          hardwareId,
          message: { category: 'measurement', channelId: 'level', value: 42000, unit: 'millipercent', kind: 'live' },
        });
        await eventually(() => expect(triggers.length).toBeGreaterThan(0), 'change seen by the actual WagoLiveState');
        await eventually(
          () =>
            expect(
              fixture.messages.some(
                (item) =>
                  item.topic === `${base}/acknowledgements` &&
                  JSON.parse(item.payload.toString()).id.startsWith('flow-') &&
                  JSON.parse(item.payload.toString()).status === 'accepted',
              ),
            ).toBe(true),
          'flow command acknowledged',
        );
        await eventually(
          () =>
            expect(
              fixture.messages.some(
                (item) => item.topic === `${base}/state` && JSON.parse(item.payload.toString()).outputs.load === true,
              ),
            ).toBe(true),
          'flow reported output',
        );
        await expect(fixture.readDeviceChannel('load')).resolves.toBe(true);
        const firstState = JSON.parse(
          fixture.messages.find((item) => item.topic === `${base}/state`)!.payload.toString(),
        );
        const firstAck = JSON.parse(
          fixture.messages.find((item) => item.topic === `${base}/acknowledgements`)!.payload.toString(),
        );
        for (const event of [firstState, firstAck]) {
          expect(event.streamId).toBe(firstMeasurement.streamId);
          expect(event.sequence).toBe(1); // counters are independent across categories
          expect(event.timestamp).toBe(new Date(event.timestamp).toISOString());
        }
        await fixture.stop();
        const beforeRestart = fixture.messages.length;
        const previousTriggers = triggers.length;
        fixture.launch(statePath);
        await eventually(
          () =>
            expect(fixture.messages.slice(beforeRestart).some((item) => item.topic === `${base}/measurements`)).toBe(
              true,
            ),
          'measurement after process restart',
        );
        const restarted = JSON.parse(
          fixture.messages
            .slice(beforeRestart)
            .find((item) => item.topic === `${base}/measurements`)!
            .payload.toString(),
        );
        expect(restarted.streamId).not.toBe(firstMeasurement.streamId);
        expect(restarted.sequence).toBe(1);
        expect(restarted).toMatchObject({ kind: 'live', unit: 'millipercent', value: 42000 });
        await eventually(
          () => expect(triggers.length).toBeGreaterThan(previousTriggers),
          'same actual consumer accepts new boot',
        );
        const cached = live.read(level);
        expect(cached).toMatchObject({
          streamId: restarted.streamId,
          value: 42000,
          unit: 'millipercent',
          kind: 'live',
        });
        expect(live.freshness(cached)).toMatchObject({ available: true, stale: false });
        await fixture.stop();
        // Advance only the consumer clock; never rewrite the captured producer
        // timestamp. An offline producer cannot keep an old matching value usable.
        const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_001);
        try {
          expect(live.freshness(cached)).toMatchObject({ available: false, stale: true });
        } finally {
          clock.mockRestore();
        }
        expect(fixture.errors).toEqual([]);
      } finally {
        live.onModuleDestroy();
      }
    },
  );
});
