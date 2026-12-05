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
