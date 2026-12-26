import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { selectTests, shardNames } from './ci-test-projects.mjs';

const require = createRequire(import.meta.url);
const nxRoot = path.dirname(require.resolve('nx/package.json'));
const { parse } = createRequire(path.join(nxRoot, 'package.json'))('yaml');
const { createTaskGraph } = require(path.join(nxRoot, 'dist/src/tasks-runner/create-task-graph.js'));
const nodes = {};
for (const file of [
  'apps/api/project.json',
  'apps/companion/project.json',
  'libs/companion-ws-client/project.json',
  'apps/attractap/firmware/project.json',
  'apps/plugins/wago/project.json',
  'libs/plugins-frontend-sdk/project.json',
  'libs/react-query-client/project.json',
]) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.root = path.dirname(file);
  // Targets inferred by Nx plugins (the SDK's typecheck) only add dependsOn here; the graph needs an executor.
  for (const target of Object.values(data.targets ?? {})) target.executor ??= 'nx:run-commands';
  nodes[data.name] = { name: data.name, type: data.projectType === 'library' ? 'lib' : 'app', data };
}
const graph = {
  nodes,
  externalNodes: {},
  dependencies: Object.fromEntries(Object.keys(nodes).map((name) => [name, []])),
};
const tasks = (targets) => createTaskGraph(graph, {}, ['api'], targets, undefined, {}).tasks;

test('plain API serve/build and schema generation have no binary asset dependencies', () => {
  for (const target of ['serve', 'build', 'export-asyncapi', 'export-swagger']) {
    const selected = tasks([target]);
    assert.ok(!selected['companion:build']);
    assert.ok(!selected['attractap-firmware:build']);
    assert.ok(!selected['api:copy-companion-into-assets']);
    assert.ok(!selected['api:copy-attractap-firmware-into-assets']);
  }
});

test('asset preparation builds only requested deliverables, once each', () => {
  for (const [targets, kiosk, attractap] of [
    [['prepare-kiosk-assets'], true, false],
    [['prepare-attractap-assets'], false, true],
    [['prepare-all-assets'], true, true],
  ]) {
    const selected = tasks(targets);
    assert.equal(!!selected['companion:build'], kiosk);
    assert.equal(!!selected['attractap-firmware:build'], attractap);
    for (const id of ['companion:build', 'attractap-firmware:build']) {
      assert.ok(Object.keys(selected).filter((key) => key === id).length <= 1);
    }
  }
});

test('an explicitly requested firmware build fails when ESP-IDF is unavailable', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'firmware-prerequisite-'));
  try {
    const harness = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location('firmware_builder', sys.argv[1])
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)
builder.FIRMWARE_DIR = sys.argv[2]
builder.find_idf_export = lambda: None
builder.shutil.which = lambda command: None
builder.main([])
`;
    const result = spawnSync(
      'python3',
      ['-B', '-c', harness, path.resolve('apps/attractap/firmware/build_firmwares.py'), directory],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ESP-IDF not found/);
    assert.match(result.stderr, /INSTALL_ESP_IDF=true/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

const workflow = (name) => parse(fs.readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
const action = (name) => parse(fs.readFileSync(`.github/actions/${name}/action.yml`, 'utf8'));

test('every main pipeline tests all deliverables and bundles artifacts built in the same run', () => {
  for (const name of ['pull-requests', 'docker-nightly-latest', 'release']) {
    const { jobs } = workflow(name);
    assert.equal(jobs['build-attractap-desktop'], undefined, `${name}: the desktop simulator is dev-only`);
    for (const deliverable of ['build-companion', 'build-attractap-firmware']) {
      assert.ok(jobs[deliverable].uses, `${name}: ${deliverable} must always run`);
      assert.equal(jobs[deliverable].if, undefined);
      const consumer = name === 'docker-nightly-latest' ? jobs['publish-gate'] : jobs.containerize;
      assert.ok(consumer.needs.includes(deliverable) || jobs['precommit-check']?.needs.includes(deliverable));
    }
    for (const [job, group] of [
      ['test', 'core'],
      ['plugins', 'plugins'],
    ]) {
      const sharded = jobs[job].strategy?.matrix?.shard;
      const command = `node scripts/ci/ci-test-projects.mjs --group=${group}${sharded ? ' --shard=${{ matrix.shard }}' : ''}`;
      const step = jobs[job].steps.find((s) => s.run === command);
      assert.ok(step, `${name}: ${job} runs ${command}`);
      // A skipped or ignored test step would leave the job green although nothing was tested.
      assert.equal(step.if, undefined, `${name}: ${job} always tests`);
      assert.equal(step['continue-on-error'], undefined, `${name}: ${job} fails with its tests`);
      if (sharded) assert.deepEqual(sharded, shardNames(group), `${name}: ${job} runs every ${group} shard`);
    }
    assert.ok(jobs.plugins.steps.some((step) => step.uses === './.github/actions/setup-browser-tests'));
    // The nightly builds its image before the gate (prebuild-image) and only copies it afterwards.
    const imageJob = name === 'docker-nightly-latest' ? jobs['prebuild-image'] : jobs.containerize;
    const uses = imageJob.steps.map((step) => step.uses);
    assert.ok(uses.includes('./.github/actions/download-attractap-firmware'));
    assert.ok(uses.includes('./.github/actions/download-companion'));
    assert.ok(!uses.includes('./.github/actions/build-attractap-firmware'));
  }
  const main = workflow('main-nx-cache').jobs.test.strategy.matrix.include;
  for (const group of ['core', 'plugins']) {
    assert.deepEqual(
      main.filter((entry) => entry.group === group).map((entry) => entry.shard),
      shardNames(group),
      `main-nx-cache runs the ${group} shards pull requests restore`,
    );
  }
  const { jobs } = workflow('release');
  assert.deepEqual(jobs.test.strategy, { 'fail-fast': false, matrix: { shard: shardNames('core') } });
  assert.equal(jobs.plugins.strategy, undefined, 'release: plugins is not sharded');
  assert.ok(jobs.balena.needs.includes('build-attractap-firmware'));
  assert.ok(jobs.balena.steps.some((step) => step.uses === './.github/actions/download-attractap-firmware'));
});

test('nightly publishes plugins and the image from one gate and never moves nightly-latest backwards', () => {
  const nightly = workflow('docker-nightly-latest');
  const { jobs } = nightly;
  // A second nightly waits for the first one's lab readers instead of failing after the reader wait. A newer run may
  // replace a waiting one; it publishes the same or a later main.
  assert.deepEqual(nightly.concurrency, {
    group: 'docker-nightly-latest-${{ github.ref }}',
    'cancel-in-progress': false,
  });
  for (const [name, job] of Object.entries(jobs)) assert.equal(job.concurrency, undefined, name);
  assert.ok(!jobs.plugins.steps.some((step) => /publish/.test(step.run ?? '')), 'pack/test job must not publish');

  const publishers = ['publish-plugins', 'containerize'];
  const onlyIfGatePassed = "${{ !cancelled() && needs.publish-gate.result == 'success' }}";
  for (const name of publishers) {
    assert.deepEqual(jobs[name].needs, ['publish-gate'], name);
    // Without it, a skipped job further up (HIL variable off) would skip the publisher too.
    assert.equal(jobs[name].if, onlyIfGatePassed, name);
    assert.ok(
      jobs[name].steps.some((step) => step.uses?.startsWith('actions/checkout') && step.with?.['fetch-depth'] === 0),
      `${name} needs full history for the ancestry checks`,
    );
  }
  // The gate needs every other job, so a new build or test job can't bypass it. The npm package check runs after
  // the publish and is the only job that may stay outside.
  const outsideGate = ['publish-gate', 'check-npm-plugins', ...publishers];
  const gated = Object.keys(jobs).filter((name) => !outsideGate.includes(name));
  assert.deepEqual([...jobs['publish-gate'].needs].sort(), gated.sort());
  assert.ok(gated.includes('attractap-lab-hil'));
  // failed or cancelled blocks, skipped (HIL variable off) does not; a commit that already passed publishes nothing
  assert.equal(
    jobs['publish-gate'].if,
    "always() && !contains(needs.*.result, 'failure') && !contains(needs.*.result, 'cancelled') && needs.changes.outputs.changed == 'true'",
  );

  const steps = jobs['publish-plugins'].steps;
  const publish = steps.find((step) => /plugin-publish-plan\.mjs (?!.*--dry-run)/.test(step.run ?? ''));
  assert.match(publish.run, /^node apps\/plugins\/scripts\/plugin-publish-plan\.mjs --channel=next --out=/);
  assertSidecarImageBeforePublish(steps, publish, 'next');
  // npm trusted publishing authenticates through OIDC; the plan sets the dist-tag itself.
  assert.equal(publish.env, undefined);
  assert.equal(jobs['publish-plugins'].permissions['id-token'], 'write');
  const build = steps.find((step) => /--target=build/.test(step.run ?? ''));
  assert.ok(steps.indexOf(build) < steps.indexOf(publish), 'plugins build before they publish');
  assert.equal(build.env, undefined);

  // The image is built and pushed as a GHCR-only candidate while the readers run; after the gate containerize copies
  // that very image to the nightly tags of both registries, and only then moves nightly-latest.
  const prebuild = jobs['prebuild-image'];
  assert.deepEqual(prebuild.needs, ['changes', 'build-companion', 'sign-companion', 'build-attractap-firmware']);
  assert.equal(prebuild.if, "needs.changes.outputs.changed == 'true'");
  const imageBuild = prebuild.steps.find((step) => step.uses === './.github/actions/docker-build-push');
  assert.equal(imageBuild.with.tags, 'ghcr.io/${{ env.GHCR_IMAGE_NAME }}:nightly-candidate-${{ github.sha }}');
  assert.equal(imageBuild.with.push, undefined, 'the candidate is pushed');
  assert.equal(imageBuild.with['dockerhub-username'], undefined, 'the candidate stays on GHCR');
  assert.equal(imageBuild.with['plugin-channel'], 'next');
  assert.match(imageBuild.with.labels, /org\.opencontainers\.image\.revision=\$\{\{ github\.sha \}\}/);
  assert.ok(!JSON.stringify(prebuild).includes('nightly-latest'));

  const containerize = jobs.containerize.steps;
  assert.ok(
    !containerize.some((step) => step.uses === './.github/actions/docker-build-push'),
    'containerize builds nothing',
  );
  const image = containerize.find((step) => step.id === 'image');
  // By digest: the image this run built, however long the approval takes.
  assert.equal(
    image.env.CANDIDATE,
    'ghcr.io/${{ env.GHCR_IMAGE_NAME }}@${{ needs.publish-gate.outputs.image-digest }}',
  );
  assert.equal(jobs['publish-gate'].outputs['image-digest'], '${{ needs.prebuild-image.outputs.digest }}');
  assert.equal(prebuild.outputs.digest, `\${{ steps.${imageBuild.id}.outputs.digest }}`);
  assert.match(
    image.run,
    /imagetools create --tag "ghcr\.io\/\$GHCR_IMAGE_NAME:\$tag" --tag "\$DOCKERHUB_IMAGE_NAME:\$tag" "\$CANDIDATE"/,
  );
  assert.match(image.run, /tag="nightly-\$\{GITHUB_SHA:0:7\}"/);
  const promoteIndex = containerize.findIndex((step) => /promote-nightly-image\.mjs/.test(step.run ?? ''));
  assert.ok(containerize.indexOf(image) < promoteIndex);
  for (const step of containerize.slice(0, promoteIndex)) {
    assert.ok(!JSON.stringify(step).includes('nightly-latest'), 'nightly-latest only moves after the revision check');
  }
  assert.equal(containerize[promoteIndex].env.IMAGE_DIGEST, '${{ steps.image.outputs.digest }}');
});

/** Runs a workflow `run` script with bash -e (GitHub's default shell) and fake commands from `bin` first on PATH. */
function runStep(step, bin, env = {}) {
  const output = path.join(bin, 'output');
  fs.writeFileSync(output, '');
  const result = spawnSync('bash', ['-e', '-c', step.run], {
    encoding: 'utf8',
    env: { ...process.env, ...step.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_OUTPUT: output, ...env },
  });
  return { ...result, output: fs.readFileSync(output, 'utf8').trim() };
}

/** The publish step's `replaced` output, with a fake publish plan that "publishes" `plan` (and writes it to --out). */
function publishedOutput(step, plan) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-plan-'));
  try {
    fs.writeFileSync(path.join(bin, 'plan.json'), JSON.stringify({ channel: 'x', head: 'h', plan }));
    fs.writeFileSync(
      path.join(bin, 'node'),
      '#!/bin/sh\nfor a in "$@"; do case "$a" in --out=*) cp "$FAKE/plan.json" "${a#--out=}";; esac; done\n',
      { mode: 0o755 },
    );
    const result = runStep(step, bin, { FAKE: bin, RUNNER_TEMP: bin });
    assert.equal(result.status, 0, result.stderr);
    return result.output;
  } finally {
    fs.rmSync(bin, { recursive: true, force: true });
  }
}

/** A plan where wago (replacing 0.2.0) and shelly (new on the dist-tag) were published and matter was skipped. */
const examplePlan = [
  { name: '@attraccess/plugin-wago', publish: true, version: '0.2.2', publishedVersion: '0.2.0' },
  { name: '@attraccess/plugin-matter', publish: false, publishedVersion: '0.5.0' },
  { name: '@attraccess/plugin-shelly', publish: true, version: '0.3.0', publishedVersion: null },
];

/** The checks that run code downloaded from npm: read-only, and nothing they touch is saved for later jobs. */
function assertReadOnlyNpmCheck(job, name) {
  assert.deepEqual(job.permissions, { contents: 'read' }, name);
  assert.equal(job.env.NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN, '${{ secrets.NX_CACHE_TOKEN_RO }}', name);
  assert.equal(job.steps.find((step) => step.uses?.startsWith('actions/checkout')).with['persist-credentials'], false);
  assert.equal(job.steps.find((step) => step.uses === './.github/actions/setup').with['pnpm-cache'], 'false', name);
  assert.ok(
    job.steps.some((step) => step.uses === './.github/actions/start-postgres'),
    name,
  );
  assert.ok(job.env.TEST_DATABASE_URL, name);
  // It fails red.
  assert.equal(job['continue-on-error'], undefined, name);
  const check = job.steps.find((step) => /api:verify-published-plugins/.test(step.run ?? ''));
  assert.equal(
    check.run,
    `pnpm nx run api:verify-published-plugins --dist-tag=${check.env.DIST_TAG ? '"$DIST_TAG"' : 'latest'} ` +
      '${REPLACED:+"--replaced=$REPLACED"}',
    name,
  );
  return check;
}

test('the setup action can leave the pnpm store cache alone', () => {
  const setup = action('setup');
  const node = setup.runs.steps.find((step) => step.uses?.startsWith('actions/setup-node'));
  assert.equal(setup.inputs['pnpm-cache'].default, 'true');
  assert.equal(node.with.cache, "${{ inputs.pnpm-cache == 'true' && 'pnpm' || '' }}");
  assert.equal(node.with['package-manager-cache'], "${{ inputs.pnpm-cache == 'true' }}");
});

test('the published-package guard target runs the npm mode of the plugin guard', () => {
  const { targets } = JSON.parse(fs.readFileSync('apps/api/project.json', 'utf8'));
  const published = targets['verify-published-plugins'];
  assert.equal(published.options.command, `${targets['verify-packed-plugins'].options.command} --source=npm`);
  assert.deepEqual(published.dependsOn, ['verify-packed-plugins-build']);
  assert.equal(published.cache, false);
});

test('nightly checks each published dist-tag after publishing, without gating anything', () => {
  const { jobs } = workflow('docker-nightly-latest');
  const check = jobs['check-npm-plugins'];
  assert.deepEqual(check.needs, ['publish-plugins']);
  assert.equal(check.if, "${{ !cancelled() && needs.publish-plugins.result == 'success' }}");
  for (const [name, job] of Object.entries(jobs)) {
    assert.ok(![job.needs ?? []].flat().includes('check-npm-plugins'), `${name} must not wait for the npm check`);
  }
  // One job per dist-tag, so a failing `next` is not hidden behind an expected `latest` failure, or the reverse.
  assert.deepEqual(check.strategy, { 'fail-fast': false, matrix: { 'dist-tag': ['next', 'latest'] } });
  assert.equal(check.name, 'Check published plugin packages (${{ matrix.dist-tag }})');
  const step = assertReadOnlyNpmCheck(check, 'nightly');
  assert.equal(step.env.DIST_TAG, '${{ matrix.dist-tag }}');
  // The nightly publishes `next` only; that check waits past the versions its publish replaced.
  assert.equal(step.env.REPLACED, "${{ matrix.dist-tag == 'next' && needs.publish-plugins.outputs.replaced || '' }}");
  const publish = jobs['publish-plugins'];
  assert.equal(publish.outputs.replaced, '${{ steps.publish.outputs.replaced }}');
  assert.equal(
    publishedOutput(
      publish.steps.find((s) => s.id === 'publish'),
      examplePlan,
    ),
    'replaced=@attraccess/plugin-wago@0.2.0,@attraccess/plugin-shelly@',
  );
});

test('a nightly where only the npm package checks failed counts as published', () => {
  const { jobs } = workflow('docker-nightly-latest');
  const step = jobs.changes.steps.find((s) => s.id === 'check');
  assert.ok(jobs['check-npm-plugins'].name.startsWith(`${step.env.NON_GATING_JOB} (`));

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-changes-'));
  try {
    // Both `gh run list` and `gh run view <id>` apply the workflow's own --jq filter (the last argument) to fixture
    // JSON, so the filters and the run list's flags are tested too.
    fs.writeFileSync(
      path.join(directory, 'gh'),
      '#!/bin/sh\nfor filter in "$@"; do :; done\n' +
        'if [ "$2" = list ]; then\n' +
        '  case " $* " in *" --status completed "*) ;; *) echo "run list must ask for completed runs" >&2; exit 3;; esac\n' +
        '  exec jq -r "$filter" "$FAKE/runs"\nfi\n' +
        'exec jq -r "$filter" "$FAKE/jobs-$3"\n',
      { mode: 0o755 },
    );
    const run = (runs, notSucceeded = {}) => {
      const list = runs.map((line) => {
        const [databaseId, headSha, conclusion] = line.split(' ');
        return { databaseId: Number(databaseId), headSha, conclusion, status: 'completed' };
      });
      fs.writeFileSync(path.join(directory, 'runs'), JSON.stringify(list));
      // Every run also has a job that succeeded and one that was skipped; neither may count as unfinished.
      const usual = { lint: 'success', 'attractap-lab-hil': 'skipped' };
      for (const [id, conclusions] of Object.entries(notSucceeded)) {
        const jobList = Object.entries({ ...usual, ...conclusions }).map(([name, conclusion]) => ({
          name,
          conclusion,
        }));
        fs.writeFileSync(path.join(directory, `jobs-${id}`), JSON.stringify({ jobs: jobList }));
      }
      return runStep(step, directory, {
        FAKE: directory,
        GITHUB_REF: 'refs/heads/main',
        GITHUB_EVENT_NAME: 'schedule',
        GITHUB_SHA: 'head',
        GITHUB_REPOSITORY: 'owner/repo',
      });
    };
    const changed = (runs, notSucceeded) => {
      const result = run(runs, notSucceeded);
      assert.equal(result.status, 0, result.stderr);
      return result.output;
    };
    const latest = `${step.env.NON_GATING_JOB} (latest)`;
    const next = `${step.env.NON_GATING_JOB} (next)`;

    assert.equal(changed(['1 head success']), 'changed=false');
    assert.equal(changed(['1 older success']), 'changed=true');
    assert.equal(changed([]), 'changed=true');
    assert.equal(changed(['2 head failure'], { 2: { [latest]: 'failure' } }), 'changed=false');
    assert.equal(changed(['2 head failure'], { 2: { [latest]: 'failure', [next]: 'failure' } }), 'changed=false');
    // The newest run counts: an older green run of another commit is not looked at.
    assert.equal(changed(['2 head failure', '1 older success'], { 2: { [next]: 'failure' } }), 'changed=false');
    // Anything else that failed is tried again, also next to the npm check.
    assert.equal(changed(['2 head failure'], { 2: { containerize: 'failure' } }), 'changed=true');
    assert.equal(changed(['2 head failure'], { 2: { containerize: 'failure', [latest]: 'failure' } }), 'changed=true');
    // A job that merely starts like the npm check does not count as one.
    assert.equal(changed(['2 head failure'], { 2: { [step.env.NON_GATING_JOB]: 'failure' } }), 'changed=true');
    // A failed publish skips the npm checks.
    assert.equal(
      changed(['2 head failure'], { 2: { 'publish-plugins': 'failure', [latest]: 'skipped', [next]: 'skipped' } }),
      'changed=true',
    );
    assert.equal(changed(['2 head cancelled', '1 older success'], { 2: {} }), 'changed=true');
    assert.equal(changed(['2 head cancelled', '1 head success'], { 2: {} }), 'changed=false');
    // Without the jobs of a run the step fails instead of guessing.
    const unknown = run(['3 head failure']);
    assert.notEqual(unknown.status, 0);
    assert.equal(unknown.output, '');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

/**
 * The Matter sidecar image (ATT-1000) is planned with a dry run of the same channel and pushed for both platforms
 * before the npm publish, only when that plan publishes the Matter plugin.
 */
function assertSidecarImageBeforePublish(steps, publish, channel) {
  const plan = steps.find((step) => /plugin-publish-plan\.mjs .*--dry-run/.test(step.run ?? ''));
  assert.match(plan.run, new RegExp(`--channel=${channel} --dry-run`));
  assert.match(plan.run, /matter-sidecar-image-tags\.mjs/);
  const push = steps.find((step) => step.uses === './.github/actions/matter-sidecar-image');
  assert.equal(push.if, `steps.${plan.id}.outputs.publish == 'true'`);
  assert.equal(push.with.platforms, 'linux/amd64,linux/arm64');
  assert.ok(steps.indexOf(plan) < steps.indexOf(push), 'the image is planned before it is pushed');
  assert.ok(steps.indexOf(push) < steps.indexOf(publish), 'the image is pushed before the plugin publishes');
}

test('release publishes plugins on latest; no workflow publishes from the pushed range or to alpha', () => {
  const release = workflow('release');
  const publisher = release.jobs['publish-plugins'];
  const step = publisher.steps.find((s) => /plugin-publish-plan\.mjs (?!.*--dry-run)/.test(s.run ?? ''));
  assert.match(step.run, /^node apps\/plugins\/scripts\/plugin-publish-plan\.mjs --channel=latest --out=/);
  assertSidecarImageBeforePublish(publisher.steps, step, 'latest');
  // npm trusted publishing authenticates through OIDC; the plan sets the dist-tag itself.
  assert.equal(step.env, undefined);
  assert.equal(publisher.permissions['id-token'], 'write');
  assert.ok(publisher.steps.some((s) => s.uses?.startsWith('actions/checkout') && s.with?.['fetch-depth'] === 0));
  // The published packages are checked after the publish, in a read-only job the image builds need.
  const checkJob = release.jobs['check-npm-plugins'];
  assert.deepEqual(checkJob.needs, ['publish-plugins']);
  assert.equal(checkJob.if, "${{ !cancelled() && needs.publish-plugins.result == 'success' }}");
  const check = assertReadOnlyNpmCheck(checkJob, 'release');
  assert.equal(check.env.REPLACED, '${{ needs.publish-plugins.outputs.replaced }}');
  assert.equal(publisher.outputs.replaced, '${{ steps.publish.outputs.replaced }}');
  assert.equal(step.id, 'publish');
  assert.equal(publishedOutput(step, examplePlan), 'replaced=@attraccess/plugin-wago@0.2.0,@attraccess/plugin-shelly@');
  assert.equal(publishedOutput(step, [examplePlan[1]]), 'replaced=');
  for (const job of ['plugins', 'publish-plugins']) {
    const { steps } = release.jobs[job];
    assert.ok(!steps.some((s) => /verify-published-plugins/.test(s.run ?? '')), `no npm code in ${job}`);
  }
  for (const image of ['containerize', 'balena']) {
    assert.ok(release.jobs[image].needs.includes('publish-plugins'), image);
    assert.ok(release.jobs[image].needs.includes('check-npm-plugins'), image);
    // A check reported as cancelled (for example timed out) would get past `!failure()`.
    assert.equal(
      release.jobs[image].if,
      "always() && !failure() && !cancelled() && needs.release-author.result == 'success' && needs.attractap-lab-hil.result != 'cancelled' && needs.check-npm-plugins.result == 'success'",
      image,
    );
  }
  for (const file of fs.readdirSync('.github/workflows')) {
    const text = fs.readFileSync(`.github/workflows/${file}`, 'utf8');
    assert.ok(
      !/NPM_DIST_TAG|NPM_NIGHTLY|--tag[ =]['"]?alpha/.test(text),
      `${file} must leave the dist-tag to the plan`,
    );
    assert.ok(!/--target=publish(\s|$)/.test(text), `${file} must publish through plugin-publish-plan.mjs`);
    assert.ok(!text.includes('NPM_TOKEN'), `${file} must publish through npm trusted publishing, not a token`);
    if (/plugin-publish-plan/.test(text)) assert.ok(!text.includes('github.event.before'), file);
  }
});

test('release checks the plugins next to the lab tests and publishes only after both passed', () => {
  const release = workflow('release');
  const { jobs } = release;
  const { plugins } = jobs;
  const publisher = jobs['publish-plugins'];

  // The checks wait for nothing, so a plugin problem fails the release while the lab tests still run.
  assert.equal(plugins.needs, undefined, 'plugins must not wait for the lab tests (or anything else)');
  assert.equal(plugins.if, undefined);
  const runs = plugins.steps.map((step) => step.run ?? '');
  const pack = plugins.steps.find((step) => /--target=pack-test/.test(step.run ?? ''));
  assert.equal(pack.env.NODE_ENV, 'production');
  // The plan check needs no build, so it runs before the packs and tests: a bad plan fails within minutes.
  const planCheck = 'node apps/plugins/scripts/plugin-publish-plan.mjs --channel=latest --dry-run --check';
  assert.ok(runs.indexOf(planCheck) >= 0 && runs.indexOf(planCheck) < plugins.steps.indexOf(pack), 'plan check first');
  for (const command of [
    'node scripts/ci/ci-test-projects.mjs --group=plugins',
    'pnpm nx run api:verify-packed-plugins',
    'pnpm --dir examples/plugin-hello-world run pack-test',
    'node apps/plugins/scripts/plugin-publish-plan.mjs --channel=latest --dry-run --check',
  ]) {
    assert.ok(runs.includes(command), `plugins runs ${command}`);
  }
  // Nothing to publish with: no OIDC identity, no packages, no publish or image push.
  assert.deepEqual(plugins.permissions, { contents: 'read' });
  assert.ok(!runs.some((run) => /plugin-publish-plan\.mjs (?!.*--dry-run)/.test(run)), 'plugins must not publish');
  assert.ok(!plugins.steps.some((step) => /docker|sidecar-image/.test(step.uses ?? '')), 'plugins pushes no image');

  // The publisher waits for the lab tests and the checks; a failed or cancelled one blocks it, skipped HIL does not.
  assert.deepEqual([...publisher.needs].sort(), [
    'attractap-lab-hil',
    'build',
    'build-attractap-firmware',
    'build-companion',
    'lint',
    'plugins',
    'release-author',
    'sign-companion',
    'test',
    'typecheck',
  ]);
  assert.equal(
    publisher.if,
    [
      'always() && !failure() && !cancelled()',
      "needs.release-author.result == 'success'",
      "needs.lint.result == 'success'",
      "needs.typecheck.result == 'success'",
      "needs.test.result == 'success'",
      "needs.build.result == 'success'",
      "needs.plugins.result == 'success'",
      "needs.build-companion.result == 'success'",
      "needs.sign-companion.result == 'success'",
      "needs.build-attractap-firmware.result == 'success'",
      "needs.attractap-lab-hil.result != 'cancelled'",
    ].join(' && '),
  );
  // It does not test the plugins again, and publishes only what was built in the production env; the publish packs
  // and pack-tests each plugin it publishes itself (pack and pack-test are never cached).
  const publisherRuns = publisher.steps.map((step) => step.run ?? '');
  assert.ok(!publisherRuns.some((run) => /ci-test-projects|verify-packed-plugins|plugin-hello-world/.test(run)));
  assert.ok(!publisherRuns.some((run) => /--target=pack/.test(run)), 'publish packs, nothing before it needs to');
  const publisherBuild = publisher.steps.find((step) => /--target=build/.test(step.run ?? ''));
  assert.equal(publisherBuild.env.NODE_ENV, 'production');
  const publish = publisher.steps.find((step) => step.id === 'publish');
  assert.ok(publisher.steps.indexOf(publisherBuild) < publisher.steps.indexOf(publish), 'built before publishing');
  assert.equal(publisher['timeout-minutes'], 60);

  // Every job that publishes needs the lab tests and the checks, directly or through publish-plugins.
  for (const name of ['containerize', 'balena']) {
    for (const need of ['attractap-lab-hil', 'plugins', 'publish-plugins', 'check-npm-plugins']) {
      assert.ok(jobs[name].needs.includes(need), `${name} needs ${need}`);
    }
  }

  // The release waits longer for readers another lab run holds; the lab workflow still has no concurrency group,
  // which would cancel queued runs and so block a release.
  assert.equal(jobs['attractap-lab-hil'].with['wait-minutes'], 120);
  const hil = workflow('attractap-lab-hil');
  assert.equal(hil.concurrency, undefined, 'a concurrency group would cancel queued runs');
  for (const [name, job] of Object.entries(hil.jobs)) assert.equal(job.concurrency, undefined, name);
  const input = hil.on.workflow_call.inputs['wait-minutes'];
  assert.equal(input.required, false);
  assert.equal(input.default, 0, 'callers that pass nothing keep ATTRACTAP_LAB_WAIT_MINUTES');
  assert.equal(
    hil.jobs.hil.env.HIL_WAIT_MINUTES,
    "${{ inputs.wait-minutes || vars.ATTRACTAP_LAB_WAIT_MINUTES || '30' }}",
  );
  // The job starts with the image builds (~15 with a slow runner); those, the longest wait (160) and flashing and
  // the tests (~40) must fit.
  assert.equal(hil.jobs.hil['timeout-minutes'], '${{ inputs.wait-minutes && 215 || 90 }}');
  assert.match(input.description, /At most 160/);
  assert.ok(15 + 160 + 40 <= 215);
  assert.ok(15 + jobs['attractap-lab-hil'].with['wait-minutes'] + 40 <= 215);
  // The nightly keeps the default wait.
  assert.equal(workflow('docker-nightly-latest').jobs['attractap-lab-hil'].with?.['wait-minutes'], undefined);
});

test('the slicer sidecar image slices samples on both architectures before it is pushed', () => {
  for (const name of ['docker-nightly-latest', 'release']) {
    const { steps } = workflow(name).jobs['publish-plugins'];
    const builds = steps.filter((step) => step.uses === './.github/actions/slicer-sidecar-image');
    const push = builds.find((step) => step.with.push !== 'false');
    for (const platform of ['linux/amd64', 'linux/arm64']) {
      assert.ok(push.with.platforms.split(',').includes(platform), `${name}: pushes ${platform}`);
      const tested = builds.find((step) => step !== push && (step.with.platforms ?? 'linux/amd64') === platform);
      const smoke = steps.findIndex((step) => step.run?.includes(`${tested.with.tags} node /app/smoke.js`));
      assert.ok(steps.indexOf(tested) < smoke && smoke < steps.indexOf(push), `${name}: ${platform} is tested first`);
      // The same build arguments and builder, or the push would build again and publish something untested.
      assert.equal(tested.with.version, push.with.version);
    }
    assert.deepEqual(
      builds.map((step) => step.with['setup-builder']),
      [undefined, 'false', 'false'],
      `${name}: one builder for all three`,
    );
  }
});

test('release publishes nothing unless every check job succeeded', () => {
  const { jobs } = workflow('release');
  const publisher = jobs['publish-plugins'];
  // Everything that does not publish is a check, so a job added later cannot be forgotten.
  const publishing = ['publish-plugins', 'check-npm-plugins', 'containerize', 'balena'];
  const checks = Object.keys(jobs).filter((name) => !publishing.includes(name));
  assert.deepEqual(
    [...publisher.needs].sort(),
    checks.sort(),
    'publish-plugins must need every check job (list a job that publishes in `publishing`)',
  );
  for (const name of publishing.filter((job) => job !== 'publish-plugins')) {
    assert.ok(jobs[name].needs?.includes('publish-plugins'), `${name} publishes only after the gate`);
  }
  // A timed-out job is `cancelled`, which `!failure()` lets through: each check must be required as `success`.
  // Only the lab tests may be skipped.
  assert.ok(!publisher.if.includes('||'), 'every clause of the gate must hold');
  const clauses = publisher.if.split(' && ');
  for (const need of publisher.needs.filter((name) => name !== 'attractap-lab-hil')) {
    assert.ok(clauses.includes(`needs.${need}.result == 'success'`), `${need} must have succeeded`);
  }
  assert.ok(clauses.includes("needs.attractap-lab-hil.result != 'cancelled'"));
  assert.ok(clauses.includes('!failure()'), 'failed lab tests block');
});

test('manual Balena releases wait for every core and plugin shard', () => {
  const { jobs } = workflow('balena-manual');
  for (const [job, group] of [
    ['test', 'core'],
    ['plugins', 'plugins'],
  ]) {
    assert.deepEqual(jobs[job].strategy, { 'fail-fast': false, matrix: { shard: shardNames(group) } });
    const command = `node scripts/ci/ci-test-projects.mjs --group=${group} --shard=\${{ matrix.shard }}`;
    const step = jobs[job].steps.find((s) => s.run === command);
    assert.ok(step, `${job} runs ${command}`);
    assert.equal(step.if, undefined);
    assert.equal(step['continue-on-error'], undefined);
    assert.ok(jobs.balena.needs.includes(job), `balena needs ${job}`);
  }
  // Its own condition only lets the signing job be skipped away from main; every other job must have succeeded.
  assert.equal(
    jobs.balena.if,
    [
      '!cancelled()',
      ...jobs.balena.needs
        .filter((need) => need !== 'sign-companion')
        .map((need) => `needs.${need}.result == 'success'`),
      "(needs.sign-companion.result == 'success' || (needs.sign-companion.result == 'skipped' && github.ref != 'refs/heads/main'))",
    ].join(' && '),
  );
  const { steps, env } = jobs.plugins;
  const browsers = steps.find((s) => s.uses === './.github/actions/setup-browser-tests');
  assert.ok(browsers && browsers.if === undefined, 'every plugin shard gets the browser');
  const helloWorld = steps.find((s) => s.run === 'pnpm --dir examples/plugin-hello-world run pack-test');
  assert.equal(helloWorld.if, "env.REST == 'true'");
  assert.equal(env.REST, "${{ matrix.shard == 'plugins-rest' }}");
});

test('every release and manual Balena job with a runner has a time limit', () => {
  // Jobs that call a reusable workflow cannot set one.
  for (const name of ['release', 'balena-manual']) {
    for (const [job, config] of Object.entries(workflow(name).jobs)) {
      if (config['runs-on']) assert.ok(config['timeout-minutes'] > 0, `${name}: ${job} needs timeout-minutes`);
    }
  }
});

test("the lab client keeps labgrid's own pyserial", () => {
  // esptool (or anything else needing upstream pyserial) replaces pyserial-labgrid's `serial` package, whose RFC 2217
  // client saves a network round trip per serial read: every reader and emulator command then takes longer.
  const hil = workflow('attractap-lab-hil');
  const install = hil.jobs.hil.steps.find((step) => step.name === 'Install the labgrid client');
  assert.ok(install, 'the hil job installs the labgrid client');
  assert.match(install.run, /labgrid @ \$LABGRID/);
  assert.doesNotMatch(install.run, /esptool|pyserial/);
  // esptool, espefuse and espsecure come from ESP-IDF's environment instead.
  const run = hil.jobs.hil.steps.find((step) => step.name === 'Run hardware tests');
  assert.match(run.run, /esp-idf\/export\.sh/);
});

test('a firmware variant restores its own compiler cache, not one of a variant whose name starts the same', () => {
  const { steps } = action('build-attractap-firmware').runs;
  const cache = (kind) => steps.find((step) => step.uses?.startsWith(`actions/cache/${kind}@`)).with;
  const key = (template, variant) =>
    template.replace('${{ steps.ccache.outputs.key }}', `ccache-${variant}`).replace('${{ github.sha }}', '0123abc');
  const source = fs.readFileSync('apps/attractap/firmware/build_firmwares.py', 'utf8');
  const [, list] = source.match(/^RELEASE_VARIANTS = \[([^\]]*)\]/m);
  const variants = [...list.matchAll(/^ *"([^"]+)"/gm)].map(([, name]) => name);
  assert.ok(variants.length > 1, 'found the release variants');
  const [prefix] = cache('restore')['restore-keys'].split('\n');
  for (const variant of variants) {
    assert.deepEqual(
      variants.filter((other) => key(cache('save').key, other).startsWith(key(prefix, variant))),
      [variant],
    );
  }
});

test('deliverable workflows avoid overlapping automatic PR builds and require downloaded artifacts', () => {
  for (const name of ['companion', 'attractap-firmware']) {
    const events = workflow(name).on;
    assert.equal(events.pull_request, undefined);
    assert.equal(events.push, undefined);
  }
  const companion = workflow('build-companion-binaries');
  assert.ok(companion.jobs['build-companion-linux'].steps.some((step) => /test,test-renderer/.test(step.run ?? '')));
  const platformJobs = Object.entries(companion.jobs).filter(([name]) => name.startsWith('build-companion-'));
  assert.equal(platformJobs.length, 3);
  const buildTarget = {
    'build-companion-linux': 'companion:build',
    'build-companion-macos': 'companion:build-macos',
    'build-companion-windows': 'companion:build',
  };
  for (const [name, job] of platformJobs) {
    const builds = job.steps.filter((step) => /^pnpm nx run companion:build/.test(step.run ?? ''));
    assert.deepEqual(
      builds.map((step) => step.run),
      [`pnpm nx run ${buildTarget[name]}`],
      name,
    );
  }
  // A cancelled or never-started platform build must fail the reusable workflow for its caller.
  assert.deepEqual(
    companion.jobs.result.needs,
    platformJobs.map(([name]) => name),
  );
  assert.equal(companion.jobs.result.if, 'always()');
  for (const step of action('download-companion').runs.steps) {
    assert.notEqual(step['continue-on-error'], true);
  }
  assert.ok(
    action('build-attractap-firmware').runs.steps.some((step) => step.run === 'pnpm nx run attractap-firmware:test'),
  );
});

test('no workflow or composite action uses a macOS runner', () => {
  const files = [
    ...fs.readdirSync('.github/workflows').map((name) => `.github/workflows/${name}`),
    ...fs
      .readdirSync('.github/actions')
      .flatMap((name) => ['yml', 'yaml'].map((ext) => `.github/actions/${name}/action.${ext}`)),
  ].filter((file) => fs.existsSync(file));
  assert.ok(files.length > 10, 'found the workflow and action files');
  for (const file of files) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /runs-on:.*macos|macos-(latest|\d)/i, file);
  }
  assert.ok(!fs.existsSync('.github/workflows/hardware.yml'), 'the simulator tests do not run in CI');
  const macos = workflow('build-companion-binaries').jobs['build-companion-macos'];
  assert.equal(macos['runs-on'], 'ubuntu-latest');
  // rcodesign is checked against its pinned SHA-256, and the ZIPs are verified after the build and before the upload.
  const stepIndex = (predicate) => macos.steps.findIndex(predicate);
  const install = stepIndex((step) => /sha256sum -c/.test(step.run ?? ''));
  const build = stepIndex((step) => step.run === 'pnpm nx run companion:build-macos');
  const verify = stepIndex((step) => /verify-macos-zips\.sh/.test(step.run ?? ''));
  const upload = stepIndex((step) => /actions\/upload-artifact/.test(step.uses ?? ''));
  assert.ok(install >= 0 && install < build && build < verify && verify < upload, 'install, build, verify, upload');
  assert.match(macos.env.APPLE_CODESIGN_SHA256, /^[0-9a-f]{64}$/);
  const uploadStep = macos.steps[upload];
  assert.equal(uploadStep.with['if-no-files-found'], 'error');
  for (const arch of ['x64', 'arm64']) assert.match(uploadStep.with.path, new RegExp(`companion_mac_${arch}\\.zip`));
});

test('no job removes its Docker builder from a runner that is thrown away anyway', () => {
  const files = [
    ...fs.readdirSync('.github/workflows').map((name) => `.github/workflows/${name}`),
    ...fs.readdirSync('.github/actions').map((name) => `.github/actions/${name}/action.yml`),
  ].filter((file) => fs.existsSync(file));
  let found = 0;
  for (const file of files) {
    const { jobs, runs } = parse(fs.readFileSync(file, 'utf8'));
    const steps = [...Object.values(jobs ?? {}), runs ?? {}].flatMap((job) => job.steps ?? []);
    for (const step of steps.filter(({ uses }) => uses?.startsWith('docker/setup-buildx-action@'))) {
      found += 1;
      assert.equal(step.with?.cleanup, false, file);
    }
  }
  assert.ok(found > 0, 'found the builder setups');
});

test('manual builds use the dispatch ref without accepting a separate checkout ref', () => {
  const { jobs, on: events } = workflow('balena-manual');
  assert.equal(events.workflow_dispatch.inputs.branch, undefined);
  for (const name of ['attractap-firmware', 'build-companion-binaries']) {
    const reusable = workflow(name);
    assert.equal(reusable.on.workflow_call?.inputs?.ref, undefined);
    for (const job of Object.values(reusable.jobs)) {
      for (const step of job.steps) {
        if (step.uses?.startsWith('actions/checkout@')) assert.equal(step.with?.ref, undefined);
      }
    }
  }
  for (const job of ['test', 'plugins', 'balena']) {
    const checkout = jobs[job].steps.find((step) => step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with?.ref, undefined);
  }
  assert.equal(jobs['build-attractap-desktop'], undefined);
  for (const job of ['build-companion', 'build-attractap-firmware']) {
    assert.equal(jobs[job].with?.ref, undefined);
    assert.ok(jobs.balena.needs.includes(job));
  }
});

test('CI discovers specialized tests and avoids repeating shared dependencies', () => {
  const project = (tags, targets) => ({
    data: { tags, targets: Object.fromEntries(targets.map((target) => [target, {}])) },
  });
  const fixtures = {
    api: project(['scope:core'], ['test', 'e2e', 'build']),
    first: project(['type:plugin'], ['test', 'test-frontend', 'pack-test']),
    second: project(['type:plugin'], ['test', 'test-frontend', 'test-runtime', 'e2e']),
    firmware: project(['scope:hardware'], ['test', 'build']),
    companion: project(['scope:companion'], ['test', 'test-renderer']),
  };
  assert.deepEqual(selectTests(fixtures, 'core'), { projects: ['api'], targets: ['e2e', 'test'] });
  assert.deepEqual(selectTests(fixtures, 'plugins'), {
    projects: ['first', 'second'],
    targets: ['e2e', 'pack-test', 'test', 'test-frontend', 'test-runtime'],
  });
  assert.deepEqual(selectTests(fixtures, 'software').projects, ['api', 'first', 'second']);
  assert.throws(() => selectTests(fixtures, 'unknown'), /Unknown test group/);
});

// Nx 24 lists task dependencies as { id } objects.
const dependsOn = (taskGraph, task, dependency) =>
  taskGraph.dependencies[task].some((entry) => (entry.id ?? entry) === dependency);

test('WAGO frontend typechecks generate the API client before compiling shared plugin UI', () => {
  const selected = createTaskGraph(
    graph,
    {},
    ['plugin-wago'],
    ['typecheck-frontend-tests', 'test-typecheck-frontend-gate'],
    undefined,
    {},
  );
  for (const target of ['typecheck-frontend-tests', 'test-typecheck-frontend-gate']) {
    assert.ok(dependsOn(selected, `plugin-wago:${target}`, 'react-query-client:generate'));
  }
});

// The SDK drops its graph edge to plugins-frontend-ui (see its project.json), so nothing else orders this.
test('plugin SDK typecheck generates the API client before compiling shared plugin UI', () => {
  const selected = createTaskGraph(graph, {}, ['plugins-frontend-sdk'], ['typecheck'], undefined, {});
  assert.ok(dependsOn(selected, 'plugins-frontend-sdk:typecheck', 'react-query-client:generate'));
});

test('pull requests check the formatting with the Prettier cache that only main saves', () => {
  const caches = (job) => job.steps.filter((step) => step.with?.path === 'node_modules/.cache/prettier');
  const uses = (job) => caches(job).map((step) => step.uses.split('@')[0]);
  const main = workflow('main-nx-cache');
  assert.deepEqual(Object.keys(main.on), ['push']);
  assert.deepEqual(main.on.push.branches, ['main']);
  assert.deepEqual(uses(main.jobs.lint), ['actions/cache/restore', 'actions/cache/save']);
  const pullRequest = workflow('pull-requests').jobs['lint-and-typecheck'];
  assert.deepEqual(uses(pullRequest), ['actions/cache/restore']);
  const [restore] = caches(pullRequest);
  assert.ok(caches(main.jobs.lint)[1].with.key.startsWith(restore.with['restore-keys']));
  for (const { steps } of [main.jobs.lint, pullRequest]) assert.ok(steps.some((s) => s.run === 'pnpm format:check'));
  // The modification time of a fresh checkout says nothing about the content.
  const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.match(scripts['format:check'], /^prettier --check --cache --cache-strategy content \.$/);
});

test('ESP-IDF projects are scope:hardware, so toolchain-free CI runs skip them', () => {
  const files = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).stdout.split('\0');
  const espIdf = files
    .filter((file) => /(^|\/)project\.json$/.test(file))
    .map((file) => JSON.parse(fs.readFileSync(file, 'utf8')))
    .filter((project) => /\bidf\.(sh|py)\b|build_firmwares\.py/.test(JSON.stringify(project.targets ?? {})));
  assert.ok(espIdf.some((project) => project.name === 'attractap-nfc-emulator'));
  for (const project of espIdf) {
    assert.ok(project.tags?.includes('scope:hardware'), `${project.name} needs ESP-IDF, so it must be scope:hardware`);
  }
  // scope:hardware also leaves the emulator out of the core test job; its host tests run with the firmware's.
  assert.ok(
    action('build-attractap-firmware').runs.steps.some(
      (step) => step.run === 'pnpm nx run attractap-nfc-emulator:test',
    ),
  );
});

test('the lab readers run once a week, while every push to main still fills the Nx cache', () => {
  const nightly = workflow('docker-nightly-latest');
  assert.deepEqual(Object.keys(nightly.on).sort(), ['schedule', 'workflow_dispatch']);
  assert.deepEqual(nightly.on.schedule, [{ cron: '0 2 * * 1' }]);
  assert.deepEqual(nightly.jobs['attractap-lab-hil'].needs, ['changes']);
  assert.equal(nightly.jobs['attractap-lab-hil'].if, "needs.changes.outputs.changed == 'true'");

  const cache = workflow('main-nx-cache');
  assert.deepEqual(cache.on, { push: { branches: ['main'] } });
  for (const [name, job] of Object.entries(cache.jobs)) {
    assert.equal(job.uses, undefined, `${name}: no reusable workflows (lab, firmware, companion) on every push`);
    assert.ok(!JSON.stringify(job).includes('publish'), `${name} must not publish`);
  }
  assert.deepEqual(Object.keys(cache.jobs).sort(), ['build', 'lint', 'test', 'typecheck']);
});

test('the lab hardware tests run one shard per reader on prebuilt images, and a failed image build fails them', () => {
  const { jobs } = workflow('attractap-lab-hil');
  const readers = jobs.hil.strategy.matrix.include;
  const count = readers.length;
  assert.deepEqual(
    readers.map((reader) => reader.shard).sort(),
    Array.from({ length: count }, (_, index) => `${index}/${count}`),
    'every shard runs, on exactly one reader',
  );
  assert.equal(new Set(readers.map((reader) => reader.place)).size, count);
  assert.equal(new Set(readers.map((reader) => reader['relay-offset'])).size, count, 'one relay port per reader');
  const built = new Set(jobs.images.strategy.matrix.include.map((image) => image.name));
  for (const reader of readers) {
    const wanted = reader.images.replace(/^\{|\}$/g, '').split(',');
    for (const name of wanted) assert.ok(built.has(name), `${reader.place} needs the ${name} image`);
  }
  assert.equal(jobs.hil.env.HIL_SHARD, '${{ matrix.shard }}');
  // The hardware jobs start with the image builds and wait for their own images before they download them or ask
  // for a reader; a failed image build fails that wait.
  assert.equal(jobs.hil.needs, undefined, 'the hardware jobs set up while the images build');
  const index = (predicate) => jobs.hil.steps.findIndex(predicate);
  const wait = index((step) => step.name === 'Wait for the firmware images');
  assert.ok(wait >= 0, 'the hardware jobs wait for their images');
  assert.equal(jobs.hil.steps[wait].run, 'apps/attractap-lab/hil/wait-for-images.sh');
  assert.equal(jobs.hil.steps[wait].env.IMAGES, '${{ matrix.images }}');
  assert.equal(jobs.hil.steps[wait].env.GH_TOKEN, '${{ github.token }}');
  const download = index((step) => step.uses?.startsWith('actions/download-artifact'));
  assert.ok(wait < download && download < index((step) => step.name === 'Run hardware tests'));
  assert.equal(jobs.hil.steps[download].with.path, '${{ env.HIL_IMAGES }}');
  assert.deepEqual(jobs.result.needs, ['images', 'hil']);
  // Reading the run's jobs needs actions: read, in this workflow and in every caller.
  assert.equal(jobs.hil.permissions.actions, 'read');
  for (const caller of ['docker-nightly-latest', 'release']) {
    assert.equal(workflow(caller).jobs['attractap-lab-hil'].permissions?.actions, 'read', caller);
  }
  // The image jobs set up only ESP-IDF, on the Python the setup action pins: the ESP-IDF cache key holds it.
  const python = (steps) => steps.find((step) => step.uses?.startsWith('actions/setup-python'))?.with['python-version'];
  assert.equal(python(jobs.images.steps), python(action('setup').runs.steps));
  assert.ok(jobs.images.steps.some((step) => step.uses === './.github/actions/esp-idf-toolchain'));
});

/** The env a step gets when its own `env` expressions have these values; an expression without a value fails. */
const stepEnv = (step, values) =>
  Object.fromEntries(
    Object.entries(step.env).map(([name, value]) => {
      const expression = value.replace(/^\$\{\{ (.*) \}\}$/, '$1');
      assert.ok(expression in values, `no value for ${value}`);
      return [name, values[expression]];
    }),
  );

test('a release tags the image as latest only when it is a full release of main', () => {
  const step = workflow('release').jobs.containerize.steps.find(({ id }) => id === 'docker-tags');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'release-tags-'));
  const tags = (prerelease, target) => {
    const result = runStep({ run: `set -u\n${step.run}` }, bin, {
      GHCR_IMAGE_NAME: 'o/a',
      DOCKERHUB_IMAGE_NAME: 'o/b',
      RELEASE_VERSION: 'v2.0.0',
      GITHUB_SHA: 'abcdef0123',
      ...stepEnv(step, {
        'github.event.release.prerelease': prerelease,
        'github.event.release.target_commitish': target,
        'steps.vars.outputs.SHORT_SHA': 'abcdef0',
      }),
    });
    assert.equal(result.status, 0, result.stderr);
    return result.output;
  };
  try {
    const own = 'TAGS=ghcr.io/o/a:v2.0.0,o/b:v2.0.0,ghcr.io/o/a:v2.0.0-abcdef0,o/b:v2.0.0-abcdef0';
    const latest = `${own},ghcr.io/o/a:latest,o/b:latest`;
    assert.equal(tags('false', 'main'), latest);
    assert.equal(tags('false', 'abcdef0123'), latest);
    assert.equal(tags('false', 'hotfix/v1.10.x'), own);
    assert.equal(tags('true', 'main'), own);
  } finally {
    fs.rmSync(bin, { recursive: true, force: true });
  }
});

test('the balena push takes the version, draft flag and note as plain text', () => {
  const { steps } = action('balena-push').runs;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'balena-push-'));
  const push = (inputs) => {
    const values = {
      'inputs.version': 'v1',
      'inputs.balena-token': 'token',
      'inputs.balena-fleet': 'o/fleet',
      'inputs.draft': 'false',
      'inputs.note': '',
      'steps.vars.outputs.SHORT_SHA': 'abcdef0',
      ...inputs,
    };
    const run = (name) => {
      const step = steps.find((candidate) => candidate.name === name);
      const script = { run: `cd "$DIRECTORY"\nset -u\n${step.run}` };
      const result = runStep(script, directory, { DIRECTORY: directory, ...stepEnv(step, values) });
      assert.equal(result.status, 0, result.stderr);
      return result.output;
    };
    fs.writeFileSync(path.join(directory, 'balena.yml'), 'version: {{VERSION_TO_BE_REPLACED}}\n');
    run('Set balena.yml version');
    const commands = run('Balena login and push');
    return [fs.readFileSync(path.join(directory, 'balena.yml'), 'utf8').trim(), ...commands.split('\n')];
  };
  try {
    fs.mkdirSync(path.join(directory, 'balena/bin'), { recursive: true });
    const balena = '#!/bin/sh\n{ printf "<%s>" "$@"; echo; } >> "$GITHUB_OUTPUT"\n';
    fs.writeFileSync(path.join(directory, 'balena/bin/balena'), balena, { mode: 0o755 });
    const login = '<login><--token><token>';
    const command = '<push><o/fleet><--multi-dockerignore>';
    assert.deepEqual(push({}), ['version: v1', login, `${command}<--note><v1 @ abcdef0>`]);
    assert.deepEqual(push({ 'inputs.version': 'a/b&c', 'inputs.draft': 'true', 'inputs.note': 'a "b" $(c)' }), [
      'version: a/b&c',
      login,
      `${command}<--draft><--note><a "b" $(c)>`,
    ]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('the asset hash Nx takes as a build input prints nothing that differs between runs', () => {
  const { inputs } = nodes.api.data.targets.build;
  const command = inputs.find((input) => input.runtime?.includes('validate-api-assets.mjs')).runtime;
  const result = spawnSync(command, { shell: true, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  // Node's warnings carry the process id, which would change the cache key every time.
  assert.equal(result.stderr, '');
});
