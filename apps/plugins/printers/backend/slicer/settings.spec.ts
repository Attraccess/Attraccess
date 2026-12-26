import { FakeSlicer, TOKEN } from '../testing/fake-slicer.test-utils';
import { PrinterRig } from '../testing/rig.test-utils';
import { readDeployment, sidecarUrl, SlicerSettings } from './settings.service';

const URL = 'https://slicer:8443';
const env = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [`SLICER_SIDECAR_${name}`, value]));
const readFile = (path: string) => {
  if (path !== '/run/token') throw new Error('ENOENT');
  return `${TOKEN}\n`;
};

describe('a slicer connection of the deployment', () => {
  it.each([
    ['nothing', {}],
    ['only an address', { URL }],
    ['only a token', { AUTH_TOKEN: TOKEN }],
    ['blank values', { URL: ' ', AUTH_TOKEN: ' ' }],
  ])('is not there with %s', (_name, values) => {
    expect(readDeployment(env(values), readFile)).toBeNull();
  });

  it.each([
    ['a token', { AUTH_TOKEN: TOKEN }],
    ['a file with a token', { AUTH_TOKEN_FILE: '/run/token' }],
  ])('takes %s', (_name, values) => {
    expect(readDeployment(env({ URL: `${URL}/`, ...values }), readFile)).toEqual({
      url: URL,
      token: TOKEN,
      problem: null,
    });
  });

  it.each([
    ['an address without https', { URL: 'http://slicer:8080', AUTH_TOKEN: TOKEN }, 'SLICER_SIDECAR_URL'],
    ['two tokens', { URL, AUTH_TOKEN: TOKEN, AUTH_TOKEN_FILE: '/run/token' }, 'only one of'],
    ['a file that is not there', { URL, AUTH_TOKEN_FILE: '/run/other' }, 'the file cannot be read'],
    ['a token that is too short', { URL, AUTH_TOKEN: 'short' }, 'SLICER_SIDECAR_AUTH_TOKEN: '],
  ])('names the variable when it is %s, and no value', (_name, values, problem) => {
    const deployment = readDeployment(env(values), readFile);
    expect(deployment).toMatchObject({ token: null, problem: expect.stringContaining(problem) });
    expect(deployment?.problem).not.toContain(TOKEN);
    expect(deployment?.problem).not.toContain('short');
  });

  it('cannot be changed on the settings page, but the limits can', async () => {
    const rig = await new PrinterRig().start();
    try {
      const settings = new SlicerSettings(rig.context, rig.store, { url: URL, token: TOKEN, problem: null });
      for (const change of [{ url: URL }, { url: null }, { token: TOKEN }])
        await expect(settings.save(change)).rejects.toMatchObject({ code: 'slicer_locked' });
      await settings.save({ concurrency: 2 });
      await expect(settings.view()).resolves.toMatchObject({ source: 'deployment', concurrency: 2, url: URL });
      await expect(settings.connection()).resolves.toEqual({ url: URL, token: TOKEN });
    } finally {
      await rig.stop();
    }
  });
});

it.each([
  ['https://slicer.example/base/', 'https://slicer.example/base'],
  ['http://localhost:8080', 'http://localhost:8080'],
  ['http://[::1]:8080', 'http://[::1]:8080'],
  ['http://slicer', null],
  ['https://user:pass@slicer', null],
  ['https://slicer/?a=1', null],
  ['ftp://slicer', null],
  ['slicer', null],
])('reads the address %s as %s', (value, url) => {
  expect(sidecarUrl(value)).toBe(url);
});

it('forgets the connection when the address is removed', async () => {
  const rig = await new PrinterRig().start();
  const slicer = await new FakeSlicer().start();
  try {
    await rig.slicerSettings.save({ url: slicer.url, token: TOKEN });
    await expect(rig.slicerSettings.configured()).resolves.toBe(true);
    await rig.slicerSettings.save({ url: null });
    await expect(rig.slicerSettings.configured()).resolves.toBe(false);
    await expect(rig.slicerSettings.connection()).resolves.toBeNull();
  } finally {
    await rig.stop();
    await slicer.stop();
  }
});
