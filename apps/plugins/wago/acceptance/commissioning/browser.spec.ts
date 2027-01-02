import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { commissioningFixture } from './fixture';

jest.mock('../../backend/ssh/session', () => jest.requireActual('../../backend/setup/setup.test-utils').sessionMock());
jest.mock('../../backend/ssh/host-identity', () =>
  jest.requireActual('../../backend/setup/setup.test-utils').hostIdentityMock(),
);
jest.mock('../../backend/setup/recognise', () =>
  jest.requireActual('../../backend/setup/setup.test-utils').recogniseMock(),
);
// Nothing may look at the network the test runs in.
jest.mock('../../backend/setup/discovery', () => ({
  searchRange: jest.fn(async () => ({ addresses: ['10.99.0.7'], unknown: false })),
  findWagoControllers: jest.fn(async (addresses: string[]) => addresses),
}));

describe('mounted setup desktop/tablet/mobile acceptance through a real loopback API', () => {
  it('sets controllers up in the browser', async () => {
    const fixture = await commissioningFixture();
    try {
      const child = await promisify(execFile)(
        process.env.PYTHON || 'python3',
        [
          '-m',
          'unittest',
          'discover',
          '-s',
          'apps/plugins/wago/frontend/tests',
          '-p',
          'test_commissioning_browser.py',
          '-v',
          '-k',
          process.env.WAGO_BROWSER_FILTER || '*',
        ],
        {
          env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', WAGO_COMMISSIONING_FIXTURE_URL: fixture.url },
          timeout: 600_000,
          maxBuffer: 4 * 1024 * 1024,
        },
      );
      process.stdout.write(child.stdout + child.stderr);
    } finally {
      await fixture.close();
    }
  }, 620_000);
});
