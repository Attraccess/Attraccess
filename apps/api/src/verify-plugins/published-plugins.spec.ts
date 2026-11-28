import { RegistryUnavailableError } from './npm-published-package';
import { collectPublishedPlugins, guardSource, USAGE } from './published-plugins';

describe('guardSource', () => {
  it('checks the packed tarballs without arguments', () => {
    expect(guardSource([])).toEqual({ source: 'packed' });
  });

  it('checks a dist-tag on npm with the versions this run published', () => {
    expect(
      guardSource([
        '--source=npm',
        '--dist-tag=latest',
        '--expect=@attraccess/plugin-wago@0.2.2,@attraccess/plugin-shelly@0.3.0',
      ]),
    ).toEqual({
      source: 'npm',
      distTag: 'latest',
      expected: new Map([
        ['@attraccess/plugin-wago', '0.2.2'],
        ['@attraccess/plugin-shelly', '0.3.0'],
      ]),
    });
    expect(guardSource(['--source=npm', '--dist-tag=next'])).toMatchObject({ expected: new Map() });
  });

  it.each([
    [['--dist-tag=next']],
    [['--source=npm']],
    [['--source=npm', '--dist-tag=']],
    [['--source=packed', '--dist-tag=next']],
    [['--expect=@attraccess/plugin-wago@0.2.2']],
  ])('refuses %j with the usage', (args) => {
    expect(() => guardSource(args)).toThrow(USAGE);
  });

  it('refuses an expected package without a version', () => {
    expect(() => guardSource(['--source=npm', '--dist-tag=latest', '--expect=@attraccess/plugin-wago'])).toThrow(
      '"@attraccess/plugin-wago" is not <name>@<version>',
    );
  });
});

describe('collectPublishedPlugins', () => {
  const projects = [
    { project: 'wago', name: '@attraccess/plugin-wago' },
    { project: 'shelly', name: '@attraccess/plugin-shelly' },
  ];
  const dist = { tarball: 'https://registry.npmjs.org/x.tgz', integrity: 'sha512-abc' };
  const found = (version: string) => ({ version, dist, tarball: Buffer.from(version) });

  it('skips a package npm does not have and names it', async () => {
    const download = jest.fn(async (name: string) =>
      name.endsWith('wago') ? found('0.2.2') : { missing: 'npm has no "next" dist-tag for it' },
    );

    const result = await collectPublishedPlugins(projects, 'next', new Map(), download);

    expect(result.downloaded).toEqual([{ project: 'wago', name: '@attraccess/plugin-wago', ...found('0.2.2') }]);
    expect(result.skipped).toEqual(['@attraccess/plugin-shelly (npm has no "next" dist-tag for it)']);
    expect(result.failures).toEqual([]);
  });

  it('passes the version this run published to the download', async () => {
    const download = jest.fn(async () => found('0.2.2'));

    await collectPublishedPlugins(projects, 'latest', new Map([['@attraccess/plugin-wago', '0.2.2']]), download);

    expect(download).toHaveBeenCalledWith('@attraccess/plugin-wago', 'latest', { expectedVersion: '0.2.2' });
    expect(download).toHaveBeenCalledWith('@attraccess/plugin-shelly', 'latest', { expectedVersion: undefined });
  });

  it('reports a package it could not download and goes on with the others', async () => {
    const download = jest.fn(async (name: string) => {
      if (name.endsWith('wago')) throw new RegistryUnavailableError('Could not download it');
      return found('0.3.0');
    });

    const result = await collectPublishedPlugins(projects, 'latest', new Map(), download);

    expect(result.downloaded.map((plugin) => plugin.name)).toEqual(['@attraccess/plugin-shelly']);
    expect(result.failures).toEqual([
      expect.stringMatching(/^@attraccess\/plugin-wago \(dist-tag latest\): not downloaded: .*has not refused/),
    ]);
  });

  it('fails a dist-tag that no official plugin has', async () => {
    const download = jest.fn(async () => ({ missing: 'npm has no "lastest" dist-tag for it' }));

    await expect(collectPublishedPlugins(projects, 'lastest', new Map(), download)).rejects.toThrow(
      'no official plugin has the dist-tag "lastest" on npm',
    );
  });

  it('reports a published package that is not an official plugin project', async () => {
    const download = jest.fn(async () => found('1.0.0'));

    const result = await collectPublishedPlugins(
      projects,
      'next',
      new Map([['@attraccess/plugin-gone', '1.0.0']]),
      download,
    );

    expect(result.failures).toEqual(['@attraccess/plugin-gone: was published, but is not an official plugin project']);
  });
});
