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
  are read by Prism, so RuboCop formats the file; only bytes that are not
  UTF-8 make it skip (`skip_encoding_us_ascii_regexp_escape.rb`,
  `skip_encoding_us_ascii_regexp_split_char.rb`). It fails on a mutation
  where `rbEncRegexp` answers RB_RX_INVALID for every escape past ASCII.
- `encoding_us_ascii_emacs_suffix.rb` (with `skip_encoding_binary_emacs_suffix.rb`):
  Ruby's parser rejects `binary-mac` and `ascii-8bit-dos` but takes the
  other names with an emacs suffix, so a suffixed `us-ascii` formats. It
  fails on a mutation where `rbEncMagicName` answers an unknown name for
  every suffixed name.
- `encoding_binary_reparse_scope.rb` (with
  `skip_encoding_binary_high_escape.rb`): a binary source with string
  values past ASCII still formats; only one that interpolates such a
  literal (`"#{"\xe9"}"`, which Lint/LiteralInInterpolation writes as a raw
  byte) is skipped. It fails on an intermediate head that skipped every
  binary source with a value past ASCII.
