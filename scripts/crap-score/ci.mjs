/* eslint-disable no-console -- CLI progress and diagnostics are intentional. */
// CI entry point of the CRAP score limit. The pull-request test shards upload the coverage their test targets wrote;
// this scores every affected project from it instead of running those tests a second time. A project none of the
// shards tests (the hardware and companion projects are in no test group) has its coverage targets run here first.
// Without an uploaded or produced report, run.mjs fails the project, so missing coverage can never pass silently.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { coverageDirectory } from './run.mjs';

export const hasCoverage = (directory) =>
  existsSync(directory) &&
  readdirSync(directory, { recursive: true }).some((file) => String(file).endsWith('coverage-final.json'));

export const coverageTargets = (data) =>
  (data.targets?.['crap-score']?.dependsOn ?? []).map((dependency) =>
    typeof dependency === 'string' ? dependency : dependency.target,
  );

/** The test targets of each project that left no coverage behind, as `project -> targets`. */
export function missingCoverage(nodes, projects, exists = hasCoverage) {
  const missing = new Map();
  for (const project of projects) {
    const { data } = nodes[project];
    const targets = coverageTargets(data).filter((target) => !exists(coverageDirectory(data.root, target)));
    if (targets.length) missing.set(project, targets);
  }
  return missing;
}

function exec(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}

function capture(command, args) {
  return new Promise((resolve, reject) => {
    let out = '';
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'] });
    child.stdout.on('data', (chunk) => (out += chunk));
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve(out) : reject(new Error(`${command} ${args.join(' ')}: ${code}`)),
    );
  });
}

async function pool(items, size, work) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]);
      }
    }),
  );
  return results;
}

export async function main(args = process.argv.slice(2)) {
  const base = args.find((arg) => arg.startsWith('--base='))?.slice('--base='.length);
  if (!base) throw new Error('Usage: node scripts/crap-score/ci.mjs --base=<ref>');
  const { createProjectGraphAsync } = await import('@nx/devkit');
  const { nodes } = await createProjectGraphAsync();
  const projects = JSON.parse(
    await capture('pnpm', [
      '-s',
      'nx',
      'show',
      'projects',
      '--affected',
      `--base=${base}`,
      '--withTarget=crap-score',
      '--json',
    ]),
  ).sort();
  console.log(`Affected projects with a CRAP score limit: ${projects.join(', ') || '(none)'}`);

  let failed = 0;
  for (const [project, targets] of missingCoverage(nodes, projects)) {
    console.log(`\nNo uploaded coverage for ${project}: ${targets.join(', ')}; running them here.`);
    const code = await exec('pnpm', ['nx', 'run-many', `--targets=${targets.join(',')}`, `--projects=${project}`]);
    if (code !== 0) failed++;
  }

  const codes = await pool(projects, 4, (project) => {
    const command = nodes[project].data.targets['crap-score'].options.command;
    console.log(`\n$ ${command}`);
    return exec('bash', ['-c', command]);
  });
  failed += codes.filter((code) => code !== 0).length;
  return failed ? 1 : 0;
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
