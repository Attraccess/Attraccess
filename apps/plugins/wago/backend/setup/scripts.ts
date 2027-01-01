/**
 * The controller scripts of the setup that run before and around the runtime delivery. Every one is safe to run again.
 * A failure a user can act on prints `WAGO_SETUP_FAIL=<code>` (see `failure.ts`); nothing else of a script's output is
 * ever shown or logged.
 */
import { wagoCc100IdentityRead } from '../host/firmware-identity';
import { FACTORY_PASSWORD, KEY_COMMENT } from '../access/access';
import { runtimeBundleStagingCapacityPreflightScript } from '../runtime/install';
import { runtimeRemovalScript } from '../runtime/decommission';
import { hostKeyReloadScript } from '../ssh/host-key-replacement';
import { shellQuote } from '../ssh/quote';

const PATH = 'PATH=/usr/sbin:/usr/bin:/sbin:/bin\nexport PATH\n';
const fail = 'fail() { echo "WAGO_SETUP_FAIL=$1" >&2; exit 1; }';

export interface BrokerTarget {
  host: string;
  port: number;
  /** PEM of the private CA the controller must accept the server certificate with, over TLS. */
  caCert?: string;
  /** The name the certificate must carry. */
  serverName?: string;
}

/**
 * Proves that the controller itself reaches the MQTT server, and with a private CA that the certificate passes there.
 * The controller's clock may still be wrong, so the certificate is checked at the server's time.
 */
function brokerCheck(broker: BrokerTarget, now: number): string {
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(broker.serverName ?? broker.host);
  const verify = broker.caCert
    ? ` -CAfile "$ca" -verify_return_error -attime ${Math.floor(now / 1000)} ${isIp ? '-verify_ip' : '-verify_hostname'} ${shellQuote(broker.serverName ?? broker.host)} -servername ${shellQuote(broker.serverName ?? broker.host)}`
    : '';
  return `ca=$(mktemp)
trap 'rm -f "$ca"' EXIT
${broker.caCert ? `printf '%s' ${shellQuote(Buffer.from(broker.caCert).toString('base64'))} | base64 -d > "$ca"` : ''}
answer=$(timeout -k 5 20 openssl s_client -connect ${shellQuote(`${broker.host}:${broker.port}`)}${verify} </dev/null 2>&1) || :
case "$answer" in
  *'CONNECTED('*) ;;
  *'ame or service not known'*|*'ame resolution'*|*'No address associated'*) fail mqtt-unresolvable ;;
  *) fail mqtt-unreachable ;;
esac
${broker.caCert ? `case "$answer" in *'Verify return code: 0 (ok)'*) ;; *) fail mqtt-certificate ;; esac` : ''}`;
}

/** Fails with `code` when any command of `checks` does. A shell ignores `set -e` left of `||`, so none is used. */
export const requireAll = (checks: string, code: string) => `set +e
(
set -e
${checks}
) >/dev/null 2>&1
checked=$?
set -e
test "$checked" = 0 || fail ${code}`;

/** What securing SSH access at the end of a setup needs. */
export const SSH_ACCESS_PREFLIGHT = `command -v passwd setsid
test -f /etc/dropbear/dropbear.conf`;

/** Read-only checks on an untouched controller: identity, rights, tools, storage and the MQTT server. */
export function precheckScript(bundleBytes: number, broker: BrokerTarget, now = Date.now()): string {
  return `set -eu
export LC_ALL=C
${PATH}${fail}
test "$(id -u)" = 0 || fail login-rights
printf 'IDENTITY\\n'
${wagoCc100IdentityRead()}
printf 'END_IDENTITY\\n'
for tool in /etc/config-tools/config_runtime /etc/config-tools/config_docker /etc/config-tools/get_docker_config /etc/config-tools/get_filesystem_data /etc/init.d/runtime /etc/init.d/dockerd /etc/init.d/dropbear; do
  test -x "$tool" || fail controller-tools
done
test -f /etc/specific/rtsversion || fail controller-tools
${requireAll(SSH_ACCESS_PREFLIGHT, 'controller-tools')}
( ${runtimeBundleStagingCapacityPreflightScript(bundleBytes, '', true)}
) >&2
# The firmware's Docker does not start from an SD card; the preparation would only find out after the erase.
if ! test -e /etc/rc.d/S99_docker || ! timeout -k 5 45 docker info >/dev/null 2>&1; then
  medium=$(timeout -k 5 10 /etc/config-tools/get_filesystem_data active-partition-medium 2>/dev/null) || medium=
  test "$medium" != sd-card || fail sd-card
fi
${brokerCheck(broker, now)}
`;
}

/** Marks the key so that a later attempt replaces it and the last step removes it. */
const SETUP_KEY_COMMENT = 'attraccess-setup';
const ROOT_KEYS = `home=$(awk -F: '$1 == "root" { print $6; exit }' /etc/passwd)
test -n "$home" && test -d "$home" || fail login-rights
keys="$home/.ssh/authorized_keys"`;
const DROP_KEY = `if test -f "$keys"; then
  sed '/ ${SETUP_KEY_COMMENT}$/d' "$keys" > "$keys.next"
  chmod 0600 "$keys.next"
  mv "$keys.next" "$keys"
fi`;

/** Attraccess's own temporary root login for the rest of the setup, so no password has to be kept. */
export function installKeyScript(publicKey: string): string {
  return `set -eu
umask 077
${PATH}${fail}
${ROOT_KEYS}
mkdir -p "$home/.ssh"
chmod 0700 "$home/.ssh"
${DROP_KEY}
# A last key without a line break would otherwise become one line with this one, and be removed with it.
if test -s "$keys" && test -n "$(tail -c 1 "$keys")"; then printf '\\n' >> "$keys"; fi
printf '%s ${SETUP_KEY_COMMENT}\\n' ${shellQuote(publicKey)} >> "$keys"
chmod 0600 "$keys"
sync
`;
}

export function removeKeyScript(): string {
  return `set -eu
umask 077
${PATH}${fail}
${ROOT_KEYS}
${DROP_KEY}
sync
`;
}

/**
 * Brings a controller to the known state whatever an earlier attempt, another server or an older Attraccess left: no
 * added account or key, password login on, no runtime, no journals. Runs as root over an open login, which it keeps
 * until the SSH service restarts at the very end. `release` gives the controller back with the factory login.
 */
export function resetScript({ release = false } = {}): string {
  return `set -eu
umask 077
${PATH}${fail}
base=/etc/attraccess-wago-management
reload=
if test -d "$base" && test ! -L "$base"; then
  if test -f "$base/dropbear.previous" && test ! -L "$base/dropbear.previous" &&
    test "$(sha256sum < "$base/dropbear.previous")" != "$(sha256sum < /etc/init.d/dropbear)"; then
    touch "$base/dropbear.reload"
    cp "$base/dropbear.previous" /etc/init.d/dropbear.next
    chmod 0755 /etc/init.d/dropbear.next
    mv /etc/init.d/dropbear.next /etc/init.d/dropbear
  fi
  rm -f /etc/rc.d/S01_attraccess_recovery /etc/rc.d/S99_zy_attraccess_recovery /etc/sudoers.d/attraccess-wago /usr/sbin/attraccess-wago-management
  if test -f "$base/owned-account"; then
    if id attraccess >/dev/null 2>&1; then
      if command -v userdel >/dev/null; then userdel -f attraccess || :; else deluser attraccess; fi
    fi
    if grep -q '^attraccess:' /etc/group; then
      if command -v groupdel >/dev/null; then groupdel attraccess || :; else delgroup attraccess; fi
    fi
    rm -rf /home/attraccess
  fi
fi
if command -v docker >/dev/null && ! timeout -k 5 45 docker info >/dev/null 2>&1; then
  timeout -k 5 90 /etc/config-tools/config_docker activate >/dev/null 2>&1 || :
fi
(
${runtimeRemovalScript()}
) >/dev/null
policy=/etc/dropbear/dropbear.conf
if test -f "$policy" && grep -qx 'PASSWORD_LOGIN=false' "$policy"; then
  { sed '/^PASSWORD_LOGIN=/d' "$policy"; echo PASSWORD_LOGIN=true; } > "$policy.next"
  chmod 0644 "$policy.next"
  mv "$policy.next" "$policy"
  reload=1
fi
${ROOT_KEYS}
if test -f "$keys"; then
  sed -e '/ ${KEY_COMMENT}$/d'${release ? ` -e '/ ${SETUP_KEY_COMMENT}$/d'` : ''} "$keys" > "$keys.next"
  chmod 0600 "$keys.next"
  mv "$keys.next" "$keys"
fi
${
  release
    ? `printf '%s\\n%s\\n' ${shellQuote(FACTORY_PASSWORD)} ${shellQuote(FACTORY_PASSWORD)} | passwd root >/dev/null 2>&1\n`
    : ''
}# Last, because the restart ends this session, and a repeated run must still find that it is needed.
if test -e "$base/dropbear.reload" || test -n "$reload"; then
  rm -rf "$base"
  sync
${hostKeyReloadScript()}  exit 0
fi
rm -rf "$base"
sync
`;
}

/** Makes the RUN LED blink for a while and then restores what it showed. Exits 3 when it cannot be driven. */
export function blinkScript(seconds = 12): string {
  return `set -u
${PATH}green=/sys/devices/platform/led/leds/run-green
red=/sys/devices/platform/led/leds/run-red
test -w "$green/brightness" && test -w "$red/brightness" || exit 3
was_green=$(cat "$green/brightness") && was_red=$(cat "$red/brightness") || exit 3
on=$(cat "$green/max_brightness" 2>/dev/null) || on=255
restore() { printf '%s' "$was_green" > "$green/brightness"; printf '%s' "$was_red" > "$red/brightness"; }
trap restore EXIT HUP INT TERM
printf 0 > "$red/brightness"
count=0
while test "$count" -lt ${Math.ceil(seconds / 2)}; do
  printf '%s' "$on" > "$green/brightness"; sleep 1
  printf 0 > "$green/brightness"; sleep 1
  count=$((count + 1))
done
`;
}

/** Sets the factory root password, so that the next server can set the controller up. */
export function stockRootPasswordScript(): string {
  return `set -eu
printf '%s\\n%s\\n' ${shellQuote(FACTORY_PASSWORD)} ${shellQuote(FACTORY_PASSWORD)} | passwd root >/dev/null 2>&1
sync
`;
}
