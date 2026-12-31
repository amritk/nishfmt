# nishfmt

nishfmt is not a formatter for Nish code. It is one fast native formatter for
C++, Java, Kotlin, Ruby, Swift, Rust, Dart and C#, written in Nish. For each
language it matches one reference formatter byte for byte (clang-format,
google-java-format, ktfmt, RuboCop, SwiftFormat, rustfmt, `dart format` and
CSharpier), and it is 4 to 76 times faster than that formatter, depending on
the language and the number of cores. It uses each tool's default settings
(for Kotlin, ktfmt's `--kotlinlang-style`; for C#, CRLF line endings) and
reads no style configuration, except the language version and page width
Dart takes from the project and the `.rubocop.yml` RuboCop reads for each
Ruby file; see [Settings](#settings).

nishfmt is written in [Nish](https://github.com/amritk/nish), a static subset
of TypeScript compiled ahead of time to a native binary. Each formatter
except C++ is a port of its reference tool, translated into Nish; the C++
formatter is a rewrite that makes clang-format's decisions. A file nishfmt
cannot format exactly as the reference tool would is left untouched.

## Languages and speed

Times are for formatting each corpus in place, on a 4-core container and
pinned to one core:

| Language | Matches | Identical | Reference tool, 4 cores / 1 core | nishfmt, 4 cores / 1 core |
| --- | --- | ---: | ---: | ---: |
| C++ | clang-format 23.1.5, `{BasedOnStyle: LLVM, ColumnLimit: 120}` | 99.9% of 10,341 | 90.9 s / 230.5 s | **14.0 s / 58.3 s** |
| Java | google-java-format 2.0.0 | 100% of 7,627 | 39.4 s / 143.5 s | **2.46 s / 9.13 s** |
| Kotlin | ktfmt 0.65, `--kotlinlang-style` | 100% of 9,602 | 130.0 s / 407.1 s | **2.99 s / 11.0 s** |
| C# | CSharpier 1.4.0, default options except `end_of_line = crlf` | 100% of 13,988 | 49.0 s / 126.6 s | **2.17 s / 7.63 s** |
| Dart, tall style | `dart format` 3.14.1 | 100% of 10,313 | 58.9 s / 62.8 s | **2.50 s / 9.10 s** |
| Dart, short style (below 3.7) | `dart format` 3.14.1 | 100% of 8,218 | 23.0 s / 23.6 s | **1.41 s / 4.91 s** |
| Swift | SwiftFormat 0.64.7, default rules | 100% of 6,707 | 208.6 s / 713.1 s | **7.78 s / 31.2 s** |
| Rust | rustfmt 1.11.0, edition 2024, `style_edition = "2024"`, `max_width = 120` | 99.99% of 8,321 | 21.1 s / 50.3 s | **2.09 s / 7.86 s** |
| Ruby | `rubocop -a` 1.92.3, default config, `TargetRubyVersion: 3.3` | 99.7% of 1,999 | 243.7 s / 254.7 s | **2.96 s / 10.8 s** |

- **Identical** is the share of the corpus files the reference tool accepts
  that nishfmt formats byte for byte as it does; the exact counts, and those
  on a second corpus of other repositories, are in
  [Benchmarks](docs/benchmarks.md#corpus-results). clang-format is not
  always stable on its own output, so a CI check (`clang-format --dry-run
  --Werror`, one run) can fail on a file clang-format itself just formatted.
  nishfmt formats C++ again until its output stops changing, and the C++
  reference is clang-format's settled output, its own output rerun until it
  stops changing; 10,341 of the corpus's 10,343 files settle. Of the files
  nishfmt formats, 6 fail a clang-format check
  ([Benchmarks](docs/benchmarks.md#c-one-run-and-the-settled-output)).
  Times cover the whole corpus directory, including the few files the
  reference rejects.
- Every row was measured on one otherwise idle 4-core x86_64 container on
  2026-11-25, with `bench/corpus/time.sh`: one core is `taskset -c 0`, with
  `-j 1` for nishfmt; nishfmt's times are the median of five runs, the
  reference tools' one run each, google-java-format and ktfmt on JDK 21.
  The Rust row was timed with rustfmt 1.10.0, before the move to 1.11.0. On
  another 4-core container (2.1 GHz) on 2026-12-08, rustfmt 1.11.0 took
  11.7 s / 45.9 s and nishfmt 2.50 s / 8.09 s.
- How the reference tools ran: clang-format 50 files a process; one
  google-java-format JVM over all files; ktfmt with `--kotlinlang-style`, 300
  files a process; rustfmt 100 files a process; RuboCop with `--parallel`;
  SwiftFormat, `dart format` and CSharpier (on .NET 10, with `--no-cache`)
  over the directory.
- nishfmt picks the language from the file name: `.cpp .cc .cxx .hpp .hh
  .hxx .h`, `.java`, `.kt .kts`, `.cs`, `.dart`, `.swift`, `.rs`, and
  for Ruby, the files RuboCop's own walk picks (its `AllCops` `Include` and
  `Exclude`, `.rb`, `Gemfile`, `.gemspec`, ... by default), and a `.rbi` file
  or a file with a Ruby shebang named on the command line.

[Benchmarks](docs/benchmarks.md) says how each corpus was built and how to
rerun every number.

## Settings

nishfmt formats each language the way its reference tool does at one fixed
setting: the tool's defaults, except for Kotlin, which follows ktfmt's
`--kotlinlang-style` rather than its default (Meta) style, and C#, below.
It reads no style configuration:
`.clang-format`, `rustfmt.toml`, `.swiftformat`, `.csharpierrc` and
`.editorconfig` are all ignored. The exceptions are Dart, whose language
version and page width `dart format` takes from the project, and Ruby, which
reads `.rubocop.yml` (both below).

- **Java, Swift:** the tool's defaults: google-java-format's Google
  style and SwiftFormat's default rules. google-java-format 2.0.0 runs as on
  JDK 21, with its cleanups on (redundant semicolons, `@Foo()`, `(x) ->`);
  there `///` is a line comment, not Markdown javadoc (that needs JDK 23).
- **Kotlin:** ktfmt's `--kotlinlang-style` (`Formatter.KOTLINLANG_FORMAT`,
  the [Kotlin coding conventions](https://kotlinlang.org/docs/coding-conventions.html)):
  4-space blocks, 4-space continuations, 100 columns, and trailing commas
  managed in full, removed where a list fits on one line and added where it
  does not. There is no option for ktfmt's default (Meta) or Google style.
- **Rust:** rustfmt with three settings, as
  `rustfmt --edition 2024 --config style_edition=2024,max_width=120`
  formats (everything else, such as the width heuristics derived from
  `max_width`, at its default):

  ```toml
  edition = "2024"
  style_edition = "2024"
  max_width = 120
  ```
- **C#:** CSharpier's default options, except that every line break is CRLF
  whatever the input's line endings are, as CSharpier writes under this
  `.editorconfig`:

  ```ini
  root = true
  [*]
  indent_style = space
  [*.cs]
  indent_size = 4
  tab_width = 4
  end_of_line = crlf
  insert_final_newline = true
  ```

  Only `end_of_line` differs from CSharpier's defaults. Line breaks that
  CSharpier copies from the source as they are (disabled `#if` text, an
  interpolated string whose holes span lines) keep their endings.
- **Dart:** `dart format`'s defaults, and the project around each file as
  `dart format` reads it: the language version, which picks the style, comes
  from the file's `// @dart=` comment, else its package in the nearest
  `.dart_tool/package_config.json`, else 3.13 (the newest dart_style knows);
  `pubspec.yaml` is not read. The page width comes from `// dart format
  width=N` (tall style), else `formatter: page_width` in the nearest
  `analysis_options.yaml` (with its includes), else 80. Where `dart format`
  would warn and fall back or reject the file (syntax its language version
  does not enable), or a project file is beyond nishfmt's reader, or
  `trailing_commas: preserve` is set, the file is left untouched, and the
  skip message says which project file stopped it, and why. An `include: package:...` in
  `analysis_options.yaml` is one: it resolves only through
  `.dart_tool/package_config.json`, so run `dart pub get` first.
- **Ruby:** `rubocop -a`, with the configuration RuboCop reads for each
  file, and directive comments that opt a cop in. nishfmt matches RuboCop
  for Ruby 3.3 and the cops RuboCop enables by default;
  [docs/ruby-config.md](docs/ruby-config.md) lists exactly what it follows
  in a `.rubocop.yml`, what it ignores, and why. A directory is walked as
  RuboCop walks it (its `AllCops` `Include` and `Exclude`, hidden
  directories, Ruby shebangs; `.gitignore` is not read). A file whose
  configuration asks for more is left untouched with `skipped <path>
  (unsupported configuration: ...)`, and fails the run, as a file RuboCop
  would format differently. Where
  `rubocop -a` reports an error, nishfmt prints the same line (`Infinite
  loop detected in ...`) and leaves the file as RuboCop does; a file that
  does not parse is left untouched with `<path>: F: Lint/Syntax: the source
  does not parse` on stderr (RuboCop's own line also gives the position and
  the parser's message), and
  `Lint/ScriptPermission`'s `chmod +x` is made in `-i` mode.
- **C++:** the one exception. clang-format's own default is LLVM style at 80
  columns; nishfmt uses LLVM style at 120, and `--width` and `--indent`
  change the column limit and indent width.

A project whose own configuration changes its formatter's output will see
nishfmt differ from that formatter there.

## Install

nishfmt is one native binary, for Linux and macOS on x86_64 and arm64, and
Windows on x86_64. On Linux and macOS, install it with the script each
release attaches:

```bash
curl -fsSL https://github.com/amritk/nishfmt/releases/latest/download/install.sh | sh
```

It downloads the release tarball for your machine, checks it against the
release's `SHA256SUMS` (and, when the GitHub CLI is installed and signed in,
its build provenance attestation) before unpacking it into `~/.nishfmt`, and
puts `~/.nishfmt/bin` on your `PATH` in your shell's startup file. Run it
again to upgrade. `sh install.sh --help` has the options: a version to
install (`sh -s 0.3.0` after the pipe), `--dir` (or `NISHFMT_INSTALL`),
`--no-modify-path` and `--uninstall`.

Or install it from npm, which picks the binary for your machine, Windows
included:

```bash
npm install -g @amritk/nishfmt
```

Each [release](https://github.com/amritk/nishfmt/releases) also attaches the
tarballs themselves (a zip for Windows), with `SHA256SUMS` and signed build
provenance: unpack one and put its `bin/nishfmt` (`bin\nishfmt.exe`) on your
`PATH`.

To build from source you need clang and lld from LLVM 15 or newer (CI uses
18) and Node 22 for the scripts:

```bash
bash scripts/fetch-nish.sh   # the pinned Nish compiler, into .nish/
npm ci
npm run build                # dist/nishfmt
```

The same Linux machine builds the Windows x86_64 executable, with mingw-w64
(`sudo apt-get install gcc-mingw-w64-x86-64` on Debian and Ubuntu):

```bash
NISHFMT_TARGET=x86_64-w64-windows-gnu bash build.sh dist/nishfmt.exe
```

On Windows, nishfmt formats C++, Java, Kotlin, Ruby, Swift, Rust and C#; it
leaves Dart files untouched (skipped, `Dart is not formatted on Windows
yet`), since it does not yet find their project configuration (the package
config and `analysis_options.yaml`) by Windows paths.

Ruby is formatted there as `rubocop -a` formats it on Windows, which differs
from other systems in its line endings: a file it changes is written with
CRLF throughout, and a file with LF line endings that needs no other change
is left as it is but fails the run (Layout/EndOfLine, whose default style is
the system's own). To keep LF files in a repository checked out on Windows
from failing, turn that cop off in `.rubocop.yml`
([docs/ruby-config.md](docs/ruby-config.md#windows)).

## Usage

```bash
nishfmt file.cpp        # print the formatted file
nishfmt -i src/         # rewrite every supported file under src/ in place
nishfmt --check src/    # list the files that would change; exit 1 if any
```

<!-- x-release-please-start-version -->
```text
$ nishfmt --version
nishfmt 0.9.0
```
<!-- x-release-please-end -->

`--info` names the reference tool and version each language matches, and
the settings it runs at (see [Settings](#settings)):

```text
$ nishfmt --info
language  reference                 settings
C++       clang-format 23.1.5       LLVM style, ColumnLimit 120 (--width), IndentWidth 2 (--indent)
Java      google-java-format 2.0.0  Google style, as on JDK 21
Kotlin    ktfmt 0.65                --kotlinlang-style
Ruby      RuboCop 1.92.3            rubocop -a, with the .rubocop.yml RuboCop reads
Swift     SwiftFormat 0.64.7        default rules
Rust      rustfmt 1.11.0            edition 2024, style_edition 2024, max_width 120
Dart      dart format 3.14.1        language version and page width from the project
C#        CSharpier 1.4.0           default options, end_of_line crlf
```

```text
$ nishfmt --help
usage: nishfmt [options] <file-or-dir>...

Formats each file to match its language's reference formatter:
  C++ (.cpp .cc .cxx .hpp .hh .hxx .h)  clang-format 23.1.5, LLVM style
  Java (.java)                        google-java-format 2.0.0
  Kotlin (.kt .kts)                   ktfmt 0.65, kotlinlang style
  Ruby (.rb, Gemfile, .gemspec, ...)  RuboCop 1.92.3, rubocop -a
  Swift (.swift)                      SwiftFormat 0.64.7
  Rust (.rs)                          rustfmt 1.11.0, edition 2024, max_width 120
  Dart (.dart)                        dart format 3.14.1
  C# (.cs)                            CSharpier 1.4.0

A single file with no mode prints the result to stdout.

  -i, --write     rewrite files in place
  --check         list files that would change; exit 1 if any
  --width <n>     C++ column limit (default 120)
  --indent <n>    C++ indent width (default 2)
  -j <n>          worker processes (default: one per core)
  -q, --quiet     no summary
  -h, --help      this text
  -v, --version   print the version
  --info          print each language's reference tool, version and settings

A file nishfmt cannot format exactly as the reference tool would (one that
does not parse, say, or one its formatter crashes or faults on) is left
untouched and counted as skipped. C++ output is formatted again until it
stops changing, so that one clang-format run leaves it as it is; a file
that never settles is skipped too. In C++, a `// nishfmt off` ...
`// nishfmt on` region is left as written.

Ruby follows the .rubocop.yml RuboCop reads for each file; a configuration
nishfmt cannot follow leaves the file untouched. On Windows, a Ruby file it
changes is written with CRLF line endings, as `rubocop -a` writes it, and Dart
files are left untouched for now.

Exit status: 0; 1 with --check when a file would change; 1 without --check
when `rubocop -a` would exit 1 for a Ruby file (an offense left, an error, or
a file nishfmt left untouched); 2 for a bad command line. Other skipped
files do not change it.
```

Directories are walked recursively, skipping hidden entries and honouring
basic `.gitignore` patterns, except for Ruby, whose files are the ones
RuboCop's walk finds (see [Settings](#settings)). Each run ends with a summary line:

```text
nishfmt: 30194 files, reformatted 30163, skipped 0; 108.8 MB in 2040 ms (53 MB/s, 4 workers)
```

A file whose formatter crashes (a nishfmt bug: please report it) takes down
only the worker process formatting it. The rest of the run goes on, the file
is left untouched with `nishfmt: skipped <path> (formatter crashed)` on
stderr, even under `-q`, and the summary counts it among the skipped:
`skipped 3 (1 crashed)`. Like any skipped file but a Ruby one, it does not
change the exit status, so one file nishfmt cannot handle never fails a run;
a Ruby file left untouched exits 1, since nishfmt cannot vouch that
`rubocop -a` would pass it.

A formatter that reaches a state its own checks rule out (also a bug)
faults instead: the file is left untouched with
`nishfmt: skipped <path> (formatter fault)` on stderr, even under `-q`, and
the summary counts it as `skipped 3 (1 faulted)`.

## Documentation

- [C++](docs/cpp.md): results by repository, and how the formatter works
- [Languages](docs/languages.md): how each port is built and what its corpus is
- [Benchmarks](docs/benchmarks.md): the corpora, the reference tools and the timings
- [Design](docs/design.md): the command line, the workers and memory
- [Porting a formatter](docs/porting.md): how a language gets into nishfmt

## Develop

`npm test` runs the regression cases in `tests/cases/`: each formats to its
`.expected` file, the reference tool's output, and formatting the expected
file leaves it unchanged. `npm run lint` runs biome, and the corpus gate in
[Benchmarks](docs/benchmarks.md#the-corpus-gate), which CI runs on every push,
checks every language against its reference.
The rules for working in this repository are in [CLAUDE.md](CLAUDE.md).

## License

MIT. The ported formatters keep their projects' licenses; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
