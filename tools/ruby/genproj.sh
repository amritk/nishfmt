#!/usr/bin/env bash
# Writes the reference files of one Ruby project case, tests/cases/ruby/proj-<name>/,
# from RuboCop 1.92.3 (see tests/run.sh for how they are read):
#
#   bash tools/ruby/genproj.sh tests/cases/ruby/proj-<name>
#
# For each source <f> listed in the case's `sources` file, in a fresh copy of
# the case: `rubocop -a <f>`, its exit status to <f>.status, the file it
# leaves to <f>.expected (none for a file with an <f>.untouched, which holds
# the reason nishfmt gives for leaving it alone), and RuboCop's "Infinite
# loop detected" lines, if any, to <f>.err with the copy's path as $PROJ (an
# <f>.err written by hand stays otherwise), and the file's mode (as `ls -l`
# prints it) to <f>.mode when RuboCop changed it (Lint/ScriptPermission's
# chmod +x). An <f>.given holds the path RuboCop is given for <f> instead,
# with the copy's path as $PROJ. An <f>.inmode holds the octal mode the copy's <f> is given first.
# A case with a `walk` file runs `rubocop -a .` once instead: walk holds its
# status, and each source gets its .expected (and .mode).
set -euo pipefail
case_dir=$(cd "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export LC_ALL=C.UTF-8
fresh() {
  rm -rf "$work/p" && mkdir "$work/p"
  (cd "$case_dir" && tar cf - --exclude='*.expected' --exclude='*.status' --exclude='*.err' --exclude='*.untouched' --exclude='*.mode' --exclude='*.inmode' --exclude='*.given' .) | (cd "$work/p" && tar xf -)
  local m
  while IFS= read -r m; do
    m=${m#./}
    chmod "$(cat "$case_dir/$m")" "$work/p/${m%.inmode}"
  done < <(cd "$case_dir" && find . -name '*.inmode' -type f)
  real=$(cd "$work/p" && pwd -P)
}
mode_of() { ls -l "$1" | cut -c1-10; }
# mode_in <f>: the copy's mode before RuboCop ran: the case's, or its .inmode's.
mode_in() {
  if [ -f "$case_dir/$1.inmode" ]; then
    touch "$work/m" && chmod "$(cat "$case_dir/$1.inmode")" "$work/m" && mode_of "$work/m"
  else
    mode_of "$case_dir/$1"
  fi
}
# keep_mode <f>: <f>.mode when the copy's mode differs from the one it started with.
keep_mode() {
  rm -f "$case_dir/$1.mode"
  if [ "$(mode_of "$work/p/$1")" != "$(mode_in "$1")" ]; then
    mode_of "$work/p/$1" > "$case_dir/$1.mode"
  fi
}
if [ -f "$case_dir/walk" ]; then
  fresh
  st=0
  (cd "$work/p" && rubocop -a --cache false --format quiet . > /dev/null 2>&1) || st=$?
  echo "$st" > "$case_dir/walk"
  while IFS= read -r f; do
    cat "$work/p/$f" > "$case_dir/$f.expected"
    keep_mode "$f"
  done < "$case_dir/sources"
  exit 0
fi
while IFS= read -r f; do
  fresh
  st=0
  given=$f
  if [ -f "$case_dir/$f.given" ]; then given=$(sed "s|\$PROJ|$real|g" "$case_dir/$f.given"); fi
  (cd "$work/p" && rubocop -a --cache false --format quiet "$given" > /dev/null 2> "$work/err") || st=$?
  echo "$st" > "$case_dir/$f.status"
  if [ ! -f "$case_dir/$f.untouched" ]; then
    cat "$work/p/$f" > "$case_dir/$f.expected"
  fi
  keep_mode "$f"
  grep '^Infinite loop detected' "$work/err" | sort -u | sed "s|$real|\$PROJ|g" > "$work/loops" || true
  if [ -s "$work/loops" ]; then cp "$work/loops" "$case_dir/$f.err"; fi
done < "$case_dir/sources"
