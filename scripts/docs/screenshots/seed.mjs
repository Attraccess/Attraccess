#!/usr/bin/env node
// Fills an EMPTY development instance with a made-up workshop for the screenshots of the manual (capture.mjs).
//
//   docker run -d --name docs-mail -p 127.0.0.1:1035:1025 axllent/mailpit
//   docker run -d --name docs-mqtt -p 127.0.0.1:1894:1883 eclipse-mosquitto:2 mosquitto -c /mosquitto-no-auth.conf
//   PORT=3070 VITE_PORT=4270 pnpm serve --license=all --with-plugin=printers,reservations,shelly,status-wall
//   DOCS_APP_URL=http://localhost:4270 node scripts/docs/screenshots/seed.mjs
//
// Sessions of past weeks, readers and cards can't be made through the API, so those rows go straight into the database
// of DATABASE_URL (.env). It refuses an instance that already has users.
//
// demo-data/<area>.mjs adds what only the shots of one area need: export default async ({ call, ids, machine, …, at }) => {}.
// `node scripts/docs/screenshots/seed.mjs --area=<area>` runs only that file, on an instance that already has the demo.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mqtt from 'mqtt';
import pg from 'pg';
import sharp from 'sharp';
import { APP_URL, DEMO_PASSWORD, PEOPLE, machinePicture } from './demo.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const MQTT_PORT = Number(process.env.DOCS_MQTT_PORT ?? 1894);
const SMTP_PORT = Number(process.env.DOCS_SMTP_PORT ?? 1035);
const databaseUrl =
  process.env.DATABASE_URL ?? /^DATABASE_URL="?([^"\n]+)/m.exec(fs.readFileSync(path.join(root, '.env'), 'utf8'))?.[1];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (days, hour, minute = 0) => {
  const date = new Date(Date.now() + days * DAY);
  date.setHours(hour, minute, 0, 0);
  return date;
};

/** Repeats the request until the API has read the new license key. */
async function onceLicensed(...request) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await guest(...request);
    } catch (error) {
      if (attempt === 3 || !error.message.includes('LICENSE_NOT_VALID')) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20_000));
    }
  }
}

let warnings = 0;
/** JSON, or a form when the body is FormData. */
function requestOf(method, token, body) {
  const headers = { Origin: APP_URL };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!body || body instanceof FormData) return { method, headers, body };
  return { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

/** Stops the seeding, unless the demo can do without this request. */
function refused(message, optional) {
  if (!optional) throw new Error(message);
  warnings += 1;
  console.warn(`skipped: ${message}`);
  return null;
}

/** One signed-in person; call(method, path, body) sends JSON, or a form when the body is FormData. */
async function signIn(person) {
  let token = null;
  const call = async (method, url, body, { optional = false } = {}) => {
    const response = await fetch(`${APP_URL}/api${url}`, requestOf(method, token, body));
    const text = await response.text();
    if (!response.ok) {
      const who = person ?? 'nobody';
      return refused(`${method} ${url} as ${who}: ${response.status} ${text.slice(0, 300)}`, optional);
    }
    return text ? JSON.parse(text) : null;
  };
  if (person) {
    const session = await call('POST', '/auth/session/local', {
      username: PEOPLE[person].username,
      password: DEMO_PASSWORD,
      tokenLocation: 'body',
    });
    token = session.authToken;
  }
  return call;
}

/** The picture of a machine as an upload. */
const picture = async (icon, color) =>
  new Blob([await sharp(machinePicture(icon, color)).png().toBuffer()], { type: 'image/png' });

const formOf = (fields) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value instanceof Blob) form.append(key, value, 'picture.png');
    else if (value !== undefined) form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  return form;
};

const database = new pg.Client({ connectionString: databaseUrl });
await database.connect();
const { rows: existing } = await database.query('select count(*)::int as users from "user"');

/** Runs demo-data/<area>.mjs with everything the base demo made, looked up by name. */
async function addAreas(areas) {
  const byName = async (table) =>
    Object.fromEntries((await database.query(`select id, name from ${table}`)).rows.map(({ id, name }) => [name, id]));
  const call = Object.fromEntries(
    await Promise.all(Object.keys(PEOPLE).map(async (person) => [person, await signIn(person)])),
  );
  const { rows: users } = await database.query('select id, username from "user"');
  const shared = {
    call,
    database,
    at,
    formOf,
    picture,
    ids: Object.fromEntries(
      Object.entries(PEOPLE).map(([person, { username }]) => [
        person,
        users.find((user) => user.username === username)?.id,
      ]),
    ),
    resources: await byName('resource'),
    groups: await byName('resource_group'),
    projects: await byName('project'),
    mqttDevices: await byName('mqtt_device'),
    mqttServers: await byName('mqtt_server'),
    readers: await byName('attractap'),
  };
  for (const area of areas) await (await import(`./demo-data/${area}.mjs`)).default(shared);
}

const onlyArea = process.argv.find((argument) => argument.startsWith('--area='))?.slice('--area='.length);
if (onlyArea) {
  await addAreas([onlyArea]);
  await database.end();
  console.log(warnings ? `Done, ${warnings} optional steps skipped (see above).` : 'Done.');
  process.exit(0);
}
if (existing[0].users > 0) {
  console.error('This instance already has users. The demo workshop only goes into an empty development instance.');
  process.exit(1);
}

// ----- Settings and people -------------------------------------------------------------------------------------------
const guest = await signIn(null);
await guest('POST', '/settings/first-time-setup', {
  app: { url: APP_URL, publicInternetUrl: APP_URL, defaultLanguage: 'en' },
  smtp: { service: 'SMTP', host: '127.0.0.1', port: SMTP_PORT, secure: false, from: 'workshop@example.com' },
});
// The TEST license belongs to one application URL, which was just set; a running API notices the new key within a minute.
execFileSync('pnpm', ['dev:license', '--license=all'], { cwd: root, stdio: 'ignore' });
const ids = {};
for (const [person, profile] of Object.entries(PEOPLE)) {
  const user = await onceLicensed('POST', '/users', {
    ...profile,
    email: `${profile.username}@example.com`,
    password: DEMO_PASSWORD,
    strategy: 'local_password',
  });
  ids[person] = user.id;
  await database.query('update "user" set "isEmailVerified" = true where id = $1', [user.id]);
  // Five sign-ups and the sign-ins of a capture run would otherwise hit the limit for a single address.
  if (person === 'admin')
    await (
      await signIn('admin')
    )('PATCH', '/settings/auth/rate-limit', { maxAttempts: 100, windowSeconds: 60 });
}
const admin = await signIn('admin');
const member = await signIn('member');
await admin('PATCH', '/settings/resources/visibility', { listVisibility: 'authenticated' });
const introducer = await signIn('introducer');
const colleague = await signIn('colleague');
const newcomer = await signIn('newcomer');

// ----- Machines, doors, groups ---------------------------------------------------------------------------------------
const MACHINES = {
  laser: ['Epilog Fusion Laser', 'zap', '#b4552d', '610 × 305 mm · 40 W · CO₂', { maxSessionDurationMinutes: 240 }],
  printer: ['Prusa MK4 #1', 'box', '#246e7b', '250 × 210 × 220 mm · PLA, PETG', { maxParallelSessions: 1 }],
  printer2: ['Prusa MK4 #2', 'box', '#246e7b', '250 × 210 × 220 mm · PLA, PETG', {}],
  cnc: ['Shapeoko CNC', 'cog', '#4a5a8a', '838 × 838 × 95 mm', { supervisionMode: 'supervision_allowed' }],
  saw: ['Festool Kapex KS 120', 'axe', '#7a5a2f', 'Ø 260 mm · 1600 W', {}],
  drill: ['Bosch PBD 40', 'drill', '#3f7a4d', 'Ø 13 mm · 710 W', {}],
  door: ['Workshop', 'door-open', '#5b4a78', '', { type: 'door', separateUnlockAndUnlatch: true }],
};
const GUIDE = `# Epilog Fusion Laser\n\n1. Extraction on · Absaugung an\n2. Lid closed · Deckel zu\n3. Focus · Fokus: 50.8 mm\n\n| Material | Speed | Power |\n| --- | --- | --- |\n| 3 mm MDF | 12 % | 100 % |\n| 3 mm PMMA | 8 % | 100 % |\n`;
const machine = {};
for (const [key, [name, icon, color, description, extra]] of Object.entries(MACHINES)) {
  const created = await admin(
    'POST',
    '/resources',
    formOf({
      name,
      type: 'machine',
      description,
      image: await picture(icon, color),
      ...(key === 'laser' && { documentationType: 'markdown', documentationMarkdown: GUIDE }),
      ...extra,
    }),
  );
  machine[key] = created.id;
}
const group = {};
for (const [key, name, members] of [
  ['print', '3D', ['printer', 'printer2']],
  ['wood', 'Holz · Wood', ['saw', 'drill', 'cnc']],
]) {
  group[key] = (await admin('POST', '/resource-groups', { name })).id;
  for (const item of members) await admin('POST', `/resource-groups/${group[key]}/resources/${machine[item]}`);
}
for (const item of ['laser', 'cnc'])
  await admin('POST', `/resources/${machine[item]}/introducers/${ids.introducer}/grant`, { type: 'introducer' });
await admin('POST', `/resources/${machine.laser}/introducers/${ids.colleague}/grant`, { type: 'maintainer' });
await admin('POST', `/resource-groups/${group.print}/introducers/${ids.introducer}/grant`, { type: 'introducer' });
for (const person of ['admin', 'member', 'colleague', 'introducer']) {
  for (const item of ['laser', 'door'])
    await admin('POST', `/resources/${machine[item]}/introductions/${ids[person]}/grant`, {});
  await admin('POST', `/resource-groups/${group.print}/introductions/${ids[person]}/grant`, {});
}
await admin('POST', `/resource-groups/${group.wood}/introductions/${ids.member}/grant`, {});
await admin('POST', `/resource-groups/${group.wood}/introductions/${ids.admin}/grant`, {});

// ----- Prices, forms, projects ---------------------------------------------------------------------------------------
await admin('POST', '/billing/configuration', { currency: 'EUR' }, { optional: true });
for (const [item, prices] of [
  ['laser', { creditsPerUsage: 100, creditsPerMinute: 10 }],
  ['printer', { creditsPerUsage: 50, creditsPerMinute: 1 }],
]) {
  await admin('GET', `/resources/${machine[item]}/billing/configuration`); // The first read creates it.
  await admin('POST', `/resources/${machine[item]}/billing/configuration`, prices);
}
for (const [person, amount] of [
  ['member', 5000],
  ['colleague', 2000],
  ['admin', 3000],
  ['introducer', 1500],
])
  await admin('POST', `/users/${ids[person]}/billing/transactions`, { amount });
const project = {};
for (const [key, name, description] of [
  ['robot', 'Robotik AG', 'Chassis v2'],
  ['fair', 'Maker Faire 2027', 'Demo'],
  ['kayak', 'Kajak', 'Stitch & glue'],
])
  project[key] = (await member('POST', '/projects', formOf({ name, description }))).id;
await member(
  'POST',
  `/projects/${project.robot}/invitations`,
  { invitedUserId: ids.newcomer, role: 'viewer' },
  { optional: true },
);
await database.query(`insert into project_members ("projectId", "userId") values ($1, $2), ($1, $3)`, [
  project.robot,
  ids.colleague,
  ids.introducer,
]);

const form = await admin(
  'POST',
  '/forms',
  {
    name: 'Safety check · Sicherheitscheck',
    scope: 'resource',
    resourceId: machine.laser,
    isRequiredOnResourceUsageStart: true,
    isRequiredOnResourceUsageTakeOver: false,
    isRequiredOnResourceUsageEnd: false,
    fields: [
      {
        name: 'Material',
        position: 0,
        type: 'select',
        isRequired: true,
        options: ['MDF', 'PMMA', 'Leder / Leather', 'Papier / Paper'],
      },
      { name: 'Absaugung an? · Extraction on?', position: 1, type: 'boolean', isRequired: true },
      { name: 'mm', position: 2, type: 'number', isRequired: false },
    ],
  },
  { optional: true },
);

// ----- Sessions of the last weeks ------------------------------------------------------------------------------------
const PLAN = [
  ['laser', 'member', 'robot', -1, 10, 45],
  ['laser', 'colleague', null, -2, 14, 80],
  ['laser', 'member', 'fair', -4, 16, 30],
  ['laser', 'admin', null, -6, 9, 65],
  ['laser', 'member', 'robot', -9, 11, 120],
  ['laser', 'introducer', null, -12, 13, 25],
  ['printer', 'member', 'robot', -1, 13, 210],
  ['printer', 'colleague', null, -3, 9, 340],
  ['printer', 'admin', null, -5, 12, 95],
  ['printer2', 'member', 'fair', -2, 8, 480],
  ['printer2', 'introducer', null, -7, 10, 260],
  ['saw', 'member', 'kayak', -3, 15, 40],
  ['saw', 'admin', null, -8, 10, 55],
  ['drill', 'member', 'kayak', -3, 16, 15],
  ['cnc', 'member', 'kayak', -10, 9, 150],
  ['cnc', 'admin', null, -13, 14, 90],
]; // machine, person, project, days, hour, minutes
for (const [item, person, plan, days, hour, minutes] of PLAN) {
  const start = at(days, hour, 5);
  const end = new Date(start.getTime() + minutes * 60_000);
  const { rows } = await database.query(
    `insert into resource_usage ("usageAction", "resourceId", "userId", "startTime", "endTime", "projectId", "isFinalized", "endReason")
     values ('usage', $1, $2, $3, $4, $5, true, null) returning id`,
    [machine[item], ids[person], start, end, plan && project[plan]],
  );
  const price = { laser: 100 + 10 * minutes, printer: 50 + minutes }[item];
  if (!price) continue;
  const { rows: paid } = await database.query(
    `insert into billing_transaction ("userId", amount, "initiatorId", "resourceUsageId", status, "createdAt", "updatedAt")
     values ($1, $2, $1, $3, 'completed', $4, $4) returning id`,
    [ids[person], -price, rows[0].id, end],
  );
  await database.query(
    `insert into billing_transaction_item ("billingTransactionId", name, "unitPrice", quantity) values ($1, 'Start', $2, 1), ($1, 'Minutes', $3, $4)`,
    [paid[0].id, ...{ laser: [-100, -10], printer: [-50, -1] }[item], minutes],
  );
}
await colleague('POST', `/resources/${machine.printer}/usage/start`, { notes: '' });

// ----- Maintenance, messages, dashboard -------------------------------------------------------------------------------
await admin('POST', `/resources/${machine.saw}/maintenances`, {
  startTime: at(0, 0, 5).toISOString(),
  endTime: at(1, 18).toISOString(),
  reason: 'Sägeblatt · Saw blade',
});
await admin(
  'POST',
  `/resources/${machine.laser}/maintenances`,
  {
    startTime: at(6, 9).toISOString(),
    endTime: at(6, 12).toISOString(),
    reason: 'Optik reinigen · Clean optics',
  },
  { optional: true },
);
for (const [name, body] of [
  ['Filter', { triggerType: 'USAGE_HOURS', usageHoursConfig: { duration: 50, unit: 'HOURS' } }],
  ['Service', { triggerType: 'TIME_INTERVAL', timeIntervalConfig: { duration: 90, unit: 'DAYS' } }],
])
  await admin('POST', `/resources/${machine.laser}/maintenance-schedules`, { name, enabled: true, ...body });
await member(
  'POST',
  `/resources/${machine.laser}/maintenance-requests`,
  { reason: 'Linse verschmutzt · Dirty lens' },
  { optional: true },
);
await newcomer('POST', `/messaging/resources/${machine.laser}/introduction-request`, undefined, { optional: true });
for (const [itemType, itemId, size] of [
  ['resource', String(machine.laser), 'medium'],
  ['resource', String(machine.printer), 'medium'],
])
  for (const call of [admin, member])
    await call('PATCH', '/dashboard/pins', { kind: 'add', item: { itemType, itemId }, size }, { optional: true });

// ----- Devices and flows ---------------------------------------------------------------------------------------------
const server = await admin('POST', '/mqtt/servers', {
  name: 'Workshop MQTT',
  host: '127.0.0.1',
  port: MQTT_PORT,
});
const broker = await mqtt.connectAsync(`mqtt://127.0.0.1:${MQTT_PORT}`);
const plug = (id, name) => {
  const device = { identifiers: [`zigbee2mqtt_${id}`], name, manufacturer: 'IKEA', model: 'INSPELNING' };
  const common = { state_topic: `zigbee2mqtt/${id}`, device, origin: { name: 'Zigbee2MQTT' } };
  return [
    [
      `homeassistant/switch/${id}/switch/config`,
      {
        ...common,
        name: null,
        unique_id: `${id}_switch`,
        command_topic: `zigbee2mqtt/${id}/set`,
        payload_on: '{"state":"ON"}',
        payload_off: '{"state":"OFF"}',
        value_template: '{{ value_json.state }}',
        state_on: 'ON',
        state_off: 'OFF',
      },
    ],
    [
      `homeassistant/sensor/${id}/power/config`,
      {
        ...common,
        name: 'Power',
        unique_id: `${id}_power`,
        device_class: 'power',
        state_class: 'measurement',
        unit_of_measurement: 'W',
        value_template: '{{ value_json.power }}',
      },
    ],
    [
      `homeassistant/sensor/${id}/energy/config`,
      {
        ...common,
        name: 'Energy',
        unique_id: `${id}_energy`,
        device_class: 'energy',
        state_class: 'total_increasing',
        unit_of_measurement: 'kWh',
        value_template: '{{ value_json.energy }}',
      },
    ],
    [`zigbee2mqtt/${id}`, { state: 'ON', power: 38.4, energy: 12.71 }],
  ];
};
for (const [topic, payload] of [
  ...plug('0x01', 'Laser plug'),
  ...plug('0x02', 'Extraction plug'),
  ...plug('0x03', 'Light'),
])
  await broker.publishAsync(topic, JSON.stringify(payload), { retain: true, qos: 1 });
const found = await admin('POST', '/devices/mqtt/discover', { language: 'en' }, { optional: true });
const device = {};
for (const item of (found?.devices ?? []).filter(({ name }) => name !== 'Light')) {
  const saved = await admin(
    'POST',
    '/devices/mqtt',
    { name: item.name, definition: item.definition },
    { optional: true },
  );
  if (saved) device[item.name] = saved.id;
}

const control = (name, action, label, x, y) => ({
  type: 'output.device.control',
  position: { x, y },
  data: {
    provider: 'mqtt',
    deviceId: device[name],
    parts: ['main'],
    action,
    label,
    failureBehavior: 'log-and-continue',
  },
});
/** Saves a flow as the editor does; links are [from, to, output] by position in the list. */
async function flow(url, name, editorMode, nodes, links) {
  const created = await admin('POST', url, { name, enabled: true }, { optional: true });
  if (!created) return;
  await admin('PATCH', `${url}/${created.id}`, { editorMode }, { optional: true });
  const placed = nodes.map((node) => ({ id: crypto.randomUUID(), data: {}, ...node }));
  const edges = links.map(([from, to, sourceHandle = 'output']) => ({
    id: crypto.randomUUID(),
    source: placed[from].id,
    target: placed[to].id,
    sourceHandle,
    targetHandle: 'input',
  }));
  await admin('PUT', `${url}/${created.id}/canvas`, { nodes: placed, edges }, { optional: true });
}
if (device['Laser plug'] && device['Extraction plug']) {
  await flow(
    `/resources/${machine.laser}/flows`,
    'Power · Strom',
    'advanced',
    [
      { type: 'input.resource.usage.started', position: { x: 0, y: 0 } },
      control('Laser plug', 'switch_on', 'laser_on', -210, 240),
      control('Extraction plug', 'switch_on', 'extraction_on', 210, 240),
      { type: 'input.resource.usage.stopped', position: { x: 840, y: 0 } },
      control('Laser plug', 'switch_off', 'laser_off', 630, 240),
      { type: 'processing.wait', position: { x: 1050, y: 240 }, data: { duration: 2, unit: 'minutes' } },
      control('Extraction plug', 'switch_off', 'extraction_off', 1050, 480),
    ],
    [
      [0, 1],
      [0, 2],
      [3, 4],
      [3, 5],
      [5, 6],
    ],
  );
  await flow(
    `/resources/${machine.cnc}/flows`,
    'Power · Strom',
    'simple',
    [
      { type: 'input.resource.usage.started', position: { x: 0, y: 0 } },
      control('Extraction plug', 'switch_on', 'start_1', 0, 240),
      { type: 'input.resource.usage.stopped', position: { x: 0, y: 480 } },
      control('Extraction plug', 'switch_off', 'end_1', 0, 720),
    ],
    [
      [0, 1],
      [2, 3],
    ],
  );
}

// ----- Readers and cards ---------------------------------------------------------------------------------------------
for (const [name, items, version] of [
  ['Laser', ['laser'], '2.0.3'],
  ['Workshop door', ['door'], '2.0.3'],
  ['3D', ['printer', 'printer2'], '2.0.2'],
]) {
  const { rows } = await database.query(
    `insert into attractap (name, "pairingState", "pairedAt", "firmwareName", "firmwareVariant", "firmwareVersion", "firstConnection", "lastConnection")
     values ($1, 'paired', now() - interval '40 days', 'attractap', 'touch', $2, now() - interval '40 days', now()) returning id`,
    [name, version],
  );
  for (const item of items)
    await database.query('insert into attractap_resources_resource ("attractapId", "resourceId") values ($1, $2)', [
      rows[0].id,
      machine[item],
    ]);
}
for (const [index, person] of ['admin', 'member', 'colleague', 'introducer'].entries())
  await database.query(
    `insert into nfc_card (uid, "userId", "isActive", "lastSeen") values ($1, $2, true, now() - interval '3 hours')`,
    [`04a1b2c3d4e5${index}0`, ids[person]],
  );

// ----- Reservations --------------------------------------------------------------------------------------------------
for (const item of ['laser', 'printer', 'printer2', 'cnc'])
  await admin('PUT', `/reservations/resources/${machine[item]}/settings`, { enabled: true }, { optional: true });
for (const [call, item, days, hour, minutes, note] of [
  [member, 'laser', 1, 10, 120, 'Chassis v2'],
  [colleague, 'laser', 1, 14, 90, ''],
  [admin, 'laser', 2, 9, 60, ''],
  [member, 'printer2', 1, 9, 240, ''],
  [colleague, 'cnc', 2, 13, 120, ''],
  [introducer, 'laser', 3, 15, 60, ''],
  [member, 'laser', 3, 11, 60, ''],
])
  await call(
    'POST',
    '/reservations',
    { resourceId: machine[item], startTime: at(days, hour).toISOString(), durationMinutes: minutes, note },
    { optional: true },
  );
await admin(
  'POST',
  '/status-wall/walls',
  { name: 'Workshop', selection: { all: true, resourceIds: [], groupIds: [] } },
  { optional: true },
);

const dataFolder = fileURLToPath(new URL('./demo-data/', import.meta.url));
if (fs.existsSync(dataFolder))
  await addAreas(
    fs
      .readdirSync(dataFolder)
      .map((file) => path.basename(file, '.mjs'))
      .sort(),
  );

await broker.endAsync();
await database.end();
console.log(JSON.stringify({ ids, machine, group, project, form: form?.id, server: server?.id, device }, null, 2));
console.log(warnings ? `Done, ${warnings} optional steps skipped (see above).` : 'Done.');
