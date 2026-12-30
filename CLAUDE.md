# Project rules

nishfmt is one native formatter for C++, Java, Kotlin, Ruby, Swift, Rust,
Dart and C#, each matching one reference tool byte for byte. It is written in
[Nish](https://github.com/amritk/nish), a static subset of TypeScript
compiled ahead of time to a native binary, `dist/nishfmt`. The compiler is
pinned in `.nish-version` (read by `scripts/fetch-nish.sh` and by
amritk/workflows' setup-nish) and lives in `.nish/`. Before writing Nish,
read `.nish/docs/AI.md` (the language as rules, traps first), then
[docs/porting.md](docs/porting.md).

| Command | What it does |
| --- | --- |
| `bash scripts/fetch-nish.sh` | install the pinned compiler into `.nish/` |
| `npm run build` | compile `src/main.ts` to `dist/nishfmt` (about two minutes; on Linux profile-guided, with `pgo/nishfmt.profdata`, longer) |
| `NISHFMT_TARGET=x86_64-w64-windows-gnu bash build.sh dist/nishfmt.exe` | the Windows executable, cross-linked on Linux against mingw-w64 (`gcc-mingw-w64-x86-64`) |
| `bash scripts/pgo-train.sh` | train `pgo/nishfmt.profdata` on every tenth file of each corpus ([docs/benchmarks.md](docs/benchmarks.md#profile-guided-build)) |
| `npm test` | every regression case in `tests/cases/`, against `dist/nishfmt` |
| `npm run lint` | biome, over the sources and scripts |
| `.nish/bin/nish tools/dev/<lang>.ts --allow-panics --link dist/<lang>dev` | one language's formatter alone, in seconds |
| `node scripts/no-panic-list.mjs` | check that `nish.noPanic` lists every module but `src/main.ts` (`--write` updates it) |
| `bash bench/corpus/cmp.sh dist/nishfmt <lang>` | compare one language's corpus, listing the files that differ ([docs/benchmarks.md](docs/benchmarks.md)) |
| `bash bench/corpus/gate.sh check dist/nishfmt <lang>` | the corpus gate for one language, against `bench/corpus/expected/` ([docs/benchmarks.md](docs/benchmarks.md#the-corpus-gate)) |

## Layout

- `src/main.ts` is the binary: argument parsing, the walk, the worker
  processes and the batches ([docs/design.md](docs/design.md)).
- `src/<lang>/` is one language: `run.ts` holds `<Lang>Engine`,
  `format<Lang>(e, path, src, n, out)` and `is<Lang>Name`, and the rest of
  the directory is that formatter. `src/core/` (output buffer, file walk,
  UTF-16 lengths) and `src/gdoc/` (google-java-format 1.x's Doc engine,
  which Kotlin uses, and the token input and comment helpers Java and Kotlin
  share) are shared. Java runs google-java-format 2.0.0's layout engine, in
  `src/java/layout/`.
- `tests/cases/*.cpp` and `tests/cases/<lang>/<name>.<ext>` are regression
  cases, each with `<name>.expected`, the reference tool's output.
  `tests/cases/ruby/win-<name>/` are Ruby projects run on Windows alone
  (`tests/winproj.sh`), their references written there by
  `tools/ruby/genwin.sh`; a `<name>.windows.expected` beside a `.expected` is
  what RuboCop writes on Windows where more than the line endings differs.
  `tests/cases/worker/<name>/` holds files formatted in name order by one
  worker, for state one file must not leave for the next.
  `tests/cases/memory/<lang>/` holds inputs with a block `tests/run.sh` repeats
  into a long file, which must format within a fixed amount of memory (see the
  comment above `repeated` there).
- `bench/corpus/` builds and checks the corpora; `tools/<lang>/` holds each
  port's generators, oracles and `NOTES.md`; `tools/dev/` the one-language
  drivers.

## Writing Nish

- **Every global function and class name is unique across the program.**
  Prefix a language's names: `Sw` (Swift), `Rs` (Rust), `Dt` (Dart), `Cs`
  (C#), and so on.
- **No `as`, no regex, no `split`/`lastIndexOf`, no inheritance.** Strings are
  UTF-8 bytes; work on `u8[]` buffers and `i32` offsets.
- **Results, not exceptions.** A file a formatter cannot handle exactly makes
  `format<Lang>` answer `false`, and nishfmt leaves the file untouched.
  Never guess: wrong output is worse than a skipped file.
- **No panic, and no `nish:unsafe`.** Every module but `src/main.ts` is in
  package.json's `nish.noPanic`, so the build refuses any index, signed
  `+ - *`, division, `pop()` or `new Array(n)` the compiler cannot prove safe.
  Prove it first (a proven site also loses its runtime check): copy fields to
  locals, keep `i < xs.length` in the loop condition, hoist one range check
  before a loop. Where the code's invariants guarantee a site the prover
  cannot see, guard it and call `fault()` (`src/core/fault.ts`) on the other
  branch, which makes nishfmt skip the file: never answer a made-up value
  without it. `src/core/sort.ts` replaces `.sort`, which no proof covers.
  `src/core/arr.ts` replaces `new Array(n)`, `set`, `slice` and
  `String.fromBytes`, which nish 0.45.1 could not prove; since 0.47 a range
  test before the call proves each ([docs/porting.md](docs/porting.md#no-panics)).
  A new module joins the list: `node scripts/no-panic-list.mjs --write`.
- **Run the compiler rather than guess.** When unsure whether something
  compiles or what it does, `.nish/bin/nish run <file>` answers in seconds.

## Ported code

Every formatter but C++ is ported from its reference tool, and each ported
module starts with a comment naming the project, its version and its
license. Keep it when you change the module, add it to a new one, and add a
newly ported project to [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
Port the reference's decision exactly: when a file differs, find the code
that decides the differing whitespace and port that, rather than a heuristic
that happens to fit the corpus.

## Definition of done

Before pushing: `npm run build`, `npm test`, `npm run lint`, and the corpus
gate (`bench/corpus/gate.sh check`) for every language the change touches. A
change to `src/main.ts`, `src/core/` or `src/gdoc/` touches every language
that uses it, so run every gate. A file that matched its reference before
must still match: the gate compares the files that differ with
`bench/corpus/expected/`, not only their count, and a change that moves them
on purpose commits the new lists (`--update`) with the reason in its PR.
**CI** (`.github/workflows/ci.yml`) builds, lints, runs the regression cases
and smoke-runs the binary on every push, runs the corpus gate for every
language (its `corpus` job, with the references cached), and runs the
regression cases on Windows too (`tests/run.sh` checks the Dart cases as
skipped there, and the Ruby ones against what RuboCop writes there).

**A cloud session starts without the reference tools.**
`bash bench/corpus/tools.sh <lang>...` installs the versions
[docs/benchmarks.md](docs/benchmarks.md) names ("Reference tools") into
`bench/work/tools`, checked by hash and by the version each prints, on the
runtimes that page names (JDK 21.0.13.1, Ruby 3.3.14 and .NET 10.0.16 or
later patches: the earlier ones have known CVEs), which it does not install. A PR names the base binary it compared against by the main SHA it
was built from.

**Read a check's exit status, never its piped tail.** `npm run lint | tail`
reports success when lint fails. Run it bare, or check `$?` / `PIPESTATUS`.

**A fix lands with a regression case** in `tests/cases/` that fails without
it, its `.expected` file taken from the reference tool. The case's input must
differ from its `.expected`: nishfmt writes a skipped file back verbatim, so
an already-formatted input passes whether the file was formatted or skipped,
and cannot catch a formatter that wrongly gives up. Run each new case against
the base commit's binary before committing it: a case the old binary already
passes pins nothing.

**A guard case may pass on the base binary**, beside the cases that fail on
it, when it holds the line the change moved: inputs next to a new rejection
that the reference formats (a skip there fails them), or inputs next to a new
acceptance that the reference rejects. Name the binary it fails on, an
intermediate head or a one-line mutation you ran, and list each guard case in
the language's `tools/<lang>/NOTES.md` with what it guards. A guard never
stands in for the fix's own failing case.

**A skip case is `tests/cases/<lang>/skip_<name>.<ext>`, with no
`.expected`.** `tests/run.sh` requires the "skipped" message, an unchanged
file and a clean `--check`, so the case fails on a binary that formats the
file. Never pin a skip with a `.expected` equal to the input.

**A fault case is `tests/cases/<lang>/fault_<name>.<ext>`, with no
`.expected`**: a file a formatter is known to write different code for, which
the language's code check (`src/<lang>/samecode.ts`; Ruby's
`src/ruby/samecomments.ts`) must catch. `tests/run.sh` requires the
"formatter fault" message and an unchanged file; once the formatter is
fixed, the case becomes an ordinary one.

**The worker-crash cases in `tests/run.sh` take a worker down with
`NISHFMT_TEST_CRASH`** (see the comment above `crash_src`): no formatter
panics on any input, so the trigger is a panic `src/main.ts` raises on purpose.

**nishfmt formats; it never changes what the code does.** It changes
layout, comment wrapping and what the reference rewrites by design: the
meaning-preserving normalizations (sorted imports, trailing commas,
modifier order, quote style, an escape spelled the standard way, RuboCop's
safe corrections) and the removals of what is redundant, unused, repeated
or dead (an unused or repeated import, a redundant `require`, code under
`if false`), together with that construct's own comments. Where the
reference changes what the code does (a value, the parse), writes invalid
code, or loses what it did not mean to remove (the comments of code it
rewrites or keeps, an attribute, a modifier), that is a bug in the
reference, not a layout to port: nishfmt keeps the code, laid out as the
reference lays out the nearest form it handles, and neither copies the
loss nor skips the file. Confirm which kind a change is in the reference's
source before porting it. A kept case's `.expected` is nishfmt's output,
and the language's NOTES says what the reference does when run on it.
Every language checks each output against its input
(`src/<lang>/samecode.ts`, Ruby's `samecomments.ts`), allowing only the
rewrites it lists, and reports a mismatch as a formatter fault; a check
that fires on a corpus file is a nishfmt bug to fix.

**`docs/ruby-config.md` states only what the code or a case shows.** The
doc check ties its Followed parameters tables to the code; every other
sentence about what is refused, with which message, or what RuboCop does
names the code that decides it (`src/ruby/config.ts`, the cop's
`configure()`) or the `tests/cases/ruby/` case that pins it.

**A file the reference rejects may be formatted.** The objective is that the
reference finds nothing to change once nishfmt has run, not that nishfmt
refuses what the reference refuses. So a rejection that only mirrors the
reference's strictness (a KDoc link error, a lexer check on otherwise valid
code) need not be ported. Skip a file only where nishfmt could not write what
the reference writes for it: a form the parser does not understand, or a
layout that would change the parse. When a port makes a parser accept a new
form (a new syntax, a top-level member, a module import), probe it with
inputs the reference refuses (its exit status is non-zero) as well as ones it
formats, and skip those whose output nishfmt cannot vouch for.

**An upgrade's "no case needed" claim is tested, not argued.** A ported
upstream change that cannot alter the reference tool's output under
nishfmt's fixed settings needs no regression case, but the PR says so with
the distinguishing inputs tried against main's binary and the reference.
"Already matching" needs the same: an input run on main's binary, not only
the upstream spec examples.

**A performance change says what it measured**: a `Measured:` line in the
commit body, before and after, on the same machine.

**Moving where a fact lives moves every pointer to it in the same change.**
Grep the docs, `CLAUDE.md` and source comments for the old location.

## Releasing

Releases are cut by [release-please](https://github.com/googleapis/release-please),
through the reusable workflows in [amritk/workflows](https://github.com/amritk/workflows)
that `.github/workflows/release.yml` calls, pinned by commit:

1. Every push to `main` updates one open **release PR**. It bumps
   `package.json`, `package-lock.json`, `NISHFMT_VERSION` in `src/main.ts`
   (the line marked `x-release-please-version`), the `nishfmt --version`
   output in `README.md` (between `x-release-please-start-version` and
   `x-release-please-end`) and `CHANGELOG.md`, from the conventional commits
   since the last release. Never edit the version or the changelog by hand.
2. Merging the release PR tags `v<version>`, creates the GitHub release, and
   starts `release.yml` on the tag.
3. That run builds `dist/nishfmt` on Linux and macOS, x86_64 and arm64,
   and `nishfmt.exe` for Windows x86_64 (cross-linked on Linux, run on a
   Windows runner), checks each binary's `--version`, and attaches the
   tarballs (Windows' zip), `install.sh`
   (the `curl | sh` installer, from amritk/workflows' `installer` input),
   `SHA256SUMS` and signed build provenance to the release. It then
   publishes `@amritk/nishfmt` (a launcher) and one
   `@amritk/nishfmt-<target>` package per target to npm, through trusted
   publishing from the `npm` environment. A package's first publish needs an
   `NPM_TOKEN` secret in that environment, since trusted publishing cannot
   create a package.

The release PR is opened with `GITHUB_TOKEN`, so CI does not run on it by
itself; close and reopen it to run the checks before merging.

Two repository settings make this work: **Settings, Actions, General,
Workflow permissions** must allow GitHub Actions to create pull requests
(release-please opens the release PR with `GITHUB_TOKEN`), and the first
release is 0.1.0 (`initial-version`), with the changelog starting at the
rename to nishfmt (`bootstrap-sha`).

## Commits and PRs

Commits and PR titles are conventional, `type(scope): imperative subject`:

```
fix(swift): keep a trailing comment on a wrapped argument

What changed, and why this way.
```

- **type**: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`,
  `ci`, `chore`, `style` or `revert`. `pr-title.yml` checks the PR title,
  which a squash merge lands. release-please reads the type to pick the next
  version (`fix` a patch, `feat` a minor, `!` or a `BREAKING CHANGE` footer a
  major, which is a minor before 1.0), and `feat`, `fix`, `perf`, `refactor`
  and `revert` reach the changelog.
- **scope** (optional): the language (`cpp`, `java`, `kotlin`, `ruby`,
  `swift`, `rust`, `dart`, `csharp`) or the area (`cli`, `core`, `gdoc`,
  `bench`).
