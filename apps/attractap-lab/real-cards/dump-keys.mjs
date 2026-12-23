#!/usr/bin/env node
/* eslint-disable no-console -- Command-line tool: its output is the point. */
// Prints the card keys the API holds as JSON: [{label, uid, keyNo, hex, source}], decrypted with the
// main secret of the API. Read-only.
//   STORAGE_ROOT=... DATABASE_URL=postgres://... node dump-keys.mjs
// eslint-disable-next-line @nx/enforce-module-boundaries -- Lab tooling runs the API's database provider script as is; nothing is bundled.
import { postgresProvider } from '../../api/scripts/lib/database-provider.mjs';
// eslint-disable-next-line @nx/enforce-module-boundaries -- As above: the API's own keys and token format.
import { decryptToken, mainKeyring, mainSecretDirectory, readMainSecret } from '../../api/scripts/lib/main-secret.mjs';

const secret = readMainSecret(mainSecretDirectory());
if (!secret || !process.env.DATABASE_URL) {
  console.error('usage: STORAGE_ROOT=<storage of the API> DATABASE_URL=... dump-keys.mjs');
  process.exit(2);
}
const key = mainKeyring(secret).content;
const decrypt = (token) => (token?.startsWith('v1.') ? decryptToken(key, token) : token || null);
const db = await postgresProvider.open(postgresProvider.defaultLocation(process.env));
const out = [];
for (const r of await postgresProvider.all(db, 'SELECT id, uid, "keyNo", "key" FROM nfc_card')) {
  const hex = decrypt(r.key);
  if (hex)
    out.push({
      label: `card ${r.id} uid ${r.uid} slot ${r.keyNo}`,
      uid: r.uid,
      keyNo: r.keyNo,
      hex,
      source: 'nfc_card',
    });
}
for (const r of await postgresProvider.all(db, 'SELECT id, uid, kind, "keyNo", "key" FROM nfc_card_pending_change')) {
  const hex = decrypt(r.key);
  if (hex)
    out.push({
      label: `pending ${r.kind} ${r.id} uid ${r.uid} slot ${r.keyNo}`,
      uid: r.uid,
      keyNo: r.keyNo,
      hex,
      source: 'nfc_card_pending_change',
    });
}
await postgresProvider.close(db);
console.log(JSON.stringify(out));
