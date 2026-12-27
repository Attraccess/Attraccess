// The hand-over of the published plugin list from `publish-plugins` to `check-npm-plugins` (ATT-2003), run with the
// workflows' own steps. asset-pipeline.test.mjs applies it to the nightly and the release.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Runs a workflow `run` script with bash -e (GitHub's default shell) and fake commands from `bin` first on PATH. */
export function runStep(step, bin, env = {}) {
  const output = path.join(bin, 'output');
  fs.writeFileSync(output, '');
  const result = spawnSync('bash', ['-e', '-c', step.run], {
    encoding: 'utf8',
    env: { ...process.env, ...step.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_OUTPUT: output, ...env },
  });
  return { ...result, output: fs.readFileSync(output, 'utf8').trim() };
}

/**
 * The publish step's outputs, with a fake publish plan that "publishes" `plan` (and writes it to --out) and exits with
 * `status`, which the step must pass on.
 */
function runPublishStep(step, plan, status = 0) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-plan-'));
  try {
    fs.writeFileSync(path.join(bin, 'plan.json'), JSON.stringify({ channel: 'x', head: 'h', plan }));
    fs.writeFileSync(
      path.join(bin, 'node'),
      '#!/bin/sh\ncase "$1" in *plugin-publish-plan.mjs) ;; *) exec "$REAL_NODE" "$@";; esac\n' +
        'for a in "$@"; do case "$a" in --out=*) cp "$FAKE/plan.json" "${a#--out=}";; esac; done\nexit "$PLAN_STATUS"\n',
      { mode: 0o755 },
    );
    const result = runStep(step, bin, {
      FAKE: bin,
      RUNNER_TEMP: bin,
      REAL_NODE: process.execPath,
      PLAN_STATUS: String(status),
    });
    assert.equal(result.status, status, result.stderr);
    return parseOutputs(result.output);
  } finally {
    fs.rmSync(bin, { recursive: true, force: true });
  }
}

const parseOutputs = (text) =>
  Object.fromEntries(
    text
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(/=(.*)/s).slice(0, 2)),
  );

/** GitHub's rule for job outputs: one that contains the value of a secret is dropped as a whole. */
const withoutSecretOutputs = (outputs, secret) =>
  Object.fromEntries(Object.entries(outputs).filter(([, value]) => !value.includes(secret)));

/** Runs the check job's step that reads what the publish job handed over; a dropped output arrives empty. */
function runReadStep(step, outputs) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'published-plugins-'));
  try {
    const result = runStep(step, bin, {
      REPLACED: outputs.replaced ?? '',
      PUBLISHED_COUNT: outputs['published-count'] ?? '',
    });
    return { status: result.status, stderr: result.stderr, ...parseOutputs(result.output) };
  } finally {
    fs.rmSync(bin, { recursive: true, force: true });
  }
}

/**
 * The publish job hands over what it published, and the check job reads it before it loads any plugin. `condition` is
 * the `if` of the reading step.
 */
export function assertPublishedListHandover(publisher, checkJob, condition) {
  const publish = publisher.steps.find((step) => step.id === 'publish');
  assert.equal(publish['continue-on-error'], undefined);
  assert.deepEqual(publisher.outputs, {
    replaced: '${{ steps.publish.outputs.replaced }}',
    'published-count': '${{ steps.publish.outputs.published-count }}',
  });
  const read = checkJob.steps.find((step) => step.id === 'published');
  assert.equal(read.if, condition);
  assert.equal(read['continue-on-error'], undefined);
  assert.deepEqual(read.env, {
    REPLACED: '${{ needs.publish-plugins.outputs.replaced }}',
    PUBLISHED_COUNT: '${{ needs.publish-plugins.outputs.published-count }}',
  });
  const check = checkJob.steps.find((step) => /api:verify-published-plugins/.test(step.run ?? ''));
  assert.equal(check.env.REPLACED, '${{ steps.published.outputs.replaced }}');
  assert.ok(checkJob.steps.indexOf(read) < checkJob.steps.indexOf(check));

  // A secret of the publishing environments matches the npm scope, so GitHub drops every output that contains it.
  const secret = 'attraccess';
  const outputs = runPublishStep(publish, examplePlan);
  assert.deepEqual(outputs, {
    replaced: 'plugin-zigbee2mqtt@0.2.0-nightly.1257.1,plugin-status-wall@',
    'published-count': '2',
  });
  assert.deepEqual(withoutSecretOutputs(outputs, secret), outputs);
  const complete = runReadStep(read, outputs);
  assert.equal(complete.status, 0, complete.stderr);
  assert.equal(
    complete.replaced,
    '@attraccess/plugin-zigbee2mqtt@0.2.0-nightly.1257.1,@attraccess/plugin-status-wall@',
  );

  // A failed publish fails the job, so the check does not run.
  assert.deepEqual(runPublishStep(publish, examplePlan, 1), {});

  const nothing = runPublishStep(publish, [examplePlan[1]]);
  assert.deepEqual(nothing, { replaced: '', 'published-count': '0' });
  const empty = runReadStep(read, nothing);
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(empty.replaced, '');

  // The list as it was handed over before ATT-2003 is dropped, and the check then fails.
  const oldFormat = { ...outputs, replaced: complete.replaced };
  assert.deepEqual(withoutSecretOutputs(oldFormat, secret), { 'published-count': '2' });
  for (const [name, broken] of Object.entries({
    'list lost': withoutSecretOutputs(oldFormat, secret),
    'list incomplete': { ...outputs, replaced: 'plugin-zigbee2mqtt@0.2.0-nightly.1257.1' },
    'list too long': { ...outputs, 'published-count': '1' },
    'list without anything published': { ...outputs, 'published-count': '0' },
    'package twice': { ...outputs, replaced: 'plugin-zigbee2mqtt@0.2.0-nightly.1257.1,plugin-zigbee2mqtt@' },
    'entry cut off': { ...outputs, replaced: 'plugin-zigbee2mqtt@0.2.0-nightly.1257.1,plugin-status-wall' },
    'empty entry': { ...outputs, replaced: 'plugin-zigbee2mqtt@0.2.0-nightly.1257.1,' },
    'masked version': { ...outputs, replaced: 'plugin-zigbee2mqtt@***,plugin-status-wall@' },
    'count lost': { replaced: outputs.replaced },
    'count not a whole number': { ...outputs, 'published-count': '2.0' },
    'both lost': {},
  })) {
    const result = runReadStep(read, broken);
    assert.equal(result.status, 1, name);
    assert.equal(result.replaced, undefined, name);
    assert.match(result.stderr, /^::error::The list of published plugins was lost or is incomplete: /, name);
    assert.match(result.stderr, /GitHub drops job outputs that contain a secret/, name);
  }
}

/** A plan that published zigbee2mqtt (replacing a nightly) and status-wall (new on the dist-tag) and skipped matter. */
const examplePlan = [
  { name: '@attraccess/plugin-zigbee2mqtt', publish: true, version: '0.2.2', publishedVersion: '0.2.0-nightly.1257.1' },
  { name: '@attraccess/plugin-matter', publish: false, publishedVersion: '0.5.0' },
  { name: '@attraccess/plugin-status-wall', publish: true, version: '0.3.0', publishedVersion: null },
];
