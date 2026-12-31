#!/usr/bin/env bash
# Runs the formatter's regression cases.
#
#   tests/run.sh [nishfmt-binary]
#
# Each tests/cases/<name>.cpp with a <name>.expected (clang-format 23.1.5, LLVM
# style, ColumnLimit 120) must format to it, and formatting the expected file
# must leave it unchanged. unbalanced.cpp and each tests/cases/<lang>/skip_*
# (a file the reference tool rejects) must be skipped and left untouched, and
# each tests/cases/<lang>/fault_* (a file a formatter is known to write wrong
# code for) reported as a formatter fault and left untouched.
#
# On Windows (Git Bash, with nishfmt.exe as the binary), where nishfmt leaves
# Dart files untouched (src/main.ts), each Dart case must be skipped as such
# instead (win_left), and the sections that need a Dart project, or the nish
# compiler, are left out. A Ruby case must become what `rubocop -a` leaves
# there: its .expected with CRLF line endings, or the file itself when that
# is what .expected holds (rb_want).
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
bin=${1:-$here/../dist/nishfmt}
bin=$(cd "$(dirname "$bin")" && pwd)/$(basename "$bin")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
fail=0 pass=0
windows=0
case "$(uname -s)" in MINGW* | MSYS* | CYGWIN*) windows=1 ;; esac
# nishfmt.exe takes and prints C:/ paths: the scratch directory is named so,
# for the messages the cases compare.
[ "$windows" -eq 1 ] && work=$(cygpath -m "$work")

# win_left <src> <label>: on Windows, the Dart case <src> is skipped as a
# file nishfmt does not format there yet, and left as it is.
win_left() {
  local file=${1##*/} msg
  rm -rf "$work/win" && mkdir "$work/win"
  cp "$1" "$work/win/$file"
  msg=$("$bin" -i "$work/win/$file" 2>&1)
  case $msg in
    *"nishfmt: skipped $work/win/$file (Dart is not formatted on Windows yet)"*)
      if cmp -s "$work/win/$file" "$1"; then
        pass=$((pass + 1))
        return
      fi
      ;;
  esac
  echo "FAIL $2: not skipped and left untouched on Windows"
  printf '%s\n' "$msg" | head -3
  fail=$((fail + 1))
}

# rb_want <src> <expected>: leaves in $want the file the Ruby case <src> must
# become. On Windows `rubocop -a` writes every line it leaves in CRLF, and
# leaves a file it does not correct as it is; where its later passes read those
# line endings and correct something else, <name>.windows.expected holds what
# it wrote there.
rb_want() {
  want=$2
  [ "$windows" -eq 1 ] || return 0
  if [ -f "${2%.expected}.windows.expected" ]; then
    want=${2%.expected}.windows.expected
  elif ! cmp -s "$1" "$2"; then
    want=$work/want.crlf
    sed 's/\r*$/\r/' "$2" > "$want"
  fi
}
# A Ruby file copied to the scratch directory reads the configuration of
# tests/cases/ruby/.rubocop.yml, as it did in its case directory.
cp "$here/cases/ruby/.rubocop.yml" "$work/.rubocop.yml"

# limited <cmd>...: runs it with a minute to finish, where timeout(1) exists
# (macOS has none), so a formatter that never ends fails its case rather than
# stalling the run.
limited() {
  if command -v timeout > /dev/null 2>&1; then
    timeout 60 "$@"
  else
    "$@"
  fi
}

for src in "$here"/cases/*.cpp; do
  name=$(basename "$src" .cpp)
  expected="$here/cases/$name.expected"
  [ -f "$expected" ] || continue
  if limited "$bin" "$src" > "$work/out" && cmp -s "$work/out" "$expected"; then
    pass=$((pass + 1))
  else
    echo "FAIL $name: output differs from $name.expected"
    diff "$work/out" "$expected" | head -20
    fail=$((fail + 1))
  fi
  # Idempotence: the expected output is already formatted.
  cp "$expected" "$work/idem.cpp"
  if ! limited "$bin" --check -q "$work/idem.cpp" > /dev/null; then
    echo "FAIL $name: formatting $name.expected changes it"
    fail=$((fail + 1))
  fi
done

# Other languages: each tests/cases/<lang>/<name>.<ext> with a <name>.expected
# must format to it, and formatting the expected file must leave it unchanged.
# (A Ruby file may exit 1 as well, as `rubocop -a` does on an offense it
# leaves.)
for src in "$here"/cases/*/*; do
  [ -f "$src" ] || continue
  file=$(basename "$src")
  case "$file" in *.expected) continue ;; esac
  dir=$(dirname "$src")
  name=${file%.*}
  ext=${file##*.}
  expected="$dir/$name.expected"
  [ -f "$expected" ] || continue
  label="$(basename "$dir")/$name"
  if [ "$windows" -eq 1 ]; then
    case $label in dart/*) win_left "$src" "$label"; continue ;; esac
  fi
  want=$expected
  case $label in ruby/*) rb_want "$src" "$expected" ;; esac
  st=0
  "$bin" "$src" > "$work/out" || st=$?
  ok_st=0
  [ "$ext" = rb ] && [ "$st" -eq 1 ] && ok_st=1
  [ "$st" -eq 0 ] && ok_st=1
  if [ "$ok_st" -eq 1 ] && cmp -s "$work/out" "$want"; then
    pass=$((pass + 1))
  else
    echo "FAIL $label: output differs from $name.expected"
    diff "$work/out" "$want" | head -20
    fail=$((fail + 1))
  fi
  cp "$want" "$work/idem.$ext"
  if ! "$bin" --check -q "$work/idem.$ext" > /dev/null; then
    echo "FAIL $label: formatting $name.expected changes it"
    fail=$((fail + 1))
  fi
done

# Dart projects: each tests/cases/dart/pkg-<name>/ is copied to a scratch
# directory, where nishfmt formats each <f>.dart inside it by a relative path,
# so that it reads the copy's package config and analysis_options.yaml. A
# <f>.expected beside it (dart format 3.14.1's output in the copy) must match,
# and formatting it must change nothing; a <f>.untouched beside it means the
# file must be skipped and left as it is. A <f>.reason beside that holds the
# reason the skip message must give, `$PKG` standing for the copy's real path;
# it must also be given with -j 1 for every <g>.untouched in the same
# directory, run together, where a file after the first gets its project's
# answer from the cache.
for pkg in "$here"/cases/dart/pkg-*/; do
  [ -d "$pkg" ] || continue
  [ "$windows" -eq 1 ] && continue
  pname=$(basename "$pkg")
  rm -rf "$work/pkg" && cp -r "$pkg" "$work/pkg"
  while IFS= read -r rel; do
    rel=${rel#./}
    base=${rel%.dart}
    label="dart/$pname/$rel"
    if [ -f "$work/pkg/$base.untouched" ]; then
      cp "$work/pkg/$rel" "$work/orig"
      msg=$(cd "$work/pkg" && "$bin" -i "$rel" 2>&1)
      skipped=0
      case $msg in *"nishfmt: skipped $rel "*) skipped=1 ;; esac
      if [ "$skipped" -eq 1 ] && cmp -s "$work/pkg/$rel" "$work/orig"; then
        pass=$((pass + 1))
      else
        echo "FAIL $label: not left untouched"
        fail=$((fail + 1))
      fi
      if [ -f "$work/pkg/$base.reason" ]; then
        real=$(cd "$work/pkg" && pwd -P)
        reason=$(cat "$work/pkg/$base.reason")
        reason=${reason//\$PKG/$real}
        dir=$(dirname "$rel")
        msg=$(cd "$work/pkg" && "$bin" -j 1 -i "$dir" 2>&1)
        for u in "$work/pkg/$dir"/*.untouched; do
          f="$dir/$(basename "${u%.untouched}").dart"
          case $msg in
            *"nishfmt: skipped $f ($reason)"*) pass=$((pass + 1)) ;;
            *)
              echo "FAIL dart/$pname/$f: skipped without the reason in $base.reason"
              printf '%s\n' "$msg" | head -5
              fail=$((fail + 1))
              ;;
          esac
        done
      fi
      continue
    fi
    [ -f "$work/pkg/$base.expected" ] || continue
    if (cd "$work/pkg" && "$bin" "$rel") > "$work/out" && cmp -s "$work/out" "$work/pkg/$base.expected"; then
      pass=$((pass + 1))
    else
      echo "FAIL $label: output differs from $base.expected"
      diff "$work/out" "$work/pkg/$base.expected" | head -20
      fail=$((fail + 1))
    fi
    # Idempotence, in the same directory and so the same project.
    cp "$work/pkg/$base.expected" "$work/pkg/$base.idem.dart"
    if ! (cd "$work/pkg" && "$bin" --check -q "$base.idem.dart" > /dev/null); then
      echo "FAIL $label: formatting $base.expected changes it"
      fail=$((fail + 1))
    fi
    rm -f "$work/pkg/$base.idem.dart"
  done < <(cd "$work/pkg" && find . -name '*.dart' -type f | sort)
done

# Ruby projects: each tests/cases/ruby/proj-<name>/ is copied, without its
# reference files, to a scratch directory, where `nishfmt -i <f>` runs on each
# file <f> listed in its `sources`, as `rubocop -a <f>` ran there
# (tools/ruby/genproj.sh writes the references). The file must become
# <f>.expected, or, with an <f>.untouched, be left as it is and skipped with
# the reason that file holds; the exit status must be <f>.status's; the
# "Infinite loop detected" lines printed must be <f>.err's (none without
# one), `$PROJ` standing for the copy's real path; an <f>.given holds what the
# file is named as instead of <f>, `$PROJ` as there; and with an <f>.mode, the
# file's mode must be that one. An <f>.inmode holds the octal mode the copy's
# <f> is given first (one git cannot hold, such as a set-id bit). A case with
# a `walk` file runs `nishfmt -i .` once instead: each source must become its
# .expected, every other file must be left as it is, and the exit status must
# be walk's; with a `count`, that is how many files the summary must count.
#
# On Windows, where a file with LF line endings that `rubocop -a` leaves as it
# is fails its run (Layout/EndOfLine), the status is 1 for such a file; an
# <f>.windows.expected and an <f>.windows.err hold what differs otherwise; no
# mode is checked; and a symbolic link is made a junction, which RuboCop takes
# for one.
rbproj_fresh() {
  rm -rf "$work/proj" && mkdir "$work/proj"
  local m links=()
  if [ "$windows" -eq 1 ]; then
    # Made below: tar and git may make a link a copy or a file.
    while read -r _ _ _ m; do
      links+=("$m")
    done < <(git -C "$1" ls-files -s . | grep '^120000')
  fi
  (cd "$1" && tar cf - ${links[@]+"${links[@]/#/--exclude=./}"} --exclude='*.expected' --exclude='*.status' --exclude='*.err' \
    --exclude='*.untouched' --exclude='*.mode' --exclude='*.inmode' --exclude='*.given' .) | (cd "$work/proj" && tar xf -)
  if [ "$windows" -eq 1 ]; then
    for m in ${links[@]+"${links[@]}"}; do
      MSYS2_ARG_CONV_EXCL='*' cmd.exe /d /c mklink /J "$(cygpath -w "$work/proj/$m")" \
        "$(cygpath -w "$work/proj/$(dirname "$m")/$(git -C "$1" cat-file blob ":./$m")")" > /dev/null
      [ -L "$work/proj/$m" ] || { fail=$((fail + 1)); echo "FAIL $1: no link $m made"; }
    done
    return
  fi
  while IFS= read -r m; do
    m=${m#./}
    chmod "$(cat "$1/$m")" "$work/proj/${m%.inmode}"
  done < <(cd "$1" && find . -name '*.inmode' -type f)
}
# rbproj_mode <f> <label>: the copy's <f> has the mode of <f>.mode, if any.
rbproj_mode() {
  [ -f "$case_dir/$1.mode" ] && [ "$windows" -eq 0 ] || return 0
  local mode
  mode=$(ls -l "$work/proj/$1" | cut -c1-10)
  [ "$mode" = "$(cat "$case_dir/$1.mode")" ] && return 0
  echo "FAIL $2: mode $mode, not $(cat "$case_dir/$1.mode")"
  return 1
}
for case_dir in "$here"/cases/ruby/proj-*/; do
  [ -d "$case_dir" ] || continue
  case_dir=${case_dir%/}
  pname=$(basename "$case_dir")
  if [ -f "$case_dir/walk" ]; then
    rbproj_fresh "$case_dir"
    st=0
    (cd "$work/proj" && limited "$bin" -i . > "$work/log" 2>&1) || st=$?
    ok=1
    if [ -f "$case_dir/count" ] && ! grep -q "^nishfmt: $(cat "$case_dir/count") files," "$work/log"; then
      ok=0
      echo "FAIL ruby/$pname: not $(cat "$case_dir/count") files:"
      tail -1 "$work/log"
    fi
    [ "$st" = "$(cat "$case_dir/walk")" ] || { ok=0; echo "FAIL ruby/$pname: exit status $st, not $(cat "$case_dir/walk")"; }
    while IFS= read -r f; do
      rb_want "$case_dir/$f" "$case_dir/$f.expected"
      cmp -s "$work/proj/$f" "$want" || { ok=0; echo "FAIL ruby/$pname/$f: differs from $f.expected"; diff "$work/proj/$f" "$want" | head -10; }
      rbproj_mode "$f" "ruby/$pname/$f" || ok=0
    done < "$case_dir/sources"
    while IFS= read -r f; do
      f=${f#./}
      grep -qxF "$f" "$case_dir/sources" && continue
      cmp -s "$work/proj/$f" "$case_dir/$f" || { ok=0; echo "FAIL ruby/$pname/$f: changed"; }
    done < <(cd "$work/proj" && find . -type f | sort)
    if [ "$ok" -eq 1 ]; then pass=$((pass + 1)); else fail=$((fail + 1)); fi
    continue
  fi
  while IFS= read -r f; do
    label="ruby/$pname/$f"
    rbproj_fresh "$case_dir"
    real=$(cd "$work/proj" && pwd -P)
    # (Git Bash enters the long path of a temporary directory named by a short one.)
    [ "$windows" -eq 1 ] && real=$(cygpath -m -l "$work/proj")
    st=0
    given=$f
    [ -f "$case_dir/$f.given" ] && given=$(sed "s|\$PROJ|$real|g" "$case_dir/$f.given")
    (cd "$work/proj" && limited "$bin" -i "$given" > /dev/null 2> "$work/err") || st=$?
    ok=1
    want_st=$(cat "$case_dir/$f.status")
    [ "$windows" -eq 1 ] && cmp -s "$case_dir/$f" "$case_dir/$f.expected" && want_st=1
    [ "$st" = "$want_st" ] || { ok=0; echo "FAIL $label: exit status $st, not $want_st"; }
    if [ -f "$case_dir/$f.untouched" ]; then
      reason=$(cat "$case_dir/$f.untouched")
      cmp -s "$work/proj/$f" "$case_dir/$f" || { ok=0; echo "FAIL $label: not left untouched"; }
      grep -qF "nishfmt: skipped $f ($reason)" "$work/err" || { ok=0; echo "FAIL $label: not skipped with the reason in $f.untouched"; head -3 "$work/err"; }
    else
      rb_want "$case_dir/$f" "$case_dir/$f.expected"
      cmp -s "$work/proj/$f" "$want" || { ok=0; echo "FAIL $label: differs from $f.expected"; diff "$work/proj/$f" "$want" | head -10; }
    fi
    grep '^Infinite loop detected' "$work/err" | sort -u > "$work/loops" || true
    want_err=$case_dir/$f.err
    [ "$windows" -eq 1 ] && [ -f "$case_dir/$f.windows.err" ] && want_err=$case_dir/$f.windows.err
    if [ -f "$want_err" ]; then
      sed "s|\$PROJ|$real|g" "$want_err" > "$work/want_loops"
    else
      : > "$work/want_loops"
    fi
    cmp -s "$work/loops" "$work/want_loops" || { ok=0; echo "FAIL $label: errors differ"; diff "$work/loops" "$work/want_loops" | head -5; }
    rbproj_mode "$f" "$label" || ok=0
    if [ "$ok" -eq 1 ]; then pass=$((pass + 1)); else fail=$((fail + 1)); fi
  done < "$case_dir/sources"
done

# Ruby projects only Windows' paths and line endings exercise: each
# tests/cases/ruby/win-<name>/, run as tests/winproj.sh says, on Windows alone.
# Its files must become their .expected, or stay as they are, and the exit
# status must be `status`'s (tools/ruby/genwin.sh writes both from RuboCop).
if [ "$windows" -eq 1 ]; then
  . "$here/winproj.sh"
  for case_dir in "$here"/cases/ruby/win-*/; do
    case_dir=${case_dir%/}
    label=ruby/$(basename "$case_dir")
    winproj_run "$case_dir" "$work/win-scratch" limited "$bin" -i
    ok=1
    # (A skipped file is left as it is and fails the run, as a clean LF one is.)
    grep -q ', skipped 0;' "$work/win-scratch/log" || { ok=0; echo "FAIL $label: skipped a file"; }
    [ "$winproj_st" = "$(cat "$case_dir/status")" ] || { ok=0; echo "FAIL $label: exit status $winproj_st, not $(cat "$case_dir/status")"; }
    while IFS= read -r f; do
      f=${f#./}
      want=$case_dir/$f
      [ -f "$want.expected" ] && want=$want.expected
      cmp -s "$work/win-scratch/p/$f" "$want" || { ok=0; echo "FAIL $label/$f: differs from ${want##*/}"; diff "$work/win-scratch/p/$f" "$want" | cat -A | head -10; }
    done < <(cd "$case_dir" && find . -type f ! -name '*.expected' ! -path ./args ! -path ./drive ! -path ./status | sort)
    if [ "$ok" -eq 1 ]; then pass=$((pass + 1)); else fail=$((fail + 1)); head -5 "$work/win-scratch/log"; fi
  done
fi

# State one file leaves for the next: the files of each
# tests/cases/worker/<name>/ go, in name order, through one worker (-j 1) in
# one run, and each must become its .expected, as it does when formatted alone.
for dir in "$here"/cases/worker/*/; do
  [ -d "$dir" ] || continue
  label="worker/$(basename "$dir")"
  case $windows/$label in 1/worker/dart*) continue ;; esac
  rm -rf "$work/seq" && mkdir "$work/seq"
  files=()
  for src in "$dir"*; do
    case $src in *.expected) continue ;; esac
    cp "$src" "$work/seq/"
    files+=("$work/seq/${src##*/}")
  done
  "$bin" -i -q -j 1 "${files[@]}" > /dev/null 2>&1
  ok=1
  for f in "${files[@]}"; do
    file=${f##*/}
    want=$dir${file%.*}.expected
    case $label in worker/ruby*) rb_want "$dir$file" "$want" ;; esac
    if ! cmp -s "$f" "$want"; then
      ok=0
      echo "FAIL $label: $file differs from ${file%.*}.expected after the files before it"
      diff "$f" "$want" | head -20
    fi
  done
  if [ "$ok" -eq 1 ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
  fi
done

# Unbalanced input is skipped, not mangled.
cp "$here/cases/unbalanced.cpp" "$work/unbalanced.cpp"
"$bin" -i -q "$work/unbalanced.cpp" > /dev/null 2>&1
if cmp -s "$work/unbalanced.cpp" "$here/cases/unbalanced.cpp"; then
  pass=$((pass + 1))
else
  echo "FAIL unbalanced: an unbalanced file was rewritten"
  fail=$((fail + 1))
fi

# Files the reference tool rejects are skipped, not formatted: each
# tests/cases/<lang>/skip_<name>.<ext>, which has no .expected, must be
# reported skipped by -i as not parsing, or, a C++ case named
# skip_never_settles*, as not settling, or, a Ruby case named
# skip_*outgrows*, as outgrowing the work bound (a formatter that crashes on
# it does not count), and left byte for byte as it is, and --check must find
# nothing to change.
for src in "$here"/cases/*/skip_*; do
  [ -f "$src" ] || continue
  file=${src##*/}
  label=${src#"$here"/cases/}
  label=${label%.*}
  if [ "$windows" -eq 1 ]; then
    case $label in dart/*) win_left "$src" "$label"; continue ;; esac
  fi
  cp "$src" "$work/$file"
  msg=$("$bin" -i "$work/$file" 2>&1)
  # (A case named for a file that never settles must say so, and one named
  # for a file whose corrections outgrow the work bound (RB_MAX_WORK in
  # src/ruby/run.ts); any other, that it does not parse.)
  reason="does not parse"
  case $file in
    *never_settles*) reason="does not settle" ;;
    *outgrows*) reason="its corrections outgrow the work bound" ;;
  esac
  case $msg in
    *"nishfmt: skipped $work/$file ($reason)"*) skipped=1 ;;
    *) skipped=0 ;;
  esac
  if [ "$skipped" -eq 1 ] && cmp -s "$work/$file" "$src" && "$bin" --check -q "$work/$file" > /dev/null 2>&1; then
    pass=$((pass + 1))
  else
    echo "FAIL $label: not skipped and left untouched"
    fail=$((fail + 1))
  fi
done

# A file on which a formatter is known to write different code, which the
# check of the code it keeps (src/cpp/samecode.ts) must catch: each
# tests/cases/<lang>/fault_<name>.<ext> must be reported as a formatter fault
# and left byte for byte as it is. Once the formatter is fixed, the case
# becomes an ordinary one with an .expected.
for src in "$here"/cases/*/fault_*; do
  [ -f "$src" ] || continue
  file=${src##*/}
  label=${src#"$here"/cases/}
  label=${label%.*}
  if [ "$windows" -eq 1 ]; then
    case $label in dart/*) win_left "$src" "$label"; continue ;; esac
  fi
  cp "$src" "$work/$file"
  msg=$("$bin" -i "$work/$file" 2>&1)
  case $msg in
    *"nishfmt: skipped $work/$file (formatter fault)"*) faulted=1 ;;
    *) faulted=0 ;;
  esac
  if [ "$faulted" -eq 1 ] && cmp -s "$work/$file" "$src"; then
    pass=$((pass + 1))
  else
    echo "FAIL $label: not caught as a fault and left untouched"
    fail=$((fail + 1))
  fi
done

# A directory is walked whatever its name: a Kotlin case under a package
# directory named like a JSON file (kotest's `io.kotest.assertions.json`),
# formatted by -i on the tree above it, must become its .expected.
mkdir -p "$work/walk/io.example.json"
cp "$here/cases/kotlin/type_two_modifier_lists.kt" "$work/walk/io.example.json/T.kt"
"$bin" -i -q "$work/walk" > /dev/null 2>&1
if cmp -s "$work/walk/io.example.json/T.kt" "$here/cases/kotlin/type_two_modifier_lists.expected"; then
  pass=$((pass + 1))
else
  echo "FAIL walk-dotted-dir: a file under io.example.json/ was not formatted"
  fail=$((fail + 1))
fi

# --info prints a header and one row per language --help lists, each with
# the reference tool and version --help gives it.
info=$("$bin" --info 2>&1)
st=$?
ok=1
[ "$st" -eq 0 ] || { ok=0; echo "FAIL info: exit status $st"; }
langs=0
while IFS= read -r line; do
  langs=$((langs + 1))
  lang=${line#  }
  lang=${lang%% (*}
  ref=$(printf '%s\n' "$line" | sed -E 's/^  [^)]*\) +//; s/,.*//')
  want=$(printf '%-10s%-26s' "$lang" "$ref")
  found=0
  while IFS= read -r row; do
    [[ $row == "$want"?* ]] && found=1
  done <<< "$info"
  [ "$found" -eq 1 ] || { ok=0; echo "FAIL info: no row \"$want...\""; }
done < <("$bin" --help | grep -E '^  [A-Z][^ ]* \(')
[ "$langs" -eq 8 ] || { ok=0; echo "FAIL info: --help lists $langs languages, not 8"; }
[ "$(printf '%s\n' "$info" | wc -l | tr -d ' ')" -eq 9 ] || { ok=0; echo "FAIL info: not a header and 8 rows"; }
if [ "$ok" -eq 1 ]; then
  pass=$((pass + 1))
else
  printf '%s\n' "$info" | head -10
  fail=$((fail + 1))
fi

# `// nishfmt off` keeps a region verbatim (clang-format has no such pragma).
printf 'int   a=1;\n// nishfmt off\nint   b =  2 ;\n// nishfmt on\nint   c=3;\n' > "$work/off.cpp"
printf 'int a = 1;\n// nishfmt off\nint   b =  2 ;\n// nishfmt on\nint c = 3;\n' > "$work/off.expected"
if "$bin" "$work/off.cpp" | cmp -s - "$work/off.expected"; then
  pass=$((pass + 1))
else
  echo "FAIL nishfmt-off: region not kept verbatim"
  "$bin" "$work/off.cpp" | diff - "$work/off.expected"
  fail=$((fail + 1))
fi

# A file a formatter panics on takes down only the worker formatting it: the
# rest of its chunk is still formatted, the file is left untouched and counted
# as skipped (and crashed), and the run prints its summary with the exit
# status it would have had. No formatter panics on any input (every module but
# src/main.ts is held to no panic), so the worker is taken down on purpose:
# NISHFMT_TEST_CRASH=.cs makes it panic on each file whose path ends in .cs,
# before formatting it. The other files are Rust.
crash_src='class S { string e {= $"x"; }\n'
good_src='fn  main( ) { let x=1; }\n'
good_out='fn main() {\n    let x = 1;\n}\n'
printf "$good_out" > "$work/good.expected"
# crash_tree <dir> <good files>: a.cs and g05z.cs panic, g01.rs ... format.
crash_tree() {
  rm -rf "$1" && mkdir -p "$1"
  printf "$crash_src" > "$1/a.cs"
  printf "$crash_src" > "$1/g05z.cs"
  for i in $(seq -w 1 "$2"); do printf "$good_src" > "$1/g$i.rs"; done
}
# crash_check <label> <dir> <good files> <stderr> <exit> <want exit> <want summary>
crash_check() {
  local ok=1 f
  case $4 in *"nishfmt: skipped $2/a.cs (formatter crashed)"*) ;; *) ok=0; echo "FAIL $1: no crash reported for a.cs" ;; esac
  case $4 in *"nishfmt: skipped $2/g05z.cs (formatter crashed)"*) ;; *) ok=0; echo "FAIL $1: no crash reported for g05z.cs" ;; esac
  case $4 in *"$7"*) ;; *) ok=0; echo "FAIL $1: no summary \"$7\"" ;; esac
  [ "$5" -eq "$6" ] || { ok=0; echo "FAIL $1: exit $5, want $6"; }
  for f in a g05z; do
    printf "$crash_src" | cmp -s - "$2/$f.cs" || { ok=0; echo "FAIL $1: $f.cs was rewritten"; }
  done
  local bad=0 want=$work/good.expected
  [ "$6" -eq 1 ] && { want=$work/good.src; printf "$good_src" > "$want"; }
  for i in $(seq -w 1 "$3"); do
    cmp -s "$2/g$i.rs" "$want" || bad=$((bad + 1))
  done
  [ "$bad" -eq 0 ] || { ok=0; echo "FAIL $1: $bad of the $3 other files not as expected"; }
  if [ "$ok" -eq 1 ]; then
    pass=$((pass + 1))
  else
    echo "$4" | head -20
    fail=$((fail + 1))
  fi
}
# Few files (one worker, one chunk) and many (chunks, several workers).
for run in "8 -i" "70 -i -j 1" "70 -i -j 3" "8 --check" "70 --check -j 2"; do
  set -- $run
  n=$1
  shift
  d=$work/crash
  crash_tree "$d" "$n"
  msg=$(NISHFMT_TEST_CRASH=.cs "$bin" "$@" "$d" 2>&1)
  st=$?
  want=0 verb=reformatted
  [ "$1" = --check ] && want=1 verb="would reformat"
  crash_check "crash ($run)" "$d" "$n" "$msg" "$st" "$want" \
    "nishfmt: $((n + 2)) files, $verb $n, skipped 2 (2 crashed);"
done
# One file to stdout: printed as it is.
printf "$crash_src" > "$work/crash1.cs"
out=$(NISHFMT_TEST_CRASH=.cs "$bin" "$work/crash1.cs" 2> "$work/err")
st=$?
if [ "$st" -eq 0 ] && [ "$out" = "$(printf "$crash_src")" ] && grep -qF "skipped $work/crash1.cs (formatter crashed)" "$work/err"; then
  pass=$((pass + 1))
else
  echo "FAIL crash (stdout): exit $st, $(cat "$work/err" | head -5)"
  fail=$((fail + 1))
fi

# A file whose formatter faults (src/core/fault.ts) is a nishfmt bug, as a
# crash is: it is left untouched, reported as `formatter fault` even under -q
# and to stdout, and counted as skipped (and faulted). No input is known to
# fault a formatter, so NISHFMT_TEST_FAULT=_fault.rs faults each file whose
# path ends with it, after its formatter ran. Those files would format
# (good_src), so a binary that ignores the fault rewrites them.
# fault_tree <dir> <good files>: a_fault.rs and g05_fault.rs fault, g01.rs ... format.
fault_tree() {
  rm -rf "$1" && mkdir -p "$1"
  printf "$good_src" > "$1/a_fault.rs"
  printf "$good_src" > "$1/g05_fault.rs"
  for i in $(seq -w 1 "$2"); do printf "$good_src" > "$1/g$i.rs"; done
}
# fault_check <label> <dir> <good files> <stderr> <exit> <want exit> <want summary or "">
fault_check() {
  local ok=1 f
  for f in a_fault g05_fault; do
    case $4 in *"nishfmt: skipped $2/$f.rs (formatter fault)"*) ;; *) ok=0; echo "FAIL $1: no fault reported for $f.rs" ;; esac
    printf "$good_src" | cmp -s - "$2/$f.rs" || { ok=0; echo "FAIL $1: $f.rs was rewritten"; }
  done
  if [ -n "$7" ]; then
    case $4 in *"$7"*) ;; *) ok=0; echo "FAIL $1: no summary \"$7\"" ;; esac
  fi
  [ "$5" -eq "$6" ] || { ok=0; echo "FAIL $1: exit $5, want $6"; }
  local bad=0 want=$work/good.expected
  [ "$6" -eq 1 ] && { want=$work/good.src; printf "$good_src" > "$want"; }
  for i in $(seq -w 1 "$3"); do
    cmp -s "$2/g$i.rs" "$want" || bad=$((bad + 1))
  done
  [ "$bad" -eq 0 ] || { ok=0; echo "FAIL $1: $bad of the $3 other files not as expected"; }
  if [ "$ok" -eq 1 ]; then
    pass=$((pass + 1))
  else
    echo "$4" | head -20
    fail=$((fail + 1))
  fi
}
for run in "8 -i" "70 -i -j 3" "8 --check" "8 -i -q"; do
  set -- $run
  n=$1
  shift
  d=$work/fault
  fault_tree "$d" "$n"
  msg=$(NISHFMT_TEST_FAULT=_fault.rs "$bin" "$@" "$d" 2>&1)
  st=$?
  want=0 verb=reformatted summary=
  [ "$1" = --check ] && want=1 verb="would reformat"
  [ "${2:-}" = -q ] || summary="nishfmt: $((n + 2)) files, $verb $n, skipped 2 (2 faulted);"
  fault_check "fault ($run)" "$d" "$n" "$msg" "$st" "$want" "$summary"
done
# A crash and a fault in one run: both counted.
d=$work/fault
fault_tree "$d" 8
printf "$crash_src" > "$d/a.cs"
msg=$(NISHFMT_TEST_CRASH=.cs NISHFMT_TEST_FAULT=_fault.rs "$bin" -i "$d" 2>&1)
st=$?
fault_check "fault and crash" "$d" 8 "$msg" "$st" 0 "nishfmt: 11 files, reformatted 8, skipped 3 (1 crashed, 2 faulted);"
# One file to stdout: printed as it is, the fault on stderr.
printf "$good_src" > "$work/one_fault.rs"
out=$(NISHFMT_TEST_FAULT=_fault.rs "$bin" "$work/one_fault.rs" 2> "$work/err")
st=$?
if [ "$st" -eq 0 ] && [ "$out" = "$(printf "$good_src")" ] && grep -qF "skipped $work/one_fault.rs (formatter fault)" "$work/err"; then
  pass=$((pass + 1))
else
  echo "FAIL fault (stdout): exit $st, $(cat "$work/err" | head -5)"
  fail=$((fail + 1))
fi

# The Ruby parameters one file's configuration sets must not reach the next
# file a worker formats: in each tests/cases/worker/ruby-params-<name>/, the
# files named a_* go below the case's .rubocop.yml and the others below one
# that sets only TargetRubyVersion 3.3, and all go, in name order, through
# one worker (-j 1) in one run, which must skip none of them and exit 0, as
# `rubocop -a` does on each: an offense a parameter's value decides would
# fail it. Each input is its .expected, which a parameter leaked from an
# earlier file changes (the loop over tests/cases/worker/ above, with no
# configuration, skips them). Files padding the run after them, 15 for each
# of the case's, make the case's files the worker's first claim (a sixteenth
# of the list, chunkEnd in src/main.ts), so that they share one batch and
# its Ruby engine, as a project's files do. (On Windows each file has CRLF line
# endings, without which it fails the run.)
rb_crlf() {
  if [ "$windows" -eq 1 ]; then sed 's/\r*$/\r/'; else cat; fi
}
for dir in "$here"/cases/worker/ruby-params-*/; do
  [ -d "$dir" ] || continue
  label="worker/$(basename "$dir") (configured)"
  rm -rf "$work/rbseq" && mkdir -p "$work/rbseq/cfg" "$work/rbseq/def"
  cp "$dir.rubocop.yml" "$work/rbseq/cfg/"
  printf 'AllCops:\n  TargetRubyVersion: 3.3\n' > "$work/rbseq/def/.rubocop.yml"
  files=()
  for src in "$dir"*.rb; do
    file=${src##*/}
    case $file in a_*) sub=cfg ;; *) sub=def ;; esac
    rb_crlf < "$src" > "$work/rbseq/$sub/$file"
    files+=("$work/rbseq/$sub/$file")
  done
  pads=()
  for ((p = ${#files[@]}; p < 16 * ${#files[@]}; p++)); do
    printf '# frozen_string_literal: true\n\nputs %d\n' "$p" | rb_crlf > "$work/rbseq/def/zz_pad_$p.rb"
    pads+=("$work/rbseq/def/zz_pad_$p.rb")
  done
  st=0
  "$bin" -i -j 1 "${files[@]}" "${pads[@]}" > "$work/rbseq.log" 2>&1 || st=$?
  ok=1
  if [ "$st" -ne 0 ]; then
    ok=0
    echo "FAIL $label: exit status $st, not 0"
    head -5 "$work/rbseq.log"
  fi
  if grep -q 'skipped [1-9]' "$work/rbseq.log"; then
    ok=0
    echo "FAIL $label: a file was skipped"
    grep 'skipped' "$work/rbseq.log" | head -5
  fi
  for f in "${files[@]}"; do
    file=${f##*/}
    rb_crlf < "$dir${file%.*}.expected" > "$work/rbseq.want"
    if ! cmp -s "$f" "$work/rbseq.want"; then
      ok=0
      echo "FAIL $label: $file differs from ${file%.*}.expected after the files before it"
      diff "$f" "$work/rbseq.want" | head -20
    fi
  done
  if [ "$ok" -eq 1 ]; then pass=$((pass + 1)); else fail=$((fail + 1)); fi
done

# docs/ruby-config.md's tables of followed parameters name exactly the keys
# src/ruby/cfg_accept.ts accepts.
if node "$here/../scripts/check-ruby-config-doc.mjs"; then
  pass=$((pass + 1))
else
  echo "FAIL docs/ruby-config.md: its parameter tables differ from src/ruby/cfg_accept.ts"
  fail=$((fail + 1))
fi

# Memory grows with the file, not with its square: nothing a formatter
# allocates for a file is freed before the file is done, so a list or a text
# copied per element shows as gigabytes on a long file. In
# tests/cases/memory/<lang>/<name>.<ext>, and in its .expected (the reference
# tool's output), what lies between the lines `@begin` and `@end` (`@inline`
# repeats it with no line break; neither: the whole file) is repeated <n> times,
# `@` standing for the copy's number. The one must format to the other with no
# process holding more than <MiB> resident. Python reads that from getrusage,
# which counts the workers too (`ulimit` cannot: nish reserves 15 GiB of
# addresses as it starts). Linux only: elsewhere the figure is in other units,
# or absent.
repeated() {
  awk -v n="$2" '
    function emit(t, i, nl) {
      gsub(/@/, i, t)
      # A blank line is held until a line follows it, so none ends the file.
      if (t == "") { blank = blank "\n"; return }
      printf "%s%s%s", blank, t, nl
      blank = ""
    }
    $0 == "@begin" || $0 == "@inline" { a = NR; inline = $0 == "@inline"; next }
    $0 == "@end" { b = NR; next }
    { line[NR] = $0 }
    END {
      if (!b) { a = 0; b = NR + 1 }
      for (j = 1; j < a; j++) emit(line[j], 0, inline && j == a - 1 ? "" : "\n")
      for (i = 0; i < n; i++)
        for (j = a + 1; j < b; j++) emit(line[j], i, inline ? "" : "\n")
      for (j = b + 1; j <= NR; j++) emit(line[j], 0, "\n")
    }' "$1"
}
# in_memory <lang>/<name>.<ext> <n> <MiB>
in_memory() {
  local unit=$here/cases/memory/$1 big=$work/memory.${1##*.}
  repeated "$unit" "$2" > "$big"
  repeated "${unit%.*}.expected" "$2" > "$work/memory.expected"
  local st=0 peak
  peak=$(limited python3 -c '
import resource, subprocess, sys
with open(sys.argv[3], "wb") as out:
    st = subprocess.call(sys.argv[1:3], stdout=out)
print(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss // 1024)
sys.exit(st)' "$bin" "$big" "$work/out") || st=$?
  # A Ruby file may exit 1, as above.
  [ "${1##*.}" = rb ] && [ "$st" -eq 1 ] && st=0
  if [ "$st" -eq 0 ] && cmp -s "$work/out" "$work/memory.expected" && [ "${peak:-$3}" -lt "$3" ]; then
    pass=$((pass + 1))
  else
    echo "FAIL memory/$1, $2 copies: exit $st, ${peak:-?} MiB resident (under $3 wanted)"
    diff "$work/out" "$work/memory.expected" | head -10
    fail=$((fail + 1))
  fi
}
if [ "$(uname -s)" = Linux ]; then
  in_memory java/javadoc.java 3000 300
  in_memory kotlin/kdoc.kt 2500 300
  in_memory ruby/accessors.rb 400 200
  in_memory ruby/chain.rb 2000 100
  in_memory ruby/escapes.rb 3000 300
  in_memory ruby/keys.rb 5000 300
  in_memory ruby/locals.rb 5000 400
  in_memory ruby/methods.rb 2100 400
  in_memory rust/binary.rs 4000 300
  in_memory rust/chain.rs 6000 300
  in_memory rust/else_if.rs 6000 300
  in_memory swift/doc.swift 2500 300
  in_memory swift/functions.swift 1200 300
fi

# src/ruby/cfgregexp.ts against Ruby 3.3's Regexp#match?, as
# tools/ruby/regexp/gen.rb recorded it (CI has no Ruby): the checker is built
# with the compiler build.sh uses, and any mismatch fails the case.
nish=${NISH:-}
if [ -z "$nish" ]; then
  if [ -x "$here/../.nish/bin/nish" ]; then nish=$here/../.nish/bin/nish; else nish=nish; fi
fi
if [ "$windows" -eq 1 ]; then
  : # no nish compiler on the Windows runner
elif ! (cd "$here/.." && "$nish" tools/ruby/regexp/check.ts --allow-panics --link "$work/rxcheck") > "$work/rxbuild" 2>&1; then
  echo "FAIL ruby regexp oracle: the checker does not build"
  tail -20 "$work/rxbuild"
  fail=$((fail + 1))
elif limited "$work/rxcheck" "$here/../tools/ruby/regexp/cases.txt" > "$work/rxout"; then
  pass=$((pass + 1))
else
  echo "FAIL ruby regexp oracle"
  head -20 "$work/rxout"
  fail=$((fail + 1))
fi

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
