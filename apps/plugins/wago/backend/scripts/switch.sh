#!/bin/sh
# Replaces the runtime container and goes back by itself when the new one does not report in.
# Lives in <root>/var/lib/attraccess-wago-switch, its journal:
#   token          names the change, so that an answer is never read for another one
#   phase          staged | starting | switching | done
#   image          the image the new container is created from; old-image the running one
#   create.sh      creates the container (hardware checks included)
#   next/          what changes: runtime.env, runtime-ca.pem (or no-ca), hook
#   previous/      what ran before; `override` when the old runtime needs new values to log in again
#   result         done | restored <reason> | restore-failed <reason>
# shellcheck disable=SC1010,SC3044 # `enable` is a function of this script, `done` a word
set -u
umask 077
state=${0%/switch.sh}
root=${state%/var/lib/attraccess-wago-switch}
config=$root/etc/attraccess-wago
data=$root/var/lib/attraccess-wago
hook=$root/etc/rc.d/S99_zz_attraccess_wago
boot=$root/etc/rc.d/S99_zy_attraccess_wago_switch
previous=$state/previous
wait_seconds=${WAGO_SWITCH_WAIT:-300}

docker() { timeout -k 5 60 docker --host unix:///var/run/docker.sock "$@"; }

# 0: the container exists; 1: it does not; 2: Docker did not answer.
exists() {
	names=$(docker container ls -a --format '{{.Names}}') || return 2
	printf '%s\n' "$names" | grep -qx "$1"
}

put() { printf '%s\n' "$2" > "$state/$1.next" && mv "$state/$1.next" "$state/$1" && sync; }
phase() { cat "$state/phase" 2>/dev/null; }

# Replaces a file atomically, keeping mode 600.
install_file() { cp "$1" "$2.next" && chmod "${3:-600}" "$2.next" && mv "$2.next" "$2"; }

enable() { : > "$config/runtime-enabled" && chmod 600 "$config/runtime-enabled"; }

note() { echo "$(date '+%T') $*" >> "$state/switch.log"; }

finish() {
	note "$1"
	put result "$1"
	rm -f "$boot" "$data/reported"
	rm -rf "$state/next" "$previous" "$state/bundle.tar" "$state/load-output"
	sync
}

# The supervisor of the other version may still be checking and hold the controller lock for a while: try again.
start_runtime() {
	tries=1
	until "$hook" start </dev/null >/dev/null 2>>"$state/switch.log" 7>&-; do
		test "$tries" -lt 12 || return 1
		tries=$((tries + 1))
		sleep "${WAGO_SWITCH_RETRY:-5}"
	done
}

lock_install() {
	exec 9<>"$config/install.lock" && timeout -k 5 310 flock 9
}

save_previous() {
	rm -rf "$previous"
	mkdir -p "$previous"
	test ! -f "$state/override" || mv "$state/override" "$previous/override"
	cp -p "$config/runtime.env" "$previous/runtime.env" || return 1
	test ! -f "$config/runtime-ca.pem" || cp -p "$config/runtime-ca.pem" "$previous/runtime-ca.pem" || return 1
	test ! -f "$hook" || cp -p "$hook" "$previous/hook" || return 1
	cp -a "$data" "$previous/data" || return 1
	sync
	# Only now may the state directory be restored from the copy.
	: > "$previous/state.ok"
	sync
}

install_next() {
	install_file "$state/next/runtime.env" "$config/runtime.env" || return 1
	if test -f "$state/next/runtime-ca.pem"; then
		install_file "$state/next/runtime-ca.pem" "$config/runtime-ca.pem" 444 || return 1
	elif test -f "$state/next/no-ca"; then
		rm -f "$config/runtime-ca.pem"
	fi
	test ! -f "$state/next/hook" || install_file "$state/next/hook" "$hook" 700
}

# Stops the old container, starts the new one and waits for its report. Any failing step returns non-zero with
# `reason` saying how far it got.
switch_over() {
	reason=start-failed
	rm -f "$config/runtime-enabled"
	docker stop attraccess-wago >/dev/null || return 1
	docker rename attraccess-wago attraccess-wago.previous || return 1
	save_previous || return 1
	install_next || return 1
	rm -f "$data/reported"
	sh "$state/create.sh" "$(cat "$state/image")" >/dev/null || return 1
	enable || return 1
	exec 9>&-
	start_runtime || return 1
	reason=not-reported
	waited=0
	until test -s "$data/reported"; do
		test "$waited" -lt "$wait_seconds" || return 1
		sleep 2
		waited=$((waited + 2))
	done
}

accept() {
	put phase done
	docker rm attraccess-wago.previous >/dev/null 2>&1 || :
	old=$(cat "$state/old-image" 2>/dev/null)
	# Keeps nothing of the old version; the image stays when the new container runs it too.
	test -z "$old" || test "$old" = "$(cat "$state/image")" || docker image rm "$old" >/dev/null 2>&1 || :
	finish done
}

restore_container() {
	exists attraccess-wago.previous
	case $? in
		0) ;;
		1) return 0 ;; # Never renamed: the container of that name is the old one.
		*) return 1 ;;
	esac
	exists attraccess-wago
	case $? in
		0) docker stop attraccess-wago >/dev/null 2>&1; docker rm -f attraccess-wago >/dev/null || return 1 ;;
		1) ;;
		*) return 1 ;;
	esac
	# A container keeps the environment it was created with, so one that needs new values is created again.
	if test -f "$previous/override"; then
		docker rm attraccess-wago.previous >/dev/null || return 1
	else
		docker rename attraccess-wago.previous attraccess-wago
	fi
}

restore_files() {
	test -f "$previous/state.ok" || return 0
	install_file "$previous/runtime.env" "$config/runtime.env" || return 1
	if test -f "$previous/override"; then
		# Lines of the same name are replaced by the override's.
		keys=$(sed 's/=.*//' "$previous/override" | tr '\n' '|')
		{ grep -Ev "^(${keys%|})=" "$previous/runtime.env"; cat "$previous/override"; } > "$config/runtime.env.next" &&
			mv "$config/runtime.env.next" "$config/runtime.env" || return 1
	fi
	if test -f "$previous/runtime-ca.pem"; then
		install_file "$previous/runtime-ca.pem" "$config/runtime-ca.pem" 444 || return 1
	else
		rm -f "$config/runtime-ca.pem"
	fi
	test ! -f "$previous/hook" || install_file "$previous/hook" "$hook" 700 || return 1
	rm -rf "$data.next" && cp -a "$previous/data" "$data.next" && rm -rf "$data" && mv "$data.next" "$data"
}

# Safe to run again after any interruption, including a power cut.
restore() {
	code=$1
	put phase switching
	lock_install || { finish "restore-failed $code"; return 1; }
	rm -f "$config/runtime-enabled"
	ok=1
	restore_container || ok=0
	test "$ok" = 0 || restore_files || ok=0
	if test "$ok" = 1; then
		exists attraccess-wago
		if test $? = 1 && test -f "$previous/override"; then
			sh "$state/create.sh" "$(cat "$state/old-image")" >/dev/null || ok=0
		fi
	fi
	test "$ok" = 1 && enable
	exec 9>&-
	test "$ok" = 1 || note 'the previous container or settings could not be put back'
	start_runtime || { ok=0; note "the boot hook failed"; }
	test "$ok" = 1 && test "$(docker inspect --format '{{.State.Running}}' attraccess-wago)" = true || ok=0
	if test "$ok" = 1; then finish "restored $code"; else finish "restore-failed $code"; fi
}

boot_hook() {
	printf '#!/bin/sh\nexec sh %s recover\n' "'$state/switch.sh'" > "$boot.next" &&
		chmod 700 "$boot.next" && mv "$boot.next" "$boot"
}

run() {
	exec 7<>"$state/switch.lock"
	flock -n 7 || exit 0
	test "$(phase)" = staged || exit 0
	: > "$state/switch.log"
	put phase starting
	trap '' HUP INT
	if ! boot_hook || ! lock_install; then
		finish 'restored interrupted'
		exit 1
	fi
	put phase switching
	if switch_over; then accept; else note "$reason"; restore "$reason"; fi
}

recover() {
	exec 7<>"$state/switch.lock"
	flock -n 7 || exit 0
	test ! -f "$state/result" || { rm -f "$boot"; exit 0; }
	case $(phase) in
		# Never launched, or stopped before the old container was touched.
		'' | staged | starting) finish 'restored interrupted' ;;
		done) accept ;;
		*)
			waited=0
			until docker info >/dev/null 2>&1 || test "$waited" -ge 60; do
				sleep 2
				waited=$((waited + 2))
			done
			restore interrupted
			;;
	esac
}

status() {
	token=$(cat "$state/token" 2>/dev/null)
	if test ! -f "$state/result" && (exec 7<>"$state/switch.lock" && flock -n 7); then
		# Nothing is working on it and it has no result: it was interrupted.
		nohup sh "$state/switch.sh" recover </dev/null >/dev/null 2>&1 &
	fi
	if test -f "$state/result"; then
		echo "$(cat "$state/result") $token"
	else
		echo "running $token"
	fi
}

case ${1:-} in
	run) run ;;
	recover) recover ;;
	status) status ;;
	*) exit 2 ;;
esac
