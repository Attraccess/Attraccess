# shellcheck shell=sh
# shellcheck disable=SC2086,SC2154 # intentional splitting; din and dout come from the environment
set -efu
seen=' '
while read -r key values; do
  case "$key" in
    Uid:|Gid:|Groups:|CapInh:|CapPrm:|CapEff:|CapBnd:|CapAmb:|NoNewPrivs:)
      case "$seen" in *" $key "*) exit 1 ;; esac
      seen="$seen$key "
      set -- $values
      case "$key" in
        Uid:|Gid:) test "$#" = 4 && test "$1:$2:$3:$4" = 10001:10001:10001:10001 || exit 1 ;;
        Groups:) test "$#" = 0 || exit 1 ;;
        NoNewPrivs:) test "$#" = 1 && test "$1" = 1 || exit 1 ;;
        *) test "$#" = 1 || exit 1; case "$1" in ''|*[!0]*) exit 1 ;; esac ;;
      esac ;;
  esac
done < /proc/$$/status
for key in Uid: Gid: Groups: CapInh: CapPrm: CapEff: CapBnd: CapAmb: NoNewPrivs:; do
  case "$seen" in *" $key "*) ;; *) exit 1 ;; esac
done
if test -r "$din" && test -r "$dout" && test -w "$dout"; then
  printf 'accessible'
else
  printf 'uid10001-access-denied'
fi
