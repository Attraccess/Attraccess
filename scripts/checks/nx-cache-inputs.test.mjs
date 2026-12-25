// A cached `typecheck` or `build` may only be reused while everything it reads is unchanged (ATT-1808).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { before, test } from 'node:test';

const workspace = path.resolve(import.meta.dirname, '..', '..');
// These run a generator only through `^generate`: their tsc commands compile no frontend, so they read no client.
// The exception ends by itself once a typecheck covers its frontend (ATT-1820).
const BACKEND_ONLY = ['plugin-reservations:typecheck', 'plugin-shelly:typecheck', 'plugin-zigbee2mqtt:typecheck'];
// Every cached target that runs tsc over a project or packages a generated client.
const TARGETS = ['typecheck', 'build', 'build-macos'];
const SPEC_FILE = /\.(spec|test)\.[cm]?[jt]sx?$/;

let nodes;
let taskDependencies;

before(() => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'nx-cache-inputs-'));
  try {
    const file = path.join(directory, 'graph.json');
    execFileSync('pnpm', ['exec', 'nx', 'graph', `--targets=${TARGETS}`, `--file=${file}`], {
      cwd: workspace,
      stdio: ['ignore', 'ignore', 'inherit'],
      timeout: 120000,
    });
    const { graph, tasks } = JSON.parse(readFileSync(file, 'utf8'));
    nodes = graph.nodes;
    taskDependencies = tasks.dependencies;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** A checked-out private submodule has its own `.git`; the result must not depend on access to it. */
function inCheckedOutSubmodule(root) {
  for (let directory = root; directory !== '.'; directory = path.dirname(directory)) {
    if (existsSync(path.join(workspace, directory, '.git'))) return true;
  }
  return false;
}

/** Cached targets as Nx resolves them, with target defaults and plugins applied. */
function cachedTasks(names = TARGETS) {
  return Object.keys(taskDependencies).flatMap((id) => {
    const [project, name] = id.split(':');
    const { root, targets } = nodes[project].data;
    const target = targets[name];
    return names.includes(name) && target.cache && !inCheckedOutSubmodule(root) ? [{ id, target }] : [];
  });
}

const ids = (tasks) => tasks.map(({ id }) => id);

function tsconfigs({ options = {} }) {
  const { command, commands = [command] } = options;
  return commands
    .flatMap((entry) => (typeof entry === 'string' ? entry : (entry?.command ?? '')).split('&&'))
    .flatMap((entry) => entry.match(/\btsc\b.*?(?:-p|--project)[ =]+(\S+)/)?.[1] ?? [])
    .map((tsconfig) => path.join(options.cwd ?? '.', tsconfig));
}

function showConfig(tsconfig) {
  const shown = execFileSync(path.join(workspace, 'node_modules/.bin/tsc'), ['--showConfig', '-p', tsconfig], {
    cwd: workspace,
    encoding: 'utf8',
  });
  const { files = [], include = [], exclude = [] } = JSON.parse(shown);
  const clean = (glob) => glob.replace(/^\.\//, '');
  return { files: files.map(clean), include: include.map(clean), exclude: exclude.map(clean) };
}

/** Tests the globs against made-up spec files too, so the answer does not depend on which files exist today. */
function checksSpecs(tsconfig) {
  if (path.basename(tsconfig) === 'tsconfig.spec.json') return true;
  const { files, include, exclude } = showConfig(tsconfig);
  if (files.some((file) => SPEC_FILE.test(file))) return true;
  return include.some((pattern) =>
    ['spec', 'test'].some((kind) => {
      const probe = pattern.replaceAll('**/', 'probe/').replace(/\*(\.[cm]?[jt]sx?)?$/, `probe.${kind}$1`);
      const file = /\.[cm]?[jt]sx?$/.test(probe) ? probe : `${probe}.ts`;
      return !exclude.some((excluded) => path.matchesGlob(file, excluded));
    }),
  );
}

function compilesFrontend(tsconfig) {
  const { files, include } = showConfig(tsconfig);
  return [tsconfig, ...files, ...include].some((entry) => /(^|\/)frontend\//.test(entry));
}

/** `production` of the project itself; `^production` and other projects' inputs are fine. */
function usesOwnProduction({ inputs = [] }) {
  return inputs.some(
    (input) => input === 'production' || (input.input === 'production' && !input.projects && !input.dependencies),
  );
}

/** The `generate` tasks that run before a task, directly or through other tasks. */
function generators(id, seen = new Set()) {
  for (const { id: dependency } of taskDependencies[id] ?? []) {
    if (seen.has(dependency)) continue;
    seen.add(dependency);
    generators(dependency, seen);
  }
  return [...seen].filter((dependency) => dependency.endsWith(':generate'));
}

test('this test looks at every cached typecheck', () => {
  const unseen = Object.entries(nodes).flatMap(([project, { data }]) =>
    Object.entries(data.targets ?? {})
      .filter(([name, target]) => name.startsWith('typecheck') && target.cache && !TARGETS.includes(name))
      .map(([name]) => (inCheckedOutSubmodule(data.root) ? [] : `${project}:${name}`)),
  );
  assert.deepEqual(unseen.flat(), [], 'add these target names to TARGETS');
});

test('a typecheck fingerprints every file of its own project that tsc reads', () => {
  const typechecks = cachedTasks(TARGETS.filter((name) => name.startsWith('typecheck')));
  assert.deepEqual(
    ids(typechecks.filter(({ target }) => tsconfigs(target).length === 0)),
    [],
    'no `tsc -p <tsconfig>` found in these commands; teach this test to read them',
  );
  assert.deepEqual(
    ids(typechecks.filter(({ target }) => usesOwnProduction(target))),
    [],
    'use `default` inputs: `production` leaves spec and test setup files out of the cache key',
  );

  const checkingSpecs = typechecks.filter(({ target }) => tsconfigs(target).some(checksSpecs));
  // Guards the guard: these check specs today, so an empty or partial list means the detection broke.
  for (const id of ['plugins-frontend-ui:typecheck', 'ui:typecheck', 'plugin-wago:typecheck']) {
    assert.ok(ids(checkingSpecs).includes(id), `${id} was not detected as checking specs`);
  }
  assert.deepEqual(
    ids(checkingSpecs.filter(({ target }) => target.inputs?.some((input) => /^!.*\b(spec|test)\b/.test(input)))),
    [],
    'these typecheck specs, so their inputs must not exclude spec files',
  );
});

test('a typecheck or build that reads a generated client fingerprints it', () => {
  const reading = cachedTasks().filter(
    ({ id, target }) =>
      generators(id).length > 0 && !(BACKEND_ONLY.includes(id) && !tsconfigs(target).some(compilesFrontend)),
  );
  for (const id of ['frontend:typecheck', 'plugin-matter:typecheck', 'companion:typecheck', 'frontend:build']) {
    assert.ok(ids(reading).includes(id), `${id} was not detected as reading a client`);
  }
  assert.deepEqual(
    ids(reading.filter(({ target }) => !target.inputs?.includes('generatedClients'))),
    [],
    'generated clients are gitignored: add the `generatedClients` named input (see nx.json)',
  );
});

test('`generatedClients` covers the output of every client generator', () => {
  const { generatedClients } = JSON.parse(readFileSync(path.join(workspace, 'nx.json'), 'utf8')).namedInputs;
  const globs = generatedClients.map(({ dependentTasksOutputFiles }) => dependentTasksOutputFiles);
  const all = new Set(cachedTasks().flatMap(({ id }) => generators(id)));
  assert.ok(all.size >= 3, 'the client generators were not detected');
  const folders = [...all].flatMap((id) => {
    const { root, targets } = nodes[id.split(':')[0]].data;
    assert.ok(targets.generate.outputs?.length, `${id} has no outputs, so nothing can fingerprint its client`);
    return targets.generate.outputs.map((output) =>
      output
        .replace('{projectRoot}', root)
        .replace('{workspaceRoot}/', '')
        .replace(/(\/\*+)+$/, ''),
    );
  });
  assert.deepEqual(
    folders.filter((folder) => !globs.includes(`${folder}/**/*`)),
    [],
    // Not `**/*`: that also matches the API bundle in dist/apps/api-swagger, so every API edit would be a miss.
    'add `<folder>/**/*` to the `generatedClients` named input in nx.json',
  );
});
