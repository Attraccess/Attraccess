import { spawn } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fw31RootOwnedHostStat } from '../fixtures/fw31-root-owned-host-stat';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import {
  wagoRuntimeSupervisorAcknowledgeShell,
  wagoRuntimeSupervisorLaunchShell,
  wagoRuntimeSupervisorRestShell,
} from './supervisor';

describe('bounded runtime supervisor launch acknowledgement', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const config = 'etc/attraccess-wago';
  const request = config + '/supervisor-start.fixture';
  const script = (body: string) => `set -eu
umask 077
config='${fixture.root}/${config}'
hook='${fixture.root}/etc/rc.d/S99_zz_attraccess_wago'
fail() { echo "$*" >&2; exit 1; }
exec 9<>"$config/install.lock"
flock -n 9
set -- "$config"/supervisor-start.*
${body}`;
  const requests = () => readdirSync(join(fixture.root, config)).filter((name) => name.startsWith('supervisor-start.'));
  const owner = (path: string, value: string) =>
    fixture.file('owners.json', JSON.stringify({ ...JSON.parse(fixture.read('owners.json')), ['/' + path]: value }));
  // Advance only the launcher's requested sleep budget, not wall time. The
  // synthetic owner publishes nothing until its complete gate has finished.
  const controlledHandoff = (gateSeconds: number, lockSeconds = gateSeconds, interrupt = false) => {
    // The clock and root ownership are simulated; permissions and link counts
    // remain real. Metadata-tool startup must not become part of the test clock.
    fixture.file('bin/stat', fw31RootOwnedHostStat(), 0o700);
    fixture.file('supervisor-fixture-live', '');
    return `
supervisor_fixture_seconds=0
sleep() {
  supervisor_fixture_seconds=$((supervisor_fixture_seconds + $1))
  printf '%s\\n' "$supervisor_fixture_seconds" > "$FIXTURE_ROOT/elapsed"
  for request in "$config"/supervisor-start.*; do
    if test "$supervisor_fixture_seconds" -lt ${gateSeconds}; then
      test ! -e "$request/ready" || exit 99
    else
      printf '%s\\n' "$$" > "$request/ready"
    fi
  done
  ${interrupt ? 'test "$supervisor_fixture_seconds" != 2 || kill -TERM "$$"' : ':'}
}
flock() {
  if test "$2" = 8; then return 1; fi
  test "$supervisor_fixture_seconds" = 0 || test "$supervisor_fixture_seconds" -ge ${lockSeconds}
}
`;
  };

  beforeEach(() => {
    fixture = fw31ShellFixture();
    fixture.file(
      'bin/timeout',
      fixture.read('bin/timeout').replace("['10','30','45']", "['10','30','45','300']"),
      0o700,
    );
    fixture.file(config + '/install.lock', '');
    fixture.file(config + '/runtime-enabled', '');
    fixture.file(config + '/supervisor.lock', '');
    // The test clock still yields to the detached launcher before each poll.
    fixture.file(
      'bin/sleep',
      `#!${process.execPath}\nAtomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);\n`,
      0o700,
    );
    fixture.file(
      'bin/nohup',
      `#!${process.execPath}
const fs=require('node:fs'),root=process.env.FIXTURE_ROOT,config=root+'/${config}',fault=process.env.FAULT;
fs.appendFileSync(root+'/launches','launch\\n');
if(fault==='supervisor-launch-failed')process.exit(1);
fs.writeFileSync(root+'/supervisor-fixture-live','');
for(const name of fs.readdirSync(config).filter(name=>name.startsWith('supervisor-start.'))){
 const ready=config+'/'+name+'/ready';
 if(fs.existsSync(ready))continue;
 if(fault==='unsafe-ack')fs.symlinkSync(root+'/target',ready);
 else fs.writeFileSync(ready,fault==='dead-ack'?'99999999':String(process.ppid),{mode:0o600});
}
if(fault==='stale-ack')fs.rmSync(root+'/supervisor-fixture-live');
`,
      0o700,
    );
  });
  afterEach(() => fixture.dispose());

  it('confirms a live supervisor and removes only its acknowledged private request', () => {
    expect(fixture.run(script(wagoRuntimeSupervisorLaunchShell())).status).toBe(0);
    expect(requests()).toEqual([]);
    expect(fixture.read('launches').trim().split('\n').length).toBeLessThanOrEqual(15);
  });

  it('removes its acknowledged request even when the supervisor acknowledges again during removal', () => {
    // Pin the loaded-runner order: rm -rf has unlinked ready but not yet removed
    // the directory when the still-running supervisor publishes ready again.
    const result = fixture.run(
      script(`
rm() {
  if test "$1" = -rf && test -d "$2"; then
    command rm -rf "$2"/* "$2"/.[!.]*
    for request in "$config"/supervisor-start.*; do
      if test -d "$request" && test ! -e "$request/ready"; then printf '%s\\n' "$$" > "$request/ready"; fi
    done
    /bin/rmdir "$2"
  else
    command rm "$@"
  fi
}
${wagoRuntimeSupervisorLaunchShell()}`),
    );
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(requests()).toEqual([]);
    expect(readdirSync(join(fixture.root, config)).filter((name) => name.startsWith('supervisor-retired.'))).toEqual(
      [],
    );
  });

  it('removes its request without a new inode when the configuration filesystem fills after the handoff starts', () => {
    // Every mktemp after the request exists reports exhausted inodes.
    const result = fixture.run(
      script(`
mktemp() {
  for request in "$config"/supervisor-start.*; do
    if test -d "$request"; then echo "mktemp: No space left on device" >&2; return 1; fi
  done
  command mktemp "$@"
}
${wagoRuntimeSupervisorLaunchShell()}`),
    );
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(requests()).toEqual([]);
    expect(readdirSync(join(fixture.root, config)).filter((name) => name.startsWith('supervisor-retired.'))).toEqual(
      [],
    );
  });

  it('fails before the handoff and leaves nothing behind when no retirement directory can be reserved', () => {
    const result = fixture.run(
      script(`
mktemp() { echo "mktemp: No space left on device" >&2; return 1; }
${wagoRuntimeSupervisorLaunchShell()}`),
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Runtime supervisor launch unverified: prerequisites');
    expect(existsSync(join(fixture.root, 'launches'))).toBe(false);
    expect(
      readdirSync(join(fixture.root, config)).filter(
        (name) => name.startsWith('supervisor-start.') || name.startsWith('supervisor-retired.'),
      ),
    ).toEqual([]);
  });

  it('fails after bounded launch attempts without an acknowledgement and removes its request', () => {
    // No existing owner in this case. Other tests exercise lock validation;
    // avoid 165 external metadata probes just to count replacement launches.
    rmSync(join(fixture.root, config, 'supervisor.lock'));
    const result = fixture.run(
      script(`
nohup() { printf 'launch\\n' >> "$FIXTURE_ROOT/launches"; }
sleep() { wait; }
${wagoRuntimeSupervisorLaunchShell()}`),
    );
    expect(result.stderr).toContain('Runtime supervisor launch unverified');
    expect(result.status).not.toBe(0);
    expect(requests()).toEqual([]);
    expect(fixture.read('launches').trim().split('\n')).toHaveLength(165);
  });

  it('waits for a complete 174-second gate without premature readiness or duplicate workers', () => {
    const result = fixture.run(script(controlledHandoff(174) + wagoRuntimeSupervisorLaunchShell()));
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.read('elapsed')).toBe('174\n');
    expect(existsSync(join(fixture.root, 'launches'))).toBe(false);
    expect(requests()).toEqual([]);
  });

  it('launches only one live candidate through a delayed complete gate', () => {
    const result = fixture.run(
      script(`
supervisor_fixture_seconds=0
nohup() {
  printf 'launch\\n' >> "$FIXTURE_ROOT/launches"
  : > "$FIXTURE_ROOT/candidate-started"
  while test ! -f "$FIXTURE_ROOT/complete-gate"; do :; done
  : > "$FIXTURE_ROOT/supervisor-fixture-live"
  for request in "$config"/supervisor-start.*; do
    printf '%s\\n' "$$" > "$request/ready"
  done
}
sleep() {
  while test ! -f "$FIXTURE_ROOT/candidate-started"; do :; done
  supervisor_fixture_seconds=$((supervisor_fixture_seconds + $1))
  printf '%s\\n' "$supervisor_fixture_seconds" > "$FIXTURE_ROOT/elapsed"
  if test "$supervisor_fixture_seconds" -ge 174; then
    : > "$FIXTURE_ROOT/complete-gate"
    wait
  else
    for request in "$config"/supervisor-start.*; do test ! -e "$request/ready" || exit 99; done
  fi
}
${wagoRuntimeSupervisorLaunchShell()}`),
    );
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.read('elapsed')).toBe('174\n');
    expect(fixture.read('launches')).toBe('launch\n');
    expect(requests()).toEqual([]);
  });

  it('replaces an exited candidate with no acknowledgement once ownership is available', () => {
    fixture.file(
      'bin/nohup',
      fixture
        .read('bin/nohup')
        .replace(
          "if(fault==='supervisor-launch-failed')process.exit(1);",
          "if(fs.readFileSync(root+'/launches','utf8')==='launch\\n')process.exit(1);",
        ),
    );
    const result = fixture.run(script(wagoRuntimeSupervisorLaunchShell()));
    expect(result.status).toBe(0);
    expect(fixture.read('launches')).toBe('launch\nlaunch\n');
    expect(requests()).toEqual([]);
  });

  it('allows acknowledgement scheduling after a gate finishes at its 300-second boundary', () => {
    const result = fixture.run(script(controlledHandoff(302, 302) + wagoRuntimeSupervisorLaunchShell()));
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.read('elapsed')).toBe('302\n');
  });

  it('separates a failed fixture metadata tool from acknowledgement timing', () => {
    fixture.file('bin/stat', '#!/bin/sh\nexit 1\n', 0o700);
    const failed = fixture.run(script(wagoRuntimeSupervisorLaunchShell()));
    expect({ status: failed.status, stderr: failed.stderr }).toEqual({
      status: 1,
      stderr: 'Runtime supervisor launch unverified: prerequisites\n',
    });
    expect(existsSync(join(fixture.root, 'elapsed'))).toBe(false);
    const recovered = fixture.run(script(controlledHandoff(302, 302) + wagoRuntimeSupervisorLaunchShell()));
    expect({ status: recovered.status, stderr: recovered.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.read('elapsed')).toBe('302\n');
  });

  it.each(['mode', 'hardlink'])('retains actual unsafe hook %s rejection with the virtual clock', (fault) => {
    const body = controlledHandoff(302, 302) + wagoRuntimeSupervisorLaunchShell();
    const hook = join(fixture.root, 'etc/rc.d/S99_zz_attraccess_wago');
    if (fault === 'mode') chmodSync(hook, 0o644);
    else linkSync(hook, join(fixture.root, 'hook-link'));
    const result = fixture.run(script(body));
    expect({ status: result.status, stderr: result.stderr }).toEqual({
      status: 1,
      stderr: 'Runtime supervisor launch unverified: prerequisites\n',
    });
    expect(existsSync(join(fixture.root, 'elapsed'))).toBe(false);
  });

  it('fails closed when acknowledgement exceeds the 330-second ready budget', () => {
    const result = fixture.run(script(controlledHandoff(332, 330) + wagoRuntimeSupervisorLaunchShell()));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Runtime supervisor launch unverified');
    expect(fixture.read('elapsed')).toBe('330\n');
    expect(existsSync(join(fixture.root, 'launches'))).toBe(false);
    expect(requests()).toEqual([]);
  });

  it('allows a separately bounded 174-second lock reacquisition after readiness', () => {
    const result = fixture.run(script(controlledHandoff(2, 176) + wagoRuntimeSupervisorLaunchShell()));
    expect(result.status).toBe(0);
    expect(fixture.read('elapsed')).toBe('176\n');
    expect(requests()).toEqual([]);
  });

  it.each([false, true])('does not run unlocked rollback on exhausted reacquisition (interrupted: %s)', (interrupt) => {
    const result = fixture.run(
      script(
        controlledHandoff(2, 304, interrupt) +
          `
trap 'echo unsafe-rollback' EXIT
${wagoRuntimeSupervisorLaunchShell()}`,
      ),
    );
    expect(result.status).toBe(75);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Runtime supervisor handoff lock unverified; recovery required');
    expect(fixture.read('elapsed')).toBe('302\n');
    expect(requests()).toEqual([]);
  });

  it('defers an interrupted request until the gate owner releases the transaction lock', () => {
    const result = fixture.run(
      script(
        controlledHandoff(174, 174, true) +
          `
trap 'flock -n 9 && echo rollback-with-lock' EXIT
${wagoRuntimeSupervisorLaunchShell()}`,
      ),
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('rollback-with-lock\n');
    expect(fixture.read('elapsed')).toBe('174\n');
    expect(requests()).toEqual([]);
  });

  it('accepts an existing supervisor acknowledgement when the second launch cannot acquire ownership', () => {
    fixture.file(
      'bin/sleep',
      `#!${process.execPath}
const fs=require('node:fs'),config=process.env.FIXTURE_ROOT+'/${config}';
fs.writeFileSync(process.env.FIXTURE_ROOT+'/supervisor-fixture-live','');
for(const name of fs.readdirSync(config).filter(name=>name.startsWith('supervisor-start.')))
 fs.writeFileSync(config+'/'+name+'/ready',String(process.ppid),{mode:0o600});
`,
      0o700,
    );
    expect(fixture.run(script(wagoRuntimeSupervisorLaunchShell()), 'supervisor-launch-failed').status).toBe(0);
    expect(requests()).toEqual([]);
  });

  it('rejects a symlinked launch acknowledgement without touching its target', () => {
    fixture.file('target', 'preserve target');
    expect(fixture.run(script(wagoRuntimeSupervisorLaunchShell()), 'unsafe-ack').status).not.toBe(0);
    expect(fixture.read('target')).toBe('preserve target');
    expect(requests()).toEqual([]);
  });

  it.each(['stale-ack', 'dead-ack'])('rejects a receipt without a live lock owner: %s', (fault) => {
    expect(fixture.run(script(wagoRuntimeSupervisorLaunchShell()), fault).status).not.toBe(0);
    expect(requests()).toEqual([]);
  });

  it('defers interruption during handoff until the caller can run its locked rollback', () => {
    fixture.file('bin/sleep', `#!${process.execPath}\nprocess.kill(process.ppid,'SIGTERM');\n`, 0o700);
    const result = fixture.run(
      script(`trap ': >&9 && echo rollback-with-lock' EXIT\n${wagoRuntimeSupervisorLaunchShell()}`),
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('rollback-with-lock\n');
    expect(requests()).toEqual([]);
  });

  it.each([
    ['rests 30 seconds without a request', ':', '30'],
    ['ends at a new start request', 'test "$slept" != 6 || mkdir "$config/supervisor-start.fixture"', '6'],
    ['ends when the runtime is disabled', 'test "$slept" != 4 || rm "$config/runtime-enabled"', '4'],
    [
      'ignores a request that is already answered',
      'mkdir -p "$config/supervisor-start.fixture"; : > "$config/supervisor-start.fixture/ready"',
      '30',
    ],
    ['ends when the runtime stops', 'test "$slept" != 8 || root=/nonexistent', '8'],
  ])('after a gate the supervisor %s', (_case, whileSleeping, seconds) => {
    mkdirSync(join(fixture.root, 'proc/4242'), { recursive: true });
    const result = fixture.run(
      script(`root=$FIXTURE_ROOT
docker() { echo 4242; }
slept=0
sleep() { slept=$((slept + $1)); ${whileSleeping}; }
${wagoRuntimeSupervisorRestShell()}
rest_while_running
echo "$slept"`),
    );
    expect(result).toMatchObject({ status: 0, stdout: seconds + '\n' });
  });

  it('publishes a private regular acknowledgement and accepts a repeated observation', () => {
    fixture.file(request + '/request', '');
    const acknowledge = script(wagoRuntimeSupervisorAcknowledgeShell());
    expect(fixture.run(acknowledge).status).toBe(0);
    expect(statSync(join(fixture.root, request, 'ready')).mode & 0o777).toBe(0o600);
    expect(fixture.run(acknowledge).status).toBe(0);
    expect(readdirSync(join(fixture.root, request))).toEqual(['ready', 'request']);
  });

  it('does not acknowledge a request that arrived after the gate began', () => {
    fixture.file(request + '/request', '');
    expect(
      fixture.run(script(`set -- "$config/supervisor-start.earlier"\n${wagoRuntimeSupervisorAcknowledgeShell()}`))
        .status,
    ).toBe(0);
    expect(existsSync(join(fixture.root, request, 'ready'))).toBe(false);
  });

  it('allows the caller to consume its request immediately after the acknowledgement is published', () => {
    fixture.file(request + '/request', '');
    rmSync(join(fixture.root, 'bin/mv'));
    fixture.file(
      'bin/mv',
      `#!${process.execPath}
const fs=require('node:fs'),root=process.env.FIXTURE_ROOT,args=process.argv.slice(2);
if(args.at(-1)!==root+'/${request}/ready')process.exit(99);
const moved=require('node:child_process').spawnSync('/bin/mv',args);
if(moved.status!==0)process.exit(1);
fs.rmSync(root+'/${request}',{recursive:true});
`,
      0o700,
    );
    expect(fixture.run(script(wagoRuntimeSupervisorAcknowledgeShell())).status).toBe(0);
    expect(requests()).toEqual([]);
  });

  it.each(['directory-owner', 'directory-mode', 'ready-owner', 'ready-mode', 'ready-symlink', 'ready-hardlink'])(
    'rejects unsafe acknowledgement metadata: %s',
    (fault) => {
      fixture.file(request + '/request', '');
      if (fault === 'directory-owner') owner(request, '10001:10001');
      if (fault === 'directory-mode') chmodSync(join(fixture.root, request), 0o777);
      if (fault === 'ready-owner' || fault === 'ready-mode') fixture.file(request + '/ready', '');
      if (fault === 'ready-owner') owner(request + '/ready', '10001:10001');
      if (fault === 'ready-mode') chmodSync(join(fixture.root, request, 'ready'), 0o666);
      if (fault === 'ready-symlink' || fault === 'ready-hardlink') {
        fixture.file('target', 'preserve target');
        const link = fault === 'ready-symlink' ? symlinkSync : linkSync;
        link(join(fixture.root, 'target'), join(fixture.root, request, 'ready'));
      }
      expect(fixture.run(script(wagoRuntimeSupervisorAcknowledgeShell())).status).not.toBe(0);
      if (existsSync(join(fixture.root, 'target'))) expect(fixture.read('target')).toBe('preserve target');
    },
  );

  it('rejects a request directory symlink without creating an acknowledgement at its target', () => {
    fixture.file('target/value', 'preserve target');
    symlinkSync(join(fixture.root, 'target'), join(fixture.root, request));
    expect(fixture.run(script(wagoRuntimeSupervisorAcknowledgeShell())).status).not.toBe(0);
    expect(existsSync(join(fixture.root, 'target/ready'))).toBe(false);
  });
});

describe('runtime supervisor handoff with real advisory locks and processes', () => {
  {
    it.each([14, 15])(
      'retains supervision through contention %s and contains a later hardware conflict',
      async (contention) => {
        const fixture = fw31ShellFixture();
        fixture.file(
          'bin/timeout',
          fixture.read('bin/timeout').replace("['10','30','45']", "['10','30','45','300']"),
          0o700,
        );
        const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const waitFor = async (check: () => boolean) => {
          // Loaded runners spawn each fixture shim through node; a tight deadline
          // turns contention into spurious failures instead of catching real hangs.
          const deadline = Date.now() + 240000;
          while (!check()) {
            if (Date.now() > deadline) throw new Error('Fixture process deadline exceeded');
            await delay(20);
          }
        };
        fixture.file(
          'bin/flock',
          `#!${process.env.PYTHON || '/usr/bin/python3'}
import fcntl, sys, os
try: fcntl.flock(int(sys.argv[2]), fcntl.LOCK_UN if sys.argv[1] == '-u' else fcntl.LOCK_EX | fcntl.LOCK_NB)
except OSError:
 if sys.argv[2] == '9':
  with open(os.environ['FIXTURE_ROOT'] + '/busy', 'a') as log: log.write('busy\\n')
 sys.exit(1)
`,
          0o700,
        );
        fixture.file('bin/nohup', '#!/bin/sh\nexec /usr/bin/nohup "$@"\n', 0o700);
        // Only the old owner's polling sleeps are controlled. Locks, process exit,
        // inherited descriptors and the generated gate/handoff all remain real.
        fixture.file(
          'bin/sleep',
          `#!${process.execPath}
const fs=require('node:fs'),root=process.env.FIXTURE_ROOT;
if(fs.existsSync(root+'/owner-pid') && Number(fs.readFileSync(root+'/owner-pid','utf8'))===process.ppid){
 const count=fs.existsSync(root+'/sleeps')?Number(fs.readFileSync(root+'/sleeps','utf8'))+1:1;
 fs.writeFileSync(root+'/sleeps',String(count));
  if(count>=14 && !fs.existsSync(root+'/allow-polling')){
  fs.writeFileSync(root+'/sleep-'+count,'');
  while(!fs.existsSync(root+'/release-'+count))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);
 }
}else {
 if(fs.readdirSync(root+'/etc/attraccess-wago').some(name=>name.startsWith('supervisor-start.'))){
  fs.writeFileSync(root+'/launcher-waiting','');
  while(!fs.existsSync(root+'/release-launch'))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);
 }
 Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);
}
`,
          0o700,
        );
        fixture.file(
          'owner',
          '#!/bin/sh\necho $$ > "$FIXTURE_ROOT/owner-pid"\nexec "$FIXTURE_ROOT/etc/rc.d/S99_zz_attraccess_wago" supervise\n',
          0o700,
        );
        fixture.file('etc/attraccess-wago/runtime-enabled', '');
        fixture.file('etc/attraccess-wago/install.lock', '');
        fixture.setContainers([{ id: 'owned', name: 'attraccess-wago', running: true, restart: 'no' }]);
        const child = spawn(
          '/bin/sh',
          [
            '-c',
            `set -eu
umask 077
config="$FIXTURE_ROOT/etc/attraccess-wago"
hook="$FIXTURE_ROOT/etc/rc.d/S99_zz_attraccess_wago"
fail() { echo "$*" >&2; exit 1; }
exec 9<>"$config/install.lock"
flock -n 9
"$FIXTURE_ROOT/owner" </dev/null >/dev/null 2>&1 9>&- &
while test ! -f "$FIXTURE_ROOT/trigger"; do sleep 2; done
${wagoRuntimeSupervisorLaunchShell()}
echo launched
`,
          ],
          {
            detached: true,
            env: { PATH: join(fixture.root, 'bin'), FIXTURE_ROOT: fixture.root, TMPDIR: join(fixture.root, 'tmp') },
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        );
        let output = '';
        child.stdout.on('data', (data) => (output += data));
        child.stderr.on('data', (data) => (output += data));
        let status: number | null | undefined;
        child.on('close', (code) => (status = code));
        try {
          await waitFor(() => existsSync(join(fixture.root, 'sleep-14')));
          if (contention === 15) {
            fixture.file('release-14', '');
            await waitFor(() => existsSync(join(fixture.root, 'sleep-15')));
            expect(
              fixture.run('exec 8<>"$FIXTURE_ROOT/etc/attraccess-wago/supervisor.lock"\nflock -n 8').status,
            ).not.toBe(0);
          }
          fixture.file('trigger', '');
          // Pause at the launcher's actual poll, after its lock-release step, not
          // merely after mkdir (the caller could still be preparing the handoff).
          await waitFor(() => existsSync(join(fixture.root, 'launcher-waiting')));
          fixture.file('release-14', '');
          if (contention === 15) fixture.file('release-15', '');
          if (contention === 14)
            await waitFor(
              () =>
                existsSync(join(fixture.root, 'sleep-15')) ||
                fixture.run('exec 8<>"$FIXTURE_ROOT/etc/attraccess-wago/supervisor.lock"\nflock -n 8').status === 0,
            );
          fixture.file('release-launch', '');
          await waitFor(() => status !== undefined);
          expect({ status, output }).toEqual({ status: 0, output: 'launched\n' });
          expect(
            fixture.run('exec 8<>"$FIXTURE_ROOT/etc/attraccess-wago/supervisor.lock"\nflock -n 8').status,
          ).not.toBe(0);
          expect(fixture.containers()[0].running).toBe(true);
          fixture.file('plc', 'running');
          fixture.file('allow-polling', '');
          fixture.file('release-15', '');
          fixture.file('release-16', '');
          await waitFor(() => !fixture.containers()[0].running);
          expect(existsSync(join(fixture.root, 'etc/attraccess-wago/runtime-enabled'))).toBe(true);
        } finally {
          for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
            try {
              if (child.pid) process.kill(-child.pid, signal);
            } catch {
              /* Only this fixture's process group. */
            }
            await delay(50);
          }
          fixture.dispose();
        }
      },
      600000,
    );
  }
});
