import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const API = 'https://api.sumup.com';
const real = [];
globalThis.fetch = async (input) => {
  real.push(String(input));
  return new Response('real');
};
createRequire(import.meta.url)('./fake-sumup.cjs');

const json = async (path, init) => (await fetch(`${API}${path}`, init)).json();

test('a payment succeeds on its third status request and never leaves the process', async () => {
  assert.equal((await json('/v0.1/me')).merchant_profile.merchant_code, 'LAB');
  const { items } = await json('/v0.1/merchants/LAB/readers');
  assert.equal(items.length, 1);
  const { data } = await json(`/v0.1/merchants/LAB/readers/${items[0].id}/checkout`, { method: 'POST' });
  const status = () => json(`/v2.1/merchants/LAB/transactions?client_transaction_id=${data.client_transaction_id}`);
  const seen = [await status(), await status(), await status()].map((transaction) => transaction.status);
  assert.deepEqual(seen, ['PENDING', 'PENDING', 'SUCCESSFUL']);
  assert.deepEqual(real, []);
});

test('answers unknown SumUp requests itself', async () => {
  for (const input of [`${API}/v0.1/payouts`, new URL('https://sumup.com/'), new Request(`${API}/v0.1/checkouts`)]) {
    assert.equal((await fetch(input)).status, 404);
  }
  assert.deepEqual(real, []);
});

test('leaves every other host alone', async () => {
  assert.equal(await (await fetch('https://example.invalid/me')).text(), 'real');
  assert.deepEqual(real, ['https://example.invalid/me']);
});
