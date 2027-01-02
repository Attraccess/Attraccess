# shellcheck shell=sh
@SHELL_STAT@
acknowledge_supervisor_request() {
  test -d "$supervisor_request" && test ! -L "$supervisor_request" &&
    test "$(stat -c '%u:%g:%a' "$supervisor_request")" = 0:0:700 || return 1
  if test -e "$supervisor_request/ready" || test -L "$supervisor_request/ready"; then
    test -f "$supervisor_request/ready" && test ! -L "$supervisor_request/ready" &&
      test "$(stat -c '%u:%g:%a:%h' "$supervisor_request/ready")" = 0:0:600:1
    return "$?"
  fi
  supervisor_ready_stage=$(mktemp "$supervisor_request/.ready.XXXXXX") || return 1
  test -f "$supervisor_ready_stage" && test ! -L "$supervisor_ready_stage" &&
    test "$(stat -c '%u:%g:%a:%h' "$supervisor_ready_stage")" = 0:0:600:1 || return 1
  printf '%s\n' "$$" > "$supervisor_ready_stage" || return 1
  # Publish last: the caller may immediately remove its acknowledged request.
  mv "$supervisor_ready_stage" "$supervisor_request/ready"
}
acknowledge_runtime_supervisor() {
  for supervisor_request in "$@"; do
    if test ! -e "$supervisor_request" && test ! -L "$supervisor_request"; then continue; fi
    if ! acknowledge_supervisor_request; then
      # A concurrent caller may have consumed the receipt and removed its own
      # private directory. Remaining invalid metadata is always a real failure.
      test ! -e "$supervisor_request" && test ! -L "$supervisor_request" || return 1
    fi
  done
}
acknowledge_runtime_supervisor "$@" || fail 'Unsafe supervisor acknowledgement request'
