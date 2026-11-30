import { ReleaseOutcome, ScadaPersonalData } from '@attraccess/application-models';
import { allCategories } from '../config/scada-feed-defaults';
import { encodePayload } from '../sparkplug/sparkplug-codec';
import { publishedPerson } from './person';
import { counter, options, resourceInput, resourceRow } from './resource-metrics.test-fixture';
import { resourceMetrics, resourceStatus, withEarlierConsumption } from './resource-metrics';

const values = (metrics: ReturnType<typeof resourceMetrics>) =>
  Object.fromEntries([...metrics.values()].map((metric) => [metric.name, metric.value]));

const SECRET_USER = { username: 'zed.secretuser', firstName: 'Zebulon', lastName: 'Quixote' };
const SECRET_ID = 987_654_321;
const at = new Date('2026-01-01T10:00:00Z');

/** A resource whose every personal source names the same user. */
function personalInput(personalData: ScadaPersonalData, secret = 'feed-secret') {
  const session = { userId: SECRET_ID, projectId: null, projectName: null, startTime: at };
  return resourceInput({
    row: resourceRow({
      activeSessions: [{ id: 1, usageId: 1, earlierConsumption: {}, supervised: true, ...session }],
      lastSession: { id: 2, endTime: at, endReason: 'user', ...session },
    }),
    counters: [counter({ lastUserId: SECRET_ID })],
    pluginData: [
      {
        pluginName: 'acme',
        resourceId: 7,
        deviceKey: null,
        metrics: [
          { name: 'Badge', type: 'String', personal: true, description: { en: 'a', de: 'a' } },
          { name: 'Temperature', type: 'Double', personal: false, description: { en: 'a', de: 'a' } },
        ],
        values: { Temperature: 20.5 },
        feedValues: { 1: { version: 'v1', values: { Badge: 'Zebulon Quixote' } } },
      },
    ],
    person: publishedPerson(personalData, secret, new Map([[SECRET_ID, SECRET_USER]])),
  });
}

const encoded = (metrics: ReturnType<typeof resourceMetrics>) =>
  encodePayload({ timestamp: 1, seq: 0, metrics: [...metrics.values()] });

describe('resource metrics', () => {
  it.each([
    [{}, 'free', 0],
    [
      {
        activeSessions: [
          {
            id: 1,
            usageId: 1,
            earlierConsumption: {},
            userId: 1,
            startTime: at,
            projectId: null,
            projectName: null,
            supervised: false,
          },
        ],
      },
      'in_use',
      1,
    ],
    [{ unhealthyReasons: ['broken'] }, 'out_of_order', 2],
    [{ unhealthyReasons: ['broken'], maintenance: { reason: null, since: at, scheduled: false } }, 'maintenance', 3],
  ] as const)('orders the status maintenance > out of order > in use > free (%j)', (changes, status, code) => {
    const row = resourceRow(changes as never);
    expect(resourceStatus(row)).toBe(status);
    const metrics = values(resourceMetrics(resourceInput({ row }), options()));
    expect(metrics['State/Status']).toBe(status);
    expect(metrics['State/StatusCode']).toBe(code);
  });

  it('publishes no user data at all while personal data is off', () => {
    // The plugin is switched on: it has personal metrics, so it would otherwise be off as a whole.
    const metrics = resourceMetrics(
      personalInput(ScadaPersonalData.OFF),
      options({ pluginCategories: { acme: true } }),
    );
    expect([...metrics.keys()].filter((name) => /User$|Badge/.test(name))).toEqual([]);
    const payload = encoded(metrics);
    for (const secret of ['zed.secretuser', 'Zebulon', 'Quixote', String(SECRET_ID)]) {
      expect(payload.includes(secret)).toBe(false);
    }
    // Not as a protobuf varint either: no integer metric carries the user's id.
    expect([...metrics.values()].some((metric) => metric.value === SECRET_ID)).toBe(false);
    expect(values(metrics)['Plugins/acme/Temperature']).toBe(20.5);
  });

  it('publishes a pseudonym that is stable per feed secret and names nobody', () => {
    const publish = (secret: string) =>
      values(
        resourceMetrics(
          personalInput(ScadaPersonalData.PSEUDONYM, secret),
          options({ personalData: ScadaPersonalData.PSEUDONYM }),
        ),
      );
    const first = publish('one');
    expect(first['Session/User']).toMatch(/^[0-9a-f]{16}$/);
    expect(first['LastSession/User']).toBe(first['Session/User']);
    expect(first['Release/LastUser']).toBe(first['Session/User']);
    expect(publish('one')['Session/User']).toBe(first['Session/User']);
    expect(publish('two')['Session/User']).not.toBe(first['Session/User']);
  });

  it('publishes the display name in name mode, and personal plugin metrics', () => {
    const metrics = values(
      resourceMetrics(
        personalInput(ScadaPersonalData.NAME),
        options({ personalData: ScadaPersonalData.NAME, pluginCategories: { acme: true } }),
      ),
    );
    expect(metrics['Session/User']).toBe('Zebulon Quixote');
    expect(metrics['Plugins/acme/Badge']).toBe('Zebulon Quixote');
  });

  it('needs the usage sessions category for the last release user', () => {
    const metrics = resourceMetrics(
      personalInput(ScadaPersonalData.NAME),
      options({ personalData: ScadaPersonalData.NAME, categories: { ...allCategories(), usageSessions: false } }),
    );
    expect(metrics.has('Release/LastUser')).toBe(false);
    expect(metrics.has('Release/LastDecision')).toBe(true);
    expect(metrics.has('Session/Active')).toBe(false);
  });

  it('leaves out switched off categories and plugins, keeping the identity', () => {
    const none = Object.fromEntries(Object.keys(allCategories()).map((key) => [key, false])) as ReturnType<
      typeof allCategories
    >;
    const metrics = resourceMetrics(
      personalInput(ScadaPersonalData.OFF),
      options({ categories: none, pluginCategories: { acme: false } }),
    );
    expect([...metrics.keys()]).toEqual(['Info/Name', 'Info/Id']);
  });

  it('counts decisions per reason and describes the newest one', () => {
    const metrics = values(
      resourceMetrics(
        resourceInput({
          counters: [
            counter({ reason: 'no_introduction', count: 3 }),
            counter({ reason: 'plugin_blocked', count: 2 }),
            counter({ outcome: ReleaseOutcome.GRANTED, reason: null, count: 10, lastAt: new Date(at.getTime() + 1) }),
          ],
        }),
        options(),
      ),
    );
    expect(metrics['Release/LastDecision']).toBe('granted');
    expect(metrics['Release/LastReason']).toBe('');
    expect(metrics['Release/GrantedCount']).toBe(10);
    expect(metrics['Release/DeniedCount']).toBe(5);
    expect(metrics['Release/Denied/NoIntroductionCount']).toBe(3);
    expect(metrics['Release/Denied/PluginBlockedCount']).toBe(2);
    expect(metrics['Release/Denied/UnknownCardCount']).toBe(0);
  });

  it('publishes meters, sessions and maintenance with their units converted', () => {
    const metrics = values(
      resourceMetrics(
        resourceInput({
          row: resourceRow({
            lastSession: {
              id: 4,
              userId: null,
              startTime: at,
              endTime: new Date(at.getTime() + 90_500),
              projectId: 3,
              projectName: 'Chairs',
              endReason: 'takeover',
            },
            meters: [{ id: 9, name: 'Energy kWh', lifetimeValue: '12500000000', observedAt: at }],
            lastSessionConsumption: { 9: '250000000' },
            maintenance: { reason: 'Filter', since: at, scheduled: true },
            openMaintenanceRequests: 2,
          }),
          sessionConsumption: new Map([[9, 1.5]]),
        }),
        options(),
      ),
    );
    expect(metrics).toMatchObject({
      'LastSession/DurationSeconds': 90,
      'LastSession/ProjectId': 3,
      'LastSession/ProjectName': 'Chairs',
      'LastSession/EndReason': 'takeover',
      'Session/ProjectId': 0,
      'Session/StartedAt': null,
      'Meter/9/Name': 'Energy kWh',
      'Meter/9/Value': 12.5,
      'Meter/9/ObservedAt': at.getTime(),
      'Meter/9/SessionConsumption': 1.5,
      'LastSession/Meter/9/Consumption': 0.25,
      'Maintenance/Due': true,
      'Maintenance/Reason': 'Filter',
      'Maintenance/OpenRequests': 2,
    });
  });

  it('publishes no plugin metric whose name two plugins arrive at, and says which', () => {
    const declared = (pluginName: string, name: string, value: number) => ({
      pluginName,
      resourceId: 7,
      deviceKey: null,
      metrics: [{ name, type: 'Double' as const, personal: false, description: { en: 'a', de: 'a' } }],
      values: { [name]: value },
      feedValues: {},
    });
    const onNameConflict = jest.fn();
    const metrics = values(
      resourceMetrics(
        resourceInput({
          pluginData: [declared('@acme/x', 'y', 1), declared('@acme', 'x/y', 2), declared('@acme/z', 'y', 3)],
          onNameConflict,
        }),
        options(),
      ),
    );

    expect(metrics['Plugins/@acme/x/y']).toBeUndefined();
    expect(metrics['Plugins/@acme/z/y']).toBe(3);
    expect(onNameConflict).toHaveBeenCalledTimes(1);
    expect(onNameConflict).toHaveBeenCalledWith('Plugins/@acme/x/y', ['@acme', '@acme/x']);

    // A plugin that is switched off publishes nothing, so it blocks nobody.
    onNameConflict.mockClear();
    const withOneOff = values(
      resourceMetrics(
        resourceInput({ pluginData: [declared('@acme/x', 'y', 1), declared('@acme', 'x/y', 2)], onNameConflict }),
        options({ pluginCategories: { '@acme': false } }),
      ),
    );
    expect(withOneOff['Plugins/@acme/x/y']).toBe(1);
    expect(onNameConflict).not.toHaveBeenCalled();
  });

  it.each([
    ['1.5', '3000000000', 4.5],
    ['1.5', undefined, 1.5],
    ['0', '2500000000', 2.5],
    // 0.1 + 0.2 in floating point is 0.30000000000000004.
    ['0.1', '200000000', 0.3],
    ['0.000000001', '2', 0.000000003],
    ['1234567.123456789', '1000000000', 1234568.123456789],
  ])('adds what a split session consumed before: %s + %s billionths = %s', (running, earlier, sum) => {
    expect(withEarlierConsumption(running, earlier)).toBe(sum);
  });
});
