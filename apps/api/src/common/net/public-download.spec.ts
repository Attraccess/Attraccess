import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import * as dns from 'dns/promises';
import { downloadFromPublicInternet, downloadPinned, resolvePublicAddresses } from './public-download';

jest.mock('dns/promises', () => ({ lookup: jest.fn() }));
const lookup = dns.lookup as unknown as jest.Mock;

const LIMITS = { maxBytes: 1024, timeoutMs: 2_000, maxRedirects: 1 };

describe('public downloads', () => {
  describe('addresses', () => {
    it.each([
      '127.0.0.1',
      '10.0.0.5',
      '172.16.3.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fe80::1',
      'fd00::1',
      '::ffff:127.0.0.1',
      '::127.0.0.1',
      '::7f00:1',
      '64:ff9b::7f00:1',
    ])('refuses a host at %s, also next to a public address', async (address) => {
      lookup.mockResolvedValue([
        { address: '93.184.216.34', family: 4 },
        { address, family: address.includes(':') ? 6 : 4 },
      ]);
      await expect(resolvePublicAddresses('example.test')).rejects.toThrow('public addresses only');
    });

    it('accepts a host with public addresses', async () => {
      lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
      await expect(resolvePublicAddresses('example.test')).resolves.toEqual([{ address: '93.184.216.34', family: 4 }]);
    });

    it.each(['file:///etc/passwd', 'ftp://example.test/a', 'http://user:secret@example.test/a'])(
      'does not fetch %s',
      async (url) => {
        lookup.mockClear();
        await expect(downloadFromPublicInternet(url, LIMITS)).rejects.toThrow();
        expect(lookup).not.toHaveBeenCalled();
      },
    );
  });

  describe('connections', () => {
    let server: Server;
    let port: number;
    let requests: string[];

    beforeEach(async () => {
      requests = [];
      server = createServer((request, response) => {
        requests.push(`${request.headers.host}${request.url}`);
        if (request.url === '/redirect') response.writeHead(302, { location: `http://second.test:${port}/ok` }).end();
        else if (request.url === '/loop') response.writeHead(302, { location: '/loop' }).end();
        else if (request.url === '/large') response.end(Buffer.alloc(4096));
        else if (request.url === '/slow') setTimeout(() => response.end('late'), 5_000).unref();
        else response.end('picture');
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      port = (server.address() as AddressInfo).port;
    });

    afterEach(() => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    });

    const loopback = async () => [{ address: '127.0.0.1', family: 4 as const }];
    const get = (path: string, resolve: (url: URL) => Promise<{ address: string; family: 4 | 6 }[]> = loopback) =>
      downloadPinned(`http://first.test:${port}${path}`, { ...LIMITS, resolve });

    it('connects to the address that was checked, without asking DNS again', async () => {
      lookup.mockClear();
      expect((await get('/ok')).toString()).toBe('picture');
      expect(requests).toEqual([`first.test:${port}/ok`]);
      expect(lookup).not.toHaveBeenCalled();
    });

    it('ignores a proxy, which would resolve the host itself', async () => {
      process.env.http_proxy = 'http://127.0.0.1:1';
      try {
        expect((await get('/ok')).toString()).toBe('picture');
      } finally {
        delete process.env.http_proxy;
      }
    });

    it('goes on to the next checked address when one cannot be reached', async () => {
      const resolve = async () => [{ address: '::1', family: 6 as const }, ...(await loopback())];
      expect((await get('/ok', resolve)).toString()).toBe('picture');
    });

    it('checks every redirect target before it connects', async () => {
      const resolve = jest.fn(async (url: URL) => {
        if (url.hostname === 'second.test') throw new Error('private');
        return loopback();
      });
      await expect(get('/redirect', resolve)).rejects.toThrow('private');
      expect(requests).toEqual([`first.test:${port}/redirect`]);
      expect((await get('/redirect')).toString()).toBe('picture');
    });

    it('stops at too many redirects, too many bytes and too much time', async () => {
      await expect(get('/loop')).rejects.toThrow('The redirect limit was exceeded');
      await expect(get('/large')).rejects.toThrow();
      await expect(
        downloadPinned(`http://first.test:${port}/slow`, { ...LIMITS, timeoutMs: 200, resolve: loopback }),
      ).rejects.toThrow();
    });
  });
});
