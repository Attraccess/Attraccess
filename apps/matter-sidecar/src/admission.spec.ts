import { COMPATIBILITY_TABLE, releaseLine } from '@attraccess/matter-contract';
import { checkAdmission, versionedRefusal } from './admission';
import { SIMULATED_MATTER_VERSION, validHeaders } from './testing/harness';

const running = { sidecar: COMPATIBILITY_TABLE[0].sidecar, matterJs: SIMULATED_MATTER_VERSION };
const headers = (overrides: Record<string, string | undefined> = {}) => validHeaders(overrides);
/** The table's release line, e.g. `0.5.1` for `0.5.1-alpha.0`, and its neighbours. */
const line = releaseLine(running.sidecar) ?? 'invalid table entry';
const [major, minor, patch] = line.split('.').map(Number);
const previousPatch = `${major}.${minor}.${patch - 1}`;
const nextPatch = `${major}.${minor}.${patch + 1}-alpha.0`;

describe('checkAdmission', () => {
  it('admits the supported combination, including Attraccess prereleases', () => {
    expect(checkAdmission(headers(), running)).toEqual({ ok: true });
    expect(checkAdmission(headers({ 'x-attraccess-version': '2.1.0-rc.1' }), running)).toEqual({ ok: true });
  });

  it.each(['', '-nightly.1211.1'])('admits the plugin version npm publishes (release line + "%s")', (suffix) => {
    const published = headers({ 'x-matter-plugin-version': `${line}${suffix}` });
    expect(checkAdmission(published, running)).toEqual({ ok: true });
    expect(checkAdmission(published, { ...running, matterJs: `${running.matterJs}-other` })).toMatchObject({
      ok: false,
      code: 'incompatible_release',
    });
  });

  it('compares both sidecar versions on the release line too', () => {
    // The plugin sends the table's sidecar version; the running sidecar may carry another suffix.
    expect(checkAdmission(headers(), { ...running, sidecar: `${line}-nightly.1.1` })).toEqual({ ok: true });
    expect(checkAdmission(headers({ 'x-matter-sidecar-version': line }), { ...running, sidecar: line })).toEqual({
      ok: true,
    });
    expect(checkAdmission(headers(), { ...running, sidecar: nextPatch })).toMatchObject({
      ok: false,
      code: 'incompatible_release',
    });
  });

  it('reports a version the header pattern rejects as malformed, even on the right release line', () => {
    expect(checkAdmission(headers({ 'x-matter-plugin-version': `v${line}` }), running)).toMatchObject({
      ok: false,
      code: 'incompatible_release',
      details: { received: { plugin: null }, problems: ['plugin:malformed'] },
    });
  });

  it.each([[undefined], ['abc'], ['2'], ['0'], ['1.0']])('rejects wire version %p with 426 semantics', (wire) => {
    const result = checkAdmission(headers({ 'x-matter-wire-version': wire }), running);
    expect(result).toMatchObject({ ok: false, code: 'unsupported_wire_version', details: { supportedWireVersion: 1 } });
  });

  it.each([
    ['attraccess too old', { 'x-attraccess-version': '1.11.0' }],
    ['attraccess next major', { 'x-attraccess-version': '3.0.0' }],
    ['plugin mismatch', { 'x-matter-plugin-version': '9.9.9' }],
    ['plugin of the previous patch', { 'x-matter-plugin-version': previousPatch }],
    ['plugin of the next patch', { 'x-matter-plugin-version': nextPatch }],
    ['sidecar mismatch', { 'x-matter-sidecar-version': '9.9.9' }],
    ['attraccess missing', { 'x-attraccess-version': undefined }],
    ['plugin missing', { 'x-matter-plugin-version': undefined }],
    ['sidecar missing', { 'x-matter-sidecar-version': undefined }],
  ])('rejects a single mismatched component: %s', (_name, overrides) => {
    const result = checkAdmission(headers(overrides), running);
    expect(result).toMatchObject({ ok: false, code: 'incompatible_release' });
    expect(JSON.stringify(result)).toContain('supported');
  });

  it('never echoes malformed values and reports them as problems', () => {
    const evil = '<script>alert(1)</script>';
    const result = checkAdmission(headers({ 'x-matter-plugin-version': evil }), running);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('script');
    expect(result).toMatchObject({ details: { received: { plugin: null }, problems: ['plugin:malformed'] } });
  });

  it('rejects every request when the running sidecar is not in the table', () => {
    expect(checkAdmission(headers(), { sidecar: '9.9.9', matterJs: SIMULATED_MATTER_VERSION })).toMatchObject({
      ok: false,
    });
    expect(checkAdmission(headers(), { sidecar: running.sidecar, matterJs: '0.0.1' })).toMatchObject({ ok: false });
  });

  it('treats array-valued (repeated) headers as malformed', () => {
    const repeated = {
      ...headers(),
      'x-matter-plugin-version': ['0.5.1-alpha.0', '0.5.1-alpha.0'] as unknown as string,
    };
    expect(checkAdmission(repeated, running)).toMatchObject({ ok: false, code: 'incompatible_release' });
  });
});

describe('versionedRefusal', () => {
  const draining = () => true;
  const open = () => false;

  it('admits a correctly versioned client while the sidecar is not draining', () => {
    expect(versionedRefusal(headers(), running, open)).toBeNull();
  });

  it('refuses every client with sidecar_unavailable while draining, before looking at its version', () => {
    expect(versionedRefusal(headers(), running, draining)).toMatchObject({ code: 'sidecar_unavailable' });
    expect(versionedRefusal(headers({ 'x-matter-wire-version': '2' }), running, draining)).toMatchObject({
      code: 'sidecar_unavailable',
    });
  });

  it('passes the admission refusal through unchanged when not draining', () => {
    expect(versionedRefusal(headers({ 'x-matter-wire-version': '2' }), running, open)).toMatchObject({
      code: 'unsupported_wire_version',
      details: { supportedWireVersion: 1 },
    });
    expect(versionedRefusal(headers({ 'x-matter-plugin-version': '9.9.9' }), running, open)).toMatchObject({
      code: 'incompatible_release',
    });
  });
});
