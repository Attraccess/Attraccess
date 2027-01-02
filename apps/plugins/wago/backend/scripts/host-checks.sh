# shellcheck shell=sh
# shellcheck disable=SC2034,SC2100,SC2154 # read by the including script
set -eu
@SHELL_STAT@
root=@ROOT@
# Never inherit a remote Docker context or TCP endpoint from the login shell.
unset DOCKER_HOST DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH
export DOCKER_HOST=unix:///var/run/docker.sock
docker_cli=$(command -v docker || :)
daemon_cli=$(command -v dockerd || :)
docker() { timeout -k 5 10 "$docker_cli" --host unix:///var/run/docker.sock "$@"; }
config_docker=missing
[ ! -x "$root/etc/config-tools/config_docker" ] || config_docker=present
platform=unsupported-firmware
wago_cc100_identity=
if test -f "$root/etc/os-release" &&
  @IDENTITY_CHECK@; then platform=supported; wago_cc100_identity="supported:$$"; fi
@ONBOARD_IO@
wago_led_green=
wago_led_red=
if test -f "$root@LED_GREEN@" && test ! -L "$root@LED_GREEN@"; then wago_led_green="$root@LED_GREEN@"; fi
if test -f "$root@LED_RED@" && test ! -L "$root@LED_RED@"; then wago_led_red="$root@LED_RED@"; fi
hardware=accessible
if test -z "$wago_onboard_shm" && { ! test -f "$din" || ! test -f "$dout" || test -L "$din" || test -L "$dout"; }; then
  hardware=missing-register
else
  @PRIVILEGE_PROBE@
fi
exclusivity=unknown
@CODESYS_STATE@
if [ "$codesys_state" = active ]; then exclusivity=codesys-active; fi
# WAGO config_runtime/init runtime use S98_runtime. A stopped PLC can return
# at reboot; process absence is not permission to replace its output ownership.
if [ "$exclusivity" = unknown ] && { test -e "$root/etc/rc.d/S98_runtime" || test -L "$root/etc/rc.d/S98_runtime" || test "$(cat "$root/etc/specific/rtsversion" 2>/dev/null || :)" != 0; }; then
  exclusivity=codesys-boot-enabled
fi
docker_state=vendor-package-missing
provision=unsupported-fw31-package-activation
if [ -n "$docker_cli" ] || [ -n "$daemon_cli" ]; then
  docker_state=unsupported-tool-state
  provision=unsupported-tool-state
fi
if [ -n "$docker_cli" ] && [ -n "$daemon_cli" ]; then
  if docker info >/dev/null 2>&1; then
    docker_state=running
    provision=none
    if [ "$exclusivity" = unknown ] && [ "$codesys_state" = inactive ] && [ "$hardware" != missing-register ]; then
      exclusivity=clear
      output_canonical=$(readlink -f "$dout") || exit 1
      containers=$(docker container ls -a --no-trunc --format '{{.ID}}') || exit 1
      for container in $containers; do
        name=$(docker inspect --format '{{.Name}}' "$container") || exit 1
        # The installer stops this exact predecessor under the shared lock.
        [ "$name" != /attraccess-wago ] || continue
        if [ "$name" = /attraccess-wago.previous ]; then
          # The container a switch keeps to go back to is exempt only while a root-owned switch journal exists, and
          # only while stopped with no restart manager. The name alone must never exempt another physical writer.
          switch_journal="$root/var/lib/attraccess-wago-switch"
          if test -d "$switch_journal" && test ! -L "$switch_journal" &&
            test "$(stat -c '%u:%g:%a' "$switch_journal")" = 0:0:700 &&
            test "$(docker inspect --format '{{.State.Running}}' "$container")" = false &&
            test "$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$container")" = no; then
            continue
          fi
        fi
        privileged=$(docker inspect --format '{{.HostConfig.Privileged}}' "$container") || exit 1
        case "$privileged" in true) exclusivity=output-container-conflict ;; false) ;; *) exit 1 ;; esac
        mounts=$(docker inspect --format '{{range .Mounts}}{{if eq .Type "bind"}}{{.Source}}{{"\n"}}{{end}}{{end}}' "$container") || exit 1
        conflict=0
        while IFS= read -r source; do
          [ -n "$source" ] || continue
          # Also reject parent binds (including /sys or /) and canonical aliases.
          canonical=$(readlink -f "$source") || exit 1
          case "$output_canonical" in "$canonical"|"$canonical"/*) conflict=1 ;; esac
          [ "$canonical" != / ] || conflict=1
        done <<EOF_MOUNTS
$mounts
EOF_MOUNTS
        # A device passed through to another container (the 751-9402 I/O block) is a writer too.
        devices=$(docker inspect --format '{{range .HostConfig.Devices}}{{.PathOnHost}}{{"\n"}}{{end}}' "$container") || exit 1
        while IFS= read -r source; do
          [ -n "$source" ] || continue
          canonical=$(readlink -f "$source") || exit 1
          [ "$canonical" != "$output_canonical" ] || conflict=1
        done <<EOF_DEVICES
$devices
EOF_DEVICES
        [ "$conflict" = 0 ] || exclusivity=output-container-conflict
      done
    fi
    @HOST_WRITERS_CHECK@
  elif [ "$platform" = supported ] && [ -x "$root/etc/init.d/dockerd" ]; then
    processes=$(ps -eo comm=) || exit 1
    if ! printf '%s\n' "$processes" | grep -iq dockerd &&
      test ! -e "$root/var/run/docker.pid" && test ! -L "$root/var/run/docker.pid"; then
      docker_state=installed-stopped
    fi
  fi
fi
if [ "$platform" = supported ] && [ -n "$docker_cli" ] && [ -n "$daemon_cli" ] &&
  [ "$config_docker" = present ] && [ -x "$root/etc/config-tools/get_docker_config" ] &&
  [ -x "$root/etc/config-tools/config_runtime" ] && [ -x "$root/etc/init.d/runtime" ] &&
  [ -x "$root/etc/init.d/dockerd" ]; then
  provision=prepare-controller
  installed=$(timeout -k 5 10 "$root/etc/config-tools/get_docker_config" install-status) || exit 1
  case "$installed" in
    installed) ;;
    'not installed') provision=install-vendor-runtime ;;
    *) provision=unsupported-tool-state ;;
  esac
fi
