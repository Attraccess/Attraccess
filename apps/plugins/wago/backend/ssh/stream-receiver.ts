const receiver = (receive: string) => `set -eu
umask 077
directory=$(mktemp -d "\${TMPDIR:-/tmp}/attraccess-wago-receiver.XXXXXX")
trap 'code=$?; trap - EXIT HUP INT TERM; rm -rf "$directory"; exit "$code"' EXIT
child=
interrupt() {
  trap '' HUP INT TERM
  if [ -n "$child" ]; then kill -TERM "$child" 2>/dev/null || :; wait "$child" 2>/dev/null || :; fi
  exit "$1"
}
trap 'interrupt 129' HUP
trap 'interrupt 130' INT
trap 'interrupt 143' TERM
chmod 0700 "$directory"
${receive}
chmod 0600 "$directory/script"
exec 3<&0
sh "$directory/script" <&3 &
child=$!
wait "$child"
`;

/** Decodes only the first stdin line, the script, and leaves the rest of the stream (a binary bundle) to that script. */
export const runtimeBundleStreamReceiver = receiver(`IFS= read -r payload
printf '%s' "$payload" | base64 -d > "$directory/script"
unset payload`);

/**
 * Takes all of stdin as the script. The shell reads a line byte by byte, which took the CC100 half a minute for the
 * largest script. The length proves that a lost connection did not cut the script off.
 */
export const scriptReceiver = (bytes: number) =>
  receiver(`base64 -d > "$directory/script"
test "$(wc -c < "$directory/script")" -eq ${bytes}`);
