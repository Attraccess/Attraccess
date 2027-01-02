# Receives the runtime bundle on stdin, verifies it and loads its image. Starts nothing.
# The caller sets: state (journal directory), bytes, digest, reference (the digest-pinned image name).
# shellcheck shell=sh
# shellcheck disable=SC2154,SC2015 # the caller sets the variables
fail() { echo "$*" >&2; exit 1; }
docker() { timeout -k 5 45 docker --host unix:///var/run/docker.sock "$@"; }

umask 077
mkdir -p "$state"
chmod 0700 "$state"
exec 7<>"$state/switch.lock"
flock -n 7 || fail 'The runtime is being replaced'
# A name of its own: a reset removes the journal, and an upload it overtook must not touch the next one's.
archive="$state/bundle.$$.tar"
trap 'rm -f "$archive" "$state/load-output" "$state/load-failed"' EXIT
trap 'exit 130' HUP INT TERM

cat > "$archive"
test "$(wc -c < "$archive" | tr -d ' ')" = "$bytes" || fail 'Incomplete runtime upload'
printf '%s  %s\n' "$digest" "$archive" | sha256sum -c - >/dev/null || fail 'Runtime checksum mismatch'
@AFTER_UPLOAD@
test -f "$archive" || fail 'The upload was removed'
test "$(tar --warning=no-timestamp --warning=no-unknown-keyword -xOf "$archive" image-reference)" = "$reference" ||
	fail 'Runtime image reference mismatch'
rm -f "$state/load-failed"
# Only the two expected members are read, straight into Docker. Its import takes over 45s on this controller, and a
# failing tar must not be hidden by the pipe.
{ tar --warning=no-timestamp --warning=no-unknown-keyword -xOf "$archive" image.tar || : > "$state/load-failed"; } |
	timeout -k 5 300 docker --host unix:///var/run/docker.sock load > "$state/load-output" || fail 'Runtime image load failed'
test ! -e "$state/load-failed" || fail 'Runtime image load failed'
image=$(sed -n -e 's/^Loaded image: //p' -e 's/^Loaded image ID: //p' "$state/load-output")
test -n "$image" && test "$(printf '%s\n' "$image" | wc -l | tr -d ' ')" = 1 || fail 'Expected one runtime image'
docker image inspect --format '{{.Id}}' "$image" > "$state/image" || fail 'Loaded image identity mismatch'
