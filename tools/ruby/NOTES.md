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
| `proj-walk` | a directory walk: AllCops `Include` merged by `inherit_mode`, `Exclude`, a hidden directory, `vendor/`, a shebang script, and `.gitignore` not read (`d.rb` is added with `git add -f`) |

### Guard cases

These pass on the base binary (6ada648) and hold a line the change moved:

- `proj-config/info.rb`: its only offense is from a cop with `Severity:
  info`, so `rubocop -a` exits 0. The base binary exits 0 on every file;
  the guard fails (exit 1) on the head with the info check in
  `rbOffenseFails` (`src/ruby/run.ts`) removed, a one-line mutation run
  through a driver that prints `RubyEngine.failed`.

## Corrections that lose words

nishfmt keeps every comment `rubocop -a` would keep, and checks it: each
file's comments and its output's are printed (`src/ruby/samecomments.ts`)
and compared, and a difference is a formatter fault. Five of RuboCop's
safe corrections drop an author's words; nishfmt's ports keep them, laid out
as RuboCop lays out the nearest form it keeps (the comment on a line of its
own before the code), and `rubocop -a` run on nishfmt's output changes
nothing and reports no offense:

| Case | RuboCop | nishfmt | Reference bug or intended |
| --- | --- | --- | --- |
| `lint_redundant_require_statement_comment_kept.rb` | removes `require 'set' # we need sets` with its comment (`range_for_statement_removal` takes the whole line) | removes the statement and keeps the comment where it stood | intended removal; the comment goes with the line as a side effect |
| `style_self_assignment_comment_kept.rb` | `x = x + # one` / `1` becomes `x += 1`, without the comment, which sat in the replaced expression | writes the expression's comments above the statement's line | a bug: the correction replaces the expression's source with the right operand's |
| `style_or_assignment_comment_kept.rb` | `unless v` / `# c` / `v = x` / `end` becomes `v \|\|= x`, without the comment | writes the comments of the `if` but the value's above it | a bug, as Style/SelfAssignment's |
| `style_trivial_accessors_comment_kept.rb` | `def a=(a) # :nodoc:` ... `end` becomes `attr_writer :a`, without the comment | writes the method's comments above the accessor | a bug, as Style/SelfAssignment's |
| `style_block_comments_end_trailing_text.rb` | `=end trailing words` becomes `# =end trailing w`, and the line after it is joined to it and commented out (`x = 1` lost); so does `=end` followed by blanks | cuts the `=end` line whole and writes `# trailing words` | a bug: `parts` assumes the comment ends in `=end` and a newline |

Each fails on main (4bf1edc), which writes what RuboCop writes. The
comments of an expression a correction replaces go above its line through
`rbCommentsOutside` (`src/ruby/help.ts`). For each,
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

Seven more corrections drop comments, found where the check fired on 8
files of corpus-lang (main wrote RuboCop's output for them). nishfmt's ports
keep the words the same way, above the line of the code they replace
(`rbKeepComments`, `src/ruby/help.ts`), or above the first line of the
statement where that line is continued by a `\` or starts inside a string,
symbol, regexp or %-array, which a comment line would change. `rubocop -a`
leaves each output unchanged, and each case fails on main (4bf1edc):

| Case | RuboCop | nishfmt | Reference bug or intended |
| --- | --- | --- | --- |
| `lint_literal_as_condition_comment_kept.rb` | removes `class << File` ... `end if false` and `def` ... `end if false` whole, with their comments (`dir.rb`, `test/ruby/test_iseq.rb`), and `if false # c` with its comment (`test/ruby/test_settracefunc.rb`); `if true # a` keeps the branch only | removes the same code, and keeps the comments it held but those of the code kept | intended removal of dead code; the comments go with it as a side effect |
| `lint_redundant_splat_expansion_comment_kept.rb` | `when *[` / `# c` / `a, b, # d` / `]` becomes `when a, b`, without the comments (`lib/resolv.rb`) | the comments above the `when` | a bug: the elements are joined from their sources alone |
| `lint_empty_interpolation_comment_kept.rb` | `"#{''  # c` / `}"` becomes `''` (Lint/EmptyInterpolation and LiteralInInterpolation), without the comment (`lib/unicode_normalize/tables.rb`) | the comment above the statement | a bug: the interpolation is removed with what it holds |
| `style_explicit_block_argument_comment_kept.rb` | a block that only yields becomes `&block`, without its body's comment (`spec/ruby/language/fixtures/yield.rb`) | the comment above the call | a bug, as above |
| `style_sole_nested_conditional_comment_kept.rb` | `if a # c` / `if b` ... becomes `if a && b`, without `# c`, and drops a comment after the outer `end` (`test/ruby/test_time_tz.rb`) | moves them above the `if`, where RuboCop moves the comments it keeps | a bug: correct_for_comment moves only the inner branch's comments |
| `layout_space_after_not_comment_kept.rb` | `! # c` / `y` becomes `!y`, without the comment; Style/BlockDelimiters puts one there (`(a \|\| !x.all? { ... }) # c` past the line limit, `test/ruby/test_yjit.rb`) | the comment above the line | a bug: the space removed holds the comment |

Lint/LiteralInInterpolation leaves the keeping to Lint/EmptyInterpolation
where both remove the same interpolation in one pass (`#{''  # c}`), or the
comment would be written twice; with Lint/EmptyInterpolation disabled, the
comment is lost there and the check faults. A comment written above a line
inside a heredoc's body would become text, and the check faults too.

### Guard cases

`comments_rewritten_by_safe_cops.rb` passes on main (4bf1edc) and holds
the allowances above; each of these one-line mutations of samecomments.ts,
run through a Ruby-only driver, makes it fault: the directive counted, its
`--` explanation counted, magic comments counted, the annotation keyword
read as written, `=begin`/`=end` counted, pieces not split at `#`, and
empty pieces counted. `lint_redundant_cop_enable_directive_text_after.rb`
(already a case) faults when the text after a directive's cops is not
counted, the one mutation the other guard passes.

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
- a cop parameter other than its default (`EnforcedStyle`, `Max`, ...);
- plugins (`plugins:`, `require:`), ERB in a configuration, remote
  `inherit_from`, `inherit_gem`, and Regexp `Include`/`Exclude` patterns.
