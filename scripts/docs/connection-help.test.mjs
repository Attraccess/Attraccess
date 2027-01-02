import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { headingIds } from '../lib/docs-markdown.mjs';

// The QR code on a reader's error screen opens the section of its cause: the firmware's codes are the anchors.
test('every cause the reader shows has its section in both languages', () => {
  const firmware = fs.readFileSync('apps/attractap/firmware/src/connection_help/cause.hpp', 'utf8');
  const causes = /ALL_CAUSES\[\] = \{([^}]+)\}/.exec(firmware)[1].match(/Cause::\w+/g);
  const codes = new Map(
    [...firmware.matchAll(/case (Cause::\w+): return "([a-z-]+)";/g)].map(([, cause, code]) => [cause, code]),
  );
  assert.ok(causes.length >= 10, 'found the causes');
  // The sections the connection help in Attraccess adds (helpCauses.ts).
  const own = ['older-firmware', 'dark', 'restarting'];
  for (const language of ['en', 'de']) {
    const file = `docs/${language}/attractap/connection-help.md`;
    const anchors = headingIds(fs.readFileSync(file, 'utf8'));
    for (const cause of causes) assert.ok(anchors.includes(codes.get(cause)), `${file} has no section for ${cause}`);
    for (const id of own) assert.ok(anchors.includes(id), `${file} has no section for ${id}`);
  }
});
