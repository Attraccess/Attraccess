import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CC100_DIGITAL_PROFILE_ID } from '../../shared/hardware-profile';
import { WAGO_DIN, WAGO_DOUT, wagoHardwareDeploymentDockerArgs, wagoOnboardIoShell } from './hardware-deployment';

/**
 * The shell selection of the onboard I/O. Character devices cannot be created without root, so `test -c` accepts the
 * regular files standing in for `/dev/uio*` here; every other test is the shell's own.
 */
describe('onboard I/O selection (751-9402 coprocessor block or DIN/DOUT registers)', () => {
  let root: string;
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'wago-onboard-')));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const file = (path: string, content = '') => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const uio = (index: number, name: string) => {
    file(`sys/class/uio/uio${index}/name`, `${name}\n`);
    file(`dev/uio${index}`);
  };
  const link = (target: string) => {
    mkdirSync(join(root, 'dev'), { recursive: true });
    symlinkSync(target, join(root, 'dev/ONBOARD_IO'));
  };
  const select = () => {
    const result = spawnSync(
      '/bin/sh',
      [
        '-c',
        `set -eu
test() { if [ "$1" = -c ]; then [ -f "$2" ]; else command test "$@"; fi; }
root=$WAGO_FIXTURE_ROOT
${wagoOnboardIoShell()}
printf '%s|%s|%s\\n' "$wago_onboard_shm" "$din" "$dout"`,
      ],
      // The fixture root reaches the shell as data, never as part of its command.
      { encoding: 'utf8', env: { ...process.env, WAGO_FIXTURE_ROOT: root } },
    );
    expect(result.stderr).toBe('');
    const [shm, din, dout] = result.stdout.trim().split('|');
    return { shm, din, dout };
  };

  it('keeps the DIN/DOUT registers when the controller has them, even next to a UIO block', () => {
    file(WAGO_DIN.slice(1), '0');
    file(WAGO_DOUT.slice(1), '0');
    uio(0, 'UIO_SHM');
    link('uio0');
    expect(select()).toEqual({ shm: '', din: `${root}${WAGO_DIN}`, dout: `${root}${WAGO_DOUT}` });
  });

  it("selects the 751-9402 coprocessor block that WAGO's ONBOARD_IO link names", () => {
    uio(0, 'UIO_NVRAM');
    uio(1, 'UIO_SHM');
    link('uio1');
    const device = `${root}/dev/uio1`;
    expect(select()).toEqual({ shm: device, din: device, dout: device });
  });

  it.each([
    ['no UIO block at all', () => undefined],
    ['only the NVRAM block', () => (uio(0, 'UIO_NVRAM'), link('uio0'))],
    ['a block without the ONBOARD_IO link', () => uio(0, 'UIO_SHM')],
    ['an ONBOARD_IO link to another device', () => (uio(0, 'UIO_SHM'), uio(1, 'UIO_NVRAM'), link('uio1'))],
    ['two blocks named UIO_SHM', () => (uio(0, 'UIO_SHM'), uio(1, 'UIO_SHM'), link('uio0'))],
    [
      'a symlinked UIO device',
      () => (
        file('sys/class/uio/uio0/name', 'UIO_SHM\n'),
        link('uio0'),
        symlinkSync('/dev/null', join(root, 'dev/uio0'))
      ),
    ],
  ])('falls back to the missing registers with %s', (_case, arrange) => {
    arrange();
    expect(select()).toEqual({ shm: '', din: `${root}${WAGO_DIN}`, dout: `${root}${WAGO_DOUT}` });
  });

  it('passes the block and the shared-memory backend to the runtime instead of the registers', () => {
    const args = (shm: string) =>
      spawnSync(
        '/bin/sh',
        [
          '-c',
          `root='${root}'; wago_onboard_shm='${shm}'; wago_onboard_registers=${shm ? '' : 1}; wago_led_green=; wago_led_red=
set -- ${wagoHardwareDeploymentDockerArgs('', CC100_DIGITAL_PROFILE_ID)}
printf '%s\\n' "$@"`,
        ],
        { encoding: 'utf8' },
      )
        .stdout.trim()
        .split('\n');
    const shared = args(`${root}/dev/uio0`);
    expect(shared).toEqual(
      expect.arrayContaining([
        '--env',
        'WAGO_ONBOARD_IO=shared-memory',
        '--device',
        `${root}/dev/ONBOARD_IO:/run/attraccess-wago/io/onboard:rw`,
      ]),
    );
    expect(shared.join(' ')).not.toContain('/run/attraccess-wago/io/din');
    expect(shared).not.toContain(`${root}/dev/uio0`);
    const registers = args('');
    expect(registers).toEqual(
      expect.arrayContaining([
        '--mount',
        `type=bind,src=${WAGO_DIN},dst=/run/attraccess-wago/io/din,readonly`,
        '--mount',
        `type=bind,src=${WAGO_DOUT},dst=/run/attraccess-wago/io/dout`,
      ]),
    );
    expect(registers.join(' ')).not.toContain('WAGO_ONBOARD_IO');
  });
});
