// `plugin-wago:test` lists the workspace projects it reads instead of using `^production` (project.json, "// inputs").
// A cached pass may only be reused while everything the specs load is unchanged, so every file they import must
// belong to this plugin or to a listed project.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';

const workspace = path.resolve(import.meta.dirname, '../../../..');
const plugin = 'apps/plugins/wago';
const { targets } = JSON.parse(readFileSync(path.join(workspace, plugin, 'project.json'), 'utf8'));

/** Workspace files the entry points load, resolved like jest.config.ts does; npm packages stay external. */
async function loadedFiles(entryPoints) {
  const { metafile } = await build({
    absWorkingDir: workspace,
    entryPoints,
    bundle: true,
    write: false,
    metafile: true,
    outdir: 'out',
    platform: 'node',
    logLevel: 'silent',
    plugins: [
      {
        name: 'jest-module-names',
        setup({ onResolve }) {
          onResolve({ filter: /^@attraccess\// }, ({ path: name }) => ({
            path: path.join(workspace, 'libs', name.slice('@attraccess/'.length), 'src/index.ts'),
          }));
          onResolve({ filter: /^[^./]/ }, ({ kind, path: name }) =>
            kind === 'entry-point' ? undefined : { path: name, external: true },
          );
        },
      },
    ],
  });
  return Object.keys(metafile.inputs);
}

test('plugin-wago:test hashes every workspace project its specs load', async () => {
  const listed = targets.test.inputs.flatMap((input) => input.projects ?? []);
  const allowed = [`${plugin}/`, ...listed.map((project) => `libs/${project}/`)];
  const files = await loadedFiles(globSync(`${plugin}/backend/**/*.spec.ts`, { cwd: workspace }));

  // Guards the guard: without these the trace did not follow the imports.
  for (const root of [`${plugin}/backend/`, 'libs/plugins-backend-sdk/', 'libs/application-models/']) {
    assert.ok(
      files.some((file) => file.startsWith(root)),
      `traced no file below ${root}`,
    );
  }
  assert.deepEqual(
    files.filter((file) => !allowed.some((root) => file.startsWith(root))),
    [],
    'add the project of these files to the inputs of `test` and `test-scripts` in project.json',
  );
});

test('test-scripts reruns this check whenever a listed project changes', () => {
  const projects = (target) => target.inputs.flatMap((input) => input.projects ?? []);
  assert.deepEqual(projects(targets['test-scripts']), projects(targets.test));
});
