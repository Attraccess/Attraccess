import { RegistryUnavailableError } from './npm-published-package';
import { collectPublishedPlugins, guardSource, USAGE } from './published-plugins';

describe('guardSource', () => {
  it('checks the packed tarballs without arguments', () => {
    expect(guardSource([])).toEqual({ source: 'packed' });
  });

  it('checks a dist-tag on npm with the versions this run replaced', () => {
    expect(
      guardSource([
        '--source=npm',
        '--dist-tag=latest',
        '--replaced=@attraccess/plugin-wago@0.2.0,@attraccess/plugin-shelly@',
      ]),
    ).toEqual({
      source: 'npm',
      distTag: 'latest',
      replaced: new Map([
        ['@attraccess/plugin-wago', '0.2.0'],
        ['@attraccess/plugin-shelly', null],
      ]),
    });
    expect(guardSource(['--source=npm', '--dist-tag=next'])).toMatchObject({ replaced: new Map() });
  });

  it.each([
    [['--dist-tag=next']],
    [['--source=npm']],
    [['--source=npm', '--dist-tag=']],
    [['--source=packed', '--dist-tag=next']],
    [['--replaced=@attraccess/plugin-wago@0.2.2']],
    [['--source=npm', '--dist-tag=next', '--expect=x@1']],
  ])('refuses %j with the usage', (args) => {
    expect(() => guardSource(args)).toThrow(USAGE);
  });

  it('refuses a replaced package without its @', () => {
    expect(() => guardSource(['--source=npm', '--dist-tag=latest', '--replaced=@attraccess/plugin-wago'])).toThrow(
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

  it('waits for the packages this run published, with one deadline for all of them', async () => {
    const download = jest.fn(async () => found('0.2.2'));
    const replaced = new Map<string, string | null>([
      ['@attraccess/plugin-wago', '0.2.0'],
      ['@attraccess/plugin-shelly', null],
    ]);

    await collectPublishedPlugins(projects, 'latest', replaced, download, () => 1_000);

    const deadline = 1_000 + 10 * 60_000;
    expect(download).toHaveBeenCalledWith('@attraccess/plugin-wago', 'latest', {
      catchUp: { replaced: '0.2.0', deadline },
    });
    expect(download).toHaveBeenCalledWith('@attraccess/plugin-shelly', 'latest', {
      catchUp: { replaced: null, deadline },
    });
  });

  it('does not wait for packages this run did not publish', async () => {
    const download = jest.fn(async () => found('0.2.2'));

    await collectPublishedPlugins(projects, 'latest', new Map(), download);

    expect(download).toHaveBeenCalledWith('@attraccess/plugin-wago', 'latest', { catchUp: undefined });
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
