# Leaves one way in: Attraccess's key. Root gets a random password for the local console, and SSH stops taking any.
# The caller sets: public_key, password, comment (marks the key), root (empty on a controller).
# shellcheck shell=sh
# shellcheck disable=SC2154,SC2015 # the caller sets the variables
set -eu
umask 077
fail() { echo "WAGO_SETUP_FAIL=$1" >&2; exit 1; }

home=$(awk -F: '$1 == "root" { print $6; exit }' "$root/etc/passwd")
test -n "$home" && test -d "$root$home" || fail login-rights
keys="$root$home/.ssh/authorized_keys"
policy="$root/etc/dropbear/dropbear.conf"
test -f "$policy" && test -x "$root/etc/init.d/dropbear" || fail controller-tools

mkdir -p "$root$home/.ssh"
chmod 0700 "$root$home/.ssh"
test ! -f "$keys" || sed "/ $comment\$/d" "$keys" > "$keys.next"
printf '%s %s\n' "$public_key" "$comment" >> "$keys.next"
chmod 0600 "$keys.next"
mv "$keys.next" "$keys"
printf '%s\n%s\n' "$password" "$password" | passwd root >/dev/null 2>&1

{ sed '/^PASSWORD_LOGIN=/d' "$policy"; echo PASSWORD_LOGIN=false; } > "$policy.next"
chmod 0644 "$policy.next"
mv "$policy.next" "$policy"
sync
# Detached and last: the restart ends this session. Not every firmware has setsid.
detach=
if command -v setsid >/dev/null 2>&1; then detach=setsid; fi
# shellcheck disable=SC2086 # empty means no extra word
nohup $detach sh -c "sleep 2; $root/etc/init.d/dropbear restart" </dev/null >/dev/null 2>&1 &
