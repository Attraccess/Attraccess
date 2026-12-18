import { readdirSync } from 'node:fs';
import { imageProblems } from './image-check';
import { SIDECAR_VERSION, loadedMatterJsVersion } from './version';

// Run once by the image build from the image's application root, then deleted (see apps/matter-sidecar/Dockerfile).
const problems = imageProblems({
  sidecarVersion: SIDECAR_VERSION,
  matterJs: loadedMatterJsVersion(),
  files: readdirSync(__dirname).filter((file) => file !== 'verify-image.js'),
  env: process.env,
});
if (problems.length > 0) {
  process.stderr.write(`matter-sidecar image check failed:\n${problems.map((problem) => `- ${problem}`).join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`matter-sidecar image check passed (sidecar ${SIDECAR_VERSION}).\n`);
