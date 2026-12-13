import { CustomDeviceDefinitionSchema } from '@attraccess/application-models';
import { convert, convertOne, edges, flow, node } from './flow-builder.test-fixture';
import type { Flow, FlowNode } from './flows';
import { runNew, runOld, type Answers } from './run-flow.test-fixture';

const HTTP = 'output.http.sendRequest';
const SEND = 'output.mqtt.sendMessage';
const WAIT = 'processing.mqtt.waitForMessage';
const say = (id: string, message: string): FlowNode =>
  node(id, 'processing.variables.set', {
    variables: [{ scope: 'resource', key: 'k', value: message }],
  });
const http = (id: string, data = {}): FlowNode =>
  node(id, HTTP, { url: 'http://10.0.0.5/x', method: 'GET', failureBehavior: 'fail-flow', ...data });

const MESSAGE = {
  serverId: 1,
  topic: 'a/b',
  payload: { value: 21.5, unit: '<°C>', list: [{ n: 1 }, { n: 2 }], on: true, name: 'x & y', nested: { deep: 'd' } },
};

/** Templates after a message started the flow. */
const TEMPLATES = [
  'plain text',
  '{{payload.value}}',
  '{{{payload.name}}} and {{payload.name}}',
  '{"t":{{json payload}},"s":"{{topic}}"}',
  '{{serverId}}/{{topic}}',
  'x {{~ serverId ~}} y',
  '{{#if serverId}}yes{{/if}} {{add serverId 1}}',
  '{{#if payload.on}}ON{{else}}OFF{{/if}}',
  '{{#if payload.off}}a{{else if payload.on}}{{payload.value}}{{else}}c{{/if}}',
  '{{#each payload.list}}{{n}}:{{../topic}}:{{@root.payload.unit}};{{/each}}',
  '{{#each payload.list as |item index|}}{{item.n}}{{index}}{{payload.value}}{{/each}}',
  '{{#each payload.list}}{{#if n}}{{../topic}}{{this.n}}{{/if}}{{else}}{{topic}}{{/each}}',
  '{{#with payload.nested}}{{deep}} {{../payload.unit}}{{/with}}',
  '{{#with payload as |p|}}{{p.value}} {{topic}}{{/with}}',
  '{{#payload.list}}{{n}}{{/payload.list}}',
  '{{#payload.on}}on{{/payload.on}}{{^payload.off}}off{{/payload.off}}',
  '{{payload.[value]}} {{payload/unit}} {{this.topic}} {{./topic}}',
  '{{lookup payload "value"}} {{lookup this "topic"}} {{lookup (lookup payload "list") 0}}',
  '{{multiply payload.value 2}} {{json (lookup payload.list 1)}}',
  '{{mapValue payload.on "{\\"true\\":\\"ON\\"}"}}',
  "{{render '{{payload.value}} {{topic}}'}}",
  '\\{{payload}} {{payload.value}}',
  '{{!-- a note --}}\n{{payload.value}}\n  {{~topic~}}  \nend',
  'line one\r\n{{payload.value}}\r\n{{topic}} äöü {{payload.unit}}',
  '{{resource.name}} {{variables.resource.limit}} {{missing}} {{missing.deep}}',
];

describe('the same text before and after the update', () => {
  const start = { node: 'start', payload: MESSAGE };
  const trigger = node('start', 'input.mqtt.message.received', { serverId: 1, topic: 'a/+' });

  it.each(TEMPLATES)('after a message: %s', (template) => {
    const nodes = [
      trigger,
      node('send', SEND, { serverId: 1, topic: `t/${template}`, payload: template }),
      say('say', template),
    ];
    const { flow: converted, definition } = convertOne(nodes);

    expect(
      runNew(converted, definition, { node: 'start', payload: newStart(converted.nodes[0], MESSAGE) }, {}),
    ).toEqual(runOld(flow(nodes), start, {}));
    expect(CustomDeviceDefinitionSchema.parse(definition)).toEqual(definition);
  });

  it.each(TEMPLATES.filter((template) => !/serverId|#payload/.test(template)))(
    'in an HTTP request, and after it: %s',
    (template) => {
      const nodes = [
        trigger,
        http('call', {
          url: `http://{{payload.value}}.local/${template}`,
          method: 'POST',
          headers: { 'X-One': template, 'X-Token': `{{topic}}` },
          body: template,
        }),
        say('say', template),
        node('set', 'processing.set-payload', {
          entries: [
            { key: 'payload.value', value: template },
            { key: 'topic', value: 'new' },
          ],
        }),
        say('after', template),
      ];
      const answers: Answers = { call: { data: { ...MESSAGE, payload: { ...MESSAGE.payload, value: 5 } } } };
      const { flow: converted, definition } = convertOne(nodes);

      expect(
        runNew(converted, definition, { node: 'start', payload: newStart(converted.nodes[0], MESSAGE) }, answers),
      ).toEqual(runOld(flow(nodes), start, answers));
    },
  );

  it.each([
    [
      'a list',
      [1, 2],
      '{{this}} {{#each this}}<{{this}}>{{/each}} {{0}} {{this.[1]}} {{length}} {{#if this}}some{{/if}}',
    ],
    ['an empty list', [], '{{#each this}}x{{else}}none{{/each}} {{#if this}}some{{else}}nothing{{/if}}'],
    ['a text', 'OK <b>', '{{this}} {{{this}}} {{length}}'],
    ['an object', { a: 1 }, '{{a}} {{#with this}}{{a}}{{/with}} {{"a"}}'],
  ])('with %s as the whole answer', (_name, answer, template) => {
    const nodes = [node('start', 'input.button'), http('call'), say('say', template)];
    const { flow: converted, definition } = convertOne(nodes);
    const begin = { node: 'start', payload: { usageId: 1 } };

    expect(runNew(converted, definition, begin, { call: { data: answer } })).toEqual(
      runOld(flow(nodes), begin, { call: { data: answer } }),
    );
  });
});

describe('the same branch before and after the update', () => {
  it.each([
    ['ENERGY.Power', '5'],
    ['1-0:1.8.0', '1234.5'],
    ['["1-0:1.8.0"]', '1234.5'],
    ['ENERGY.Total', ''],
    // Both exist: the field with the dot in its name counts.
    ['a.b', '2'],
  ])('for the field %s of an answer', (path, value) => {
    const nodes = [
      node('start', 'input.button'),
      http('call'),
      node('if', 'processing.if', { path, comparisonOperator: '=', comparisonValue: value }),
    ];
    const answers = { call: { data: { 'ENERGY.Power': 5, '1-0:1.8.0': 1234.5, a: { b: 1 }, 'a.b': 2 } } };
    const begin = { node: 'start', payload: { usageId: 1 } };
    const { flow: converted, definition } = convertOne(nodes);

    const notes = runNew(converted, definition, begin, answers);
    expect(notes).toEqual(runOld(flow(nodes), begin, answers));
    expect(String(notes.at(-1)?.did.value)).toBe(value);
  });
});

const newStart = (trigger: FlowNode, payload: object): object =>
  trigger.type === 'input.device.event' ? { [String(trigger.data.label)]: { data: payload } } : payload;

/** A small generator that always gives the same numbers for the same start. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >> 8) % below;
  };
}

describe('random flows', () => {
  const WORDS = [
    'topic',
    'payload.v',
    'v',
    'response.payload.v',
    'user',
    'flowError.message',
    'companion.delivered',
    'x.y',
    'x',
    'missing',
  ];
  /** Places in the data; a template cannot name those with dots in a name. */
  const PATHS = [...WORDS, 'ENERGY.Power', '1-0:1.8.0', '["1-0:1.8.0"]'];
  // Not `ENERGY` as a whole: an answer with a field `ENERGY.Power` still had it after that, which nobody can tell before.
  const KEYS = ['x', 'x.y', 'v', 'v.z', 'payload.v', 'ENERGY.Power', '1-0:1.8.0'];
  const BEHAVIORS = ['fail-flow', 'failure-output', 'log-and-continue'];

  function randomFlow(random: (below: number) => number): Flow {
    const pick = <T>(list: readonly T[]): T => list[random(list.length)];
    const template = () =>
      pick([
        `{{${pick(WORDS)}}}`,
        `a{{${pick(WORDS)}}}b{{${pick(WORDS)}}}`,
        `{{#if ${pick(WORDS)}}}{{${pick(WORDS)}}}{{/if}}`,
      ]);
    const failureBehavior = () => pick(BEHAVIORS);
    const keys = () => Array.from({ length: 1 + random(3) }, () => pick(KEYS));
    const create = [
      (id: string) => http(id, { body: template(), failureBehavior: failureBehavior() }),
      (id: string) =>
        http(id, { body: template(), completionBehavior: 'dispatch', failureBehavior: failureBehavior() }),
      (id: string) =>
        node(id, SEND, { serverId: 1, topic: 't', payload: template(), failureBehavior: failureBehavior() }),
      (id: string) =>
        node(id, SEND, {
          serverId: 1,
          topic: 't',
          payload: template(),
          responseTopic: 'r',
          failureBehavior: failureBehavior(),
        }),
      (id: string) =>
        node(id, WAIT, { serverId: 2, topic: 'w', timeoutSeconds: 3, failureBehavior: failureBehavior() }),
      (id: string) => node(id, 'output.companion.lock-pc', { deviceId: 5 }),
      (id: string) => say(id, template()),
      (id: string) =>
        node(id, 'processing.set-payload', {
          entries: keys().map((key) => ({ key, value: template() })),
        }),
      (id: string) =>
        node(id, 'processing.variables.get', {
          variables: keys().map((payloadPath) => ({ scope: 'flow', key: template(), payloadPath })),
        }),
      (id: string) =>
        node(id, 'processing.if', {
          path: pick(PATHS),
          comparisonOperator: '=',
          comparisonValue: pick(['1', 'v', 'x', 'ENERGY.Power']),
          comparisonValueIsPath: random(2) === 1,
        }),
    ];
    const start = pick([
      node('0', 'input.button'),
      node('0', 'input.resource.usage.started'),
      node('0', 'input.mqtt.message.received', { serverId: 1, topic: '#' }),
    ]);
    const nodes = [
      start,
      ...Array.from({ length: 2 + random(8) }, (_unused, index) => pick(create)(String(index + 1))),
    ];
    const wires = nodes.slice(1).flatMap(({ id }) =>
      Array.from({ length: 1 + random(2) }, () => {
        // Now and then a later node leads back to an earlier one.
        const source = nodes[random(random(8) === 0 ? nodes.length : Number(id))];
        const handle =
          source.type === 'processing.if'
            ? pick(['output-true', 'output-false'])
            : pick(['output', 'output', 'failure']);
        return `${source.id}:${handle}>${id}`;
      }),
    );
    return flow(nodes, { edges: edges(...new Set(wires)) });
  }

  const answerOf = ({ type }: FlowNode, id: string) => {
    const meter = { 'ENERGY.Power': `power ${id}`, '1-0:1.8.0': `reading ${id}` };
    if (type === HTTP)
      return { v: `answer ${id}`, x: { y: `y ${id}` }, topic: `topic ${id}`, user: `user ${id}`, ...meter };
    return type.startsWith('output.companion')
      ? { delivered: true }
      : { topic: `t ${id}`, payload: { v: `message ${id}` } };
  };

  it('behave the same whenever they are converted, and most are', () => {
    let converted = 0;
    const total = Number(process.env.FUZZ ?? 400);
    for (let seed = 1; seed <= total; seed += 1) {
      const random = randomFrom(seed * 7919);
      const old = randomFlow(random);
      const { flows, devices } = convert([old]);
      if (flows[0].problems.length > 0) continue;
      converted += 1;
      const answers = Object.fromEntries(
        old.nodes.map((found) => [found.id, { data: answerOf(found, found.id), fails: random(3) === 0 }]),
      );
      const payload =
        old.nodes[0].type === 'input.mqtt.message.received'
          ? { serverId: 1, topic: 's', payload: { v: 'start' } }
          : { user: 'me' };
      const start = old.nodes[0].type === 'input.button' ? { usageId: 4 } : payload;
      const definition = devices[0]?.definition;
      const now = runNew(
        { nodes: flows[0].nodes, edges: old.edges },
        definition,
        { node: '0', payload: newStart(flows[0].nodes[0], start) },
        answers,
      );
      expect({ seed, notes: now }).toEqual({ seed, notes: runOld(old, { node: '0', payload: start }, answers) });
    }
    expect(converted / total).toBeGreaterThan(0.5);
  });
});
