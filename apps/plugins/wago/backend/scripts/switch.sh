#!/bin/sh
# Replaces the runtime container and goes back by itself when the new one does not report in.
# Lives in <root>/var/lib/attraccess-wago-switch, its journal:
#   token          names the change, so that an answer is never read for another one
#   phase          staged | starting | switching | done
#   image          the image the new container is created from; old-image the running one
#   create.sh      creates the container (hardware checks included)
#   next/          what changes: runtime.env, runtime-ca.pem (or no-ca), hook
#   previous/      what ran before
#   override       values the old runtime needs to log in again, when its old ones no longer work
#   set-aside      exists once the old container may have been renamed to attraccess-wago.previous
#   result         done | restored <reason> | restore-failed <reason>
# After `restore-failed` the journal stays. The next start of the controller and every later `status` try again.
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
	rm -f "$data/reported"
	case $1 in
		restore-failed*) ;;
		*) rm -rf "$boot" "$state/next" "$previous" "$state/override" ;;
	esac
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

# One that an earlier switch could not delete would be taken for the container this switch sets aside.
discard_stale() {
	exists attraccess-wago || return 1
	exists attraccess-wago.previous
	case $? in
		0) docker rm -f attraccess-wago.previous >/dev/null ;;
		1) ;;
		*) return 1 ;;
	esac
}

# Stops the old container, starts the new one and waits for its report. Any failing step returns non-zero with
# `reason` saying how far it got.
switch_over() {
	reason=start-failed
	discard_stale || return 1
	rm -f "$config/runtime-enabled"
	docker stop attraccess-wago >/dev/null || return 1
	: > "$state/set-aside" && sync || return 1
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

# Leaves the old container under its own name, or none when it has to be created again.
restore_container() {
	aside=1
	if test -f "$state/set-aside"; then
		exists attraccess-wago.previous
		aside=$?
	fi
	exists attraccess-wago
	present=$?
	test "$aside" != 2 && test "$present" != 2 || return 1
	# Never renamed, and its settings still work: the container of that name is the old one.
	test "$aside" = 0 || test -f "$state/override" || return 0
	if test "$present" = 0; then
		docker stop attraccess-wago >/dev/null 2>&1
		docker rm -f attraccess-wago >/dev/null || return 1
	fi
	test "$aside" = 0 || return 0
	# A container keeps the environment it was created with, so one that needs new values is created again.
	if test -f "$state/override"; then
		docker rm -f attraccess-wago.previous >/dev/null
	else
		docker rename attraccess-wago.previous attraccess-wago
	fi
}

restore_files() {
	environment=$config/runtime.env
	if test -f "$previous/state.ok"; then
		environment=$previous/runtime.env
		if test -f "$previous/runtime-ca.pem"; then
			install_file "$previous/runtime-ca.pem" "$config/runtime-ca.pem" 444 || return 1
		else
			rm -f "$config/runtime-ca.pem"
		fi
		test ! -f "$previous/hook" || install_file "$previous/hook" "$hook" 700 || return 1
		rm -rf "$data.next" && cp -a "$previous/data" "$data.next" && rm -rf "$data" && mv "$data.next" "$data" || return 1
	fi
	if test -f "$state/override"; then
		# Lines of the same name are replaced by the override's.
		keys=$(sed 's/=.*//' "$state/override" | tr '\n' '|')
		{ grep -Ev "^(${keys%|})=" "$environment"; cat "$state/override"; } > "$config/runtime.env.next" &&
			mv "$config/runtime.env.next" "$config/runtime.env"
	elif test "$environment" != "$config/runtime.env"; then
		install_file "$environment" "$config/runtime.env"
	fi
}

put_back() {
	restore_container && restore_files || return 1
	exists attraccess-wago
	case $? in
		0) ;;
		1) sh "$state/create.sh" "$(cat "$state/old-image")" >/dev/null || return 1 ;;
		*) return 1 ;;
	esac
	enable
}

running() {
	tries=1
	until test "$(docker inspect --format '{{.State.Running}}' attraccess-wago 2>/dev/null)" = true; do
		test "$tries" -lt 3 || return 1
		tries=$((tries + 1))
		sleep 1
	done
}

# Safe to run again after any interruption, including a power cut.
restore() {
	code=$1
	boot_hook || note 'the next start of the controller would not go on with this'
	put phase switching
	lock_install || { finish "restore-failed $code"; return 1; }
	rm -f "$config/runtime-enabled"
	tries=1
	until put_back; do
		note 'the previous container or settings could not be put back'
		test "$tries" -lt 6 || { finish "restore-failed $code"; return 1; }
		tries=$((tries + 1))
		sleep "${WAGO_SWITCH_RETRY:-5}"
	done
	# From here the old runtime may run and change its data: another try must not take it back to the copy.
	rm -f "$previous/state.ok" && sync
	exec 9>&-
	if ! start_runtime || ! running; then
		note 'the previous runtime did not start'
		finish "restore-failed $code"
		return 1
	fi
	# The image that did not work would stay for good: a later update only deletes the one it replaces.
	failed=$(cat "$state/image" 2>/dev/null)
	old=$(docker inspect --format '{{.Image}}' attraccess-wago)
	test -z "$failed" || test -z "$old" || test "$failed" = "$old" || docker image rm "$failed" >/dev/null 2>&1 || :
	finish "restored $code"
}

# Nothing was touched yet. The old runtime only has to run, and to know new login values if there are any.
untouched() {
	if running && test ! -f "$state/override"; then finish "restored $1"; else restore "$1"; fi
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
		untouched interrupted
		exit 1
	fi
	put phase switching
	if switch_over; then accept; else note "$reason"; restore "$reason"; fi
}

recover() {
	exec 7<>"$state/switch.lock"
	flock -n 7 || exit 0
	code=interrupted
	case $(cat "$state/result" 2>/dev/null) in
		'') ;;
		restore-failed*)
			code=$(sed 's/^restore-failed //' "$state/result")
			rm -f "$state/result"
			;;
		*)
			rm -f "$boot"
			exit 0
			;;
	esac
	waited=0
	until timeout -k 5 10 docker --host unix:///var/run/docker.sock info >/dev/null 2>&1 || test "$waited" -ge 60; do
		sleep 2
		waited=$((waited + 1))
	done
	case $(phase) in
		done) accept ;;
		# Never launched, unless the login values for the old runtime already arrived.
		'' | staged) if test -f "$state/override"; then restore "$code"; else untouched not-launched; fi ;;
		*) restore "$code" ;;
	esac
}

status() {
	token=$(cat "$state/token" 2>/dev/null)
	result=$(cat "$state/result" 2>/dev/null)
	# Nothing is working on it although it was interrupted, or could not go back: it goes on, or tries again.
	case $result in
		'' | restore-failed*)
			if (exec 7<>"$state/switch.lock" && flock -n 7); then
				nohup sh "$state/switch.sh" recover </dev/null >/dev/null 2>&1 &
			fi
			;;
	esac
	if test -n "$result"; then
		echo "$result $token"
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
