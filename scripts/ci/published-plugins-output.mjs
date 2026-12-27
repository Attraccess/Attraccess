// Hands the plugin packages a run has just published from `publish-plugins` to `check-npm-plugins`, in the nightly and
// the release (ATT-2003).
//
// GitHub drops a whole job output when any part of it matches a secret, and leaves only an annotation. The Docker Hub
// user name, a secret of the publishing environments, matches the npm scope, so a list of full package names never
// arrived and the check passed on the previous builds. The list therefore leaves the scope out, and a count travels
// next to it: the check fails unless the list has exactly that many entries.
//
//   node scripts/ci/published-plugins-output.mjs write <plan.json>
//     In the publish job. Writes to GITHUB_OUTPUT
//       replaced         `plugin-wago@0.2.0,plugin-shelly@`: each published package with the version its dist-tag
//                        named before the publish (empty if none)
//       published-count  how many packages were published
//   node scripts/ci/published-plugins-output.mjs read
//     In the check job. Reads them from REPLACED and PUBLISHED_COUNT, fails if they do not agree, and writes `replaced`
//     to GITHUB_OUTPUT with full package names, as `api:verify-published-plugins --replaced` takes it.
import { appendFileSync, readFileSync } from 'node:fs';

const SCOPE = '@attraccess/';
const ENTRY = /^(plugin-[a-z0-9-]+)@(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?)?$/;

/** @param {{ plan: { name: string, publish: boolean, publishedVersion?: string | null }[] }} plan the publish plan */
function publishedOutputs({ plan }) {
  const published = plan.filter((entry) => entry.publish);
  return {
    replaced: published
      .map(({ name, publishedVersion }) => `${name.replace(SCOPE, '')}@${publishedVersion ?? ''}`)
      .join(','),
    'published-count': String(published.length),
  };
}

/** The list with full package names; throws when the list or the count did not arrive complete. */
function readPublished({ replaced = '', count = '' }) {
  const lost = (what) =>
    new Error(
      `The list of published plugins was lost or is incomplete: ${what}. GitHub drops job outputs that contain a ` +
        'secret; look for "Skip output" on the publish-plugins job. Without the list this check could pass on the ' +
        'previous builds.',
    );
  if (!/^\d+$/.test(count)) throw lost(`the number of published packages is ${count ? `"${count}"` : 'missing'}`);
  const entries = replaced === '' ? [] : replaced.split(',');
  const invalid = entries.filter((entry) => !ENTRY.test(entry));
  if (invalid.length > 0) throw lost(`"${invalid.join('", "')}" is not <plugin>@<version>`);
  const names = new Set(entries.map((entry) => ENTRY.exec(entry)[1]));
  if (names.size !== entries.length) throw lost('it names a package twice');
  if (entries.length !== Number(count)) throw lost(`${count} published, ${entries.length} listed`);
  return entries.map((entry) => `${SCOPE}${entry}`).join(',');
}

function main([mode, file]) {
  let outputs;
  if (mode === 'write' && file) outputs = publishedOutputs(JSON.parse(readFileSync(file, 'utf8')));
  else if (mode === 'read')
    outputs = { replaced: readPublished({ replaced: process.env.REPLACED, count: process.env.PUBLISHED_COUNT }) };
  else throw new Error('usage: published-plugins-output.mjs write <plan.json> | read');
  const lines = Object.entries(outputs).map(([name, value]) => `${name}=${value}\n`);
  process.stdout.write(lines.join(''));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join(''));
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
