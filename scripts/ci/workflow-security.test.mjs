// The supply-chain rules for .github: pinned actions, named secrets, least permissions, no values pasted into scripts.
// Release, nightly and lab workflows do not run on pull requests, so a mistake there would only show after the merge.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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
    'build-attractap-firmware': readOnly,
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
    'main-deliverables-cache': { firmware: readOnly, companion: [...cache, ...windows] },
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
    'pull-requests: slicer-sidecar-image': image,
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

// A merge queue run writes the Nx cache only when somebody listed in the NX_CACHE_WRITERS variable queued it. Without the
// variable nobody is listed. Pull request runs never write: a contributor starts them.
const queuedByWriter =
  "github.event_name == 'merge_group' && contains(fromJSON(vars.NX_CACHE_WRITERS || '[]'), github.actor)";
const queueWriteToken = `\${{ ${queuedByWriter} && secrets.NX_CACHE_TOKEN_RW || secrets.NX_CACHE_TOKEN_RO }}`;
/** The jobs whose tasks main-nx-cache.yml runs again after the merge. */
const queueWriters = ['lint-and-typecheck', 'build-all', 'test', 'plugins'];

test('the Nx cache credentials are set only on the jobs that call Nx', () => {
  const server = 'NX_SELF_HOSTED_REMOTE_CACHE_SERVER';
  const token = 'NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN';
  const serverValue = "${{ secrets.NX_CACHE_TOKEN_RO && vars.NX_CACHE_URL || '' }}";
  const readOnly = '${{ secrets.NX_CACHE_TOKEN_RO }}';
  const readWrite = '${{ secrets.NX_CACHE_TOKEN_RW || secrets.NX_CACHE_TOKEN_RO }}';
  const onMainPush =
    "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' && secrets.NX_CACHE_TOKEN_RW || secrets.NX_CACHE_TOKEN_RO }}";
  // Who may write the cache: every job of a workflow has the same value, except the `queueWriters`.
  const tokens = {
    'pull-requests': readOnly,
    'docker-nightly-latest': readOnly,
    release: readOnly,
    'create-release': readOnly,
    'main-nx-cache': readWrite,
    'attractap-firmware': readOnly,
    'build-companion-binaries': onMainPush,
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
      const expected = name === 'pull-requests' && queueWriters.includes(id) ? queueWriteToken : tokens[name];
      assert.equal(job.env?.[token], expected, `${rule} ${token}`);
    }
  }
});

test('pull request runs hold no Docker Hub credentials or cache write token, and merge queue runs only the latter', () => {
  const files = workflowFiles.filter((file) =>
    ['pull_request', 'pull_request_target', 'merge_group'].some((event) => event in parse(read(file)).on),
  );
  assert.ok(files.includes('.github/workflows/pull-requests.yml'));
  for (const file of files) {
    const offending = read(file)
      .split('\n')
      .map((line) => line.replace(`NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN: ${queueWriteToken}`, ''))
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
  assert.equal(workflows.release.jobs['sign-companion'].if, "success() && needs.release-author.result == 'success'");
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
// Publishing credentials live in GitHub environments, which limit the refs that may use them; some also wait for the
// owner's approval. A job that names no environment, or a missing one, would use a repository secret instead.
const dockerHub = ['DOCKERHUB_TOKEN', 'DOCKERHUB_USERNAME'];
const balena = ['BALENA_FLEET', 'BALENA_TOKEN'];
const cacheWrite = ['NX_CACHE_TOKEN_RW'];
const withoutRecord = (name) => ({ name, deployment: false });
/** Empty for every caller but a push to main, so those runs use no environment. */
const cacheWriteOnMainPush = withoutRecord(
  "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' && 'nx-cache-write' || '' }}",
);
const cacheWriteFromQueue = withoutRecord(`\${{ ${queuedByWriter} && 'nx-cache-write' || '' }}`);
const environmentJobs = {
  'create-release: release': ['release', ['RELEASE_APP_ID', 'RELEASE_APP_PRIVATE_KEY']],
  'release: publish-plugins': ['release-publish', dockerHub],
  'release: containerize': ['release-publish', dockerHub],
  'release: balena': ['release-publish', balena],
  'docker-nightly-latest: publish-plugins': ['nightly-publish', dockerHub],
  'docker-nightly-latest: containerize': ['nightly-publish', dockerHub],
  'balena-manual: balena': ['balena-manual', balena],
  'main-nx-cache: lint': [withoutRecord('nx-cache-write'), cacheWrite],
  'main-nx-cache: typecheck': [withoutRecord('nx-cache-write'), cacheWrite],
  'main-nx-cache: test': [withoutRecord('nx-cache-write'), cacheWrite],
  'main-nx-cache: build': [withoutRecord('nx-cache-write'), cacheWrite],
  'build-companion-binaries: build-companion-linux': [cacheWriteOnMainPush, cacheWrite],
  'build-companion-binaries: build-companion-macos': [cacheWriteOnMainPush, cacheWrite],
  'build-companion-binaries: build-companion-windows': [cacheWriteOnMainPush, cacheWrite],
  ...Object.fromEntries(queueWriters.map((id) => [`pull-requests: ${id}`, [cacheWriteFromQueue, cacheWrite]])),
  'dependency-track: sbom': [withoutRecord('sbom'), ['DEPENDENCYTRACK_API_KEY']],
  'release: sign-companion': ['companion-signing', ['COMPANION_SIGNING_PRIVATE_KEY']],
  'docker-nightly-latest: sign-companion': ['companion-signing', ['COMPANION_SIGNING_PRIVATE_KEY']],
  'balena-manual: sign-companion': ['companion-signing', ['COMPANION_SIGNING_PRIVATE_KEY']],
};
// Every secret that is not a publishing one. Any other belongs to a job, with its environment, in `environmentJobs`.
const repositorySecrets = [
  ...['GITHUB_TOKEN', 'NX_CACHE_TOKEN_RO', 'WINDOWS_CERT_BASE64', 'WINDOWS_CERT_PASSWORD'],
  ...['TS_OAUTH_CLIENT_ID', 'TS_AUDIENCE', 'LAB_SSH_PRIVATE_KEY', 'LAB_SSH_KNOWN_HOSTS'],
];
const environmentName = (environment) => environment?.name ?? environment;

test('each job that publishes names its environment', () => {
  for (const [job, [environment]] of Object.entries(environmentJobs)) {
    const [name, id] = job.split(': ');
    assert.deepEqual(workflows[name].jobs[id].environment, environment, `${job} must name its environment`);
  }
  // Every other environment is one of these, so no spelling of a publishing one gets in.
  const others = [undefined, 'attractap-lab', 'github-pages'];
  for (const [name, { jobs }] of Object.entries(workflows)) {
    for (const [id, { environment }] of Object.entries(jobs)) {
      if (`${name}: ${id}` in environmentJobs) continue;
      assert.ok(
        others.includes(environmentName(environment)),
        `${name}: ${id} must not use this environment, or is missing in environmentJobs`,
      );
    }
  }
});

test('no other job uses a publishing secret or the cache write token', () => {
  // A push to main passes the write token on to the companion builds by name.
  const passing = { 'main-deliverables-cache: companion': cacheWrite };
  const used = (value) => {
    // An expression may have spaces around the dot.
    const text = JSON.stringify(value).replace(/\s*\.\s*/g, '.');
    // `secrets['NAME']`, `secrets.*` or `toJSON(secrets)` would get past the name check.
    assert.doesNotMatch(text, /secrets\s*(\[|\.\*)|\(\s*secrets\s*\)/i);
    return [...text.matchAll(/secrets\.(\w+)/gi)].map((match) => match[1].toUpperCase());
  };
  for (const [name, { jobs, ...rest }] of Object.entries(workflows)) {
    assert.deepEqual(
      used(rest.env ?? {}).filter((secret) => !repositorySecrets.includes(secret)),
      [],
      `${name}: workflow env`,
    );
    for (const [id, job] of Object.entries(jobs)) {
      const key = `${name}: ${id}`;
      assert.notEqual(job.secrets, 'inherit', `${key} must pass its secrets by name`);
      const allowed = [...repositorySecrets, ...(environmentJobs[key]?.[1] ?? passing[key] ?? [])];
      const others = used(job).filter((secret) => !allowed.includes(secret));
      assert.deepEqual(others, [], `${key} must not use these secrets, or is missing in environmentJobs`);
    }
  }
});

test('release publishes only for a release by the deploy bot or the owner', () => {
  const { jobs, defaults } = workflows.release;
  const run = [
    'case "$AUTHOR" in',
    "  'attraccess-deploy-bot[bot]' | jappyjan) ;;",
    '  *)',
    '    echo "::error::Nothing is published for a release by $AUTHOR, only for one by the deploy bot or the owner"',
    '    exit 1',
    '    ;;',
    'esac',
    '',
  ].join('\n');
  const env = { AUTHOR: '${{ github.event.release.author.login }}' };
  // Trying a few names cannot show that no other author gets through, so the job is pinned as a whole.
  assert.deepEqual(jobs['release-author'], {
    'runs-on': 'ubuntu-latest',
    'timeout-minutes': 5,
    permissions: {},
    steps: [{ name: 'Require a release by the deploy bot or the owner', env, run }],
  });
  assert.equal(defaults, undefined, 'no other shell');
  const status = (author) => spawnSync('bash', ['-e', '-c', run], { env: { ...process.env, AUTHOR: author } }).status;
  for (const author of ['attraccess-deploy-bot[bot]', 'jappyjan']) assert.equal(status(author), 0, author);
  for (const author of ['someone', 'attraccess-deploy-botb', 'jappyjan2', '']) assert.equal(status(author), 1, author);

  const publishing = Object.keys(environmentJobs).filter((job) => job.startsWith('release: '));
  for (const job of publishing) {
    const { needs, if: condition } = jobs[job.split(': ')[1]];
    assert.ok(needs.includes('release-author'), `${job} must need release-author`);
    // `always()` runs a job whose needs failed, so the result is checked, and nothing may be an alternative to it.
    assert.match(condition, /&&\s*needs\.release-author\.result == 'success'/, job);
    assert.ok(!condition.includes('||'), `${job}: no alternative to the checks`);
  }
});

test('a job that waited days for approval still finds what it needs', () => {
  // An approval can take up to 30 days, and a manual Balena release downloads the firmware and companion only after it.
  const upload = workflows['attractap-firmware'].jobs.build.steps.find(
    ({ name }) => name === 'Upload firmware artifacts',
  );
  assert.ok(upload.with['retention-days'] > 30, 'the firmware artifact must outlast the approval wait');
  const companion = Object.values(workflows['build-companion-binaries'].jobs)
    .flatMap(({ steps }) => steps)
    .filter(({ uses }) => uses?.startsWith('actions/upload-artifact@'));
  assert.equal(companion.length, 3);
  // Without a value they are kept as long as the repository keeps artifacts, 90 days.
  for (const { with: inputs } of companion) assert.ok((inputs['retention-days'] ?? 90) > 30, inputs.name);
  // Create Release takes the branch as it is after the approval, so it checks what it releases; publish-only the tag.
  const checkout = workflows['create-release'].jobs.release.steps.find(({ uses }) =>
    uses?.startsWith('actions/checkout@'),
  );
  assert.equal(
    checkout.with.ref,
    "${{ inputs.publish-only && format('refs/tags/v{0}', inputs.specifier) || github.ref_name }}",
  );
});
