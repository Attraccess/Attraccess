// Extra demo data for shots/flows.mjs. Mitre saw: a flow in simple mode, and a flow that measures energy with its meter.
// Drill: a flow on the canvas, and one with variables that switches nothing, so the shots can test it. Also one global
// flow. Running it twice changes nothing.
import { randomUUID } from 'node:crypto';

const node = (type, x, y, data = {}) => ({ id: randomUUID(), type, position: { x, y }, data });
/** Links are [from, to, output] by position in the list of nodes. */
const canvas = (nodes, links) => ({
  nodes,
  edges: links.map(([from, to, sourceHandle = 'output']) => ({
    id: randomUUID(),
    source: nodes[from].id,
    target: nodes[to].id,
    sourceHandle,
    targetHandle: 'input',
  })),
});

export default async function addFlowData({ call, database, resources, mqttDevices }) {
  const saw = resources['Festool Kapex KS 120'];
  const plug = (name) => ({ provider: 'mqtt', deviceId: mqttDevices[name] });
  const control = (action, label, x, y, name = 'Extraction plug') =>
    node('output.device.control', x, y, {
      ...plug(name),
      parts: ['main'],
      action,
      label,
      failureBehavior: 'fail-flow',
    });

  const flows = `/resources/${saw}/flows`;
  const add = async (url, name, editorMode, { nodes, edges }, enabled = true) => {
    if ((await call.admin('GET', url)).some((flow) => flow.name === name)) return;
    const { id } = await call.admin('POST', url, { name, enabled });
    if (editorMode) await call.admin('PATCH', `${url}/${id}`, { editorMode });
    await call.admin('PUT', `${url}/${id}/canvas`, { nodes, edges });
  };

  await add(
    flows,
    'Power · Strom',
    'simple',
    canvas(
      [
        node('input.resource.usage.started', 0, 0),
        control('switch_on', 'start_1', 0, 240),
        node('input.resource.usage.stopped', 0, 480),
        control('switch_off', 'end_1', 0, 720),
      ],
      [
        [0, 1],
        [2, 3],
      ],
    ),
  );

  const meters = await call.admin('GET', `/resources/${saw}/metering/meters`);
  const meter =
    meters.find(({ name }) => name === 'kWh') ??
    (await call.admin('POST', `/resources/${saw}/metering/meters`, { name: 'kWh' }));
  if (!meters.length)
    // Meter values are stored in billionths.
    await database.query(`update resource_meter set "lifetimeValue" = '142600000000' where id = $1`, [meter.id]);
  const read = (x, y) =>
    node('processing.device.read-state', x, y, { ...plug('Extraction plug'), part: 'main', state: 'energy' });
  await add(
    flows,
    'Energy · Energie',
    'advanced',
    canvas(
      [
        node('input.resource.metering.start', 0, 0, { meterId: meter.id }),
        read(0, 240),
        node('output.resource.metering.ready', 0, 480, { meterId: meter.id, baselineValue: '{{device.value}}' }),
        node('input.resource.metering.collect', 460, 0, { meterId: meter.id, interimIntervalMinutes: 0 }),
        read(460, 240),
        node('output.resource.metering.report', 460, 480, {
          meterId: meter.id,
          mode: 'total',
          value: '{{device.value}}',
        }),
      ],
      [
        [0, 1],
        [1, 2],
        [3, 4],
        [4, 5],
      ],
    ),
  );

  const drill = `/resources/${resources['Bosch PBD 40']}/flows`;
  await add(
    drill,
    'Power · Strom',
    'advanced',
    canvas(
      [
        node('input.resource.usage.started', 0, 0),
        control('switch_on', 'machine_on', -140, 240, 'Laser plug'),
        control('switch_on', 'extraction_on', 140, 240),
        node('input.resource.usage.stopped', 560, 0),
        control('switch_off', 'machine_off', 420, 240, 'Laser plug'),
        control('switch_off', 'extraction_off', 700, 240),
      ],
      [
        [0, 1],
        [0, 2],
        [3, 4],
        [3, 5],
      ],
    ),
  );
  const inUse = (value) => ({ variables: [{ key: 'in_use', scope: 'resource', value }] });
  const isFalse = (path) => ({ path, comparisonOperator: '=', comparisonValue: 'false' });
  await add(
    drill,
    'Extraction · Absaugung',
    'advanced',
    canvas(
      [
        node('input.resource.usage.started', 0, 0),
        control('switch_on', 'extraction_on', 0, 220),
        node('processing.variables.set', 0, 460, inUse('true')),
        node('input.resource.usage.stopped', 300, 0),
        node('processing.variables.set', 300, 220, inUse('false')),
        node('input.variable.changed', 620, 0, { watches: [{ key: 'in_use', scope: 'resource' }], source: 'any' }),
        node('processing.if', 620, 390, isFalse('change.newValue')),
        node('processing.wait', 620, 580, { duration: 2, unit: 'minutes' }),
        node('processing.variables.get', 1100, 150, {
          variables: [{ key: 'in_use', scope: 'resource', payloadPath: 'in_use_now' }],
        }),
        node('processing.if', 1100, 400, isFalse('in_use_now')),
        control('switch_off', 'extraction_off', 1100, 590),
      ],
      [
        [0, 1],
        [1, 2],
        [3, 4],
        [5, 6],
        [6, 7, 'output-true'],
        [7, 8],
        [8, 9],
        [9, 10, 'output-true'],
      ],
    ),
    false,
  );

  await add(
    drill,
    'Too much power · Zu viel Leistung',
    'advanced',
    canvas(
      [
        node('input.variable.changed', 0, 0, { watches: [{ key: 'power', scope: 'resource' }], source: 'any' }),
        node('processing.variables.get', 0, 310, {
          variables: [{ key: 'power_limit', scope: 'resource', payloadPath: 'limit' }],
        }),
        node('processing.if', 0, 540, {
          path: 'change.newValue',
          comparisonOperator: '>',
          comparisonValueIsPath: true,
          comparisonValue: 'limit',
        }),
        node('processing.set-payload', -200, 710, {
          entries: [{ key: 'message', value: '{{resource.name}}: {{change.newValue}} W' }],
        }),
        node('processing.variables.set', -200, 920, {
          variables: [{ key: 'message', scope: 'flow', value: '{{message}}' }],
        }),
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3, 'output-true'],
        [3, 4],
      ],
    ),
  );
  const { id } = (await call.admin('GET', drill)).find(({ name }) => name.startsWith('Too much power'));
  for (const [scope, key, value] of [
    ['flow', 'message', 'Bosch PBD 40: 1820 W'],
    ['resource', 'power', 640],
    ['resource', 'power_limit', 1500],
    ['global', 'workshop_open', true],
  ])
    await call.admin('PUT', `${drill}/${id}/variables/${scope}/${key}`, { value });

  await add(
    '/flows',
    'Out of order · Defekt',
    null,
    canvas(
      [
        node('input.resource.health.changed', 0, 0),
        node('processing.if', 0, 240, {
          path: 'health.status',
          comparisonOperator: '=',
          comparisonValue: 'unhealthy',
        }),
        node('processing.variables.set', -210, 480, {
          variables: [{ scope: 'global', key: 'last_out_of_order', value: '{{resource.name}}' }],
        }),
      ],
      [
        [0, 1],
        [1, 2, 'output-true'],
      ],
    ),
  );
}
