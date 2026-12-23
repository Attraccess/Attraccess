// A cached `typecheck` may only be reused while everything it reads is unchanged (ATT-1808).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { before, test } from 'node:test';

const workspace = path.resolve(import.meta.dirname, '..', '..');
const CLIENT_GENERATORS = ['react-query-client:generate', 'api-client:generate', 'companion-ws-client:generate'];
// These depend on a generator only through `^generate`: their tsc commands compile no frontend, so they read no client.
// Remove a project here once its typecheck covers its frontend (ATT-1820).
const BACKEND_ONLY = ['plugin-reservations', 'plugin-shelly'];

let graph;

before(
  () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'nx-cache-inputs-'));
    try {
      const file = path.join(directory, 'graph.json');
      execFileSync('pnpm', ['exec', 'nx', 'graph', `--file=${file}`], { cwd: workspace, stdio: 'ignore' });
      graph = JSON.parse(readFileSync(file, 'utf8')).graph;
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
  { timeout: 120000 },
);

/** A checked-out private submodule has its own `.git`; the result must not depend on access to it. */
function inCheckedOutSubmodule(root) {
  for (let directory = root; directory !== '.'; directory = path.dirname(directory)) {
    if (existsSync(path.join(workspace, directory, '.git'))) return true;
  }
  return false;
}

function cachedTypechecks() {
  return Object.entries(graph.nodes)
    .filter(([, { data }]) => !inCheckedOutSubmodule(data.root))
    .flatMap(([project, { data }]) =>
      Object.entries(data.targets ?? {})
        .filter(([name, target]) => name.startsWith('typecheck') && target.cache)
        .map(([name, target]) => ({ id: `${project}:${name}`, project, target })),
    );
}

function tsconfigs({ options = {} }) {
  const { command, commands = [command] } = options;
  return commands
    .flatMap((entry) => (typeof entry === 'string' ? entry : (entry?.command ?? '')).split('&&'))
    .flatMap((entry) => entry.match(/\btsc\b.*?(?:-p|--project)[ =](\S+)/)?.[1] ?? [])
    .map((tsconfig) => path.join(options.cwd ?? '.', tsconfig));
}

/** Tests the globs against made-up spec files, so the answer does not depend on which files exist today. */
function checksSpecs(tsconfig) {
  if (path.basename(tsconfig) === 'tsconfig.spec.json') return true;
  const shown = execFileSync(path.join(workspace, 'node_modules/.bin/tsc'), ['--showConfig', '-p', tsconfig], {
    cwd: workspace,
    encoding: 'utf8',
  });
  const { include = [], exclude = [] } = JSON.parse(shown);
  const clean = (glob) => glob.replace(/^\.\//, '');
  return include.map(clean).some((pattern) =>
    ['spec', 'test'].some((kind) => {
      const probe = pattern.replaceAll('**/', 'probe/').replace(/\*(\.[cm]?[jt]sx?)?$/, `probe.${kind}$1`);
      const file = /\.[cm]?[jt]sx?$/.test(probe) ? probe : `${probe}.ts`;
      return !exclude.map(clean).some((excluded) => path.matchesGlob(file, excluded));
    }),
  );
}

/** Every task id that runs before `project:target`, following `target`, `^target` and `project:target`. */
function dependencies(project, targetName, seen = new Set()) {
  const visit = (name, target) => {
    const id = `${name}:${target}`;
    if (seen.has(id) || !graph.nodes[name]?.data.targets?.[target]) return;
    seen.add(id);
    dependencies(name, target, seen);
  };
  const visitUpstream = (name, target, walked = new Set()) => {
    for (const { target: dependency } of graph.dependencies[name] ?? []) {
      if (walked.has(dependency)) continue;
      walked.add(dependency);
      if (graph.nodes[dependency]?.data.targets?.[target]) visit(dependency, target);
      else visitUpstream(dependency, target, walked);
    }
  };
  for (const entry of graph.nodes[project].data.targets[targetName].dependsOn ?? []) {
    assert.equal(
      typeof entry,
      'string',
      `${project}:${targetName} has an object dependsOn; teach this test to read it`,
    );
    if (entry.startsWith('^')) visitUpstream(project, entry.slice(1));
    else if (graph.nodes[project].data.targets[entry]) visit(project, entry);
    else visit(...entry.split(/:(.*)/, 2));
  }
  return seen;
}

test('a typecheck that checks spec files fingerprints them', () => {
  const checking = cachedTypechecks().filter(({ target }) => tsconfigs(target).some(checksSpecs));
  // Guards the guard: these check specs today, so an empty or partial list means the detection broke.
  for (const id of ['plugins-frontend-ui:typecheck', 'ui:typecheck', 'plugin-wago:typecheck']) {
    assert.ok(
      checking.some((entry) => entry.id === id),
      `${id} was not detected as checking specs`,
    );
  }
  assert.deepEqual(
    checking.filter(({ target }) => target.inputs?.includes('production')).map(({ id }) => id),
    [],
    'these typecheck specs, so use `default` inputs: `production` leaves specs out of the cache key',
  );
});

test('a typecheck that reads a generated client fingerprints it', () => {
  const reading = cachedTypechecks().filter(
    ({ id, project, target }) =>
      !BACKEND_ONLY.includes(project) &&
      tsconfigs(target).length > 0 &&
      CLIENT_GENERATORS.some((generator) => dependencies(project, id.split(':')[1]).has(generator)),
  );
  for (const id of ['frontend:typecheck', 'plugin-matter:typecheck', 'companion:typecheck']) {
    assert.ok(
      reading.some((entry) => entry.id === id),
      `${id} was not detected as reading a client`,
    );
  }
  assert.deepEqual(
    reading.filter(({ target }) => !target.inputs?.includes('generatedClients')).map(({ id }) => id),
    [],
    'generated clients are gitignored: add the `generatedClients` named input (see nx.json)',
  );
});
