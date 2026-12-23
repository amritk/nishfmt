# Benchmarks and corpora

Every number in the [README](../README.md#languages-and-speed) comes from a
corpus: the sources of public repositories as found, the reference tool's
output for each file, and the list of files the reference rejects. This page
says how to rebuild them and rerun the comparisons.

## Reference tools

| Language | Tool | Version | `mk.sh` finds it as |
| --- | --- | --- | --- |
| C++ | clang-format | 23.1.5 (23.1.6 has the same `clang/lib/Format` and formats identically; PyPI has no 23.1.6 wheel) | `clang-format` on PATH |
| Java | google-java-format | 2.0.0, all-dependencies jar, on JDK 21.0.13.1 or a later 21 update | `$GJF` |
| Kotlin | ktfmt | 0.65, with-dependencies jar (from the GitHub release; Maven Central stops at 0.64), run with `--kotlinlang-style`, on JDK 21.0.13.1 or a later 21 update | `$KTFMT` |
| Ruby | RuboCop | 1.92.3, on Ruby 3.3.14 or a later 3.3 | `rubocop` on PATH |
| Swift | SwiftFormat | 0.64.7 | `$SWIFTFORMAT`, else `swiftformat` |
| Rust | rustfmt | 1.11.0 (Rust 1.100.1) | `$RUSTFMT`, else `rustfmt +1.100.1` |
| Dart | `dart format` | Dart SDK 3.14.1 (dart_style 3.1.14-wip at 5a9534fad9ff) | `$DART`, else `dart` |
| C# | CSharpier | 1.4.0, on .NET 10.0.16 or a later 10.0 | `$CSHARPIER`, else `csharpier` |

The runtimes are the first patch releases without a known vulnerability (as
of 2026-12-11): OpenJDK 21.0.13 and earlier have CVE-2026-114938, Ruby
3.3.13 and earlier CVE-2026-132825, and .NET 10.0.15 and earlier the
December 2026 servicing CVEs. Moving to these patches did not change what
the tools write, checked on the whole corpus: each tool, run on the
vulnerable and the patched runtime (Temurin 21.0.13+9 and 21.0.13.1+2, Ruby
3.3.6 and 3.3.14, .NET 10.0.15 and 10.0.16), wrote byte-identical files and
rejected the same ones. A later patch of the same line is expected to do the
same; a new minor or major runtime is a different matter (JDK 23,
for one, reads `///` as Markdown javadoc): check it the same way before
moving to it.

## Building a corpus

```bash
bash bench/corpus/fetch.sh        # clone every repository at its pinned commit
bash bench/corpus/mk.sh java      # raw/, ref/ and failed.txt for one language
```

`bench/corpus/repos.txt` lists each repository as `<lang> <owner/name>
<commit>`; `fetch.sh` clones each at that commit into `bench/work/repos`
(or `$REPOS`), so a corpus rebuilt anywhere holds the same files. `mk.sh`
writes `bench/work/corpus/<lang>` (or `$CORPUS/<lang>`):

- `raw/`, the sources as found (C++ files over 250 KB and Ruby beyond a
  2000-file sample are left out, as are hidden directories);
- `ref/`, the reference tool's output at its default settings (for Kotlin,
  ktfmt's `--kotlinlang-style`; for Rust, nishfmt's style:
  `--edition 2024 --config style_edition=2024,max_width=120`; for C#, the
  [README](../README.md#settings)'s `.editorconfig`, which `mk.sh cs` writes
  above `ref/` with an empty `.git`; see `tools/csharp/NOTES.md`);
- `failed.txt`, the files the reference rejected, which every comparison
  leaves out;
- for C++ only, `ref-settled/`, each file of `ref/` formatted again until
  clang-format leaves it unchanged (at most five more runs), and
  `unsettled.txt`, the files still changing after the fifth, and
  `settle-failed.txt`, the files clang-format rejects on a rerun (see
  [C++: one run and the settled output](#c-one-run-and-the-settled-output)).

Both scripts read the repository list from `$REPOLIST`, by default
`bench/corpus/repos.txt`. `bench/corpus/repos2.txt` pins a second corpus,
other repositories of the same languages, built and compared the same way:

```bash
export REPOLIST=bench/corpus/repos2.txt REPOS=bench/work/repos2 CORPUS=bench/work/corpus2
bash bench/corpus/fetch.sh
bash bench/corpus/mk.sh java
WORK=bench/work/out2 bash bench/corpus/cmp.sh dist/nishfmt java
```

`mk.sh rb` runs RuboCop under `LC_ALL=C.UTF-8`: under US-ASCII, Style/WordArray
writes the non-ASCII words of a `%w[]` array as escapes. It gives RuboCop
`$CORPUS/rb/rubocop.yml` (`TargetRubyVersion: 3.3`) with `-c`; nishfmt, which
reads the `.rubocop.yml` above each file, gets the same file from `cmp.sh`,
as `$WORK/rb/.rubocop.yml` above the copy it formats.

The harder corpora are built from a language's `raw/`:

| Corpus | Script | What it holds |
| --- | --- | --- |
| `rust2` | `tools/rust/mk2.sh` | each file first formatted with one of five non-default rustfmt configs, each layered on the Rust style (edition 2024, `style_edition=2024,max_width=120`) |
| `dart2` | `tools/dart/mk2.sh` | each file first formatted at width 40 or 120, or in the short style |
| `dart3` | `tools/dart/mk3.sh dart3` | each file marked `// @dart=2.19` or `3.6`, for the short style |
| `dart4` | `tools/dart/mk3.sh dart4` | each file marked `3.7`, `3.8` or `3.12`, for the older tall styles |
| `dart5` | `tools/dart/mk5.sh` | each repository a package at `sdk: ^3.8.0` with the package config `dart pub get` writes, so the version comes from the project |
| `dart6` | `tools/dart/mk3.sh dart6` | each file marked with one of every version from 2.12 to 3.14 |
| `cs2` | `tools/csharp/mkcs2.sh` | each directory first formatted with non-default CSharpier options, layered on the `cs` style's `.editorconfig` |

## Corpus results

Files the reference tool accepts, and how many of them nishfmt formats byte
for byte as it does, on the corpora the README's table is measured on
(`repos.txt`). For C++, "Identical" is against clang-format's settled output,
of the 10341 files that settle; against one `clang-format -i` run it is 10297
of 10343 ([below](#c-one-run-and-the-settled-output)).

| Corpus | Files | Identical |
| --- | ---: | ---: |
| C++ | 10341 | 10333 |
| Java | 7627 | 7627 |
| Kotlin | 9602 | 9602 |
| C# | 13988 | 13988 |
| Dart, tall style | 10313 | 10313 |
| Dart, short style (below 3.7) | 8218 | 8218 |
| Dart, `dart2` (other widths and styles first) | 10313 | 10313 |
| Dart, `dart4` (3.7, 3.8, 3.12) | 8663 | 8663 |
| Dart, `dart5` (a package at 3.8) | 8571 | 8571 |
| Dart, `dart6` (every version) | 7849 | 7849 |
| Swift | 6710 | 6708 |
| Rust | 8321 | 8320 |
| Rust, `rust2` (other configs first) | 8321 | 8321 |
| Ruby | 1999 | 1993 |

The 8 C++ files left are described in [C++](cpp.md#results-by-repository).
SwiftFormat 0.64.7 rejects 2 of the 6712 Swift files. It also gives each
rule 1 s and 1 ms a token, which its command line cannot change, so a busy
machine sees some files time out (three concurrent runs here lost 40 to 46
files each; a rebuild on 2026-11-25 counted 6707, likely the same cause).
`mk.sh swift` now formats each file that timed out again alone, up to three
times. The 2 files nishfmt writes differently are ones
where SwiftFormat drops comments that nishfmt keeps
(`TreeDictionary+Values.swift` in swift-collections, and SwiftLint's
`UnusedParameterRule.swift`); measured on 2026-12-21 at main cb14301.
The 6 Ruby files left each turn on, with a directive comment, a cop RuboCop
does not enable by default (`Naming/PredicateMethod` in two,
`Style/FileOpen`, `Lint/EmptyBlock`, `Layout/ClassStructure`,
`Naming/InclusiveLanguage`). nishfmt does not hold those cops, so it leaves
the files untouched ([Ruby notes](../tools/ruby/NOTES.md#what-is-not-ported)).
The table counted 1999 before
[#92](https://github.com/amritk/nishfmt/pull/92) taught nishfmt to read the
cops a directive opts in; measured again on 2026-12-12, at main 9595b52 and
with nish 0.64.0, against RuboCop on Ruby 3.3.6 and 3.3.14.

On the second corpus, `repos2.txt`, every language measured on 2026-11-20
at main 0d672fc, except C++, measured again on 2026-11-26 (against the
settled output, of the 13901 files that settle; against one run, 13817 of
13902), and Rust, on 2026-12-23 (against rustfmt 1.11.0):

| Corpus | Files | Identical |
| --- | ---: | ---: |
| C++ | 13901 | 13862 |
| Java | 11914 | 11914 |
| Kotlin | 6219 | 6219 |
| C# | 18673 | 18673 |
| Dart, tall style | 10675 | 10675 |
| Swift | 2140 | 2140 |
| Rust | 3604 | 3602 |
| Ruby | 2000 | 2000 |

The README's table stays on the first corpus; the second is a check that
the ports hold on code they were not developed against. C++ has files left,
described in [C++](cpp.md#results-by-repository), and Rust two, whose code
rustfmt would change (`tools/rust/NOTES.md`, "Known differences").

### C++: one run and the settled output

clang-format 23.1.5 is not idempotent on every file: run again on its own
output, it changes 39 files of the first corpus and 53 of the second. A CI
check runs it once on the committed file (`clang-format --dry-run --Werror`)
and fails when anything changes, so a file clang-format has just formatted
can fail it. `ref/` holds one `clang-format -i` run; `ref-settled/` holds the
output rerun until it stops changing, which is what passes the check, and
`cmp.sh cpp` reports both. nishfmt formats a C++ file again until a run
leaves it as it is, so its reference is the settled output. A file that never
settles, or that clang-format rejects on a rerun, has no settled output and
is left out of the settled count; nishfmt skips a file whose output still
changes after eight runs ("does not settle").

| Corpus | Files | Identical to the settled output | Identical to one run | Never settle |
| --- | ---: | ---: | ---: | ---: |
| `repos.txt` | 10343 | 10333 of 10341 | 10297 | 2 |
| `repos2.txt` | 13902 | 13862 of 13901 | 13817 | 1 |

Every file that matches one run and not the settled output is one where
clang-format's second run changes its first; nishfmt gives the second.

`bench/corpus/verify.sh`, after `cmp.sh <nishfmt> cpp`, runs that check on
nishfmt's output: clang-format once on each file, failing those it would
change. It fails 4 files of the first corpus and 28 of the second. nishfmt
skips 3 files of the first corpus, the 2 that never settle and one whose
formatting would change its code, and 1 of the second, that one's kind
([C++](cpp.md#what-it-leaves-alone)). Ten files of the second corpus
differ from the settled output and pass the check all the same, a layout
clang-format leaves as it is too.
[C++](cpp.md#results-by-repository) lists the files that fail it.

## Comparing

```bash
npm run build
bash bench/corpus/cmp.sh dist/nishfmt java
```

`cmp.sh` formats a copy of `raw/` with `nishfmt -i -q`, compares it with
`ref/`, and prints the identical count and the wall time. The files that
differ are in `bench/work/out/<lang>/differ.txt` (or `$WORK/<lang>`) and
their diffs in `all.diff`. Every change to a formatter is checked against
every corpus: a file that matched before must still match.

## The corpus gate

CI's `corpus` job runs that check on every push, one job per language, and
`ci-gate` waits for it. `bench/corpus/gate.sh` drives it:

```bash
bash bench/corpus/tools.sh rust             # the pinned reference tools, into bench/work/tools
bash bench/corpus/gate.sh build rust        # fetch, then every corpus of the language
bash bench/corpus/gate.sh check dist/nishfmt rust
```

A language's corpora are its corpus of each repository list and, from the
first, the harder ones [above](#building-a-corpus) (`rust2`, `dart2` to
`dart6`, `cs2`). `bench/corpus/expected/repos/<corpus>.txt` (and
`repos2/`) records how many files the reference accepts and which of them
nishfmt writes differently; for C++, `cpp.txt` is against one clang-format
run and `cpp.settled.txt` against the settled output. `check` fails when
either moves, in either direction: a file that now differs is a regression,
and one that now matches is recorded so it cannot slip back. When the change
is meant, `gate.sh check dist/nishfmt <lang> --update` rewrites the files to
commit; a failed CI job also uploads them, as `gate.txt` (and
`gate-settled.txt`) in each corpus's directory of its `corpus-<lang>`
artifact, beside `differ.txt` and `all.diff`.

`tools.sh` installs each tool at the version the table at the top names and
checks it: the downloads against their SHA-256, each tool against the
version it prints, and RuboCop with every gem it loads at a fixed version
(its own version leaves `rubocop-ast` and `parser` free). The runtimes come
from the machine; CI installs the latest JDK 21, Ruby 3.3 and .NET 10
patches. The job caches the built corpora under `gate.sh key <lang>`, a hash
of the language's repository lines, `fetch.sh`, `mk.sh`, the versions in
`tools.sh` (between `versions: begin` and `versions: end`), the part of
`gate.sh` between `build: begin` and `build: end`, and its derived corpora's
scripts, so changing any of them rebuilds that language's references on the
next run. A cold build on a 4-core machine took from about
3 minutes (C#, Rust) to about 14 (C++, Kotlin), as measured for this
gate's first records.

## Timing

The README's times are for formatting the whole of `raw/` in place, on a
fresh copy each run, as `bench/corpus/time.sh` measures them:

```bash
bash bench/corpus/time.sh dist/nishfmt cpp     # or java, kt, rb, swift, rust, dart, cs, dart3
```

- **4 cores**: `nishfmt -i -q <dir>`, one worker per core.
- **1 core**: `taskset -c 0 nishfmt -i -q -j 1 <dir>`.
- nishfmt's time is the median of five runs on each side, interleaved, with
  the range beside it; each reference tool's is one run on each side (they
  take minutes; `REF=0` skips them). clang-format runs 50 files a process;
  google-java-format as one JVM over all the files; ktfmt with
  `--kotlinlang-style`, 300 files a process; rustfmt 100 files a process;
  RuboCop with `--parallel`; SwiftFormat, `dart format` and CSharpier (on
  .NET 10, with `--no-cache`) over the directory. On one core every one of
  them runs under `taskset -c 0`, one process at a time.

## Profile-guided build

On Linux, `build.sh` links nishfmt with the profile in `pgo/nishfmt.profdata`
(nish's `--pgo-use`), and so do the Linux release builds, which run the
regression cases on that binary before it ships. macOS links with Xcode's
clang, which may not read the LLVM 18 profile, and builds without it; so does
`NISHFMT_PGO=0 bash build.sh`, which CI uses: the profile-guided link is five
to ten times slower (about 18 minutes in CI, against 3). The profile changes no
output, only how the binary is laid out: on 2026-11-26, on files the profile
was not trained on, one core, median of five interleaved runs each, the
profile-guided binary took this much less time than the plain one:

| Language | Plain | Profile-guided |
| --- | ---: | ---: |
| C++ (a third of `repos2.txt`) | 15.44 s | 13.94 s |
| Java | 1.11 s | 0.97 s |
| Kotlin | 1.15 s | 1.03 s |
| Ruby | 1.90 s | 1.82 s |
| Swift | 3.39 s | 2.95 s |
| Rust | 1.00 s | 0.87 s |
| Dart | 0.89 s | 0.78 s |
| C# | 0.81 s | 0.69 s |

(Every language but C++ is a tenth of its `repos.txt` corpus, the files after
those the profile trains on.) The README's times were measured before the
profile.

`bash scripts/pgo-train.sh` trains it again: it links a `--pgo-generate`
binary, formats every tenth file of each corpus under `$CORPUS` with it and
merges the runs with LLVM 18's `llvm-profdata`. A function whose code changed
since the profile is optimised without it, so the gain fades as the code
moves: train again now and then, and after a nish upgrade that changes the
LLVM it links with.

On 2026-11-28 the Rust part alone was trained again, after the Rust
formatter's comment scanner changed, without the other corpora: the same
834 Rust training files were formatted by a `--pgo-generate` binary of
main and of the change. Each Rust function's record was then replaced by
the change's, and each shared function's counters (`src/main.ts`,
`src/core/`, the runtime) became old minus main's Rust run plus the
change's, which is what training every corpus again would give: main's run
reproduced the old Rust records, 617 of 663 exactly and the rest to within
a few counts. Every other language's records are unchanged.

## Rust reimplementations

RuboCop has a Rust reimplementation that also matches it on the whole
corpus. nishfmt is faster than it, on 4 cores and on 1:

| Language | Files | Reimplementation, 4 cores / 1 core | nishfmt, 4 cores / 1 core |
| --- | ---: | ---: | ---: |
| Ruby | 1998 | rbcop 0.1.4: 6.55 s / 20.4 s | 4.00 s / 12.7 s |

ktrs 0.5.1, a Rust reimplementation of ktfmt, had a Kotlin row here, measured
against ktfmt 0.64 in its default (Meta) style; it was not re-measured against
the kotlinlang corpus, so the row is gone.

The Ruby times here were measured under the previous RuboCop, when the
corpus counted 1998 files, on another machine; rebuilt at the same commits it
now counts 1999 (see Corpus results). The README's Ruby row was measured
again on 2026-11-25; rbcop was not, so compare this table only within itself.

nitrocop, another Rust reimplementation of RuboCop, matched on fewer than a
quarter of the files of an earlier sample and is left out. rustfmt is itself
native.

## Rust: rust-lang/rust

The rust-lang/rust repository (40,020 `.rs` files, 130 MB) is a corpus of
its own, built and compared as the others are; at nishfmt's style, not its
own `rustfmt.toml`. rustfmt never finishes one file,
`tests/ui/closures/deeply-nested_closures.rs`, so the reference is capped at
60 seconds a file, and that file counts as rejected:

```bash
echo "rust rust-lang/rust 82fc18122e80aeba09c437f77928b43910fd148c" > /tmp/rustc.txt
export REPOLIST=/tmp/rustc.txt REPOS=bench/work/repos-rustc CORPUS=bench/work/corpus-rustc
bash bench/corpus/fetch.sh
RUSTFMT="timeout 60 rustfmt +1.100.1" bash bench/corpus/mk.sh rust
bash bench/corpus/cmp.sh dist/nishfmt rust
bash bench/corpus/verify-rust.sh
```

`verify-rust.sh` checks nishfmt's output with rustfmt 1.11.0 itself, file by
file through stdin: what passes, what rustfmt would still change (split into
files nishfmt skipped and files it formatted), and any file rustfmt rejects
that nishfmt changed although rustfmt rejects its source too. nishfmt may
format such a file where rustc goes on from the error with the tree of a file
rustfmt formats (see "Errors rustc goes on from" in `tools/rust/NOTES.md`):
each one listed must then hold rustfmt's output for that file.

On 2026-12-08, with rustfmt 1.11.0, rustfmt formats 38,127 of the files,
and nishfmt's output is identical to rustfmt's on 37,733 of them. The other
394 are files where rustfmt's output changes what the code does or drops a
comment or an attribute (`pub(in ::core)` becomes `pub(in core)`, a
`//~ ERROR` comment in a where clause is lost). nishfmt skips 357 of them,
whose layout its code check (`src/rust/samecode.ts`) finds would change
the code, and keeps the code in the other 37. `verify-rust.sh` then counts
37,702 files that pass and 420 that rustfmt would change: the 357 skipped
ones and 63 that nishfmt formatted, 28 of which hold rustfmt's own output
(rustfmt is not idempotent on them). It rejects 1,897: the 1,892 it
rejects as found, and 5 that hold rustfmt's own output, which it rejects
(its formatting breaks them). It does not finish one, the nested closures
file. nishfmt formats 43 of the files
whose source rustfmt rejects, the same 43 as before the move to 1.11.0.

To time it, leave out the 11 files rustfmt hangs on (the one above, and the
10 under `src/tools/rustfmt/tests/{source,target}/cfg_select/`, which hang
only when rustfmt is given their paths) from a copy of `raw/` under another
`$CORPUS`, and run `time.sh` on it. On a 4-core container (Intel Xeon, 2.1
GHz, x86_64), 39,998 files (130 MB), on 2026-12-08, with rustfmt 1.11.0:

```
rust: 39998 files, 130 MB
  machine  Intel(R) Xeon(R) Processor @ 2.10GHz, 4 cores, x86_64
  tools    nishfmt 0.5.1, rustfmt 1.11.0-stable (20ddd01716 2026-11-25)

                         4 cores                      1 core
  nishfmt                6.42 s (6.33-6.45, n=5)      16.50 s (16.27-16.70, n=5)
  rustfmt                19.03 s (n=1)                76.09 s (n=1)
  nishfmt is faster by   3.0x                         4.6x
```

nishfmt's times are medians of five interleaved runs; rustfmt runs once on
each side, 100 files a process.

nishfmt goes past 3 GB of memory on the nested closures file before it
gives up on it (its worker dies and the file is skipped), so leave that
file out on a machine with little memory.

## C++ against a repository

```bash
bench/compare-repo.sh dist/nishfmt path/to/repo bench/work/repo
```

Both tools format a copy of the repository's C++ sources at
`{BasedOnStyle: LLVM, ColumnLimit: 120}` (the repository's own
`.clang-format` is ignored). The script reports the files that come out
identical and both tools' times, and lists the files that differ in
`bench/work/repo/differ.txt`. [C++](cpp.md) has the results by repository.
