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
    return { fetch: fetch as unknown as typeof globalThis.fetch, wait: jest.fn().mockResolvedValue(undefined) };
  }
  const json = (body: unknown) => () => new Response(JSON.stringify(body));
  const status = (code: number) => () => new Response('', { status: code });
  const bytes = () => new Response('tarball');
  const offline = () => {
    throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND registry.npmjs.org') });
  };

  it('returns the tarball and npm integrity data of the version the dist-tag points at', async () => {
    const using = registry({ [documentUrl]: [json(packument)], [dist.tarball]: [bytes] });

    await expect(downloadPublishedPackage(name, 'latest', using)).resolves.toEqual({
      dist,
      tarball: Buffer.from('tarball'),
    });
  });

  it('reports a package that is not on npm as missing, without retrying', async () => {
    const using = registry({ [documentUrl]: [status(404)] });

    await expect(downloadPublishedPackage(name, 'latest', using)).resolves.toEqual({
      missing: 'the package is not on npm',
    });
    expect(using.fetch).toHaveBeenCalledTimes(1);
  });

  it('reports a package without the dist-tag as missing', async () => {
    const using = registry({ [documentUrl]: [json(packument)] });

    await expect(downloadPublishedPackage(name, 'next', using)).resolves.toEqual({
      missing: 'npm has no "next" dist-tag for it',
    });
  });

  it('tries a failing download again', async () => {
    const using = registry({
      [documentUrl]: [offline, status(503), json(packument)],
      [dist.tarball]: [status(429), bytes],
    });

    await expect(downloadPublishedPackage(name, 'latest', using)).resolves.toMatchObject({ dist });
    expect(using.wait).toHaveBeenCalledTimes(3);
  });

  it('calls a registry that keeps failing a network problem, not a refusal', async () => {
    const using = registry({ [documentUrl]: [offline] });

    const download = downloadPublishedPackage(name, 'latest', using);

    await expect(download).rejects.toBeInstanceOf(RegistryUnavailableError);
    await expect(download).rejects.toThrow(/fetch failed: getaddrinfo ENOTFOUND.*the host has not refused/s);
    expect(using.fetch).toHaveBeenCalledTimes(3);
  });

  it('does not skip a listed version whose tarball the registry does not serve', async () => {
    const using = registry({ [documentUrl]: [json(packument)], [dist.tarball]: [status(404)] });

    await expect(downloadPublishedPackage(name, 'latest', using)).rejects.toBeInstanceOf(RegistryUnavailableError);
  });

  it('fails when the dist-tag names a version the registry does not list', async () => {
    const using = registry({ [documentUrl]: [json({ 'dist-tags': { latest: '9.9.9' }, versions: {} })] });

    await expect(downloadPublishedPackage(name, 'latest', using)).rejects.toThrow(
      '@attraccess/plugin-demo@9.9.9 as "latest" but does not list that version',
    );
  });
});
