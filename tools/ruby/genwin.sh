#!/usr/bin/env bash
# Writes the references of the Windows Ruby project cases,
# tests/cases/ruby/win-<name>/, from RuboCop 1.92.3 (tests/winproj.sh says
# how a case is laid out). Run it on Windows, in Git Bash:
#
#   bash tools/ruby/genwin.sh tests/cases/ruby/win-*
#
# Each file `rubocop -a` changes gets an <f>.expected, and `status` the exit
# status. RuboCop is run as `ruby -S rubocop`, which keeps the arguments as
# they are (its .bat wrapper would not).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../../tests/winproj.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for dir in "$@"; do
  dir=$(cd "$dir" && pwd)
  winproj_run "$dir" "$work" ruby -S rubocop -a --cache false --format quiet
  find "$dir" -name '*.expected' -delete
  echo "$winproj_st" > "$dir/status"
  # (By the case's names: RuboCop renames a file it corrects to the case it
  # was named in.)
  while IFS= read -r f; do
    f=${f#./}
    cmp -s "$work/p/$f" "$dir/$f" || cat "$work/p/$f" > "$dir/$f.expected"
  done < <(cd "$dir" && find . -type f ! -path ./args ! -path ./drive ! -path ./status | sort)
  echo "== ${dir##*/}: exit $winproj_st"
  cat "$work/log"
done
