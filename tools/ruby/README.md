# Ruby parser generators

`src/ruby/tables.ts` and `src/ruby/lexer.ts` are generated from the parser gem
3.3.13.0 (MIT License), whose lexer and parser are themselves generated (Ragel
and racc). To regenerate:

    python3 gentables.py ../../src/ruby/tables.ts
    G=<parser gem>/lib/parser
    # The lexers' `advance` methods, cut from the generated sources:
    sed -n '/^  def advance$/,/^  def version?/p' $G/lexer-F1.rb > advance.rb
    sed -n '/^  def advance(p)$/,/^  def read_character_constant/p' $G/lexer-strings.rb > sadvance.rb
    python3 post.py advance.rb 'switch (_lex_trans_actions[_trans]) {' > main_actions.ts
    python3 post.py sadvance.rb 'switch (_lex_actions[_acts - 1]) {' > str_actions.ts
    python3 assemble.py

The parser (`src/ruby/parser.ts`) is racc's driver over the tables, with the
grammar's reduce actions translated from the generated ruby33.rb:

    python3 genparser.py $G/ruby33.rb ../../src/ruby/parser.ts

`src/ruby/registry.ts` (the enabled cops in registry order and each one's
`autocorrect_incompatible_with`) and `coporder.txt` (the order `genteam.py`
reads) are read from the RuboCop that is loaded:

    ruby genregistry.rb > ../../src/ruby/registry.ts
    npx biome format --write ../../src/ruby/registry.ts

`src/ruby/config_table.ts` (RuboCop's default configuration, one JSON entry
per section, each cop's defaults in short, and every registry name) is read
from the RuboCop that is loaded the same way:

    ruby genconfig.rb > ../../src/ruby/config_table.ts
    npx biome format --write ../../src/ruby/config_table.ts

`genproj.sh` writes the references of a project case,
`tests/cases/ruby/proj-<name>/` (a directory with its own `.rubocop.yml`):
`rubocop -a` on each file its `sources` lists, in a fresh copy, gives
`<f>.expected`, `<f>.status`, the `Infinite loop detected` lines as `<f>.err`
and a changed mode as `<f>.mode`; a case with a `walk` file runs
`rubocop -a .` once instead. `tests/run.sh` says how each is checked. A
`.gitignore` inside a case is part of it (RuboCop does not read it): add
the files it names with `git add -f`.

    bash genproj.sh ../../tests/cases/ruby/proj-<name>

`src/ruby/builder.ts` (Builders::Default with RuboCop's flags) and
`src/ruby/ast.ts` are hand-written. RuboCop parses TargetRubyVersion 3.3
through Prism's parser-gem translation, so where Prism builds a different
tree the port follows Prism (see the overrides in `genparser.py`).

`rl2ts.py` translates the Ruby of the Ragel actions, `post.py` the idioms it
leaves, and `assemble.py` splices both machines into `lexer_tmpl.ts`.
`astdump.rb` and `toklog.rb` print RuboCop's AST and the parser's tokens, the
references the Ruby front end is compared against.

## Upgrading RuboCop

The upgrade to 1.92.3 (rubocop-ast 1.52.0, regexp_parser 2.13.4,
racc 1.8.1; parser 3.3.13.0 and prism 2.1.0 unchanged) was found by testing
rather than by reading alone:

- Install each stack in its own `GEM_HOME`. `gem install rubocop -v X`
  also pulls the newest rubocop-ast, regexp_parser and racc, and Ruby loads
  the newest; uninstall them and check `rubocop -V`.
- Cut the code blocks the release adds to RuboCop's specs
  (`git diff -U0 vA vB -- spec/rubocop/cop spec/rubocop/cli`, each
  `<<~RUBY` block made only of added lines, with the `^^^` annotation lines
  removed) into one file each, and run both RuboCop versions and nishfmt on
  them with the corpus config. A file the two versions format differently
  and nishfmt does not match is a change to port; the cop it comes from is
  the one whose 1.92.3 code decides the difference. Default config means all
  default cops run on every block, so a spec of a disabled cop can still
  show a change in an enabled one.
- Regenerate `src/ruby/registry.ts` with `genregistry.rb`: a release often
  adds `autocorrect_incompatible_with` pairs, and some changelog fixes are
  nothing else.
- `genexceptions.rb` and `nil.methods` depend on what the RuboCop process
  loads; compare them between the two versions in one environment before
  regenerating, since the committed tables come from another one.

## Guard cases

Cases in `tests/cases/ruby/` that pass on the binary before the change they
came with, and hold the line it moved:

- `encoding_binary_ascii.rb` and `encoding_windows_1252_ascii.rb` (with the
  magic-comment encodings, `src/ruby/encoding.ts`): a file in an encoding
  other than UTF-8 whose source is ASCII formats as RuboCop formats it; the
  skips for non-ASCII sources in those encodings must not reach it. Both
  fail on a mutation where `rbEncodingHandled` answers false for every
  encoding but UTF-8.
- `encoding_us_ascii_regexp_utf8_escape.rb` (same change): regexp escapes
  past ASCII that spell UTF-8 characters, or sit in a binary (`n`) regexp,
  are read by Prism, so RuboCop formats the file. It failed on a mutation
  where `rbEncRegexp` answers RB_RX_INVALID for every escape past ASCII,
  until a source in another encoding stopped checking its regexps
  (`encoding_us_ascii_regexp_escapes.rb`).
- `encoding_us_ascii_emacs_suffix.rb`: Ruby's parser takes a name with an
  emacs suffix, so a suffixed `us-ascii` formats.
- `encoding_binary_reparse_scope.rb` (with
  `skip_encoding_binary_high_escape.rb`): a binary source with string
  values past ASCII still formats; only one that interpolates such a
  literal (`"#{"\xe9"}"`, which Lint/LiteralInInterpolation writes as a raw
  byte) is skipped. It fails on an intermediate head that skipped every
  binary source with a value past ASCII.

## Files RuboCop refuses

nishfmt's objective is that RuboCop finds nothing to change once it has run,
not that it refuses what RuboCop refuses, so `src/ruby/encoding.ts` formats
these as RuboCop formats the nearest file it accepts. Each case fails on the
base binary (main 814ca57), which skipped it.

- `encoding_unknown.rb`: a magic comment naming an encoding Ruby does not
  know (`# coding: foo`; Lint/Syntax). An ASCII source reads as in any other
  ASCII-compatible encoding; the expected output is RuboCop's for
  `iso-8859-1`. A non-ASCII source in such an encoding is still skipped.
- `encoding_binary_emacs_suffix.rb`: `binary-mac`, which Ruby's parser
  rejects though `Buffer.recognize_encoding` reads the source as binary. It
  reads as binary (RuboCop's output for `binary`), so a scope whose string
  holds a byte past ASCII keeps its parentheses (rbEncReparseUnequal).
- `encoding_us_ascii_regexp_escapes.rb`: regexps in a US-ASCII source whose
  escapes are not UTF-8 (`/\x9F/`, `/\xc2 \xa1/`, `/\xff/s`, `/\M-a/`),
  which Prism refuses as it does in a UTF-8 source, where this port already
  formatted them, and an EUC-JP (`e`) regexp and an interpolated one, which
  RuboCop formats. The expected output is RuboCop's for the same file with
  ASCII escapes of the same width.

Still skipped, since nishfmt could not write what RuboCop writes, or RuboCop
writes code that no longer parses: a binary source that interpolates a
literal past ASCII (`skip_encoding_binary_high_escape.rb`, written as a raw
byte) or holds non-ASCII text (`skip_encoding_binary_non_ascii_string.rb`,
transcoded to escapes), a non-ASCII source in another encoding, a US-ASCII
source a correction makes non-ASCII (`skip_encoding_us_ascii_word_array.rb`),
a regexp in a binary source whose reading is not decided here (an encoding
flag, `\M-`, interpolation; RuboCop formats it), and a correction that
breaks the file: an empty heredoc terminator indented
(`skip_closing_heredoc_indentation_empty_identifier.rb`), parentheses
removed before a brace block (`skip_def_with_parentheses_brace_block.rb`),
a `-x` script's `#!ruby` line commented out (`skip_shebang_other_interpreter.rb`).

### Parser errors

The parser gem's builder and grammar, and Prism, report errors on code whose
tree is otherwise the one a valid file of the same shape builds. The port
does not raise these, so nishfmt formats the file as RuboCop formats that
file (with a token of the same width: `def f(&)` for `def f`, `*b` for `&b`,
`class F` for `def f`, `@v` for `@1`, `/xm` for `/xz`), with the construct
put back. The diagnostics the grammar does not raise are `FORMATTED_DIAGNOSTICS`
in `genparser.py` (and `check_kwarg_name`); the builder's and lexer's are
gone. Each case fails on the base binary (main 814ca57), which skipped it:

- `syntax_anonymous_arguments.rb`: `...`, `&`, `*` or `**` passed on in a
  method that declares none.
- `syntax_definitions.rb`: a class or module defined in a method body, a
  constant assigned in one (dynamic constant assignment), a keyword argument
  named like a constant.
- `syntax_block_arguments.rb`: a block argument and a literal block on one
  call, a block argument to `yield`.
- `syntax_patterns_and_names.rb`: a pattern variable or hash pattern key
  repeated, a string key that is not a local variable name, `_1` to `_9` as
  a variable or parameter name, `@1` and `@@2`, an unknown regexp option.

Still refused, each because a cop reads the construct, so the output for it
differs from RuboCop's for any fixed file. Each `skip_` case below is a guard
that passes on the base binary too, and fails once its check is taken out
(the mutation's output in parentheses):

- `skip_endless_setter.rb`: an endless setter, which Style/TrivialAccessors
  rewrites as `attr_writer` (`attr_writer :name`).
- `skip_circular_argument.rb`: `def f(a = a)`, where the default reads the
  argument, so Lint/UnusedMethodArgument leaves `a` (`def f(a = a)`, where
  RuboCop writes `_a` for `a = b`).
- `skip_duplicate_argument.rb`: `def f(a, a)`; which name is used decides
  Lint/UnusedMethodArgument (`a, a`; RuboCop writes `a, _b` for `a, b`). The
  same holds for block parameters.
- `skip_numbered_and_ordinary_parameters.rb`: `{ |y| _1 }`, where
  Lint/UnusedBlockArgument leaves `y` (RuboCop writes `_y` for `_z`).
- `skip_return_in_class_body.rb`: `return 1` in a class body, whose value
  Lint/TopLevelReturnWithArgument removes (`return if x`; in a method
  RuboCop keeps `return 1`).
- `skip_else_without_rescue.rb`: `else` without `rescue`, whose body
  Style/RedundantReturn reads as the method's value (`3`; RuboCop keeps
  `return 3` under `ensure`).

Also still refused: a numbered parameter in a block nested in one that uses
them, `...` after a rest argument, an anonymous argument a block declares
too (ambiguous), a pinned name that is not a local variable (the tree has a
method call there), a trailing `_` in a number (Style/NumericLiterals reads
the digits), `def 1.foo`, `$0abc`, `a? = 1` and `yield` with a literal block
(the port refuses those elsewhere too), assignments to `self`, `nil` or
`$1`, `BEGIN` in a method, `alias $a $1`, `a&.b, c = ...`, `class foo`,
positional arguments named like constants or variables, and invalid escapes
and numbers: the grammar builds no tree for them, or its value is not one
a fixed file has.
