#!/usr/bin/env bash
# Checks nishfmt's Rust output with rustfmt itself: after `cmp.sh <nishfmt>
# rust` has formatted a copy of raw/ ($WORK/rust/out), runs rustfmt over each
# file of the copy through stdin, at nishfmt's style, and sorts the files:
#
#   pass     rustfmt leaves the file as it is
#   change   rustfmt would change it: in skipped.txt when nishfmt left the file
#            as found (raw/), in formatted.txt when nishfmt formatted it
#   reject   rustfmt rejects the file: in formatted-rejected.txt when rustfmt
#            also rejects the source as found (failed.txt) and nishfmt
#            changed it anyway, which is a nishfmt bug
#   timeout  rustfmt ran past 60 seconds
#
#   verify-rust.sh
#
# The lists go in $WORK/rust/verify/. Through stdin, rustfmt formats only the
# file it is given, not the out-of-line modules a path would lead it to. Needs
# rustfmt 1.10.0 ($RUSTFMT, default `rustfmt +1.99.1`).
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
CORPUS=${CORPUS:-$here/../work/corpus} WORK=${WORK:-$here/../work/out}
CORPUS=$(cd "$CORPUS" && pwd) && WORK=$(cd "$WORK" && pwd) || exit 2
d=$CORPUS/rust w=$WORK/rust v=$WORK/rust/verify
[ -d "$w/out" ] || { echo "verify-rust.sh: no $w/out; run cmp.sh first" >&2; exit 2; }
export RUSTFMT=${RUSTFMT:-rustfmt +1.99.1}
mkdir -p "$v"
(cd "$w/out" && find . -type f -name '*.rs' -print0 | xargs -0 -P"$(nproc)" -I{} sh -c '
  o=$(mktemp)
  timeout 60 $RUSTFMT --edition 2024 --config style_edition=2024,max_width=120 < "$1" > "$o" 2>/dev/null
  rc=$?
  if [ $rc = 124 ]; then echo "timeout $1"
  elif [ $rc != 0 ]; then echo "reject $1"
  elif cmp -s "$o" "$1"; then echo "pass $1"
  else echo "change $1"; fi
  rm -f "$o"' _ {}) | sort -k2 > "$v/results.txt"
same_as_raw() { cmp -s "$w/out/$1" "$d/raw/$1"; }
: > "$v/skipped.txt"; : > "$v/formatted.txt"; : > "$v/formatted-rejected.txt"
while read -r kind f; do
  case $kind in
    change) if same_as_raw "$f"; then echo "$f" >> "$v/skipped.txt"; else echo "$f" >> "$v/formatted.txt"; fi ;;
    reject) if ! same_as_raw "$f" && grep -qxF "$f" "$d/failed.txt"; then echo "$f" >> "$v/formatted-rejected.txt"; fi ;;
  esac
done < "$v/results.txt"
for k in pass change reject timeout; do
  printf '%-8s %d\n' "$k" "$(grep -c "^$k " "$v/results.txt")"
done
echo "change, skipped by nishfmt:     $(wc -l < "$v/skipped.txt")"
echo "change, formatted by nishfmt:   $(wc -l < "$v/formatted.txt")"
echo "rejected, formatted by nishfmt: $(wc -l < "$v/formatted-rejected.txt")"
