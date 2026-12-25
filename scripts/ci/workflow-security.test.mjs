// The supply-chain rules for .github: pinned actions, named secrets, least permissions, no values pasted into scripts.
// Release, nightly and lab workflows do not run on pull requests, so a mistake there would only show after the merge.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { SIGNATURE_REQUIRED } from '../checks/validate-api-assets.mjs';

const nxRoot = path.dirname(createRequire(import.meta.url).resolve('nx/package.json'));
const { parse } = createRequire(path.join(nxRoot, 'package.json'))('yaml');

const workflowFiles = fs.readdirSync('.github/workflows').map((name) => `.github/workflows/${name}`);
const actionFiles = fs
  .readdirSync('.github/actions', { recursive: true })
  .filter((entry) => /(^|\/)action\.ya?ml$/.test(entry))
  .map((entry) => `.github/actions/${entry}`);
const read = (file) => fs.readFileSync(file, 'utf8');
const workflows = Object.fromEntries(workflowFiles.map((file) => [path.basename(file, '.yml'), parse(read(file))]));
/** The jobs that call a reusable workflow of this repository, with the called workflow's name. */
const calls = Object.entries(workflows).flatMap(([name, { jobs }]) =>
  Object.entries(jobs)
    .filter(([, job]) => job.uses?.startsWith('./.github/workflows/'))
    .map(([id, job]) => ({ name, id, job, called: path.basename(job.uses, '.yml') })),
);

test('every outside action is pinned to a full commit SHA with its version', () => {
  for (const file of [...workflowFiles, ...actionFiles]) {
    const text = read(file);
    const lines = [...text.matchAll(/^\s*(?:- )?uses:\s*(\S+)(.*)$/gm)];
    const parsed = parse(text);
    const jobs = Object.values(parsed.jobs ?? {});
    const steps = [...jobs.flatMap((job) => job.steps ?? []), ...(parsed.runs?.steps ?? [])];
    // Nothing may hide from the line check below, for example in a flow mapping.
    assert.equal(
      lines.length,
      [...jobs, ...steps].filter((entry) => entry.uses).length,
      `${file}: write every "uses:" on a line of its own`,
    );
    for (const [, reference, comment] of lines) {
      if (reference.startsWith('./')) continue;
      const rule = `${file}: pin ${reference} as owner/repo@<40-character commit SHA> # vX.Y.Z`;
      assert.match(reference, /^[\w.-]+(\/[\w.-]+)+@[0-9a-f]{40}$/, rule);
      assert.match(comment, /^ # v\d+\.\d+\.\d+$/, rule);
    }
  }
});

test('reusable workflows get their secrets by name', () => {
  const readOnly = ['NX_CACHE_TOKEN_RO'];
  const cache = [...readOnly, 'NX_CACHE_TOKEN_RW'];
  const windows = ['WINDOWS_CERT_BASE64', 'WINDOWS_CERT_PASSWORD'];
  const lab = ['TS_OAUTH_CLIENT_ID', 'TS_AUDIENCE', 'LAB_SSH_PRIVATE_KEY', 'LAB_SSH_KNOWN_HOSTS'];
  // Signed binaries are built without the Nx remote cache: no cache token.
  const publishing = {
    'build-companion': windows,
    'build-attractap-firmware': cache,
    'attractap-lab-hil': lab,
  };
  // What each caller passes.
  const expected = {
    'pull-requests': {
      'build-companion': readOnly,
      'build-attractap-firmware': readOnly,
      'test-attractap-firmware': readOnly,
    },
    companion: { 'build-companion': readOnly },
    'balena-manual': { 'build-companion': windows, 'build-attractap-firmware': readOnly },
    'main-deliverables-cache': { firmware: cache, companion: [...cache, ...windows] },
    'docker-nightly-latest': publishing,
    release: publishing,
  };
  for (const { name, id, job, called } of calls) {
    const caller = `${name}: ${id}`;
    assert.notEqual(job.secrets, 'inherit', `${caller} must pass its secrets by name`);
    const declared = workflows[called].on.workflow_call.secrets ?? {};
    for (const [secret, value] of Object.entries(job.secrets ?? {})) {
      assert.ok(secret in declared, `${called} does not declare ${secret}, which ${caller} passes`);
      assert.equal(value, `\${{ secrets.${secret} }}`, caller);
    }
    assert.deepEqual(
      Object.keys(job.secrets ?? {}).sort(),
      [...(expected[name]?.[id] ?? [])].sort(),
      `${caller} must pass exactly the secrets listed for it in "expected" in this test`,
    );
  }
  const listed = Object.entries(expected).flatMap(([name, jobs]) => Object.keys(jobs).map((id) => `${name}: ${id}`));
  assert.deepEqual(calls.map(({ name, id }) => `${name}: ${id}`).sort(), listed.sort(), 'keep "expected" complete');
  for (const called of new Set(calls.map((call) => call.called))) {
    const declared = workflows[called].on.workflow_call.secrets ?? {};
    const used = [...JSON.stringify(workflows[called]).matchAll(/secrets\.(\w+)/g)].map((match) => match[1]);
    for (const secret of used.filter((secret) => secret !== 'GITHUB_TOKEN')) {
      assert.ok(secret in declared, `${called} uses ${secret} without declaring it`);
    }
    // Callers without a secret (pull requests without the write token, say) must still be able to call.
    for (const [secret, options] of Object.entries(declared)) {
      assert.ok(!options?.required, `${called}: ${secret} must not be required`);
    }
  }
  assert.equal(workflows['attractap-lab-hil'].jobs.hil.environment, 'attractap-lab');
});

test('workflows default to a read-only token', () => {
  for (const [name, { permissions, jobs }] of Object.entries(workflows)) {
    assert.deepEqual(
      permissions,
      { contents: 'read' },
      `${name}: the workflow grants only "contents: read"; other permissions belong on the job that needs them`,
    );
    // `write-all` or `read-all` would undo the default.
    for (const [id, job] of Object.entries(jobs)) {
      assert.notEqual(typeof job.permissions, 'string', `${name}: ${id} must name each permission it needs`);
    }
  }
});

test('only the listed jobs may write with their token', () => {
  const contents = { contents: 'read' };
  const image = { ...contents, packages: 'write' };
  const publish = { ...image, 'id-token': 'write' };
  const lab = { ...contents, actions: 'read', 'id-token': 'write' };
  const scan = { ...contents, 'security-events': 'write' };
  const writing = {};
  for (const [name, { jobs }] of Object.entries(workflows)) {
    for (const [id, { permissions }] of Object.entries(jobs)) {
      if (Object.values(permissions ?? {}).includes('write')) writing[`${name}: ${id}`] = permissions;
    }
  }
  const expected = {
    'attractap-lab-hardware: hardware': lab,
    'attractap-lab-hil: hil': lab,
    'companion: pr-comment': { 'pull-requests': 'write' },
    'create-release: release': { ...contents, 'id-token': 'write' },
    'docker-nightly-latest: attractap-lab-hil': lab,
    'docker-nightly-latest: containerize': image,
    'docker-nightly-latest: prebuild-image': image,
    'docker-nightly-latest: publish-plugins': publish,
    'docs-site: deploy': { pages: 'write', 'id-token': 'write' },
    'image-scan: built': scan,
    'image-scan: published': scan,
    'merge-queue-cleanup: cancel-abandoned-runs': { ...contents, actions: 'write' },
    'pull-requests: containerize': { ...image, 'pull-requests': 'write' },
    'pull-requests: matter-sidecar-image': image,
    'release: attractap-lab-hil': lab,
    'release: containerize': { ...image, contents: 'write' },
    'release: publish-plugins': publish,
    'semgrep: analyze': scan,
    'wago-cc100-runtime: runtime': image,
  };
  for (const job of new Set([...Object.keys(writing), ...Object.keys(expected)])) {
    assert.deepEqual(writing[job], expected[job], `${job} must have the permissions listed for it in this test`);
  }
});

test('a job that calls a reusable workflow grants what that workflow asks for', () => {
  const levels = { none: 0, read: 1, write: 2 };
  for (const { name, id, job, called } of calls) {
    const granted = job.permissions ?? workflows[name].permissions;
    for (const [calledId, calledJob] of Object.entries(workflows[called].jobs)) {
      const requested = calledJob.permissions ?? workflows[called].permissions;
      for (const [scope, level] of Object.entries(requested)) {
        assert.ok(
          levels[granted[scope] ?? 'none'] >= levels[level],
          `${name}: ${id} must grant ${scope}: ${level} for ${called}: ${calledId}`,
        );
      }
    }
  }
});

test('no script has inputs, secrets or event values pasted into it', () => {
  // `github` on its own (`toJSON(github)`, `github['event']`) holds the event too. Expressions ignore case.
  const banned = /\b(inputs|secrets)\b|\bgithub\.(event|head_ref|base_ref|ref|ref_name)\b|(?<![.\w-])github(?![.\w-])/i;
  const expressions = (text) => [...String(text).matchAll(/\$\{\{(.*?)\}\}/gs)].map((match) => match[1]);
  const isBanned = (text) => expressions(text).some((expression) => banned.test(expression));
  for (const file of [...workflowFiles, ...actionFiles]) {
    const parsed = parse(read(file));
    const jobs = Object.values(parsed.jobs ?? {});
    const steps = [...jobs.flatMap((job) => job.steps ?? []), ...(parsed.runs?.steps ?? [])];
    // An env variable made from such a value is one too when a script names it as ${{ env.NAME }}.
    const tainted = [parsed, ...jobs, ...steps]
      .flatMap((entry) => Object.entries(entry.env ?? {}))
      .filter(([, value]) => isBanned(value))
      .map(([name]) => name);
    for (const step of steps) {
      // `with.script` is the JavaScript of actions/github-script.
      const script = step.run ?? step.with?.script ?? '';
      const rule = `${file}: ${step.name ?? script}: pass the value through env: and read the variable in the script`;
      for (const expression of expressions(script)) {
        assert.doesNotMatch(expression, banned, rule);
        for (const name of tainted) assert.doesNotMatch(expression, new RegExp(`env\\.${name}\\b`, 'i'), rule);
      }
    }
  }
});

test('the Nx cache credentials are set only on the jobs that call Nx', () => {
  const server = 'NX_SELF_HOSTED_REMOTE_CACHE_SERVER';
  const token = 'NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN';
  const serverValue = "${{ secrets.NX_CACHE_TOKEN_RO && vars.NX_CACHE_URL || '' }}";
  const readOnly = '${{ secrets.NX_CACHE_TOKEN_RO }}';
  const readWrite = '${{ secrets.NX_CACHE_TOKEN_RW || secrets.NX_CACHE_TOKEN_RO }}';
  const reusable =
    "${{ (((github.event_name == 'push' || github.event_name == 'schedule') && github.ref == 'refs/heads/main') || github.event_name == 'release') && secrets.NX_CACHE_TOKEN_RW || secrets.NX_CACHE_TOKEN_RO }}";
  // Who may write the cache: every job of a workflow has the same condition.
  const tokens = {
    'pull-requests': readOnly,
    'docker-nightly-latest':
      "${{ github.ref == 'refs/heads/main' && (secrets.NX_CACHE_TOKEN_RW || secrets.NX_CACHE_TOKEN_RO) || secrets.NX_CACHE_TOKEN_RO }}",
    release: readWrite,
    'create-release':
      "${{ github.ref == 'refs/heads/main' && secrets.NX_CACHE_TOKEN_RW || secrets.NX_CACHE_TOKEN_RO }}",
    'main-nx-cache': readWrite,
    'attractap-firmware': reusable,
    'build-companion-binaries': reusable,
  };
  const callsNx = /\bnx (run|run-many|affected|release|show)\b|ci-test-projects\.mjs|crap-score\/ci\.mjs/;
  for (const [name, { env, jobs }] of Object.entries(workflows)) {
    assert.ok(!Object.keys(env ?? {}).some((key) => key.startsWith('NX_SELF_HOSTED')), `${name}: workflow env`);
    if (!(name in tokens)) continue;
    for (const [id, job] of Object.entries(jobs)) {
      const runs = (job.steps ?? []).flatMap((step) => [
        // Comments may name Nx commands.
        (step.run ?? '').replace(/^\s*#.*$/gm, ''),
        // The firmware action runs its Nx targets for the tests, and for a build of all variants.
        step.uses === './.github/actions/build-attractap-firmware' && step.with?.build === 'false' ? 'nx run' : '',
      ]);
      // The version check builds pull request code and gets no cache credentials.
      if (id === 'wago-runtime-version' || !runs.some((run) => callsNx.test(run))) {
        const rule = `${name}: ${id} does not call Nx or must not use the cache, so it gets no credentials for it`;
        assert.doesNotMatch(JSON.stringify(job), /NX_SELF_HOSTED/, rule);
        continue;
      }
      const rule = `${name}: ${id} calls Nx and must set`;
      assert.equal(job.env?.[server], serverValue, `${rule} ${server}`);
      // The npm check runs code downloaded from npm.
      assert.equal(job.env?.[token], id === 'check-npm-plugins' ? readOnly : tokens[name], `${rule} ${token}`);
    }
  }
});

test('pull request and merge queue runs hold no Docker Hub credentials or cache write token', () => {
  const files = workflowFiles.filter((file) =>
    ['pull_request', 'pull_request_target', 'merge_group'].some((event) => event in parse(read(file)).on),
  );
  assert.ok(files.includes('.github/workflows/pull-requests.yml'));
  for (const file of files) {
    const offending = read(file)
      .split('\n')
      .flatMap((line, index) => (/docker ?hub|NX_CACHE_TOKEN_RW/i.test(line) ? [`${index + 1}: ${line.trim()}`] : []));
    assert.deepEqual(offending, [], `${file} must not mention Docker Hub or NX_CACHE_TOKEN_RW`);
  }
});

test('only the signing jobs name the signing environment, and only their signing step gets the key', () => {
  const signing = ['balena-manual', 'docker-nightly-latest', 'release'];
  for (const [name, { jobs }] of Object.entries(workflows)) {
    const inEnvironment = Object.keys(jobs).filter((id) =>
      JSON.stringify(jobs[id].environment ?? '').includes('companion-signing'),
    );
    assert.deepEqual(inEnvironment, signing.includes(name) ? ['sign-companion'] : [], name);
  }
  for (const file of [...workflowFiles, ...actionFiles]) {
    const uses = read(file).match(/secrets\.COMPANION_SIGNING_PRIVATE_KEY/g)?.length ?? 0;
    assert.equal(uses, signing.includes(path.basename(file, '.yml')) ? 1 : 0, file);
  }
  for (const name of signing) {
    const { jobs } = workflows[name];
    const job = jobs['sign-companion'];
    assert.equal(job.environment, 'companion-signing', name);
    assert.deepEqual(job.permissions, { contents: 'read' }, name);
    assert.equal(job.env, undefined, name);
    // The key is in scope here: only the signer from the checkout runs, nothing installed or downloaded.
    assert.deepEqual(
      job.steps.map((step) => step.uses?.split('@')[0] ?? step.run),
      [
        'actions/checkout',
        'actions/setup-node',
        './.github/actions/download-companion',
        'node apps/companion/tools/sign-release.mjs',
        'actions/upload-artifact',
      ],
      name,
    );
    assert.deepEqual(job.steps[0].with, { 'persist-credentials': false }, name);
    assert.equal(job.steps[1].with['package-manager-cache'], false, name);
    assert.deepEqual(
      job.steps.filter((step) => step.env).map((step) => [step.run, step.env]),
      [
        [
          'node apps/companion/tools/sign-release.mjs',
          { COMPANION_SIGNING_PRIVATE_KEY: '${{ secrets.COMPANION_SIGNING_PRIVATE_KEY }}' },
        ],
      ],
      name,
    );
    for (const step of job.steps) assert.equal(step['continue-on-error'], undefined, name);
    assert.ok([job.needs].flat().includes('build-companion'), name);
    assert.equal(jobs['build-companion'].secrets.NX_CACHE_TOKEN_RO, undefined, `${name}: no remote cache`);
    assert.equal(jobs['build-companion'].secrets.NX_CACHE_TOKEN_RW, undefined, `${name}: no remote cache`);
    // Every job that puts the installers into an image or a fleet waits for the signature and requires it.
    const consumers = Object.entries(jobs).filter(
      ([id, other]) =>
        id !== 'sign-companion' && other.steps?.some((s) => s.uses === './.github/actions/download-companion'),
    );
    assert.ok(consumers.length, name);
    for (const [id, consumer] of consumers) {
      assert.ok(consumer.needs.includes('sign-companion'), `${name}: ${id}`);
      const download = consumer.steps.find((s) => s.uses === './.github/actions/download-companion');
      const signed = name === 'balena-manual' ? "${{ needs.sign-companion.result == 'success' }}" : 'true';
      assert.equal(download.with?.signed, signed, `${name}: ${id}`);
    }
  }
  assert.equal(workflows['balena-manual'].jobs['sign-companion'].if, "github.ref == 'refs/heads/main'");
  assert.equal(workflows.release.jobs['sign-companion'].if, undefined);
  assert.equal(workflows['docker-nightly-latest'].jobs['sign-companion'].if, "needs.changes.outputs.changed == 'true'");
});

test('the download action adds the signature and the requirement only for signed builds', () => {
  const { runs } = parse(read('.github/actions/download-companion/action.yml'));
  // Also runs in the signing jobs, before the key is used: it only downloads.
  const signed = "inputs.signed == 'true'";
  assert.deepEqual(
    runs.steps.map((step) => [step.uses?.split('@')[0] ?? step.run, step.with?.name, step.if]),
    [
      ['actions/download-artifact', 'companion-linux-${{ github.run_id }}', undefined],
      ['actions/download-artifact', 'companion-macos-${{ github.run_id }}', undefined],
      ['actions/download-artifact', 'companion-windows-${{ github.run_id }}', undefined],
      ['actions/download-artifact', 'companion-signature-${{ github.run_id }}', signed],
      [`touch ${SIGNATURE_REQUIRED}`, undefined, signed],
    ],
  );
});

test('only the publishing workflows and pull requests put companion installers into an image', () => {
  const users = Object.entries(workflows)
    .filter(([, { jobs }]) =>
      Object.values(jobs).some((job) => job.steps?.some((s) => s.uses === './.github/actions/download-companion')),
    )
    .map(([name]) => name);
  // A new publishing workflow must sign too: add it to the signing test above.
  assert.deepEqual(users.sort(), ['balena-manual', 'docker-nightly-latest', 'pull-requests', 'release']);
});

test('pull requests cannot merge without the companion version and release key checks', () => {
  const { jobs } = workflows['pull-requests'];
  for (const [id, command] of [
    ['companion-version', 'node scripts/release/check-companion-version.mjs "$NX_AFFECTED_BASE"'],
    ['companion-release-public-keys', 'node scripts/checks/check-release-keys.mjs'],
  ]) {
    assert.ok(jobs['precommit-check'].needs.includes(id), id);
    assert.equal(jobs[id].if, undefined, id);
    assert.equal(jobs[id]['continue-on-error'], undefined, id);
    assert.deepEqual(jobs[id].permissions, { contents: 'read' }, id);
    const [check, ...others] = jobs[id].steps.filter((step) => step.run);
    assert.deepEqual(
      [check.run, check.if, check['continue-on-error'], others],
      [command, undefined, undefined, []],
      id,
    );
  }
});
