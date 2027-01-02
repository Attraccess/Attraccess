# Leaves root one way in over SSH: Attraccess's key. Root gets a random password for the local console, and SSH stops
# taking any password.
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
# Every other key goes too: the setup's temporary one, and any that somebody else left for root.
printf '%s %s\n' "$public_key" "$comment" > "$keys.next"
chmod 0600 "$keys.next"
mv "$keys.next" "$keys"
printf '%s\n%s\n' "$password" "$password" | passwd root >/dev/null 2>&1

{ sed '/^PASSWORD_LOGIN=/d' "$policy"; echo PASSWORD_LOGIN=false; } > "$policy.next"
chmod 0644 "$policy.next"
mv "$policy.next" "$policy"
sync
# The caller restarts the SSH service last, because that ends this session.
