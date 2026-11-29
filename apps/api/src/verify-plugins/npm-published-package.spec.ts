import { downloadPublishedPackage, RegistryUnavailableError } from './npm-published-package';

describe('downloadPublishedPackage', () => {
  const name = '@attraccess/plugin-demo';
  const documentUrl = 'https://registry.npmjs.org/%40attraccess%2Fplugin-demo';
  const dist = { tarball: 'https://registry.npmjs.org/demo-1.2.3.tgz', integrity: 'sha512-abc' };
  const packument = { 'dist-tags': { latest: '1.2.3' }, versions: { '1.2.3': { dist } } };

  /** A registry that answers each URL with its queued responses in order, repeating the last one. */
  function registry(answers: Record<string, Array<() => Response>>) {
    const fetch = jest.fn(async (url: unknown) => {
      const queue = answers[String(url)];
      return (queue.length > 1 ? queue.shift() : queue[0])();
    });
    return {
      fetch: fetch as unknown as typeof globalThis.fetch,
      wait: jest.fn().mockResolvedValue(undefined),
      now: jest.fn(() => 0),
    };
  }
  const json = (body: unknown) => () => new Response(JSON.stringify(body));
  const status = (code: number) => () => new Response('', { status: code });
  const bytes = () => new Response('tarball');
  const offline = () => {
    throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND registry.npmjs.org') });
  };

  it('returns the tarball and npm integrity data of the version the dist-tag points at', async () => {
    const using = registry({ [documentUrl]: [json(packument)], [dist.tarball]: [bytes] });

    await expect(downloadPublishedPackage(name, 'latest', { using })).resolves.toEqual({
      version: '1.2.3',
      dist,
      tarball: Buffer.from('tarball'),
    });
  });

  it('reports a package that is not on npm as missing, without retrying', async () => {
    const using = registry({ [documentUrl]: [status(404)] });

    await expect(downloadPublishedPackage(name, 'latest', { using })).resolves.toEqual({
      missing: 'the package is not on npm',
    });
    expect(using.fetch).toHaveBeenCalledTimes(1);
  });

  it('reports a package without the dist-tag as missing', async () => {
    const using = registry({ [documentUrl]: [json(packument)] });

    await expect(downloadPublishedPackage(name, 'next', { using })).resolves.toEqual({
      missing: 'npm has no "next" dist-tag for it',
    });
  });

  it('tries a failing download again', async () => {
    const using = registry({
      [documentUrl]: [offline, status(503), json(packument)],
      [dist.tarball]: [status(429), bytes],
    });

    await expect(downloadPublishedPackage(name, 'latest', { using })).resolves.toMatchObject({ dist });
    expect(using.wait).toHaveBeenCalledTimes(3);
  });

  it('calls a registry that keeps failing a network problem, not a refusal', async () => {
    const using = registry({ [documentUrl]: [offline] });

    const download = downloadPublishedPackage(name, 'latest', { using });

    await expect(download).rejects.toBeInstanceOf(RegistryUnavailableError);
    await expect(download).rejects.toThrow(/fetch failed: getaddrinfo ENOTFOUND.*the host has not refused/s);
    expect(using.fetch).toHaveBeenCalledTimes(3);
  });

  it('tries a tarball the CDN does not serve yet again', async () => {
    const using = registry({ [documentUrl]: [json(packument)], [dist.tarball]: [status(404), bytes] });

    await expect(downloadPublishedPackage(name, 'latest', { using })).resolves.toMatchObject({
      tarball: Buffer.from('tarball'),
    });
  });

  it('does not skip a listed version whose tarball the registry does not serve', async () => {
    const using = registry({ [documentUrl]: [json(packument)], [dist.tarball]: [status(404)] });

    const download = downloadPublishedPackage(name, 'latest', { using });

    await expect(download).rejects.toBeInstanceOf(RegistryUnavailableError);
    await expect(download).rejects.toThrow(/demo-1\.2\.3\.tgz in 3 attempts: HTTP 404/);
    expect(using.fetch).toHaveBeenCalledTimes(4);
  });

  it('fails when the dist-tag names a version the registry does not list', async () => {
    const using = registry({ [documentUrl]: [json({ 'dist-tags': { latest: '9.9.9' }, versions: {} })] });

    await expect(downloadPublishedPackage(name, 'latest', { using })).rejects.toThrow(
      '@attraccess/plugin-demo@9.9.9 as "latest" but does not list that version',
    );
  });

  it('tries a package document that is not JSON again', async () => {
    const proxyPage = () => new Response('<html>Bad gateway</html>');
    const using = registry({ [documentUrl]: [proxyPage, json(packument)], [dist.tarball]: [bytes] });

    await expect(downloadPublishedPackage(name, 'latest', { using })).resolves.toMatchObject({ version: '1.2.3' });
  });

  it('calls a package document that is never JSON a registry problem', async () => {
    const using = registry({ [documentUrl]: [() => new Response('<html>Bad gateway</html>')] });

    await expect(downloadPublishedPackage(name, 'latest', { using })).rejects.toBeInstanceOf(RegistryUnavailableError);
  });

  it('refuses a tarball that npm does not serve itself', async () => {
    const elsewhere = {
      'dist-tags': { latest: '1.2.3' },
      versions: { '1.2.3': { dist: { tarball: 'https://example.com/x.tgz' } } },
    };
    const using = registry({ [documentUrl]: [json(elsewhere)] });

    await expect(downloadPublishedPackage(name, 'latest', { using })).rejects.toThrow(
      'with a tarball outside https://registry.npmjs.org',
    );
    expect(using.fetch).toHaveBeenCalledTimes(1);
  });

  it('asks the CDN for its current copy', async () => {
    const using = registry({ [documentUrl]: [json(packument)], [dist.tarball]: [bytes] });

    await downloadPublishedPackage(name, 'latest', { using });

    expect(using.fetch).toHaveBeenCalledWith(
      documentUrl,
      expect.objectContaining({ headers: { 'cache-control': 'no-cache' } }),
    );
  });

  describe('after this run published the package', () => {
    const before = { 'dist-tags': { latest: '1.2.2' }, versions: { '1.2.2': { dist } } };

    it('waits until npm no longer serves the version the publish replaced', async () => {
      const using = registry({ [documentUrl]: [json(before), json(before), json(packument)], [dist.tarball]: [bytes] });

      await expect(
        downloadPublishedPackage(name, 'latest', { catchUp: { replaced: '1.2.2', deadline: Infinity }, using }),
      ).resolves.toMatchObject({ version: '1.2.3' });
      expect(using.fetch).toHaveBeenCalledTimes(4);
      expect(using.wait).toHaveBeenCalledTimes(2);
    });

    it('takes a newer build an overlapping run published instead', async () => {
      const newer = { 'dist-tags': { latest: '1.2.4' }, versions: { '1.2.4': { dist } } };
      const using = registry({ [documentUrl]: [json(newer)], [dist.tarball]: [bytes] });

      await expect(
        downloadPublishedPackage(name, 'latest', { catchUp: { replaced: '1.2.2', deadline: Infinity }, using }),
      ).resolves.toMatchObject({ version: '1.2.4' });
      expect(using.wait).not.toHaveBeenCalled();
    });

    it('does not skip a first publish that npm does not list yet', async () => {
      const using = registry({ [documentUrl]: [status(404), json(packument)], [dist.tarball]: [bytes] });

      await expect(
        downloadPublishedPackage(name, 'latest', { catchUp: { replaced: null, deadline: Infinity }, using }),
      ).resolves.toMatchObject({ version: '1.2.3' });
    });

    it('gives up at the deadline, as a registry problem', async () => {
      const using = registry({ [documentUrl]: [json(before)] });
      using.now.mockReturnValueOnce(0).mockReturnValue(10);

      const download = downloadPublishedPackage(name, 'latest', { catchUp: { replaced: '1.2.2', deadline: 5 }, using });

      await expect(download).rejects.toBeInstanceOf(RegistryUnavailableError);
      await expect(download).rejects.toThrow(/still serves @attraccess\/plugin-demo@1\.2\.2 as "latest"/);
      expect(using.fetch).toHaveBeenCalledTimes(2);
    });
  });
});
