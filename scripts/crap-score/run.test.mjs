import { getCrapReport } from 'crap-score';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { completeCoverage, run, summarizeScores, isSource, ownedFiles, workspace } from './run.mjs';
import { nodeCoverage } from './node-test.mjs';

test('duplicate source locations collapse without losing same-line anonymous functions', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-duplicates-'));
  try {
    const file = path.join(dir, 'callbacks.ts');
    writeFileSync(file, 'const callbacks = [() => 1, () => 2];\n');
    const measured = completeCoverage([file], [])[file];
    const [first, second] = Object.keys(measured.fnMap);
    measured.fnMap.extra = structuredClone(measured.fnMap[first]);
    measured.f[first] = 2;
    measured.f.extra = 3;
    measured.f[second] = 1;
    const completed = completeCoverage([file], [{ [file]: measured }])[file];
    assert.equal(Object.keys(completed.fnMap).length, 2);
    assert.deepEqual(Object.values(completed.f).sort(), [1, 3]);
    const report = await getCrapReport({ testCoverage: { [file]: completed } });
    assert.equal(Object.values(report).flatMap(Object.values).length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('repairs missing mapped columns without losing nested callbacks or execution counts', async () => {
  const { repairFunctionLocations } = await import('./run.mjs');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-sourcemap-'));
  try {
    const file = path.join(dir, 'callbacks.ts');
    writeFileSync(
      file,
      'export const evaluate = (values: number[]) =>\n  values.filter(value => value > 0).map(value => value + 1);\n',
    );
    const original = completeCoverage([file], [])[file];
    const mapped = JSON.parse(JSON.stringify(original));
    mapped.fnMap['0'].loc.start = { line: 1, column: 24 };
    for (const fn of Object.values(mapped.fnMap)) fn.loc.end.column = null;
    mapped.f['0'] = 3;
    repairFunctionLocations(mapped.fnMap, original.fnMap);
    assert.deepEqual(mapped.fnMap, original.fnMap);
    assert.equal(mapped.f['0'], 3);
    const report = await getCrapReport({ testCoverage: { [file]: mapped } });
    assert.equal(Object.values(report).flatMap(Object.values).length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('normalizes transformed bodies by exact declaration before filling missing functions', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-declaration-'));
  try {
    const file = path.join(dir, 'source.js');
    writeFileSync(file, 'const a = () => 1; const b = () => 2;');
    const measured = completeCoverage([file], []);
    measured[file].fnMap['0'].loc.start.column -= 1;
    measured[file].f['0'] = 2;
    const completed = completeCoverage([file], [measured])[file];
    assert.equal(Object.keys(completed.fnMap).length, 2);
    assert.deepEqual(Object.values(completed.f).sort(), [0, 2]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unresolvable source mappings fail visibly instead of dropping functions', async () => {
  const { repairFunctionLocations } = await import('./run.mjs');
  const fn = {
    name: 'unmapped',
    decl: { start: { line: 99, column: 0 }, end: { line: 99, column: 1 } },
    loc: { start: { line: 99, column: 0 }, end: { line: 100, column: null } },
  };
  assert.throws(() => repairFunctionLocations({ 0: fn }, {}), /Ambiguous source mapping/);
});

test('compiler export getters do not create functions in a function-free barrel', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-barrel-'));
  try {
    const file = path.join(dir, 'index.ts');
    writeFileSync(file, "export { value } from './value';\n");
    const measured = completeCoverage([file], [])[file];
    measured.fnMap.getter = {
      name: '(anonymous_0)',
      decl: { start: { line: 1, column: 9 }, end: { line: 1, column: 14 } },
      loc: { start: { line: 1, column: 9 }, end: { line: 1, column: null } },
    };
    measured.f.getter = 1;
    const result = completeCoverage([file], [{ [file]: measured }])[file];
    assert.deepEqual(result.fnMap, {});
    assert.deepEqual(result.f, {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('exported named functions retain coverage when transforms map to the function keyword', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-export-'));
  try {
    const file = path.join(dir, 'source.ts');
    writeFileSync(file, 'export function Component() {\n  return [1].map(() => 2);\n}\n');
    const measured = completeCoverage([file], [])[file];
    const [id, fn] = Object.entries(measured.fnMap)[0];
    fn.name = 'Component';
    fn.decl.start.column = 7;
    fn.loc = { start: { line: 1, column: 7 }, end: { line: 2, column: null } };
    measured.f[id] = 3;
    const result = completeCoverage([file], [{ [file]: measured }])[file];
    assert.equal(Object.keys(result.fnMap).length, 2);
    assert.equal(result.f[id], 3);
    assert.equal(result.fnMap[id].loc.end.line, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('enum compiler wrappers are excluded while enum initializer callbacks remain', async () => {
  const { removeEnumWrappers } = await import('./run.mjs');
  const coverage = {
    fnMap: {
      wrapper: { loc: { start: { line: 1, column: 7 }, end: { line: 1, column: null } } },
      callback: { loc: { start: { line: 1, column: 31 }, end: { line: 1, column: 38 } } },
    },
    f: { wrapper: 1, callback: 2 },
  };
  removeEnumWrappers(coverage, 'enum.ts', 'export enum Value { One = (() => 1)() }');
  assert.deepEqual(Object.keys(coverage.fnMap), ['callback']);
  assert.deepEqual(coverage.f, { callback: 2 });
});

test('an enum inside a compact function does not discard its measured coverage', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-enclosing-enum-'));
  try {
    const file = path.join(dir, 'source.ts');
    writeFileSync(file, 'export function pick() { enum Value { One }; return Value.One; }');
    const measured = completeCoverage([file], [])[file];
    for (const id of Object.keys(measured.f)) measured.f[id] = 4;
    for (const id of Object.keys(measured.s)) measured.s[id] = 4;
    const result = completeCoverage([file], [{ [file]: measured }])[file];
    assert.deepEqual(Object.values(result.f), [4]);
    assert.ok(Object.values(result.s).every((count) => count === 4));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('filling a missing outer function preserves measured nested statements', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-nested-statements-'));
  try {
    const file = path.join(dir, 'source.ts');
    writeFileSync(file, 'export function outer() { return () => 1; }');
    const measured = completeCoverage([file], [])[file];
    for (const id of Object.keys(measured.s)) measured.s[id] = 1;
    const [outer] = Object.keys(measured.fnMap);
    delete measured.fnMap[outer];
    delete measured.f[outer];
    const result = completeCoverage([file], [{ [file]: measured }])[file];
    assert.deepEqual(result.statementMap, measured.statementMap);
    assert.deepEqual(result.s, measured.s);
    assert.equal(Object.keys(result.fnMap).length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('null-ended nested statements retain their measured count when filling outer functions', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-null-statements-'));
  try {
    const file = path.join(dir, 'source.ts');
    writeFileSync(file, 'export function outer() {\n return () => 1;\n}\n');
    const measured = completeCoverage([file], [])[file];
    for (const id of Object.keys(measured.s)) measured.s[id] = 1;
    const originalStatements = structuredClone(measured.statementMap);
    const [outer] = Object.keys(measured.fnMap);
    delete measured.fnMap[outer];
    delete measured.f[outer];
    for (const statement of Object.values(measured.statementMap)) statement.end.column = null;
    const result = completeCoverage([file], [{ [file]: measured }])[file];
    assert.deepEqual(result.statementMap, originalStatements);
    assert.ok(Object.values(result.s).every((count) => count === 1));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('repaired statement ranges merge covered and uncovered copies from different runners', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-multi-runner-'));
  try {
    const file = path.join(dir, 'source.ts');
    writeFileSync(file, 'export function choose(flag: boolean) { if (flag) return 1; return 2; }\n');
    const measured = completeCoverage([file], [])[file];
    for (const id of Object.keys(measured.s)) measured.s[id] = 1;
    for (const id of Object.keys(measured.f)) measured.f[id] = 1;
    const unexecuted = JSON.parse(JSON.stringify(measured));
    for (const [id, statement] of Object.entries(unexecuted.statementMap)) {
      unexecuted.s[id] = 0;
      statement.end.column = null;
    }
    for (const id of Object.keys(unexecuted.f)) unexecuted.f[id] = 0;
    for (const reports of [
      [{ [file]: measured }, { [file]: unexecuted }],
      [{ [file]: unexecuted }, { [file]: measured }],
    ]) {
      const completed = completeCoverage([file], reports);
      assert.equal(Object.keys(completed[file].statementMap).length, Object.keys(measured.statementMap).length);
      assert.ok(Object.values(completed[file].s).every((count) => count > 0));
      const report = await getCrapReport({ testCoverage: completed });
      assert.equal(Object.values(report).flatMap(Object.values)[0].statements.crap, 2);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('re-export getters are excluded without dropping adjacent first-party functions', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'crap-reexport-'));
  try {
    const file = path.join(directory, 'source.ts');
    writeFileSync(file, 'export { external } from "./external"; export const local = () => 1;');
    const measured = completeCoverage([file], [])[file];
    const id = Object.keys(measured.fnMap)[0];
    measured.f[id] = 7;
    measured.fnMap[id].loc.end.column = null;
    measured.fnMap.getter = {
      name: '(anonymous_getter)',
      decl: { start: { line: 1, column: 9 }, end: { line: 1, column: 17 } },
      loc: { start: { line: 1, column: 9 }, end: { line: 1, column: 17 } },
    };
    measured.f.getter = 1;
    const completed = completeCoverage([file], [{ [file]: measured }])[file];
    assert.equal(Object.keys(completed.fnMap).length, 1);
    assert.deepEqual(Object.values(completed.f), [7]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('nested same-line functions keep their own complexity and source identity', async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'crap-nested-identity-'));
  try {
    const file = path.join(directory, 'source.js');
    writeFileSync(
      file,
      [
        'const outer = () => [1].some(x => x ? true : false);',
        'const curry = x => y => x ? y : 0;',
        'const object = () => ({ value: true ? 1 : 0 });',
        'const methods = { run() { return true ? 1 : 0; } };',
      ].join('\n'),
    );
    const report = await getCrapReport({ testCoverage: completeCoverage([file], []) });
    const functions = Object.values(report).flatMap(Object.values);
    assert.equal(functions.length, 6);
    for (const line of [1, 2]) {
      const nested = functions.filter((fn) => fn.start.line === line).sort((a, b) => a.start.column - b.start.column);
      assert.deepEqual(
        nested.map((fn) => fn.complexity),
        [1, 2],
      );
    }
    assert.equal(new Set(functions.map((fn) => JSON.stringify([fn.start, fn.end]))).size, 6);
    assert.deepEqual(
      functions.filter((fn) => fn.start.line > 2).map((fn) => fn.complexity),
      [2, 2],
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('uncovered functions are scored and coverage preserves repeated function names', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-integration-'));
  try {
    const file = path.join(dir, 'source.ts');
    writeFileSync(
      file,
      'class A { run(x: boolean) { if (x) return 1; return 0; } }\nclass B { run(x: boolean) { if (x) return 2; return 0; } }\n',
    );
    const uncovered = completeCoverage([file], []);
    const report = await getCrapReport({ testCoverage: uncovered });
    const functions = Object.values(report).flatMap(Object.values);
    assert.equal(functions.length, 2);
    assert.ok(functions.every((fn) => fn.statements.crap === 6));
    const measured = JSON.parse(JSON.stringify(uncovered));
    for (const id of Object.keys(measured[file].s)) measured[file].s[id] = 1;
    for (const id of Object.keys(measured[file].f)) measured[file].f[id] = 1;
    const covered = completeCoverage([file], [measured]);
    const coveredReport = await getCrapReport({ testCoverage: covered });
    assert.ok(
      Object.values(coveredReport)
        .flatMap(Object.values)
        .every((fn) => fn.statements.crap === 2),
    );
    assert.deepEqual(Object.keys(completeCoverage([file], [measured, { '/outside.ts': measured[file] }])), [file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('partial coverage retains omitted functions in an otherwise covered file', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-partial-'));
  try {
    const file = path.join(dir, 'source.js');
    writeFileSync(file, 'export function called() { return 1; }\nexport function missed() { return 2; }');
    const measured = completeCoverage([file], []);
    delete measured[file].fnMap['1'];
    delete measured[file].f['1'];
    measured[file].f['0'] = 1;
    const completed = completeCoverage([file], [measured])[file];
    assert.equal(Object.keys(completed.fnMap).length, 2);
    assert.deepEqual(Object.values(completed.f).sort(), [0, 1]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Node coverage includes spawned source copies without counting fixture code', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crap-node-'));
  try {
    const file = path.join(dir, 'source.mjs');
    const copy = path.join(dir, 'copy.mjs');
    const suite = path.join(dir, 'suite.test.mjs');
    const source = 'export function choose(x) { return x ? 1 : 0; }\nchoose(true);';
    writeFileSync(file, source);
    writeFileSync(copy, source);
    writeFileSync(
      suite,
      `import { test } from 'node:test';\nimport { execFileSync } from 'node:child_process';\ntest('child', () => execFileSync(process.execPath, [${JSON.stringify(copy)}]));`,
    );
    assert.equal(nodeCoverage([file], [suite], path.join(dir, 'coverage')), 0);
    const reports = [JSON.parse(readFileSync(path.join(dir, 'coverage/coverage-final.json'), 'utf8'))];
    const completed = completeCoverage([file], reports)[file];
    assert.ok(Object.values(completed.f).some((count) => count > 0));
    assert.ok(reports.every((report) => Object.keys(report).every((name) => name === file)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runs an Nx library suite and writes consistent JSON, HTML, and summary artifacts', async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'attraccess-crap-integration-'));
  try {
    // The env unit suite writes the coverage its crap-score target reads.
    execFileSync('pnpm', ['exec', 'jest', '--config', 'libs/env/jest.config.ts'], { cwd: workspace, stdio: 'ignore' });
    await run('libs/env', directory);
    const summary = JSON.parse(readFileSync(path.join(directory, 'summary.json'), 'utf8'));
    const report = JSON.parse(readFileSync(path.join(directory, 'crap-report.json'), 'utf8'));
    const functions = Object.values(report).flatMap((file) => Object.values(file));
    assert.equal(summary.project, 'env');
    assert.ok(summary.files > 0);
    assert.ok(summary.functions > 0);
    assert.deepEqual(summarizeScores(functions), {
      functions: summary.functions,
      violations: summary.violations,
      max: summary.max,
    });
    assert.ok(existsSync(path.join(directory, 'html/index.html')));
    for (const [file, functions] of Object.entries(report)) {
      for (const index of Object.keys(Object.values(functions))) {
        const page = readFileSync(path.join(directory, 'html', file, `${index}.html`), 'utf8');
        assert.ok(page.trimEnd().endsWith('</html>'), `Incomplete function page: ${file}/${index}`);
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('HTML reporting waits for every function page before resolving', async () => {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const require = createRequire(import.meta.url);
  const servicePath = path.join(path.dirname(require.resolve('crap-score')), 'crap/html-report/html-report.service.js');
  const { HtmlReportService } = await import(pathToFileURL(servicePath).href);
  let notifyStarted;
  const started = new Promise((resolve) => {
    notifyStarted = resolve;
  });
  let finishPage;
  const pendingPage = new Promise((resolve) => {
    finishPage = resolve;
  });
  const written = [];
  const service = new HtmlReportService(
    {
      loadSourceFile: async () => '',
      loadHandlebarsTemplate: async () => () => '<html></html>',
      writeHtmlReport: async (file) => {
        if (file.endsWith('/0.html')) {
          notifyStarted();
          await pendingPage;
        }
        written.push(file);
      },
    },
    { getHtmlReportDir: () => '/reports' },
  );
  let resolved = false;
  const report = service.createReport({ 'source.ts': { run: { statements: { crap: 2 } } } }).then(() => {
    resolved = true;
  });
  await started;
  // The overview and completion must be ordered after the blocked function write.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(resolved, false);
  assert.deepEqual(written, []);
  finishPage();
  await report;
  assert.deepEqual(written, ['/reports/source.ts/0.html', '/reports/index.html']);
});

test('source selection includes apps and scripts but excludes tests and generated clients', () => {
  for (const file of [
    'apps/companion/renderer/App.tsx',
    'apps/api/src/main.ts',
    'scripts/dev/dev-serve.mts',
    'apps/plugins/wago/frontend/vitest.config.mts',
  ])
    assert.ok(isSource(file), file);
  for (const file of [
    'apps/api/src/main.spec.ts',
    'apps/frontend/src/test-utils/setup.ts',
    'apps/plugins/wago/cc100-runtime/src/runtime.test-utils.ts',
    'apps/api/src/e2e/sso/oidc/oidc.test-fixture.ts',
    'libs/api-client/src/generated/client.ts',
    'libs/react-query-client/src/lib/client.ts',
    'apps/api/src/types.d.ts',
    'apps/frontend/public/openscad/openscad.wasm.js',
    '.nx-cache/hash/project/src/generated.ts',
    '.nx-workspace-data/daemon.ts',
    '.electron-cache/runtime.js',
  ])
    assert.ok(!isSource(file), file);
});

test('only the vendored OpenSCAD runtime is excluded, not maintained public scripts', () => {
  assert.ok(isSource('apps/frontend/public/worker.js'));
  assert.ok(isSource('apps/frontend/public/openscad/adapter.js'));
});

test('every JS/TS Nx project has a report target with an isolated output path', async () => {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0');
  // The firmware project also owns maintained Node tooling, so it keeps a target.
  const nativeProjects = new Set([
    'apps/attractap/desktop/project.json',
    'apps/attractap/hardware/touch-p4/project.json',
    'apps/attractap-lab/project.json',
    'apps/attractap/nfc-emulator/project.json',
  ]);
  const outputs = new Set();
  for (const file of files.filter((file) => /(^|\/)project\.json$/.test(file))) {
    const project = JSON.parse(readFileSync(file, 'utf8'));
    if (nativeProjects.has(file)) continue;
    assert.ok(project.targets?.['crap-score'], `${file} needs a crap-score target`);
    const output = project.name.replaceAll('/', '__');
    assert.ok(!outputs.has(output), `Duplicate report output: ${output}`);
    outputs.add(output);
  }
});

test('ownership retains standalone tools and assigns nested sources exactly once', () => {
  const files = [
    'project.json',
    'apps/a/project.json',
    'apps/a/nested/project.json',
    'tools/standalone.js',
    'root.config.js',
    'apps/a/main.ts',
    'apps/a/nested/main.ts',
  ];
  assert.deepEqual(ownedFiles('.', files).filter(isSource), ['tools/standalone.js', 'root.config.js']);
  assert.deepEqual(ownedFiles('apps/a', files).filter(isSource), ['apps/a/main.ts']);
  assert.deepEqual(ownedFiles('apps/a/nested', files).filter(isSource), ['apps/a/nested/main.ts']);
});

test('every crap-score dependency is a same-project test target with its own coverage output', async () => {
  const { createProjectGraphAsync } = await import('@nx/devkit');
  const { nodes } = await createProjectGraphAsync({ exitOnError: true });
  const resolve = (output, node) =>
    output.replace('{workspaceRoot}/', '').replace('{projectRoot}', node.data.root).replace('{projectName}', node.name);
  const outputs = Object.values(nodes).flatMap((node) =>
    Object.entries(node.data.targets ?? {}).flatMap(([target, config]) =>
      (config.outputs ?? []).map((output) => ({ task: `${node.name}:${target}`, path: resolve(output, node) })),
    ),
  );
  for (const node of Object.values(nodes)) {
    const base = path.join('coverage', node.data.root === '.' ? 'root' : node.data.root);
    for (const dependency of node.data.targets?.['crap-score']?.dependsOn ?? []) {
      const target = typeof dependency === 'string' ? dependency.replace(`${node.name}:`, '') : dependency.target;
      assert.ok(
        !target.includes(':') && !target.startsWith('^'),
        `${node.name}: ${target} is not a same-project target`,
      );
      assert.match(target, /^(test|e2e)($|-)/, `${node.name}: ${target} is not a test target`);
      const coverage = path.join(base, target);
      // Nx restores outputs by replacing them, so a parent output would delete this coverage.
      assert.deepEqual(
        node.data.targets[target].outputs?.map((output) => resolve(output, node)),
        [coverage],
      );
      for (const output of outputs.filter((output) => coverage.startsWith(`${output.path}/`)))
        assert.fail(`${output.task} output ${output.path} contains ${node.name}:${target} coverage`);
    }
  }
});

test('coverage restored from another checkout by the shared Nx cache is re-anchored at this workspace', () => {
  const dir = mkdtempSync(path.join(workspace, '.crap-rebase-'));
  try {
    const file = path.relative(workspace, path.join(dir, 'a.ts'));
    const absolute = path.resolve(workspace, file);
    writeFileSync(absolute, 'export const a = (x: number) => (x > 1 ? 1 : 2);\n');
    const measured = structuredClone(completeCoverage([file], [])[absolute].toJSON());
    measured.f[Object.keys(measured.f)[0]] = 4;
    const foreign = path.join(path.sep, 'elsewhere', 'checkout', file);
    const result = completeCoverage([file], [{ [foreign]: { ...measured, path: foreign } }]);
    assert.deepEqual(Object.keys(result), [absolute]);
    assert.equal(result[absolute].path, absolute);
    assert.deepEqual(Object.values(result[absolute].f), [4]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
