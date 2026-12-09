#!/usr/bin/env bash
# Checks nishfmt's Rust output with rustfmt itself: after `cmp.sh <nishfmt>
# rust` has formatted a copy of raw/ ($WORK/rust/out), runs rustfmt over each
# file of the copy through stdin, at nishfmt's style, and sorts the files:
#
#   pass     rustfmt leaves the file as it is
#   change   rustfmt would change it: in skipped.txt when nishfmt left the file
#            as found (raw/), in formatted.txt when nishfmt formatted it
#   reject   rustfmt rejects the file
#   timeout  rustfmt ran past 60 seconds
#
# and lists in formatted-rejected.txt every file whose source rustfmt rejects
# (failed.txt) that nishfmt changed anyway, whatever rustfmt makes of the
# result: nishfmt formats such a file only where rustc goes on from its errors
# (tools/rust/NOTES.md, "Errors rustc goes on from"), so check each by hand.
#
#   verify-rust.sh
#
# The lists go in $WORK/rust/verify/. Through stdin, rustfmt formats only the
# file it is given, not the out-of-line modules a path would lead it to. Needs
# rustfmt 1.11.0 ($RUSTFMT, default `rustfmt +1.100.1`).
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
CORPUS=${CORPUS:-$here/../work/corpus} WORK=${WORK:-$here/../work/out}
CORPUS=$(cd "$CORPUS" && pwd) && WORK=$(cd "$WORK" && pwd) || exit 2
d=$CORPUS/rust w=$WORK/rust v=$WORK/rust/verify
[ -d "$w/out" ] || { echo "verify-rust.sh: no $w/out; run cmp.sh first" >&2; exit 2; }
export RUSTFMT=${RUSTFMT:-rustfmt +1.100.1}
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
  if [ "$kind" = change ]; then
    if same_as_raw "$f"; then echo "$f" >> "$v/skipped.txt"; else echo "$f" >> "$v/formatted.txt"; fi
  fi
done < "$v/results.txt"
while read -r f; do
  [ -f "$w/out/$f" ] && ! same_as_raw "$f" && echo "$f" >> "$v/formatted-rejected.txt"
done < "$d/failed.txt"
for k in pass change reject timeout; do
  printf '%-8s %d\n' "$k" "$(grep -c "^$k " "$v/results.txt")"
done
echo "change, skipped by nishfmt:     $(wc -l < "$v/skipped.txt")"
echo "change, formatted by nishfmt:   $(wc -l < "$v/formatted.txt")"
echo "rejected, formatted by nishfmt: $(wc -l < "$v/formatted-rejected.txt")"
