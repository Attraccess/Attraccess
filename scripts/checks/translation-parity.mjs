import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Translation files that exist in one language on purpose, with the reason. */
const UNPAIRED = new Set([
  // Translates texts the WAGO plugin's server sends in English.
  'apps/plugins/wago/frontend/src/server-messages.de.json',
]);

const LANGUAGE_FILE = /(^|[/.])(en|de)\.json$/;

/** `en.json` and `de.json` in one folder, or `name.en.json` and `name.de.json`. */
const counterpart = (file) =>
  file.replace(LANGUAGE_FILE, (_match, before, language) => `${before}${language === 'en' ? 'de' : 'en'}.json`);

/** Every key that holds a text, as a list of path segments: a key may contain dots itself. */
function textKeys(value, parents = []) {
  if (value === null || typeof value !== 'object') return [JSON.stringify(parents)];
  return Object.entries(value).flatMap(([key, child]) => textKeys(child, [...parents, key]));
}

const missingFrom = (keys, other) => {
  const known = new Set(textKeys(other));
  return textKeys(keys)
    .filter((key) => !known.has(key))
    .map((key) => JSON.parse(key).join('.'));
};

/** One line per text that only one of the two languages has. `read` returns the parsed JSON of a path. */
export function parityProblems(files, read, unpaired = UNPAIRED) {
  const languageFiles = files.filter((file) => LANGUAGE_FILE.test(file) && !unpaired.has(file)).sort();
  const known = new Set(languageFiles);
  return languageFiles.flatMap((file) => {
    const other = counterpart(file);
    if (!known.has(other)) return [`${other} is missing, ${file} exists`];
    return missingFrom(read(other), read(file)).map((key) => `${file} has no "${key}", ${path.basename(other)} has`);
  });
}

/** The translation files of the repository in `root`, new files that are not committed yet included. */
export function translationFiles(root) {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '*.json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter((file) => LANGUAGE_FILE.test(file) && existsSync(path.join(root, file)));
}

export const repositoryProblems = (root) =>
  parityProblems(translationFiles(root), (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8')));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const problems = repositoryProblems(root);
  if (problems.length) {
    console.error(`English and German texts differ:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log(`Translation parity check passed (${translationFiles(root).length} files).`);
  }
}
