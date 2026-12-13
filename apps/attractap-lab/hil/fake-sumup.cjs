'use strict';
// SumUp replacement for the lab API: `node -r fake-sumup.cjs dist/apps/api/main.js` (run.sh loads it for every run).
//
// No lab run may ever start a real payment, so this preload answers every request to SumUp inside the API process and
// nothing leaves it. There is one payment terminal, and a payment at it succeeds on its third status request.
const TERMINAL = {
  id: 'rdr_lab',
  name: 'Lab Terminal',
  status: 'paired',
  device: { identifier: 'lab', model: 'solo' },
};
const PENDING_REPLIES = 2;
const realFetch = globalThis.fetch;
const statusRequests = new Map();
let payments = 0;

function answer(method, url) {
  if (url.pathname.endsWith('/me')) return { merchant_profile: { merchant_code: 'LAB' } };
  if (method === 'POST' && url.pathname.endsWith('/checkout')) {
    return { data: { client_transaction_id: `lab-payment-${++payments}` } };
  }
  if (method === 'GET' && url.pathname.endsWith('/readers')) return { items: [TERMINAL] };
  if (method === 'GET' && url.pathname.endsWith('/transactions')) {
    const id = url.searchParams.get('client_transaction_id');
    const requests = (statusRequests.get(id) ?? 0) + 1;
    statusRequests.set(id, requests);
    return { id, status: requests > PENDING_REPLIES ? 'SUCCESSFUL' : 'PENDING' };
  }
  return null;
}

globalThis.fetch = async function fetchWithoutSumUp(input, init) {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.hostname !== 'sumup.com' && !url.hostname.endsWith('.sumup.com')) return realFetch(input, init);
  const body = answer(init?.method ?? input.method ?? 'GET', url);
  return Response.json(body ?? { message: 'not part of the lab SumUp' }, { status: body ? 200 : 404 });
};
