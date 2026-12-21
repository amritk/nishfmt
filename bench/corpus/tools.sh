#!/usr/bin/env bash
# Installs the reference tools docs/benchmarks.md names ("Reference tools")
# into $TOOLS (default bench/work/tools), at the pinned versions, and writes
# $TOOLS/env.sh, which puts them where mk.sh and tools/<lang>/mk*.sh look:
#
#   bash bench/corpus/tools.sh cpp rust     # or java, kt, rb, swift, dart, cs
#   . bench/work/tools/env.sh
#
# The runtimes come from the machine: JDK 21 (java, kt), Ruby 3.3 (rb),
# .NET 10 (cs), rustup (rust) and Python 3 (cpp), at the patch levels that
# page names. Each download is checked against its SHA-256, and each tool
# against the version it prints, so a corpus built with the wrong one fails
# here rather than in a comparison. gate.sh hashes the versions below into
# the corpus cache key: a version changed there rebuilds every reference.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
TOOLS=${TOOLS:-$here/../work/tools}
mkdir -p "$TOOLS/bin" && TOOLS=$(cd "$TOOLS" && pwd)

# versions: begin. gate.sh hashes these lines into the corpus cache key.
CLANG_FORMAT=23.1.5
GJF=2.0.0
GJF_SHA256=c78feb48c549fa7114b7ea11db3b456808f7b371ffe84e6643a44dd2f9588639
KTFMT=0.65
KTFMT_SHA256=aba9753b6ab387926179ab7318ba8e0c33dad483ebc72f633e79522265b15214
RUBOCOP=1.92.3
RUBOCOP_GEMS=("ast 2.4.3" "json 3.3.1" "language_server-protocol 3.17.0.6" "lint_roller 1.1.0"
  "parallel 2.3.0" "parser 3.3.14.0" "prism 2.3.0" "racc 1.8.1" "rainbow 3.1.1"
  "regexp_parser 2.13.4" "rubocop-ast 1.54.0" "ruby-progressbar 1.13.0"
  "unicode-emoji 4.3.0" "unicode-display_width 3.3.0" "rubocop $RUBOCOP")
SWIFTFORMAT=0.64.7
SWIFTFORMAT_SHA256=819aea026e1c630f46b234ed84481e56d9eb3cfe7024cd51b1af55169c8e13bb
RUST=1.100.1
RUSTFMT=1.11.0
DART=3.14.1
DART_SHA256=759bed01e0aeb50e1a0b0a19474ba5c80c6087ce1d37b3214e475c81a44430e8
CSHARPIER=1.4.0
# versions: end

say() { echo "tools.sh: $*" >&2; }
die() { say "$*"; exit 1; }

# fetch <url> <sha256> <file>: downloads once, and always checks the hash.
fetch() {
  [ -f "$3" ] || curl -fsSL --retry 3 -o "$3.part" "$1" && { [ -f "$3" ] || mv "$3.part" "$3"; }
  echo "$2  $3" | sha256sum -c --quiet - || { rm -f "$3"; die "$3: SHA-256 is not $2"; }
}

# want <expected> <command...>: the command's first output line holds <expected>.
want() {
  local exp=$1 got
  shift
  got=$("$@" 2>&1 | grep -v '^Picked up' | head -1) || true
  case $got in *"$exp"*) say "$* -> $got" ;; *) die "$*: wanted $exp, got '$got'" ;; esac
}

# The lines env.sh holds; each language adds its own once.
env_line() { grep -qxF "$1" "$TOOLS/env.sh" 2>/dev/null || echo "$1" >> "$TOOLS/env.sh"; }
env_line "export PATH=\"$TOOLS/bin:\$PATH\""

java_jar() { # java_jar <name> <url> <sha256> <var>
  fetch "$2" "$3" "$TOOLS/$1"
  env_line "export $4=\"$TOOLS/$1\""
}

for lang in "$@"; do
  case $lang in
    cpp)
      [ -x "$TOOLS/venv/bin/clang-format" ] || {
        python3 -m venv "$TOOLS/venv"
        "$TOOLS/venv/bin/pip" install -q "clang-format==$CLANG_FORMAT"
      }
      ln -sf "$TOOLS/venv/bin/clang-format" "$TOOLS/bin/clang-format"
      want "version $CLANG_FORMAT" "$TOOLS/bin/clang-format" --version ;;
    java)
      java_jar "google-java-format-$GJF-all-deps.jar" \
        "https://github.com/google/google-java-format/releases/download/v$GJF/google-java-format-$GJF-all-deps.jar" \
        "$GJF_SHA256" GJF
      want 'version "21.' java -version
      want "Version $GJF" java -jar "$TOOLS/google-java-format-$GJF-all-deps.jar" --version ;;
    kt)
      java_jar "ktfmt-$KTFMT-with-dependencies.jar" \
        "https://github.com/facebook/ktfmt/releases/download/v$KTFMT/ktfmt-$KTFMT-with-dependencies.jar" \
        "$KTFMT_SHA256" KTFMT
      want 'version "21.' java -version ;;
    rb)
      want "ruby 3.3." ruby -v
      # RuboCop's version does not pin its dependencies (rubocop-ast and
      # parser decide what it reads), so every gem is installed at the
      # version the corpus was built with, and none is resolved.
      [ -x "$TOOLS/bin/rubocop" ] || for g in "${RUBOCOP_GEMS[@]}"; do
        gem install -q --no-document --ignore-dependencies --install-dir "$TOOLS/gems" \
          --bindir "$TOOLS/bin" "${g% *}" -v "${g#* }" >&2
      done
      env_line "export GEM_PATH=\"$TOOLS/gems\${GEM_PATH:+:\$GEM_PATH}\""
      GEM_PATH="$TOOLS/gems" want "$RUBOCOP" "$TOOLS/bin/rubocop" -v ;;
    swift)
      fetch "https://github.com/nicklockwood/SwiftFormat/releases/download/$SWIFTFORMAT/swiftformat_linux.zip" \
        "$SWIFTFORMAT_SHA256" "$TOOLS/swiftformat_linux.zip"
      [ -x "$TOOLS/bin/swiftformat" ] || {
        unzip -o -q "$TOOLS/swiftformat_linux.zip" -d "$TOOLS/swiftformat"
        chmod +x "$TOOLS/swiftformat/swiftformat_linux"
        ln -sf "$TOOLS/swiftformat/swiftformat_linux" "$TOOLS/bin/swiftformat"
      }
      env_line "export SWIFTFORMAT=\"$TOOLS/bin/swiftformat\""
      want "$SWIFTFORMAT" "$TOOLS/bin/swiftformat" --version ;;
    rust)
      rustup toolchain install "$RUST" --profile minimal --component rustfmt >&2
      env_line "export RUSTFMT=\"rustfmt +$RUST\""
      want "rustfmt $RUSTFMT" rustfmt "+$RUST" --version ;;
    dart)
      fetch "https://storage.googleapis.com/dart-archive/channels/stable/release/$DART/sdk/dartsdk-linux-x64-release.zip" \
        "$DART_SHA256" "$TOOLS/dartsdk-$DART.zip"
      [ -x "$TOOLS/dart-sdk/bin/dart" ] || unzip -o -q "$TOOLS/dartsdk-$DART.zip" -d "$TOOLS"
      env_line "export DART=\"$TOOLS/dart-sdk/bin/dart\""
      want "Dart SDK version: $DART" "$TOOLS/dart-sdk/bin/dart" --version ;;
    cs)
      # The SDK may be a newer one (the runner image ships 11); CSharpier runs on the 10 runtime.
      want "Microsoft.NETCore.App 10.0." sh -c "dotnet --list-runtimes | grep '^Microsoft.NETCore.App 10\\.0\\.' | tail -1"
      [ -x "$TOOLS/bin/csharpier" ] ||
        dotnet tool install csharpier --version "$CSHARPIER" --tool-path "$TOOLS/bin" >&2
      env_line "export CSHARPIER=\"$TOOLS/bin/csharpier\""
      want "$CSHARPIER" "$TOOLS/bin/csharpier" --version ;;
    *) die "unknown language $lang (cpp java kt rb swift rust dart cs)" ;;
  esac
done
say "wrote $TOOLS/env.sh"
