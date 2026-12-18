import { afterEach, expect, it, vi } from 'vitest';
import { confirmManualRevocation } from '../src/api/client';

afterEach(() => vi.unstubAllGlobals());

it('confirms exactly the listed credentials, without their vhost, in the strict body the server expects', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', fetch);

  await confirmManualRevocation(1, true, [{ mqttServerId: 2, username: 'wago-controller-x', vhost: '/' } as never]);

  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining('/api/wago/controllers/1/removal/manual-revocation'),
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        credentialsRevoked: true,
        credentials: [{ mqttServerId: 2, username: 'wago-controller-x' }],
        force: true,
      }),
    }),
  );
});
