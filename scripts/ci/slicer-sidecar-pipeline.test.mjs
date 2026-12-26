import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { parse } = createRequire(require.resolve('nx/package.json'))('yaml');
const workflow = (name) => parse(fs.readFileSync(path.join('.github/workflows', `${name}.yml`), 'utf8'));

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
