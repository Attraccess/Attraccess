import { wagoCc100IdentityCheck } from './firmware-identity';
import { wagoShellStat } from './shell/stat';

/** Runtime classification only: this never grants permission to own DOUT. Requires root (or an isolated fixture root). */
export function wagoCodesysClassificationShell(): string {
  return String.raw`
wago_codesys_classify() (
  export LC_ALL=C
  ${wagoShellStat()}
  # A process costs the CC100 about 20 ms, so the helpers set variables and parse with shell builtins.
  codesys_nul=$(printf '\001')
  # Sets value. Preserve read failures, framing and NULs rather than letting shell substitution hide them.
  codesys_read() {
    if wago_modern_bash; then
      # read succeeds only when it meets a NUL.
      value=
      test -r "$1" || return 1
      if IFS= read -r -d '' value 2>/dev/null < "$1"; then return 1; fi
      test -n "$value" && test "${'$'}{#value}" -le 16384
      return
    fi
    value=$( (cat "$1" && printf '\nCODESYS_READ_OK') 2>/dev/null | tr '\000' '\001') || return 1
    test "${'$'}{#value}" -le 16384 || return 1
    case "$value" in *"$codesys_nul"*) return 1 ;; esac
    case "$value" in *'
CODESYS_READ_OK') value=${'$'}{value%'
CODESYS_READ_OK'} ;; *) return 1 ;; esac
  }
  # Sets value to the single line of the file, without its newline.
  codesys_line() {
    codesys_read "$1" || return 1
    case "$value" in *'
') value=${'$'}{value%'
'} ;; *) return 1 ;; esac
    case "$value" in *'
'*) return 1 ;; esac
  }
  # Sets comm.
  codesys_comm() {
    codesys_line "$1" || return 1
    case "$value" in ''|*[!\ -~]*) return 1 ;; esac
    test "${'$'}{#value}" -le 15 || return 1
    comm=$value
  }
  # Sets start from the 50 fields after the name in /proc/PID/stat.
  codesys_start() {
    codesys_line "$1" || return 1
    case "$value" in "$2 ("*') '*) ;; *) return 1 ;; esac
    set -f
    set -- ${'$'}{value##*') '}
    test "$#" = 50 || return 1
    case "$1" in [RSDZTtXxKWPIN]) ;; *) return 1 ;; esac
    shift
    for field; do
      case "${'$'}{field#-}" in ''|*[!0-9]*) return 1 ;; esac
    done
    start=${'$'}{19}
    case "$start" in -*) return 1 ;; esac
  }
  codesys_exe() {
    test "$(readlink "$1" && printf '.')" = '/usr/sbin/pp_codesys3
.' || return 1
    stat -Lc '%d:%i' "$1"
  }
  codesys_snapshot() (
    test -d "$root/proc/1" && test -r "$root/proc" && test -x "$root/proc" || exit 1
    # Bound native enumeration and retain its exit status and final newline.
    # Only candidates get /proc observations; unrelated process churn is normal.
    if wago_modern_bash; then
      shopt -s lastpipe
      rows=
      if { timeout -k 5 10 ps -eo pid=,comm= && printf 'CODESYS_PS_OK\n'; } | IFS= read -r -d '' rows; then exit 1; fi
      rows=${'$'}{rows%'
'}
    else
      rows=$( (timeout -k 5 10 ps -eo pid=,comm= && printf 'CODESYS_PS_OK\n') | tr '\000' '\001') || exit 1
    fi
    test "${'$'}{#rows}" -le 131072 || exit 1
    case "$rows" in *"$codesys_nul"*) exit 1 ;; esac
    case "$rows" in *'
CODESYS_PS_OK') rows=${'$'}{rows%'
CODESYS_PS_OK'} ;; *) exit 1 ;; esac
    candidates=$(printf '%s\n' "$rows" | awk '
      {
        if (NR>4096 || length($0)>4096 || $0 !~ /^[ \t]*[1-9][0-9]*[ \t]+[ -~]+$/) { bad=1; next }
        pid=$1
        if (length(pid)>10 || pid+0>2147483647 || seen[pid]++) bad=1
        sub(/^[ \t]*[0-9]+[ \t]+/, "")
        # Native ps can report extended kernel names; match the entire comm without truncation.
        if (length($0)<1) bad=1
        if (pid==1) init=1
        if (tolower($0) ~ /codesys|plclinux_rt|rtswrapper/) {
          if (++count>128) bad=1
          print pid " " $0
        }
      }
      END { exit (bad || !init) }') || exit 1
    case "$candidates" in *'
'*) candidates=$(printf '%s\n' "$candidates" | sort -n) || exit 1 ;; esac
    while read -r pid listed_comm; do
      test -n "$pid" || continue
      process="$root/proc/$pid"
      test -d "$process" && test ! -L "$process" || exit 1
      codesys_comm "$process/comm" || exit 1
      test "$comm" = "$listed_comm" || exit 1
      codesys_start "$process/stat" "$pid" || exit 1
      if test "$comm" = pp_codesys3; then exe=$(codesys_exe "$process/exe") || exit 1
      else exe=$(stat -Lc '%d:%i' "$process/exe") || exit 1; fi
      printf '%s %s %s %s\n' "$pid" "$start" "$exe" "$comm"
    done <<EOF_CANDIDATES
$candidates
EOF_CANDIDATES
  )
  # Root in all four identities, each named once.
  codesys_credentials() {
    codesys_read "$1" || return 1
    uids=0; gids=0
    while read -r key real effective saved filesystem extra; do
      case "$key" in Uid:) uids=$((uids + 1)) ;; Gid:) gids=$((gids + 1)) ;; *) continue ;; esac
      test "$real:$effective:$saved:$filesystem:$extra" = 0:0:0:0: || return 1
    done <<EOF_STATUS
$value
EOF_STATUS
    test "$uids:$gids" = 1:1
  }
  codesys_provider() (
    process="$root/proc/$1"
    codesys_comm "$process/comm" && test "$comm" = pp_codesys3 || exit 1
    inode=$(codesys_exe "$process/exe") || exit 1
    codesys_credentials "$process/status" || exit 1
    digest=$(sha256sum < "$process/exe") || exit 1
    # WAGO's pp_codesys3 from the root.ext4 of 04.09.01(31) and 04.10.06(32).
    case "$digest" in
      'f37752c01173911379286db7f4ae0f9ab5d6327c63d49c7a07b2ba37de9bd6bf  -' | \
        '263e8b42dd916663168762b92304524301c5abaff601535f6120f31387792525  -') ;;
      *) exit 1 ;;
    esac
    ending_inode=$(codesys_exe "$process/exe") || exit 1
    test "$ending_inode" = "$inode" || exit 1
    codesys_comm "$process/comm" && test "$comm" = pp_codesys3 || exit 1
    codesys_credentials "$process/status" || exit 1
    printf '%s\n' "$inode"
  )
  # Describes the processes of the snapshot $1, which must still be the same ones afterwards.
  codesys_observe() (
    snapshot=$1
    printf '%s\n' "$snapshot"
    while read -r pid start exe comm; do
      case "$comm" in '') continue ;; esac
      if test "$comm" != pp_codesys3; then
        printf 'active\n'
      else
        test "$identity" = supported || exit 1
        provider=$(codesys_provider "$pid") || exit 1
        test "$provider" = "$exe" || exit 1
        printf 'provider %s %s\n' "$pid" "$provider"
      fi
    done <<EOF_CODESYS
$snapshot
EOF_CODESYS
    ending_snapshot=$(codesys_snapshot) || exit 1
    test "$ending_snapshot" = "$snapshot" || exit 1
  )
  # Model and firmware change only with a restart, so the gate that just verified them in this very shell need not read
  # them again. Only a WAGO provider process depends on them.
  identity=unverified
  if test "${'$'}{wago_cc100_identity:-}" = "supported:$$" || ${wagoCc100IdentityCheck(true)}; then identity=supported; fi
  # Two observations between three scans: the scan that ends the first one also starts the second.
  listed=$(codesys_snapshot) || { printf 'unknown\n'; exit 0; }
  before=$(codesys_observe "$listed") || { printf 'unknown\n'; exit 0; }
  after=$(codesys_observe "$listed") || { printf 'unknown\n'; exit 0; }
  if test "$before" != "$after"; then printf 'unknown\n'
  else
    case "$before" in *'
active') printf 'active\n' ;; *'
active
'*) printf 'active\n' ;; *) printf 'inactive\n' ;; esac
  fi
)
`;
}
