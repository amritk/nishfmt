#!/usr/bin/env bash
# The corpus gate: every corpus of one language, built once with the pinned
# reference tools, then checked against a binary, which must write exactly
# the files it wrote before, no more differing and no fewer.
#
#   gate.sh key <lang>                  # a hash of what <lang>'s corpora are built from
#   gate.sh build <lang>                # fetch and build them (tools.sh first)
#   gate.sh check <nishfmt> <lang>      # compare with bench/corpus/expected/
#   gate.sh check <nishfmt> <lang> --update   # record what the binary writes
#
# <lang> is cpp, java, kt, rb, swift, rust, dart or cs. Its corpora are the
# language's corpus of each repository list (repos.txt in $CORPUS, default
# bench/work/corpus; repos2.txt in $CORPUS2, default bench/work/corpus2) and,
# from the first, the harder ones docs/benchmarks.md lists (rust2, dart2 to
# dart6, cs2). bench/corpus/expected/<list>/<corpus>.txt holds how many files
# the reference accepts and the ones nishfmt writes differently (for C++,
# against one clang-format run; <corpus>.settled.txt, against the settled
# output). CI's corpus job runs build on a cache miss, keyed by `key`, and
# check on every push.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
work=$root/bench/work
CORPUS=${CORPUS:-$work/corpus} CORPUS2=${CORPUS2:-$work/corpus2}
REPOS=${REPOS:-$work/repos} REPOS2=${REPOS2:-$work/repos2}
WORK=${WORK:-$work/out} WORK2=${WORK2:-$work/out2}
expected=$here/expected

die() { echo "gate.sh: $*" >&2; exit 2; }

# build: begin. `key` hashes the lines from here to "build: end", the part
# of this file that decides what a corpus holds.
# The corpora of the first list for a language, and the script each derived one is built by.
corpora() {
  case $1 in
    cpp | java | kt | rb | swift) echo "$1" ;;
    rust) echo rust rust2 ;;
    dart) echo dart dart2 dart3 dart4 dart5 dart6 ;;
    cs) echo cs cs2 ;;
    *) die "unknown language $1 (cpp java kt rb swift rust dart cs)" ;;
  esac
}
builder() {
  case $1 in
    rust2) echo tools/rust/mk2.sh ;;
    dart2) echo tools/dart/mk2.sh ;;
    dart3 | dart4 | dart6) echo tools/dart/mk3.sh ;;
    dart5) echo tools/dart/mk5.sh ;;
    cs2) echo tools/csharp/mkcs2.sh ;;
  esac
}

key() {
  local lang=$1 c
  corpora "$lang" > /dev/null
  {
    echo "$lang"
    awk -v l="$lang" '$1==l' "$here/repos.txt"
    echo --
    awk -v l="$lang" '$1==l' "$here/repos2.txt"
    cat "$here/fetch.sh" "$here/mk.sh"
    sed -n '/^# versions: begin/,/^# versions: end/p' "$here/tools.sh"
    sed -n '/^# build: begin/,/^# build: end/p' "$here/gate.sh"
    for c in $(corpora "$lang"); do
      [ -z "$(builder "$c")" ] || cat "$root/$(builder "$c")"
    done
  } | sha256sum | cut -c1-24
}

build() {
  local lang=$1 c b
  corpora "$lang" > /dev/null
  [ ! -f "${TOOLS:-$work/tools}/env.sh" ] || . "${TOOLS:-$work/tools}/env.sh"
  REPOLIST=$here/repos.txt REPOS=$REPOS bash "$here/fetch.sh" "$lang" || die "fetch of repos.txt failed"
  REPOLIST=$here/repos.txt REPOS=$REPOS CORPUS=$CORPUS bash "$here/mk.sh" "$lang" || die "mk.sh $lang failed"
  for c in $(corpora "$lang"); do
    b=$(builder "$c")
    [ -n "$b" ] || continue
    case $c in
      rust2) CORPUS=$CORPUS bash "$root/$b" "$(nproc)" ;;
      dart3 | dart4 | dart6) CORPUS=$CORPUS bash "$root/$b" "$c" ;;
      *) CORPUS=$CORPUS bash "$root/$b" ;;
    esac || die "$b failed"
  done
  REPOLIST=$here/repos2.txt REPOS=$REPOS2 bash "$here/fetch.sh" "$lang" || die "fetch of repos2.txt failed"
  REPOLIST=$here/repos2.txt REPOS=$REPOS2 CORPUS=$CORPUS2 bash "$here/mk.sh" "$lang" || die "mk.sh $lang (repos2) failed"
}
# build: end

# total <corpus dir>: the files the reference accepts, as cmp.sh counts them.
total() {
  local support=0
  [ -f "$1/support.txt" ] && support=$(wc -l < "$1/support.txt")
  echo $(( $(find "$1/ref" -type f | wc -l) - $(wc -l < "$1/failed.txt") - support ))
}

# check_one <bin> <list> <corpus root> <work root> <corpus> <update>: 0 when it matches.
check_one() {
  local bin=$1 list=$2 croot=$3 wroot=$4 c=$5 update=$6 n bad=0 want got f kind
  local d=$croot/$c w=$wroot/$c
  [ -d "$d/ref" ] || die "no corpus $d (run gate.sh build first)"
  CORPUS=$croot WORK=$wroot bash "$here/cmp.sh" "$bin" "$c" || die "cmp.sh $c failed"
  n=$(total "$d")
  [ "$n" -gt 0 ] || die "$d: the reference accepts no file"
  mkdir -p "$expected/$list"
  for kind in "" settled; do
    if [ -z "$kind" ]; then
      want=$expected/$list/$c.txt got=$w/gate.txt f=$w/differ.txt
      { echo "# $c ($list.txt): $n files the reference accepts; those nishfmt writes differently follow"
        LC_ALL=C sort "$f"; } > "$got"
    else
      [ -f "$w/differ-settled.txt" ] || continue
      want=$expected/$list/$c.settled.txt got=$w/gate-settled.txt f=$w/differ-settled.txt
      { echo "# $c ($list.txt): those nishfmt writes differently from clang-format's settled output"
        LC_ALL=C sort "$f"; } > "$got"
    fi
    if [ "$update" = 1 ]; then
      cp "$got" "$want"
    elif ! cmp -s "$want" "$got" 2> /dev/null; then
      bad=1
      echo "::error::corpus $c ($list.txt${kind:+, $kind}): nishfmt's output moved from $(basename "$want")"
      diff -u "$want" "$got" | sed -n '3,60p'
      # The first few files that now differ, as nishfmt writes them against the reference.
      local ref=$d/ref
      [ -z "$kind" ] || ref=$d/ref-settled
      diff "$want" "$got" | sed -n 's/^> \(\..*\)/\1/p' | head -5 | while IFS= read -r p; do
        echo "--- $p (- nishfmt, + reference)"
        diff -u "$w/out/$p" "$ref/$p" | sed -n '3,40p'
      done
    fi
  done
  return $bad
}

check() {
  local bin=$1 lang=$2 update=0 bad=0 c
  [ "${3:-}" = --update ] && update=1
  [ -x "$bin" ] || die "no binary $bin"
  bin=$(cd "$(dirname "$bin")" && pwd)/$(basename "$bin")
  for c in $(corpora "$lang"); do
    check_one "$bin" repos "$CORPUS" "$WORK" "$c" "$update" || bad=1
  done
  check_one "$bin" repos2 "$CORPUS2" "$WORK2" "$lang" "$update" || bad=1
  if [ "$bad" = 1 ]; then
    echo "gate.sh: $lang moved. A file that matched its reference must still match. If the" \
      "change is meant (a file now matches, or the reference was rebuilt), record it:" \
      "bash bench/corpus/gate.sh check <nishfmt> $lang --update, and commit bench/corpus/expected/." >&2
    return 1
  fi
  [ "$update" = 1 ] && echo "gate.sh: recorded $lang in $expected" || echo "gate.sh: $lang matches $expected"
}

case ${1:-} in
  key) [ $# = 2 ] || die "usage: gate.sh key <lang>"; key "$2" ;;
  build) [ $# = 2 ] || die "usage: gate.sh build <lang>"; build "$2" ;;
  check) [ $# -ge 3 ] || die "usage: gate.sh check <nishfmt> <lang> [--update]"; check "$2" "$3" "${4:-}" ;;
  *) die "usage: gate.sh key|build|check ..." ;;
esac
