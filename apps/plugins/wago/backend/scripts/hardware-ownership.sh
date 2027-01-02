# shellcheck shell=sh
# shellcheck disable=SC2154 # the parts filled in at the markers set these
@CODESYS_DISABLED@
@HOST_IO_GUARD@
@ONBOARD_IO@
wago_host_io_guard allow-owned || fail "$host_io_guard_reason"
if test -n "$wago_onboard_shm"; then
  # 751-9402: the I/O coprocessor's UIO block. Its owner word, not file ownership, excludes WAGO's own writers.
  chown 10001:10001 "$wago_onboard_shm" || fail 'io-ownership-failed'
  chmod 0600 "$wago_onboard_shm" || fail 'io-permission-failed'
  test "$(stat -c '%u:%g:%a' "$wago_onboard_shm")" = 10001:10001:600 || fail 'io-permission-unverified'
else
  test -f "$root@DIN@" && test ! -L "$root@DIN@" &&
    test -f "$root@DOUT@" && test ! -L "$root@DOUT@" || fail 'missing-register'
  chown 10001:10001 "$root@DIN@" "$root@DOUT@" || fail 'io-ownership-failed'
  chmod 0400 "$root@DIN@" || fail 'io-permission-failed'
  chmod 0600 "$root@DOUT@" || fail 'io-permission-failed'
  test "$(stat -c '%u:%g:%a' "$root@DIN@")" = 10001:10001:400 &&
    test "$(stat -c '%u:%g:%a' "$root@DOUT@")" = 10001:10001:600 || fail 'io-permission-unverified'
fi
# Status LEDs are best-effort: a failed grant only leaves the RUN LED dark.
for led in "$root@LED_GREEN@" "$root@LED_RED@"; do
  if test -f "$led" && test ! -L "$led"; then chown 10001:10001 "$led" && chmod 0600 "$led" || :; fi
done
