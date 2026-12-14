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

export function parseBase(args) {
  const base = args.find((arg) => arg.startsWith('--base='))?.slice('--base='.length);
  if (!base) throw new Error('Usage: node scripts/crap-score/ci.mjs --base=<ref>');
  return base;
}

/**
 * Runs the coverage targets no shard uploaded, then every project's crap-score command (four at a time). Returns the
 * number of failures. `run(command, args)` resolves to an exit code.
 */
export async function scoreProjects(nodes, projects, run, exists = hasCoverage) {
  const codes = [];
  for (const [project, targets] of missingCoverage(nodes, projects, exists)) {
    console.log(`\nNo uploaded coverage for ${project}: ${targets.join(', ')}; running them here.`);
    codes.push(await run('pnpm', ['nx', 'run-many', `--targets=${targets.join(',')}`, `--projects=${project}`]));
  }
  const commands = projects.map((project) => nodes[project].data.targets['crap-score'].options.command);
  codes.push(
    ...(await pool(commands, 4, (command) => {
      console.log(`\n$ ${command}`);
      return run('bash', ['-c', command]);
    })),
  );
  return codes.filter((code) => code !== 0).length;
}

export async function main(args = process.argv.slice(2)) {
  const base = parseBase(args);
  const { createProjectGraphAsync } = await import('@nx/devkit');
  const { nodes } = await createProjectGraphAsync();
  const affected = [
    '-s',
    'nx',
    'show',
    'projects',
    '--affected',
    `--base=${base}`,
    '--withTarget=crap-score',
    '--json',
  ];
  const projects = JSON.parse(await capture('pnpm', affected)).sort();
  console.log(`Affected projects with a CRAP score limit: ${projects.join(', ') || '(none)'}`);
  return (await scoreProjects(nodes, projects, exec)) ? 1 : 0;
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
