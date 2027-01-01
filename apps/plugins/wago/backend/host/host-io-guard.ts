import { wagoShellStat } from './shell/stat';

/** Host checks shared by commissioning and every runtime start. The caller supplies
 * root, dout and a bounded local-socket docker() function. Errors return to the
 * caller so its containment handler remains responsible for stopping the writer.
 */
export function wagoHostIoGuardShell(): string {
  return `
${wagoShellStat()}
wago_host_io_error() {
  host_io_guard_reason="$1"
  return 1
}
wago_host_identity_map() {
  awk 'NF != 3 || $1 != 0 || $2 != 0 || $3 != 4294967295 { bad=1 }
    END { exit (NR != 1 || bad) }' "$1" 2>/dev/null
}
# One line "PID START" per readable process. All processes are read by one grep: a process per record costs the
# CC100 20 ms each, which made this scan take 40 seconds. Unreadable or malformed records are left out.
wago_host_process_starts() {
  grep -sH '' "$root"/proc/[0-9]*/stat | awk -v base="$root/proc/" '
    index($0, base) != 1 { next }
    { record=substr($0, length(base) + 1); pid=record; sub(/\\/.*/, "", pid)
      sub(/.*\\) /, "", record)
      if (split(record, field, " ") >= 20 && field[20] ~ /^[0-9]+$/) { print pid " " field[20]; found=1 } }
    END { exit !found }'
}
# One line "PID clear" or "PID collision" per process with complete identity records.
wago_host_process_identities() {
  grep -sHE '^(Uid|Gid|Groups):' "$root"/proc/[0-9]*/status | awk -v base="$root/proc/" '
    index($0, base) != 1 { next }
    { record=substr($0, length(base) + 1); pid=record; sub(/\\/.*/, "", pid)
      sub(/^[0-9]+\\/status:/, "", record)
      count=split(record, field, " "); pids[pid]
      if (field[1] == "Uid:") uid[pid]++; else if (field[1] == "Gid:") gid[pid]++; else groups[pid]++
      if (field[1] != "Groups:" && count != 5) bad[pid]
      for (i=2; i<=count; i++) { if (field[i] !~ /^[0-9]+$/) bad[pid]; if (field[i] == 10001) collision[pid] } }
    END { for (pid in pids) if (!(pid in bad) && uid[pid] == 1 && gid[pid] == 1 && groups[pid] == 1)
      print pid " " ((pid in collision) ? "collision" : "clear") }'
}
wago_host_owned_process() {
  test -n "$wago_owned_id" || return 1
  wago_host_identity_map "$1/uid_map" && wago_host_identity_map "$1/gid_map" || return 1
  # Container names and PID numbers alone are insufficient. Require a full Docker
  # ID component in every cgroup path, including child cgroups of that container.
  awk -F: -v id="$wago_owned_id" '
    NF != 3 { bad=1; next }
    $3 !~ ("(^|/)docker/" id "(/|$)") &&
      $3 !~ ("(^|/)docker-" id "[.]scope(/|$)") { bad=1 }
    END { exit (NR == 0 || bad) }' "$1/cgroup" 2>/dev/null
}
wago_host_io_guard() {
  host_io_guard_reason=host-io-observation-failed
  wago_owned_id=
  test -d "$root/proc/1" && test -d "$root/proc/self" || return 1
  wago_host_identity_map "$root/proc/self/uid_map" &&
    wago_host_identity_map "$root/proc/self/gid_map" || {
      wago_host_io_error runtime-userns-unsupported; return 1;
    }
  # Numeric container identities must not belong to a host account or group.
  # Non-file NSS sources cannot be established by these local firmware checks.
  if test -e "$root/etc/nsswitch.conf"; then
    awk '/^[ \t]*(passwd|group)[ \t]*:/ {
      sub(/#.*/, ""); sub(/^[^:]*:/, "");
      if (NF != 1 || $1 != "files") bad=1
    } END { exit bad }' "$root/etc/nsswitch.conf" 2>/dev/null || return 1
  fi
  wago_accounts=$(awk -F: '
    /^[ \t]*#/ || /^[ \t]*$/ { next }
    NF != 7 || $3 !~ /^[0-9]+$/ || $4 !~ /^[0-9]+$/ { bad=1 }
    $3 == 10001 || $4 == 10001 { collision=1 }
    END { if (bad) exit 1; print (collision ? "collision" : "clear") }
    ' "$root/etc/passwd" 2>/dev/null) || return 1
  wago_groups=$(awk -F: '
    /^[ \t]*#/ || /^[ \t]*$/ { next }
    NF != 4 || $3 !~ /^[0-9]+$/ { bad=1 }
    $3 == 10001 { collision=1 }
    END { if (bad) exit 1; print (collision ? "collision" : "clear") }
    ' "$root/etc/group" 2>/dev/null) || return 1
  if test "$wago_accounts" != clear || test "$wago_groups" != clear; then
    wago_host_io_error runtime-identity-conflict; return 1
  fi
  wago_security=$(docker info --format '{{json .SecurityOptions}}' 2>/dev/null) || return 1
  case "$wago_security" in
    *userns*|*rootless*) wago_host_io_error runtime-userns-unsupported; return 1 ;;
    '['*']') ;;
    *) return 1 ;;
  esac
  if test "\${1:-}" = allow-owned; then
    wago_owned_id=$(docker container ls -a --no-trunc --filter 'name=^/attraccess-wago$' --format '{{.ID}}' 2>/dev/null) || return 1
    if test -n "$wago_owned_id"; then
      test "\${#wago_owned_id}" = 64 || return 1
      case "$wago_owned_id" in *[!a-f0-9]*) return 1 ;; esac
      wago_owned_state=$(docker inspect --format '{{.Id}} {{.State.Pid}} {{.State.Running}} {{.HostConfig.UsernsMode}}' "$wago_owned_id" 2>/dev/null) || return 1
      # Word splitting here is intentional: only fixed Docker state fields are
      # accepted, never an executable command or user-controlled container name.
      set -- $wago_owned_state
      test "$#" = 3 || { test "$#" = 4 && test "$4" = host; } || return 1
      test "$1" = "$wago_owned_id" || return 1
      case "$2" in ''|*[!0-9]*) return 1 ;; esac
      case "$3:$2" in
        false:0) wago_owned_id= ;;
        true:0) return 1 ;;
        true:*) wago_host_owned_process "$root/proc/$2" || return 1 ;;
        *) return 1 ;;
      esac
    fi
  fi
  wago_dout_inode=$(stat -Lc '%d:%i' "$dout" 2>/dev/null) || return 1
  printf '%s\\n' "$wago_dout_inode" | awk '/^[0-9]+:[0-9]+$/ { ok=1 } END { exit !ok }' || return 1
  # Processes that start during the scan are not observed; every process listed here must be, or be proven gone.
  set -- "$root"/proc/[0-9]*
  wago_newline='
'
  wago_starts=$(wago_host_process_starts) || return 1
  wago_identities=$(wago_host_process_identities) || return 1
  for wago_proc do
    test -d "$wago_proc" || continue
    wago_pid=\${wago_proc##*/}
    case "$wago_newline$wago_starts$wago_newline" in
      *"$wago_newline$wago_pid "*) ;;
      *) test ! -d "$wago_proc" && continue; return 1 ;;
    esac
    wago_owned=0
    # Ownership is evidence for an exemption, not a prerequisite for unrelated
    # processes. Avoid three extra /proc parsers unless an exemption is needed.
    case "$wago_newline$wago_identities$wago_newline" in
      *"$wago_newline$wago_pid clear$wago_newline"*) ;;
      *"$wago_newline$wago_pid collision$wago_newline"*)
        wago_host_owned_process "$wago_proc" || {
          wago_host_io_error runtime-identity-conflict; return 1;
        }
        wago_owned=1 ;;
      *) test ! -d "$wago_proc" && continue; return 1 ;;
    esac
    test -d "$wago_proc/fd" && test -r "$wago_proc/fd" && test -x "$wago_proc/fd" || {
      test ! -d "$wago_proc" && continue
      return 1
    }
    for wago_fd in "$wago_proc"/fd/[0-9]*; do
      test -e "$wago_fd" || test -L "$wago_fd" || continue
      # DOUT is a regular sysfs file. Kernel-typed pipes, sockets, directories
      # and devices cannot alias it. On the 751-9402 the guarded path is the UIO
      # character device, which WAGO's pp_onboardio keeps open at all times, so
      # this scan does not look for its holders: the coprocessor's
      # write-permission owner word is the exclusivity check there (HARDWARE.md).
      if test -S "$wago_fd" || test -p "$wago_fd" || test -d "$wago_fd" ||
        test -c "$wago_fd" || test -b "$wago_fd"; then continue; fi
      # Same device and inode, compared by the shell itself. It is also false for a descriptor that cannot be
      # observed, so only one that is observable here counts as another file.
      if ! test "$wago_fd" -ef "$dout"; then
        if test -e "$wago_fd"; then continue; fi
        # Closing a descriptor or exiting during observation is normal. A live
        # but unobservable descriptor must not be interpreted as no writer.
        test ! -L "$wago_fd" && continue
        return 1
      fi
      wago_mode=$(awk '/^flags:/ {
        found++; if (NF != 2 || $2 !~ /^[0-7]+$/) { bad=1; next }
        mode=substr($2,length($2),1) % 4
        if (mode == 3) bad=1
      } END { if (found != 1 || bad) exit 1; print mode }
        ' "$wago_proc/fdinfo/\${wago_fd##*/}" 2>/dev/null) || {
          test ! -e "$wago_fd" && test ! -L "$wago_fd" && continue
          return 1
        }
      if test "$wago_mode" != 0 && test "$wago_owned" != 1; then
        wago_host_owned_process "$wago_proc" || {
          wago_host_io_error output-host-process-conflict; return 1;
        }
        wago_owned=1
      fi
    done
  done
  # A reused PID or a replaced register would make the observations above describe something else.
  wago_ends=$(wago_host_process_starts) || return 1
  wago_gone=$(printf '%s\\n\\n%s\\n' "$wago_starts" "$wago_ends" | awk '
    NF == 0 { ending=1; next }
    !ending { start[$1]=$2; next }
    { end[$1]=$2 }
    END { for (pid in start) if (!(pid in end)) print pid; else if (start[pid] != end[pid]) exit 1 }') || return 1
  for wago_pid in $wago_gone; do
    test ! -d "$root/proc/$wago_pid" || return 1
  done
  test "$(stat -Lc '%d:%i' "$dout" 2>/dev/null)" = "$wago_dout_inode" || return 1
  host_io_guard_reason=clear
  return 0
}
`;
}
