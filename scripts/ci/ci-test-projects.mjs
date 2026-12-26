/* eslint-disable no-console -- CI progress output is intentional. */
import { spawn } from 'node:child_process';

const GROUPS = ['core', 'plugins', 'software'];

/**
 * How each group is spread over CI runners. A split task runs on `count` runners, each with its test runner's own
 * `--shard=i/count` (Jest and Vitest both take it), so every test file runs on exactly one of them. An isolated task
 * gets a runner of its own. Every other selected test task runs on the group's `rest` shard, so a new test target is
 * never left out. The shard names are the CI matrix (pull-requests.yml, main-nx-cache.yml, the nightly, release.yml
 * and balena-manual.yml); a test keeps them equal.
 */
export const SHARDS = {
  core: { split: { 'api:test': 3, 'frontend:test': 2 }, isolated: ['api:test-alerting'] },
  plugins: { split: { 'plugin-wago:test': 4 }, isolated: [] },
  software: { split: {}, isolated: [] },
};

const slug = (task) => task.replace(':', '-');

/** Every shard name of a group, in matrix order. */
export function shardNames(group) {
  const { split, isolated } = SHARDS[group];
  return [
    ...Object.entries(split).flatMap(([task, count]) =>
      Array.from({ length: count }, (_, i) => `${slug(task)}-${i + 1}`),
    ),
    ...isolated.map(slug),
    `${group}-rest`,
  ];
}

export function selectTests(nodes, group) {
  if (!GROUPS.includes(group)) throw new Error(`Unknown test group: ${group}`);
  const projects = [];
  const targets = new Set();
  for (const [name, { data }] of Object.entries(nodes)) {
    const tags = data.tags ?? [];
    if (tags.includes('scope:hardware') || tags.includes('scope:companion')) continue;
    const plugin = tags.includes('type:plugin');
    if ((group === 'core' && plugin) || (group === 'plugins' && !plugin)) continue;
    const tests = Object.keys(data.targets ?? {}).filter(
      (target) => target === 'e2e' || target === 'pack-test' || /^test($|-)/.test(target),
    );
    if (tests.length) projects.push(name);
    for (const target of tests) targets.add(target);
  }
  return { projects: projects.sort(), targets: [...targets].sort() };
}

/** The exact `project:target` test tasks of a group. */
export function selectTasks(nodes, group) {
  const { projects } = selectTests(nodes, group);
  return projects.flatMap((project) =>
    Object.keys(nodes[project].data.targets ?? {})
      .filter((target) => target === 'e2e' || target === 'pack-test' || /^test($|-)/.test(target))
      .sort()
      .map((target) => `${project}:${target}`),
  );
}

/**
 * The nx invocations of one shard (or of the whole group without a shard). Each is a list of nx arguments. A
 * project whose every test task is in the selection runs in one shared run-many; a project with only some of them
 * gets a run-many of its own, since run-many runs every listed target of every listed project.
 */
export function planShard(nodes, group, shard) {
  if (!GROUPS.includes(group)) throw new Error(`Unknown test group: ${group}`);
  const all = selectTasks(nodes, group);
  const common = ['--parallel=3', '--outputStyle=stream'];
  if (shard === undefined) return all.length ? runMany(all, all, common) : [];
  if (!shardNames(group).includes(shard)) {
    throw new Error(`Unknown ${group} test shard: ${shard} (known: ${shardNames(group).join(', ')})`);
  }
  const { split, isolated } = SHARDS[group];
  for (const [task, count] of Object.entries(split)) {
    for (let i = 1; i <= count; i++) {
      if (shard !== `${slug(task)}-${i}`) continue;
      if (!all.includes(task)) throw new Error(`Shard ${shard}: ${task} is not a ${group} test task`);
      return [['run', task, `--shard=${i}/${count}`, '--outputStyle=stream']];
    }
  }
  for (const task of isolated) {
    if (shard !== slug(task)) continue;
    if (!all.includes(task)) throw new Error(`Shard ${shard}: ${task} is not a ${group} test task`);
    return [['run', task, '--outputStyle=stream']];
  }
  const taken = new Set([...Object.keys(split), ...isolated]);
  const rest = all.filter((task) => !taken.has(task));
  if (!rest.length) throw new Error(`Shard ${shard} selects no test tasks`);
  return runMany(rest, all, common);
}

function runMany(selected, all, common) {
  const byProject = new Map();
  for (const task of selected) {
    const [project, target] = task.split(':');
    byProject.set(project, [...(byProject.get(project) ?? []), target]);
  }
  const whole = [];
  const partial = [];
  for (const [project, targets] of byProject) {
    const complete = all.filter((task) => task.startsWith(`${project}:`)).length === targets.length;
    (complete ? whole : partial).push([project, targets]);
  }
  const invocation = (projects, targets) => [
    'run-many',
    `--targets=${[...new Set(targets)].sort().join(',')}`,
    `--projects=${projects.sort().join(',')}`,
    ...common,
  ];
  const plan = [];
  if (whole.length)
    plan.push(
      invocation(
        whole.map(([p]) => p),
        whole.flatMap(([, t]) => t),
      ),
    );
  for (const [project, targets] of partial) plan.push(invocation([project], targets));
  return plan;
}

function runNx(args) {
  console.log(`\n$ pnpm nx ${args.join(' ')}`);
  const child = spawn('pnpm', ['nx', ...args], { stdio: 'inherit' });
  const interrupt = () => child.kill('SIGINT');
  const terminate = () => child.kill('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  }).finally(() => {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  });
}

/** `--group=<group>` (default core) and an optional `--shard=<name>`. */
export function parseArgs(args) {
  const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  return { group: option('group') ?? 'core', shard: option('shard') };
}

/** Runs every invocation, so one failure does not hide another's result; 1 when any failed. */
export async function runPlan(plan, run = runNx) {
  const codes = [];
  for (const invocation of plan) codes.push(await run(invocation));
  return codes.some((code) => code !== 0) ? 1 : 0;
}

export async function main(args = process.argv.slice(2)) {
  const { group, shard } = parseArgs(args);
  const { createProjectGraphAsync } = await import('@nx/devkit');
  const { nodes } = await createProjectGraphAsync();
  const plan = planShard(nodes, group, shard);
  if (!plan.length) throw new Error(`No test projects selected for ${group}`);
  return runPlan(plan);
}

if (import.meta.main) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
