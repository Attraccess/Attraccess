# shellcheck shell=sh
# shellcheck disable=SC2154,SC2288 # ROOT_KEYS sets keys; a marker precedes the comment
set -eu
umask 077
@PATH@@FAIL@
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
@REMOVAL@
) >/dev/null
policy=/etc/dropbear/dropbear.conf
if test -f "$policy" && grep -qx 'PASSWORD_LOGIN=false' "$policy"; then
  { sed '/^PASSWORD_LOGIN=/d' "$policy"; echo PASSWORD_LOGIN=true; } > "$policy.next"
  chmod 0644 "$policy.next"
  mv "$policy.next" "$policy"
  reload=1
fi
@ROOT_KEYS@
if test -f "$keys"; then
  sed -e '/ @KEY_COMMENT@$/d'@RELEASE_KEY@ "$keys" > "$keys.next"
  chmod 0600 "$keys.next"
  mv "$keys.next" "$keys"
fi
@RELEASE_PASSWORD@# Last, because the restart ends this session, and a repeated run must still find that it is needed.
if test -e "$base/dropbear.reload" || test -n "$reload"; then
  rm -rf "$base"
  sync
  printf '@SSH_RESTARTS@\n'
@HOST_KEY_RELOAD@  exit 0
fi
rm -rf "$base"
sync
