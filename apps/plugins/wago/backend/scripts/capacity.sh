# shellcheck shell=sh
# shellcheck disable=SC2043 # the marker stands for the list of paths
set -eu
export LC_ALL=C
unset DOCKER_HOST DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH
fail() { echo "$*" >&2; exit 1; }
for tool in flock @DOCKER_TOOL@timeout sha256sum base64 tar grep awk stat dd df nohup mktemp cat cp mv chmod chown rm mkdir touch wc tr sed; do
  command -v "$tool" >/dev/null || fail "Runtime tool unavailable: $tool"
done
tar --version | grep -q 'GNU tar'
@SHELL_STAT@
@DOCKER_ROOT@
storage_rows=
storage_config=@CONFIG_PATH@
if test ! -e "$storage_config"; then storage_config=@ETC_PATH@; fi
for storage_path in @STORAGE_PATHS@@DOCKER_PATH@; do
  test -d "$storage_path" || fail "Missing storage directory: $storage_path"
  storage_identity=$(stat -Lc '%d:%i' "$storage_path") || fail 'Cannot identify storage filesystem'
  storage_device=${storage_identity%%:*}
  case "$storage_device" in ''|*[!0-9]*) fail 'Invalid storage filesystem identity' ;; esac
  # Capture df separately: a pipeline must not hide a failed df exit status.
  storage_df=$(df -Pk "$storage_path") || fail "Cannot read storage capacity: $storage_path"
  storage_free=$(printf '%s\n' "$storage_df" | awk '
    NR == 1 { if ($1 != "Filesystem") bad=1; next }
    NR == 2 { if (NF != 6 || $2 !~ /^[0-9]+$/ || $3 !~ /^[0-9]+$/ || $4 !~ /^[0-9]+$/ || $5 !~ /^[0-9]+%$/ || $4 + 0 > $2 + 0 || length($4) > 12) bad=1; free=$4; next }
    { bad=1 }
    END { if (bad || NR != 2) exit 1; print free }
  ') || fail "Invalid df output: $storage_path"
  storage_mount=$(printf '%s
' "$storage_df" | awk 'NR==2 {print $1, $6}')
  storage_reclaim=0@RECLAIM@
  storage_rows="$storage_rows$storage_device $storage_free $storage_path $storage_mount $storage_reclaim
"
done
printf '%s' "$storage_rows" | awk -v update=@UPDATE@ -v b=@KIB@ '
  { dev[NR]=$1; available[NR]=$2; path[NR]=$3; filesystem[NR]=$4; mount[NR]=$5; reclaim[$1]+=$NF }
  END {
    for (i=1; i<=NR; i++) {
      available[i]+=reclaim[dev[i]]
      # Equal st_dev does not rule out EXDEV between distinct bind mounts.
      move=(dev[i]==dev[1] ? b : 0)+(dev[i]==dev[2] ? b : 0)
      load=(dev[i]==dev[2] ? b : 0)+(dev[i]==dev[3] ? b : 0)+(NR==4 && dev[i]==dev[4] ? 3*b : 0)
      required=(move>load ? move : load)+16384
      # Direct updates retain one verified bundle and stream its inner archive.
      # Docker keeps the same 3B admission reserve; sum on shared filesystems.
      if (update) required=(dev[i]==dev[1] ? b : 0)+(dev[i]==dev[2] ? 3*b : 0)+16384
      if (available[i]<required) {
        printf "Insufficient runtime storage: %s requires %.0f KiB, available %.0f KiB\n", path[i], required, available[i]
        bad=1
      }
    }
    exit bad
  }
' >&2
