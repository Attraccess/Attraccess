import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { planShard, selectTasks, shardNames } from './ci-test-projects.mjs';
import { missingCoverage } from '../crap-score/ci.mjs';

const require = createRequire(import.meta.url);
const { balancedShard } = require('../../tools/jest/duration-sequencer.cjs');

const project = (targets, tags = []) => ({ data: { tags, targets: Object.fromEntries(targets.map((t) => [t, {}])) } });
const nodes = {
  api: project(['build', 'test', 'test-alerting', 'test-scripts', 'e2e']),
  frontend: project(['test', 'test-scripts']),
  shared: project(['test']),
  firmware: project(['test'], ['scope:hardware']),
  'plugin-wago': project(['test', 'e2e', 'pack-test'], ['type:plugin']),
  'plugin-shelly': project(['test'], ['type:plugin']),
};

test('every selected test task runs on exactly one shard of its group', () => {
  for (const group of ['core', 'plugins']) {
    const all = selectTasks(nodes, group);
    const ran = [];
    for (const shard of shardNames(group)) {
      for (const args of planShard(nodes, group, shard)) {
        if (args[0] === 'run') {
          ran.push(args[1]);
          continue;
        }
        const targets = args
          .find((a) => a.startsWith('--targets='))
          .slice(10)
          .split(',');
        const projects = args
          .find((a) => a.startsWith('--projects='))
          .slice(11)
          .split(',');
        for (const p of projects) for (const t of targets) if (nodes[p].data.targets[t]) ran.push(`${p}:${t}`);
      }
    }
    // Split tasks run once per runner shard (each with a different --shard), every other task once.
    assert.deepEqual([...new Set(ran)].sort(), all, group);
    const repeated = ran.filter((task, i) => ran.indexOf(task) !== i);
    assert.ok(
      repeated.every((task) => ['api:test', 'frontend:test', 'plugin-wago:test'].includes(task)),
      group,
    );
  }
  assert.ok(!selectTasks(nodes, 'core').includes('firmware:test'), 'hardware projects stay out of the groups');
});

test('split tasks pass their runner shard and an unknown shard is refused', () => {
  assert.deepEqual(planShard(nodes, 'core', 'api-test-2'), [
    ['run', 'api:test', '--shard=2/5', '--outputStyle=stream'],
  ]);
  assert.deepEqual(planShard(nodes, 'core', 'api-test-alerting'), [
    ['run', 'api:test-alerting', '--outputStyle=stream'],
  ]);
  assert.throws(() => planShard(nodes, 'core', 'api-test-9'), /Unknown core test shard/);
  assert.throws(() => planShard({ shared: nodes.shared }, 'core', 'api-test-1'), /not a core test task/);
  // Without a shard, the whole group runs in one run-many, as before sharding.
  assert.equal(planShard(nodes, 'core').length, 1);
});

test('the duration sequencer splits files into disjoint, balanced shards', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => path.resolve(`unlisted-${name}.spec.ts`));
  const shards = [1, 2, 3].map((i) => [...balancedShard(files, i, 3)]);
  assert.deepEqual(shards.flat().sort(), [...files].sort());
  for (const shard of shards) assert.equal(shard.length, 2);
  // Recorded durations put the two longest suites on different shards.
  const durations = require('../../tools/jest/test-durations.json');
  const [first, second] = Object.entries(durations)
    .sort((a, b) => b[1] - a[1])
    .map(([file]) => path.resolve(file));
  const placed = [1, 2].map((i) => balancedShard([first, second, ...files], i, 2));
  assert.ok(placed.some((s) => s.has(first) && !s.has(second)));
});

test('CRAP CI scores from uploaded coverage and reruns only what no shard covered', () => {
  const crap = (root, dependsOn) => ({ data: { root, targets: { 'crap-score': { dependsOn } } } });
  const graph = { api: crap('apps/api', ['test', 'test-scripts']), companion: crap('apps/companion', ['test']) };
  const uploaded = new Set([path.join('coverage', 'apps', 'api', 'test')]);
  const exists = (directory) => uploaded.has(path.relative(path.resolve('.'), directory));
  assert.deepEqual(
    [...missingCoverage(graph, ['api', 'companion'], exists)],
    [
      ['api', ['test-scripts']],
      ['companion', ['test']],
    ],
  );
});

test('a shard runs every invocation and fails when any of them failed', async () => {
  const { parseArgs, runPlan } = await import('./ci-test-projects.mjs');
  assert.deepEqual(parseArgs(['--group=plugins', '--shard=plugins-rest']), { group: 'plugins', shard: 'plugins-rest' });
  assert.deepEqual(parseArgs([]), { group: 'core', shard: undefined });
  const ran = [];
  const run = async (args) => (ran.push(args[1]), args[1] === 'b' ? 1 : 0);
  assert.equal(
    await runPlan(
      [
        ['run', 'a'],
        ['run', 'b'],
        ['run', 'c'],
      ],
      run,
    ),
    1,
  );
  assert.deepEqual(ran, ['a', 'b', 'c']);
  assert.equal(await runPlan([['run', 'a']], run), 0);
});

test('CRAP CI runs the missing coverage targets and every project score, counting failures', async () => {
  const { parseBase, scoreProjects } = await import('../crap-score/ci.mjs');
  assert.equal(parseBase(['--base=origin/main']), 'origin/main');
  assert.throws(() => parseBase([]), /Usage/);
  const crap = (root, command) => ({
    data: { root, targets: { 'crap-score': { dependsOn: ['test'], options: { command } } } },
  });
  const graph = { a: crap('libs/a', 'score a'), b: crap('libs/b', 'score b') };
  const calls = [];
  const run = async (command, args) => (calls.push(args.at(-1)), args.at(-1) === 'score b' ? 1 : 0);
  const exists = (directory) => directory.endsWith(path.join('libs', 'a', 'test'));
  assert.equal(await scoreProjects(graph, ['a', 'b'], run, exists), 1);
  assert.deepEqual(calls, ['--projects=b', 'score a', 'score b']);
});
