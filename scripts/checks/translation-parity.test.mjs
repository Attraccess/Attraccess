import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parityProblems, repositoryProblems, translationFiles } from './translation-parity.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const problems = (contents, unpaired) => parityProblems(Object.keys(contents), (file) => contents[file], unpaired);

test('every text of the repository exists in English and German', () => {
  assert.deepEqual(repositoryProblems(root), []);
});

test('the check covers the web app, plugins, shared UI, Companion and API texts', () => {
  const files = translationFiles(root);
  for (const folder of [
    'apps/frontend/src/',
    'apps/plugins/matter/shared/',
    'apps/plugins/wago/frontend/src/',
    'libs/plugins-frontend-ui/src/',
    'apps/companion/src/translations/',
    'apps/api/src/',
  ]) {
    assert.ok(
      files.some((file) => file.startsWith(folder)),
      folder,
    );
  }
});

test('a key missing in either language is reported with its file', () => {
  assert.deepEqual(problems({ 'a/en.json': { x: { one: '1', two: '2' } }, 'a/de.json': { x: { one: '1' } } }), [
    'a/de.json has no "x.two", en.json has',
  ]);
  assert.deepEqual(problems({ 'a/b.en.json': {}, 'a/b.de.json': { only: 'x' } }), [
    'a/b.en.json has no "only", b.de.json has',
  ]);
});

test('a text on one side and a group of texts on the other differ', () => {
  assert.deepEqual(problems({ 'en.json': { x: 'text' }, 'de.json': { x: { y: 'text' } } }), [
    'de.json has no "x", en.json has',
    'en.json has no "x.y", de.json has',
  ]);
});

test('a key with a dot is not the same as a nested key', () => {
  assert.equal(problems({ 'en.json': { 'x.y': 'text' }, 'de.json': { x: { y: 'text' } } }).length, 2);
});

test('a file without its other language is reported unless it is allowed', () => {
  assert.deepEqual(problems({ 'a/de.json': {} }), ['a/en.json is missing, a/de.json exists']);
  assert.deepEqual(problems({ 'a/de.json': {} }, new Set(['a/de.json'])), []);
});

test('other JSON files are ignored', () => {
  assert.deepEqual(problems({ 'package.json': {}, 'a/garden.json': {} }), []);
});
