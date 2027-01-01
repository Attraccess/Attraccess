import { performance } from 'node:perf_hooks';
import { randomBytes } from 'node:crypto';
import { CONTROLLER_CLOCK_TOLERANCE_MS } from '../../shared/clock';

export const CLOCK_LIMITS = { timeoutMs: 30_000 };
const TOLERANCE_SECONDS = CONTROLLER_CLOCK_TOLERANCE_MS / 1000;
const SLOW_SAMPLE_MS = 4000;
const SAMPLE_TRIES = 3;
const MAX_SKEW_SECONDS = 10 * 366 * 86400;
// Owner-provided read-only FW31 cc100-clock-source.txt: config_clock source
// lines 203-207 document these UTC arguments; lines 331-345 check date/hwclock
// exits. The captured executable SHA-256 below pins this mutator contract.
const CLOCK_TOOL_SHA256 = 'b230f853745ced8f772579093b55af24826986378dcf4926cef67ae95c31d7c5';
const TOOL_CHECK = `test -x /etc/config-tools/config_clock && test -f /etc/config-tools/config_tool_lib && test "$(sha256sum /etc/config-tools/config_clock | cut -d ' ' -f 1)" = '${CLOCK_TOOL_SHA256}'`;
export const CLOCK_INSPECTION_SCRIPT = `set -eu
export LC_ALL=C
printf 'epoch=%s\\n' "$(/bin/date -u +%s)"
read uptime unused < /proc/uptime
printf 'uptime=%s\\n' "$uptime"
printf 'boot=%s\\n' "$(cat /proc/sys/kernel/random/boot_id)"
if ${TOOL_CHECK} && command -v timeout >/dev/null; then printf 'tool=supported\\n'; else printf 'tool=unsupported\\n'; fi
`;

type Sample = { epoch: number; uptime: number; boot: string; supported: boolean };
type Execute = (script: string, limits: typeof CLOCK_LIMITS) => Promise<string>;

function validEpoch(epoch: number): boolean {
  // FW31's 32-bit time boundary is deliberately not crossed.
  return Number.isSafeInteger(epoch) && epoch >= 1577836800 && epoch <= 2145916799;
}

function parseSample(output: string): Sample {
  const match =
    /^epoch=([0-9]{10})\nuptime=([0-9]{1,10}\.[0-9]{1,2})\nboot=([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\ntool=(supported|unsupported)\n$/.exec(
      output,
    );
  if (!match || !validEpoch(Number(match[1]))) throw new Error('Invalid controller clock observation.');
  return {
    epoch: Number(match[1]),
    uptime: Math.floor(Number(match[2])),
    boot: match[3],
    supported: match[4] === 'supported',
  };
}

/**
 * Brings the controller's clock within the tolerance of the application's, and throws when that is not possible. A clock
 * that is right already is left alone. No browser or saved timestamp is used: every run samples both clocks anew.
 */
export async function syncClock(execute: Execute, now = Date.now, monotonic = () => performance.now()): Promise<void> {
  const started = monotonic();
  const hostStarted = now();
  const sample = async () => {
    for (let tries = 1; ; tries++) {
      const start = monotonic();
      const observed = parseSample(await execute(CLOCK_INSPECTION_SCRIPT, CLOCK_LIMITS));
      const received = now();
      const duration = monotonic() - start;
      if (
        !validEpoch(Math.floor(received / 1000)) ||
        duration < 0 ||
        Math.abs(received - hostStarted - (monotonic() - started)) > 1000
      )
        throw new Error('The application clock changed while the controller clock was read.');
      if (duration > SLOW_SAMPLE_MS) {
        if (tries < SAMPLE_TRIES) continue;
        throw new Error('The controller answers too slowly to compare its clock.');
      }
      // The remote sample occurred somewhere in the request interval. Do not
      // mistake a delayed response from an ahead clock for an aligned clock.
      const epoch = Math.floor((received - duration / 2) / 1000);
      const skew = Math.abs(observed.epoch - epoch);
      if (skew > MAX_SKEW_SECONDS) throw new Error('Controller clock skew exceeds the supported ten-year bound.');
      const uncertainty = Math.ceil(duration / 2000) + 1;
      return { observed, epoch, withinTolerance: skew + uncertainty <= TOLERANCE_SECONDS };
    }
  };

  const { observed: before, epoch, withinTolerance } = await sample();
  if (withinTolerance) return;
  if (!before.supported) throw new Error('Unsupported controller clock tool; clock was not changed.');
  if (!validEpoch(epoch) || !validEpoch(epoch + 30)) throw new Error('The application clock is out of range.');
  // Precompute a bounded UTC allowlist, including date rollover, rather than
  // assuming an undocumented FW31 date-parser option. Remote uptime selects
  // the current application-derived time even if SSH authentication is slow.
  const times = Array.from({ length: 31 }, (_, elapsed) => {
    const utc = new Date((epoch + elapsed) * 1000).toISOString();
    return `${elapsed}) time=${utc.slice(11, 19)}; date=${utc.slice(8, 10)}.${utc.slice(5, 7)}.${utc.slice(0, 4)};;`;
  }).join('\n');
  // The boot, uptime and pre-change epoch bind the command to its observation,
  // not the incorrect wall clock. An exclusive, empty /run marker consumes the
  // attempt even if the vendor fails; it expires at reboot, whose ID is pinned.
  // No NTP, timezone, TLS or freshness policy is changed.
  const script = `set -eu
export LC_ALL=C
test "$(cat /proc/sys/kernel/random/boot_id)" = '${before.boot}'
${TOOL_CHECK} || exit 1
read uptime unused < /proc/uptime
uptime=\${uptime%%.*}
case "$uptime" in ''|*[!0-9]*) exit 1;; esac
elapsed=$((uptime - ${before.uptime}))
test "$elapsed" -ge 0
test "$elapsed" -le 30
current=$(/bin/date -u +%s)
case "$current" in ''|*[!0-9]*) exit 1;; esac
delta=$((current - ${before.epoch} - elapsed))
test "$delta" -ge -2
test "$delta" -le 2
case "$elapsed" in
${times}
*) exit 1;;
esac
umask 077
mkdir /run/attraccess-wago-clock-${randomBytes(16).toString('hex')}
timeout -s KILL 10 /etc/config-tools/config_clock type=utc "time=$time" "date=$date"
`;
  await execute(script, CLOCK_LIMITS);
  const after = await sample();
  if (after.observed.boot !== before.boot || after.observed.uptime < before.uptime || !after.withinTolerance)
    throw new Error('The controller clock is still wrong after it was corrected.');
}
