# shellcheck shell=sh
# shellcheck disable=SC2034 # the caller reads hardware
wago_probe_privileges() {
hardware=permission-tool-unavailable
if command -v timeout >/dev/null 2>&1; then
  for candidate in setpriv capsh; do
    cli=$(command -v "$candidate") || continue
    help=$(timeout -k 5 10 "$cli" --help 2>/dev/null) || continue
    case "$candidate" in
      setpriv) required='--reuid --regid --clear-groups --bounding-set --inh-caps --ambient-caps --no-new-privs' ;;
      capsh) required='--drop= --groups= --gid= --uid= --caps= --noamb --no-new-privs --shell=' ;;
    esac
    supported=1
    for option in $required; do
      case "$help" in *"$option"*) ;; *) supported=0 ;; esac
    done
    test "$supported" = 1 || continue
    export din dout
    case "$candidate" in
      setpriv) set -- --reuid=10001 --regid=10001 --clear-groups --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs /bin/sh -c @VERIFICATION@ ;;
      capsh) set -- --drop=all --groups= --gid=10001 --uid=10001 --caps= --noamb --no-new-privs --shell=/bin/sh -- -c @VERIFICATION@ ;;
    esac
    # Foreground wait; the probe shell has no children or background work. Even
    # the kill-after deadline completes before the next candidate or host guard.
    if permission_result=$(timeout -k 5 10 "$cli" "$@" 2>/dev/null); then
      # Denial is a verified result, not a reason to retry with another tool.
      case "$permission_result" in accessible|uid10001-access-denied) hardware=$permission_result; break ;; esac
    fi
  done
fi
}
wago_probe_privileges
