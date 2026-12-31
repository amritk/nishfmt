# Ruby port notes

## Project cases

`tests/cases/ruby/proj-*/` are directories with their own `.rubocop.yml`,
checked as `tests/run.sh` describes; `genproj.sh` writes their references
from `rubocop -a` 1.92.3.

| Case | What it pins |
| --- | --- |
| `proj-config` | a `.rubocop.yml` with `inherit_from` (a plain scalar path), a disabled cop, `AutoCorrect: false` overridden in a subdirectory, a cop `Exclude`, and `Severity: info` (an offense that does not fail the run) |
| `proj-rbi-exclude` | Lint and Style excluded from `**/*.rbi`: the `.rbi` file gets only Layout, the `.rb` copy every cop |
| `proj-loop` | an infinite correction loop: the file left as RuboCop leaves it, its error line, exit 1 |
| `proj-syntax` | a file that does not parse: left untouched, exit 1 |
| `proj-styles`, `proj-target32` | configurations nishfmt does not hold (changed parameters, TargetRubyVersion 3.2): skipped with the reason, exit 1 |
| `proj-script` | Lint/ScriptPermission: `chmod +x`, its offense kept only when no later pass corrects, and a named file with a Ruby shebang and no extension formatted as Ruby |
| `proj-double-quotes` | `EnforcedStyle: double_quotes` for Style/StringLiterals and StringLiteralsInInterpolation: plain strings, escapes and `#`, multiline and continued strings, interpolation, `%q`/`%Q`, quoted symbols, heredocs, the cops whose corrections write strings (Style/EmptyLiteral's `""`, CharacterLiteral, WordArray, LiteralInInterpolation, ...), and String#inspect's `\u` escapes (`unicode.rb`) |
| `proj-string-literals-off` | Style/StringLiterals disabled (with `EnforcedStyle: double_quotes`, which it then does not lend Style/EmptyLiteral: `''`), and opted in by an `enable` directive from that line on |
| `proj-directive-disabled-cop` | a `disable`/`enable` pair, `push`/`pop` and a lone `enable` for a cop the configuration disables: Lint/RedundantCopDisableDirective removes the `disable`, and the cop, opted in by the `enable`, corrects only after it |
| `proj-script-setuid` | Lint/ScriptPermission on a set-uid script (`setuid.rb.inmode`, 4644) whose text needs no change, so the mode is the whole difference: `FileUtils.chmod('+x')` keeps the set-uid bit and adds every execute bit (`-rwsr-xr-x`), and the offense is left (exit 1); nishfmt runs `chmod a+x` (`chmodX` in `src/main.ts`). Main's binary refused a set-id mode and left `-rwSr--r--`. A script whose text changes is no case: see "Set-id files" below |
| `proj-walk-links` | a directory walk past a symbolic link (`via`) to a directory the configuration excludes: RuboCop does not enter it, so `excluded/x.rb` is left as it is (`rbcIsSymlink` in `src/ruby/config.ts`) |
| `proj-naming-given` | Naming/FileName `ExpectMatchingDefinition` for a file named by an absolute path with a `..` in it (`foo.rb.given`): the cop reads the expanded path, so the definition matches and the redundant directives go |
| `proj-directive-status` | the exit status after a redundant `disable` is removed is the one of the loop that follows: the directive's comment line is counted against Metrics/MethodLength's `Max` (`CountComments`), and its offense goes with it (exit 0). Main kept the first loop's offense and exited 1 |
| `proj-walk-loop` | a directory walk past a link to a directory above it that is below the walk's base (`lib/deep/up` to `lib`): RuboCop compares it with the link's own directory and does not enter it, so one file is counted (`count`). Main compared it with the base and walked it until the system refused (41 files) |
| `proj-walk` | a directory walk: AllCops `Include` merged by `inherit_mode`, `Exclude`, a hidden directory, `vendor/`, a shebang script, and `.gitignore` not read (`d.rb` is added with `git add -f`) |
| `proj-params-max` | Metrics/MethodLength `Max: 15` (cfg_accept.ts): redundant `disable` directives at, under and over the configured Max, the cop's own `Exclude` joined to the department's (`legacy/`), and a `Metrics: Exclude` reaching each Metrics cop (`excluded/big.rb` against the same file outside it, `big.rb`) |
| `proj-params-refused-*` | one refused setting each, left untouched with today's reason: Layout/LineLength `Max: 80`, Style/TrivialAccessors `ExactNameMatch: false`, an unsafe cop's key with `SafeAutoCorrect: true` (Style/AndOr), and a String `Max` |
| `proj-metrics-length` | every parameter of Metrics/MethodLength, BlockLength, ClassLength and ModuleLength at a value other than its default (removing any one key changes RuboCop's output): directives at and one line over each `Max` with comments counted, each `CountAsOne` type folded (a brace-less hash in parentheses on lines of their own, and one filling them, as `omit_length` counts it), `AllowedMethods` (BlockLength's replacing `refine`, and `Receiver.method` entries matched against the receiver's source without whitespace) and `AllowedPatterns`; `define_method` names RuboCop's cop cannot take, faulted: `nil` (no `value`, so the cop always raises), and a Rational and a Complex under `AllowedPatterns` (`match?` raises a TypeError); nishfmt faults on a `true`, `false` or `nil` name always, and on an Integer, Float, Rational or Complex name whenever `AllowedMethods` or `AllowedPatterns` is set, more than where RuboCop raises (under `AllowedMethods` alone it compares the number's `to_s`); and in `refused-*/`, each a directory with its own `.rubocop.yml`, an unknown `CountAsOne` type, a pattern outside the Regexp subset, and a value of the wrong type for a `bool`, `strs` and `pats` key, left untouched |
| `proj-style-report-only` | the report-only Style cops' parameters (cfg_accept.ts) at non-default values: Style/Documentation `AllowedConstants` (a compact `Outer::Name` by its last segment), Style/AccessModifierDeclarations' three `AllowModifiersOn*` off under `group` (a later same modifier hides an offense only when its defs are found) and `EnforcedStyle: inline` in `inline/` (endless defs with a command or `do` block body are not inlinable), Style/HashEachMethods `AllowedReceivers`, Style/RaiseArgs `AllowedCompactTypes` (by `const_name`) and `EnforcedStyle: compact`, Style/AndOr `EnforcedStyle: always`; `confirmed/`, the three cops with no parameters; `refused-*`, a Boolean and a String list of the wrong type |
| `proj-metrics-complexity` | every followed key of Metrics/AbcSize, CyclomaticComplexity, PerceivedComplexity and ParameterLists off its default: `disable` directives under, at and over each `Max` (and `MaxOptionalParameters`), on methods `AllowedMethods` and `AllowedPatterns` name (a `define_method` block among them), on repeated attributes with `CountRepeatedAttributes: false` (the discount undone by an lvar assignment, a `self.foo =` setter and a `||=`), and on keyword parameters with `CountKeywordArgs: false`; `refused-*/` hold one refused value each in their own `.rubocop.yml` (a String `CountRepeatedAttributes`, a String `AllowedMethods`, a lookbehind in `AllowedPatterns`) |

## Windows

What Ruby and RuboCop do on Windows was recorded on GitHub's windows-2025
runner with Ruby 3.3.14 (RubyInstaller, x64-mingw-ucrt) and RuboCop 1.92.3;
the `win-*` cases keep what of it decides an output.

### Project cases

`tests/cases/ruby/win-*/` run on Windows alone, by `tests/winproj.sh`. Their
`status` and `<f>.expected` are written there, in Git Bash, by
`bash tools/ruby/genwin.sh tests/cases/ruby/win-*`; on another machine, a
workflow on a Windows runner that installs the gems `bench/corpus/tools.sh`
lists, runs that and uploads the cases as an artifact does it.

| Case | What it pins |
| --- | --- |
| `win-config-above` | a `.rubocop.yml` several directories above the file and one above the working directory, the file named with `\` |
| `win-gemfile-root` | a `Gemfile` above the working directory makes its directory the project root: the search for a `.rubocop.yml` ends there, so the one above it is not read, and the root's `.config/.rubocop.yml` is |
| `win-inherit` | `inherit_from` with relative paths, `../` and `..\`, and one inherited by an inherited file |
| `win-exclude` | department and cop `Exclude` globs (`**/*.rbi`, `lib\gen\*`, `lib/slash/**/*`, and `LIB/case.rb`, which does not match `lib/case.rb`), and `Include` patterns, where `\` is an escape |
| `win-case` | files named in another case than on disk: Ruby whatever the case of the extension (`isRubyNamed` in `src/ruby/run.ts`), and a short last name takes the one on disk (`LIB\SHORT.RB`), a long one does not, and an `Exclude` entry's is looked up the same way |
| `win-absolute` | a file by an absolute path all in lower case, drive letter included: its configuration is found in directories named so, so its `lib/*` still matches |
| `win-drive-root`, `win-drive-root-gemfile`, `win-drive-root-walk` | a substituted drive whose root holds the configuration, the `Gemfile`, or is the directory walked (`X:\`, with a file under a dot directory, which RuboCop takes there because `relative_path` cuts one character too many off a path below a root) |
| `win-walk`, `win-walk-sub` | the walk's files: `Exclude` and `Include` with both separators, names in another case (`UP.RB`, which no pattern matches), a dot directory, a shebang script with CRLF, a `**/gen/*` exclude; and a subdirectory named with a `\` after it and in another case than on disk (`APP\`), whose files have the disk's |
| `win-crlf`, `win-lf-dirty`, `win-mixed` | CRLF, LF and mixed input that is corrected: CRLF on every line; a clean CRLF file stays as it is |
| `win-lf-clean`, `win-mixed-clean`, `win-mixed-last` | Layout/EndOfLine on a file nothing corrects, whose first or last line ends in LF: left as it is, exit 1. A skipped file gives the same, so `tests/run.sh` requires that no `win-*` file is skipped. (With `CopLayoutEndOfLine.run` returning at once, a one-line mutation, each exits 0) |
| `win-raw-lf`, `win-raw-crlf` | the cops that read the raw source: `ReparsedEquivalence` measures the corrected fragment against the raw source's length, so in a CRLF file it cuts it short and keeps the parentheses of a ternary in a method that it removes from the LF file's first pass (`rbFragmentEnd` in `src/ruby/eol.ts`) |

On Windows each ordinary Ruby case must give its `.expected` with CRLF, or
the input when the two are the same (`rb_want` in `tests/run.sh`). Two differ
otherwise there, and keep RuboCop's Windows output in a
`.windows.expected`: `lint_void_operator_arguments` (its second pass reads
CRLF, as `win-raw-crlf` does) and `proj-loop` (the loop back to the original
text ends a pass later, since that had LF).

Beyond the cases, `nishfmt.exe -i` was compared with `rubocop -a` on that
runner over the first corpus (repos.txt) with its LF line endings and again
with CRLF: bytes and exit status are the same for every file but the ones
nishfmt skips on Linux too (`bench/corpus/expected/repos/rb.txt`), an ERB
template that is no Ruby, and, in CRLF, one on which that Ruby itself crashed.

### What the port relies on

- `File.expand_path` takes `\` as `/`, keeps every component's case but the
  last's, drops the last's trailing dots and spaces, and puts `/x` on the
  base's drive (`rbcExpandWindows`; `replace_to_long_name` in Ruby's
  `win32/file.c` says when a last component is looked up on disk).
- `Pathname#relative_path_from` compares components with `casecmp`, and
  raises for another drive, where `PathUtil.relative_path` answers the path.
- `File.fnmatch?` tells case and takes `\` in a pattern as an escape;
  `Dir.glob` does not tell case, so `*.gemspec` finds `X.GEMSPEC`.
- `File.symlink?` holds for a junction as for a symbolic link.
- `Dir.pwd` is the directory as the process was given it, while nish's
  `realpathSync` resolves links and substituted drives and has no way to say
  the first. `cmd /u /d /c cd` says it, in the case on disk but for the drive
  letter. So one difference is left: a working directory entered in another
  case than on disk, with a file or directory outside it given by an absolute
  path, or an `Exclude` whose match rests on that case.
- `lstatOwnerModeSync` is not used on Windows. All it could serve in Ruby are
  the set-id bits below, which Windows does not have, and
  Lint/ScriptPermission, which does nothing there (`Platform.windows?`).

### Set-id files

RuboCop 1.92.3 writes a corrected file to a temporary file beside it,
`chmod`s that to the original's mode, set-id bits included, and renames it
over the original (traced: `chmod(tmp, 0104755)`, then `rename`). nishfmt
writes the file in place, and the kernel clears a set-uid bit (and a
set-gid bit with group execute) when a process without `CAP_FSETID`
writes the file. So, run as a user other than root, nishfmt clears the
set-id bits of a Ruby file it rewrites where RuboCop keeps them; as root,
both keep them. Not ported: keeping them would mean reading the mode, and
nish's only call that does (`lstatOwnerModeSync`) is refused for Windows.
Main's binary wrote in place too.

### Guard cases

These pass on the base binary (6ada648) and hold a line the change moved:

- `proj-config/info.rb`: its only offense is from a cop with `Severity:
  info`, so `rubocop -a` exits 0. The base binary exits 0 on every file;
  the guard fails (exit 1) on the head with the info check in
  `rbOffenseFails` (`src/ruby/run.ts`) removed, a one-line mutation run
  through a driver that prints `RubyEngine.failed`.

These pass on main (7cbac96), the base of the parameter channel
(`cfg_accept.ts`), and hold the line it moved:

- `proj-params-refused-line-length`, `proj-params-refused-trivial-accessors`:
  refused before and after the parameter channel; each
  fails on the head with its key added to `cfg_accept.ts`, a one-line
  mutation run through a one-language driver.
- `proj-params-refused-unsafe-flipped`: Style/AndOr has no line in
  `cfg_accept.ts` yet, so the refusal is main's. With
  `Style/AndOr unsafe EnforcedStyle:str` added it is still refused with the
  same reason; with that line and the kind check (`rbcFixOff` in
  `rbcChangedParam`) removed, the reason becomes `Style/AndOr: Safe` and
  the case fails.
- `proj-params-refused-string-max`: main refuses `Max` whatever its value;
  the head fails it with both type checks removed (`cvHasType` in
  `rbcChangedParam` and in `RbCop.param`). With only the first removed,
  the configure step's reader keeps the refusal and its reason.

This passes on main (85ac021), the base of the Windows build, and holds the
line it moved (`rbcIsSymlink`, which reads a link by its real path rather
than by lstat's mode, refused on Windows):

- `proj-walk-links`: fails on the head with `rbcIsSymlink` answering
  false, a one-line mutation (the walk then enters `via` and formats
  `excluded/x.rb`).

This passes on main (ddc5ad8) and holds a line the Windows paths moved:
`proj-naming-given` fails on that change's first head (3201955), which
expanded only a relative path.

`worker/ruby-params-leak` is no guard (main fails it, refusing
`a_configured.rb`), but its inputs are their references: a `Max` leaked
from the configured file changes `b_default.rb` (its `disable` directive
becomes redundant), and `tests/run.sh` requires that no file is skipped.
The head fails it with `RbCop.configure` keeping the last section when
handed none.

These pass on main (f792a47), which refuses every Metrics length key but
MethodLength's `Max`, and hold the line the Metrics length cops' parameters
moved: `proj-metrics-length/refused-*/s.rb`, each refused before and after
with the same reason. Each fails on one head built with these mutations
together (each case's configuration reaches only its own):
`refused-count-as-one` with `mtxLengthConfig` taking an unknown type
silently, `refused-pattern` with BlockLength's `configure` dropping a
pattern it cannot compile, and `refused-bool`, `refused-strs` and
`refused-pats` with `cvHasType` answering true for a non-Boolean `bool`, a
scalar `strs` and a non-String item of `pats`. The same head fails
`block.rb` (BlockLength's receiver read with its whitespace) and
`modules.rb` (`omit_length` answering 0).
These pass on main (f792a47), the base of the report-only Style cops'
parameters, and hold the line that stage moved:

- `proj-style-report-only/confirmed/chain.rb` and
  `confirmed/legacy/chain.rb`: Style/MultilineBlockChain,
  Lint/DuplicateRequire and Lint/BooleanSymbol with `Enabled: true` and an
  `Exclude` (`legacy/`), accepted before and after; the excluded copy's
  directives are redundant. Both fail on the head with `Exclude` dropped
  from `RBC_NEUTRAL_KEYS` (`config.ts`), a one-line mutation.
- `proj-style-report-only/refused-bool/s.rb` (`AllowModifiersOnSymbols:
  'no'`) and `refused-strs/s.rb` (`AllowedConstants` a String, not a
  list): main refuses the key whatever its value; the head refuses it for
  its type. Each fails on the head with its branch of `cvHasType`
  (`cfgval.ts`) answering true, a one-line mutation each, and passes the
  other's.

`proj-params-refused-unsafe-flipped` now refuses an accepted key:
Style/AndOr's `EnforcedStyle` has its `unsafe` line in `cfg_accept.ts`
(this replaces the parameter channel's note above that it has none, and
that the refusal is main's), and the case holds the kind check. An
`EnforcedStyle` that is no String, or none of the cop's styles, has no
case: under the default `SupportedStyles` RuboCop's configuration check
ends its run (exit 2), and nishfmt's skip exits 1.

These pass on main (f792a47), where every changed parameter of these cops
is refused, and hold the line the Metrics complexity stage moved:

- `proj-metrics-complexity/refused-bool/s.rb`,
  `proj-metrics-complexity/refused-strs/s.rb`: a String where the `bool`
  and `strs` readers take true or false and a list. Each fails on the head
  with both type checks removed (`cvHasType` in `rbcChangedParam` and in
  `RbCop.param`), which formats the file.
- `proj-metrics-complexity/refused-pattern/s.rb`: a lookbehind, outside
  `cfgregexp.ts`'s subset. It fails on the head with `McxAllowed.set`
  (`metrics_complexity_help.ts`) noting nothing in `bad`, which formats the
  file with no pattern.

The files of a Ruby batch (up to 32 files or 16 KB, `RB_BATCH_BYTES` in
`src/main.ts`) share one `RubyEngine`, and with it an `RbcCache`: each
directory's configuration is resolved and planned once (`rbcPlan`), and
each file answers only the plan's relevance steps (Include and Exclude),
sharing what the steps make with the batch's files that answered the same
(`rbcApply`). `tests/run.sh` pads each `worker/ruby-params-*` run so that
the case's files are one worker claim, and so one batch. These pass on
main (cb14301), where every Ruby file has an engine of its own, and hold
the line the shared engine moved:

- `worker/ruby-params-leak`: fails on the head with the directory cache
  keyed by `""` rather than the directory (`rbcDirFor`), a two-line
  mutation: `b_default.rb` gets the configured directory's `Max: 15`, and
  its directive becomes redundant.
- `worker/ruby-params-exclude`: two files below one `.rubocop.yml` whose
  Metrics/MethodLength `Exclude` names the first. It fails on the head
  with what a plan makes kept under `""` rather than under the relevance
  answers (`rbcMadeFor`), a two-line mutation: `a_2_included.rb` gets the
  excluded file's cops, and its `disable` directive becomes redundant. Its
  directive is inline, as one with a matching `enable` opts the cop in
  (`rbConfigOptIn`), which asks the file's relevance again.

## Corrections that lose words

nishfmt keeps every comment `rubocop -a` would keep, and checks it: each
file's comments and its output's are printed (`src/ruby/samecomments.ts`)
and compared, and a difference is a formatter fault, but for the comments
of code a correction removes by design (below). Four of RuboCop's safe
corrections drop an author's words; nishfmt's ports keep them, laid out
as RuboCop lays out the nearest form it keeps (the comment on a line of its
own before the code), and `rubocop -a` run on nishfmt's output changes
nothing and reports no offense:

| Case | RuboCop | nishfmt | Reference bug or intended |
| --- | --- | --- | --- |
| `style_self_assignment_comment_kept.rb` | `x = x + # one` / `1` becomes `x += 1`, without the comment, which sat in the replaced expression | writes the expression's comments above the statement's line | a bug: the correction replaces the expression's source with the right operand's |
| `style_or_assignment_comment_kept.rb` | `unless v` / `# c` / `v = x` / `end` becomes `v \|\|= x`, without the comment | writes the comments of the `if` but the value's above it | a bug, as Style/SelfAssignment's |
| `style_trivial_accessors_comment_kept.rb` | `def a=(a) # :nodoc:` ... `end` becomes `attr_writer :a`, without the comment | writes the method's comments above the accessor | a bug, as Style/SelfAssignment's |
| `style_block_comments_end_trailing_text.rb` | `=end trailing words` becomes `# =end trailing w`, and the line after it is joined to it and commented out (`x = 1` lost); so does `=end` followed by blanks | cuts the `=end` line whole and writes `# trailing words` | a bug: `parts` assumes the comment ends in `=end` and a newline |

Each fails on main (4bf1edc), which writes what RuboCop writes. The
comments of an expression a correction replaces go above its line through
`rbKeepComments` (`src/ruby/help.ts`), as below. For each,
`rubocop -a` on the nearest form written by hand (the comment above the
statement; `trailing words` inside the `=begin` comment) gives the same
output as nishfmt.

What a correction may change in comments, all of it allowed by
samecomments.ts alone: a comment's whitespace and position, a `#` joining
two (Style/AccessorGrouping writes `# first # second`), an empty `#`
(Layout/EmptyComment), an annotation keyword's case and colon
(Style/CommentAnnotation), `=begin` and `=end` (Style/BlockComments), the
leading magic comments (Style/Encoding), and a rubocop directive with its
`--` explanation (Lint/RedundantCopDisableDirective and
RedundantCopEnableDirective; other text after the cops stays, as
`lint_redundant_cop_enable_directive_text_after.rb` pins). The code a safe
correction removes (Lint/UselessAssignment's `foo = `, Lint/Void's `1`) is
not checked: telling a safe rewrite from a changed meaning is each cop's
job. A file whose output would not parse is skipped.

An `=begin` comment that ends the file without a newline faults on main
and here (the file is left as it is); RuboCop writes `# =enil` for one.

More corrections drop comments, found where the check fired on corpus-lang
(main wrote RuboCop's output for them). nishfmt's ports keep the words the
same way, above the line of the code they replace. Every port that keeps a
comment writes it through `rbKeepComments` (`src/ruby/help.ts`), and
`rbCommentLine` picks the line: where a comment line above it would change
the code, the line moves up, past a line continued by a `\` (the comment
would end the continued line: `puts \` / `# c` / `x += 2` is a bare `puts`
and a statement) and to the first line of a string, symbol, regexp or
%-array the line starts inside or of a heredoc whose body or closing line it
is (the comment would become text; a heredoc node's range is its opener
alone). `rubocop -a` leaves each output unchanged, and each case fails on
main (4bf1edc):

| Case | RuboCop | nishfmt | Reference bug or intended |
| --- | --- | --- | --- |
| `lint_literal_as_condition_comment_kept.rb` | `if true` / `# c` / `x` / `else` ... `end` becomes `x`, and `if false` ... `else` / `# c` / `y` / `end` becomes `y`, without the comments of the branch it keeps that lie outside the branch's statements (`node.if_branch.source`); so does `begin` ... `end while false`, whose statements are joined, and `true && # c` / `y` | the kept branch's comments above the line | a bug: only the `elsif` correction takes the branch with its comments (`range_with_comments`) |
| `lint_redundant_splat_expansion_comment_kept.rb` | `when *[` / `# c` / `a, b, # d` / `]` becomes `when a, b`, without the comments (`lib/resolv.rb`) | the comments above the `when` | a bug: the elements are joined from their sources alone |
| `lint_literal_in_interpolation_comment_kept.rb` | `"a#{1  # c` / `}b"` becomes `'a1b'`, without the comment | the comment above the statement | a bug: the interpolation is rewritten as its value's text |
| `style_explicit_block_argument_comment_kept.rb` | a block that only yields becomes `&block`, without its body's comment (`spec/ruby/language/fixtures/yield.rb`) | the comment above the call | a bug, as above |
| `style_sole_nested_conditional_comment_kept.rb` | `if a # c` / `if b` ... becomes `if a && b`, without `# c`, and drops a comment after the outer `end` (`test/ruby/test_time_tz.rb`) | moves them above the `if`, where RuboCop moves the comments it keeps | a bug: correct_for_comment moves only the inner branch's comments |
| `layout_space_after_not_comment_kept.rb` | `! # c` / `y` becomes `!y`, without the comment; Style/BlockDelimiters puts one there (`(a \|\| !x.all? { ... }) # c` past the line limit, `test/ruby/test_yjit.rb`) | the comment above the line | a bug: the space removed holds the comment |

A comment written above a line inside a heredoc's body would become text,
and the check faults. These cases pin where the comment goes, each failing
on the branch head before it (5843dce), where Style/SelfAssignment,
OrAssignment and TrivialAccessors wrote it above the line of their node
itself and `rbCommentLine` took a heredoc's range for its opener alone; the
expected output is the comment above the statement's first line, and
`rubocop -a` leaves it unchanged:

| Case | The branch head before it |
| --- | --- |
| `style_self_assignment_comment_kept_continued.rb` | `puts \` / `# plus one` / `total += 2`: prints an empty line where the input prints 3 |
| `style_or_assignment_comment_kept_continued.rb` | `puts \` / `# default` / `value \|\|= 2`, as above |
| `style_trivial_accessors_comment_kept_continued.rb` | `return \` / `# the name` / `attr_reader :name`: returns `nil` |
| `style_self_assignment_comment_kept_in_string.rb` | the comment inside `"a` / `b"` and inside a heredoc's body: a formatter fault, the file skipped |
| `style_or_assignment_comment_kept_in_string.rb` | the same, in the second of two heredocs on one line |
| `style_trivial_accessors_comment_kept_in_string.rb` | the same, for a `def` interpolated in a string and in a heredoc |
| `lint_literal_in_interpolation_comment_kept_heredoc.rb` | `#{2 # two` / `}` in a heredoc: the comment in its body, a formatter fault |
| `lint_redundant_splat_expansion_comment_kept_heredoc.rb` | the same for `when *[1, # one` and Layout/SpaceAfterNot's `! # negated` in a heredoc's interpolations |

Style/SoleNestedConditional alone writes the comments it keeps elsewhere:
where RuboCop's `correct_for_comment` writes those it moves, just before the
outer `if` keyword. That is always code (inside an interpolation it stays
code), and a `\` before an `if` that is not a modifier follows a token after
which the newline that ends the comment is ignored (`x = \` / `# c` /
`if a && b` parses as before).

### Comments of code removed by design

Three corrections remove code because it is redundant or dead, and the
comments in it, or after it on the lines they remove, go with it. nishfmt
writes what RuboCop writes, and the check allows exactly those comments:
the cop hands the range it removes to `RbCop.commitDropping`
(`src/ruby/cop.ts`), the team collects the comments there of each
correction it merges (each once: Lint/EmptyInterpolation and
LiteralInInterpolation both remove `#{''}`), and formatRuby compares the
file's comments with its output's and those together
(`rbSameCommentsWith`, `src/ruby/samecomments.ts`). Each case fails on the
branch head before this (cbe609a), which kept the comments:

| Case | RuboCop |
| --- | --- |
| `lint_redundant_require_statement_comment_dropped.rb` | removes a `require` of a feature Ruby loads anyway, with the comments in it and the one after it on its line (`range_for_statement_removal` takes the whole line when the rest of it is a comment; `test/test_timeout.rb`) |
| `lint_literal_as_condition_comment_dropped.rb` | removes an `if` whose condition is a literal but for the branch that runs (`correct_if_node`), and a `while false` loop, with the comments of the condition's line, the dead branch, `else` and `end` (`class << File` ... `end if false` in `dir.rb`, `def` ... `end if false` in `test/ruby/test_iseq.rb`, `if false # c` in `test/ruby/test_settracefunc.rb`) |
| `lint_empty_interpolation_comment_dropped.rb` | removes an empty interpolation (`corrector.remove(begin_node)`), and Lint/LiteralInInterpolation one whose value prints as nothing (`nil`, `''`), with what it holds (`lib/unicode_normalize/tables.rb`) |

What survives Lint/LiteralAsCondition is the branch that runs: from the
line after the condition, `then` or `else` before it to the line of the
keyword after it (`branchRegion`). Its comments are kept, as above; a
comment after `if true` or `else` on their own line goes with that line.

### Guard cases

`lint_literal_in_interpolation_comment_kept.rb` passes on the branch head
before the removals by design (cbe609a) and holds the line between an
interpolation removed and one rewritten: it fails on main (4bf1edc), and
with Lint/LiteralInInterpolation dropping the comments of every
interpolation it rewrites (`repl.length === 0` made always true), a
one-line mutation run through a Ruby-only driver. The three
`_comment_dropped.rb` cases fault when formatRuby compares without the
comments removed by design (`e.keepDrop` replaced by an empty print), and
`lint_literal_as_condition_comment_kept.rb` fails when no branch survives
(`branchRegion` replaced by no region).

`comments_rewritten_by_safe_cops.rb` passes on main (4bf1edc) and holds
the allowances above; each of these one-line mutations of samecomments.ts,
run through a Ruby-only driver, makes it fault: the directive counted, its
`--` explanation counted, magic comments counted, the annotation keyword
read as written, `=begin`/`=end` counted, pieces not split at `#`, and
empty pieces counted. `lint_redundant_cop_enable_directive_text_after.rb`
(already a case) faults when the text after a directive's cops is not
counted, the one mutation the other guard passes.

## Quote styles

Style/StringLiterals and Style/StringLiteralsInInterpolation follow their
`EnforcedStyle` (`rbcFollowedParam`, `src/ruby/config.ts`): StringLiteralsHelp's
`wrong_quotes?` for either style (`rbWrongQuotes`, `src/ruby/util.ts`) and
StringLiteralCorrector's `str.inspect` under double quotes. Of the cops that
read the style for themselves (`string_literals_config`, `for_enabled_cop`),
only Style/EmptyLiteral is enabled by default; it takes
`RbFileConfig.dqPreferred`, which is single quotes when Style/StringLiterals is
disabled. Style/QuotedSymbols, EmptyHeredoc and RedundantRegexpArgument read it
too, but are pending, so never run here. Every other cop that writes a string
writes it with fixed quotes (StringConcatenation `"`, RedundantPercentQ and
CharacterLiteral `'`, Util#to_string_literal), and Style/StringLiterals turns
it in a later pass.

String#inspect (`rbInspectStr`, `src/ruby/ast.ts`) escapes the code points
Ruby 3.3 does not print in a UTF-8 string: `src/ruby/print_table.ts`,
generated by `genprint.rb` from Ruby's own `inspect` (Unicode 15.0.0), and a
`\x` escape for each byte of an invalid sequence (String#valid_encoding?'s
bounds). Both were checked against Ruby 3.3.6 for every code point and for
11264 invalid byte sequences; `genprint.rb` under Ruby 3.3.14, the patched
3.3, gives the same ranges.

## Directive comments and config-disabled cops

CommentConfig#inject_disabled_cops_directives models each cop the
configuration does not enable (Registry#disabled_names: Enabled false, or
pending and not enabled) as a `disable` before the first line. A cop opted in
by an `enable` (`opted_in_by`, Team's `mobilize`) therefore runs only from
that `enable` on. `RbSource.useConfigState` analyzes the directives again with
the file's cop states, line 0 standing for -Infinity.

## The work bound

Each pass of the inspection loop keeps its source, tokens, AST and rewrites
until the file is done (Nish frees nothing sooner), so memory grows with the
code points all passes inspect together, about 100 bytes each. RuboCop runs
up to 200 passes (`Runner::MAX_ITERATIONS`). A file whose corrections keep
growing it reaches gigabytes before RuboCop's loop check would stop it:
ruby/ruby's `benchmark/app_lc_fizzbuzz.rb` (a lambda-calculus FizzBuzz,
15 KB on one line) grows to 1.5 million code points by pass 30. RuboCop
1.92.3 never settles it: it runs all 200 passes (131 million code points
in all, about 5 minutes and 1.1 GB) and reports `Infinite loop detected
... caused by Layout/BlockAlignment, Layout/IndentationWidth,
Layout/LineLength`. nishfmt's passes match RuboCop's length for length, and
main died of memory exhaustion at pass 49 (14 GB in 13 s).

`RB_MAX_WORK` (`src/ruby/run.ts`) caps the sum at 8 million code points,
both inspection loops counted: past it the file is left as it is, with
`its corrections outgrow the work bound`, and the run fails, as RuboCop's
does on such a file. That costs about 0.85 GB at most. The largest sum on
either corpus is 705101 (`fastlane_fastlane/fastlane_core/spec/itunes_transporter_spec.rb`
in `repos2.txt`; 537082 in `repos.txt`), so no corpus file comes within a
factor of 11. The bound also gives up inputs RuboCop does settle, given
enough passes: `skip_lambda_nesting_outgrows.rb`, reduced from the
benchmark file and written twice, settles after 98 passes in RuboCop (30 s,
227 MB), and main formatted it as RuboCop does, in 1.8 s and 1.8 GB; the
case fails on main, which formats it. Formatting such a file in bounded
memory would mean freeing each pass's memory, which the cops' state, kept
in `e.team` across passes, does not allow without a rework.

## What is not ported

A configuration that asks for any of these leaves the file untouched
(`unsupported configuration: ...`) and fails the run:

- a TargetRubyVersion other than 3.3 (RuboCop's default, with no
  configuration and no `.ruby-version` or other source, is 2.7; below 3.3
  RuboCop parses with the parser gem rather than Prism, and cops gate on the
  version);
- a cop RuboCop does not enable by default, turned on by the configuration,
  by `NewCops: enable`, or by a directive comment that opts it in
  (`# rubocop:enable Style/AsciiComments`, say);
- a cop parameter other than its default (`EnforcedStyle`, `Max`, ...), but
  the quote styles above;
- (what nishfmt follows of a cop's parameters, what it refuses, and why, is
  in [docs/ruby-config.md](../../docs/ruby-config.md));
- plugins (`plugins:`, `require:`), ERB in a configuration, remote
  `inherit_from`, `inherit_gem`, and Regexp `Include`/`Exclude` patterns.

## Pattern parameters

Nish has no regex, so the pattern parameters (`AllowedPatterns`,
`IgnoredPatterns`, Naming/FileName's `Regex`) go through
`src/ruby/cfgregexp.ts`, a subset of Ruby's Regexp written for nishfmt:
`rbxCompile` is `Regexp.new(source)` for a source in the subset and null for
any other, and `rbxMatch` is `match?` over a UTF-8 subject. A pattern outside
the subset leaves the file untouched rather than guessed at. The file's
header lists the subset; what it leaves out, and why:

- `\b` and `\B`: Ruby reads `\w` as ASCII but the word boundary as Unicode
  (`/a\b/.match?("aé")` is false), and the port carries no Unicode word table.
- Lookaround, atomic groups, absence operators, backreferences, subexpression
  calls, named groups, inline options and comments, `\G`, `\K`, `\p{...}`,
  POSIX brackets, nested classes and `&&`, possessive and nested quantifiers
  (`a*+`, `a**`), `{n}?` (Ruby reads it as `(?:a{n})?`), control and meta
  escapes, an escaped letter or digit that is no escape listed in the header,
  a `{` that is no interval (Ruby reads it literally), and a `-` inside a
  class other than first or last (`[a-z-9]`, which Ruby reads literally with
  a warning).
- Repeat counts above 1000 and patterns past 20,000 instructions (Ruby
  allows counts to 100,000).

`src/ruby/cops/allowed_help.ts` ports the AllowedMethods and AllowedPattern
mixins over plain lists. A subject that is not valid UTF-8, where Ruby raises
ArgumentError, faults the file: nishfmt parses no such source.

`tools/ruby/regexp/gen.rb` writes `tools/ruby/regexp/cases.txt` under Ruby 3.3
(hand-written patterns, Ruby's errors, and 1,500 seeded random patterns from
the subset's grammar, each against the same 141 subjects, 20 of them 20 to 80
characters long); `tests/run.sh`
builds `tools/ruby/regexp/check.ts` and fails on any answer that differs from
Ruby's, any subset pattern refused, any refused pattern accepted, or any
fault() (the module's guards are on states its invariants rule out). Regenerate
the file after a change to the subset:
`LC_ALL=C.UTF-8 ruby tools/ruby/regexp/gen.rb > tools/ruby/regexp/cases.txt`.

## Naming parameters

`proj-naming` sets every key nishfmt follows for Naming/VariableNumber,
MethodParameterName, ClassAndModuleCamelCase and FileName off its default,
in the case's `.rubocop.yml` and in subdirectories whose own `.rubocop.yml`
inherits it and changes one value more (`non_integer/`, `normalcase/`,
`flat/`, `loose/`). Each key has a `rubocop:disable` that its value makes
needed and the default would make redundant, or the reverse, so a cop that
ignores the key keeps or drops the wrong directive; IgnoreExecutableScripts
shows in the exit status instead (`scripts/RunTool.rb` against
`flat/bin/RunTool.rb`), since a directive cannot come before the `#!` line
that FileName's global offense is on. The `refused-*/` subdirectories hold
one refused value each: a pattern outside the subset (AllowedPatterns,
Regex), a metacharacter in ClassAndModuleCamelCase's AllowedNames, an
AllowedAcronyms entry past ASCII, and a value of the wrong type for `bool`,
`str`, `strs` and `pats`.

FileName reads the file's absolute path (`processed_source.file_path` is
expanded against the working directory) for CheckDefinitionPathHierarchy,
so a root that names a directory above the project changes the namespace:
the case's files sit under `lib/` and `app/`, below any such directory.
`to_module_name` and the acronyms use `String#capitalize`, Unicode's case
mapping past ASCII: a path component of the namespace that is not ASCII
skips the file, and an acronym that is not ASCII refuses the configuration.
A namespace that is an expression rather than a constant (`class
foo::Bar`) faults the file: RuboCop reads its children as a constant's, and
raises on most of them.

An `EnforcedStyle` outside `SupportedStyles` is refused, but has no case:
RuboCop's configuration validator exits 2 on it, and nishfmt exits 1 for a
file it skips.

The case's whole-file `rubocop:disable Naming/FileName` directives end with
a `rubocop:enable`: a redundant disable with no enable is removed as RuboCop
removes it, but nishfmt still counts the first pass's
Lint/MissingCopEnableDirective offense and exits 1 where RuboCop exits 0
(on main too, f792a47, with any cop's directive).

### Guard cases

`proj-naming/refused-camel/plain.rb` passes on main (f792a47), which
refuses the parent's ClassAndModuleCamelCase AllowedNames with the same
message. It holds the refusal of a metacharacter in AllowedNames: with
`nccLiteral` answering true for every name, a one-line mutation of the full
binary, the file is formatted and the case fails.
