# What nishfmt reads from `.rubocop.yml`

nishfmt formats a Ruby file as `rubocop -a` 1.92.3 does with the
configuration RuboCop reads for that file. This page is the one reference
of what that configuration may hold: what nishfmt follows, what it ignores
because it cannot change what `rubocop -a` writes, and what makes it leave
the file untouched, and why. The code is `src/ruby/config.ts` (finding,
loading and resolving the configuration), `src/ruby/cfgval.ts` (the YAML
reader), `src/ruby/cfg_accept.ts` (the cop parameters followed at any
value) and `src/ruby/cop.ts` (the readers the cops take them through).

## The rule

A setting is followed only where nishfmt writes what `rubocop -a` writes
under it. Anything else in the configuration, set to anything but its
default, leaves the file untouched with `skipped <path> (unsupported
configuration: <reason>)`, and the run fails, as for any file RuboCop would
format differently.

A parameter of a cop whose correction `rubocop -a` never applies (a cop
with no corrector, or one whose correction is unsafe and left off) still
changes what `-a` writes, through one channel:
`Lint/RedundantCopDisableDirective` removes a `# rubocop:disable` comment
for a cop that reports nothing in its range. So such a parameter is not
ignored but followed in the cop's detection: a `Max` the cop does not read
would keep a directive RuboCop removes, or remove one it keeps.

## Files

- **The configuration file.** The nearest `.rubocop.yml` in the file's
  directory or above it, up to the project root (the directory of the
  topmost `Gemfile`, else `gems.rb`, above the working directory); else
  the project root's `.config/.rubocop.yml` or `.config/rubocop/config.yml`;
  else RuboCop's defaults. Its `inherit_from` files (local paths; nested at
  most 32 deep) with `inherit_mode`, and the `AllCops` `Exclude` of the
  topmost `.rubocop.yml` above it (`add_excludes_from_files`).
- **Not read**, so that a developer's own settings never change what
  nishfmt writes: `~/.rubocop.yml`, `$XDG_CONFIG_HOME/rubocop/config.yml`,
  `RUBOCOP_OPTS`, `RUBOCOP_TARGET_RUBY_VERSION` and a `.rubocop` options
  file. A file with no project configuration, for which RuboCop would read
  the user's, gets RuboCop's defaults instead, and then the Ruby version
  below: with no version source that is 2.7, and the file is refused
  (`TargetRubyVersion 2.7`).
- **The Ruby version**, as `TargetRuby` finds it: `AllCops`
  `TargetRubyVersion`, else the version a single `*.gemspec` names
  (refused), else `.ruby-version`, `mise.toml`, `.tool-versions`, then
  `Gemfile.lock` or `gems.locked`, else 2.7. Only 3.3 is followed.
- **Refused in a file:** ERB (`<%`), `plugins`, `require` and
  `inherit_gem` with any entry, an `inherit_from` that is a glob, a URL or
  under `~`, YAML outside what `cfgval.ts` reads, and a cop name RuboCop's
  obsoletion rules refuse or rename.

### Windows

The same files are found and read, by Windows paths, as RuboCop's own code
reads them there (`src/ruby/cfgpath.ts`; the cases are
`tests/cases/ruby/win-*/`):

- A search upwards ends at the drive's root (`C:/`), or at a UNC path's
  share (`//server/share`), which it looks in too (`win-drive-root`,
  `win-drive-root-gemfile`).
- `\` and `/` both part the names of a path given to nishfmt, of an
  `inherit_from` and of an `Exclude` pattern (`win-inherit`, `win-exclude`).
  An `Include` pattern is matched as it is written, where `\` is an escape, so
  `lib\case.rb` matches nothing (`win-exclude`).
- Patterns tell case, as on other systems, though Windows' file names do
  not. A path has the case it was given in, but for its last name, which takes
  the case it has on disk when it is short enough to be an 8.3 name: at
  most 12 characters, with at most 3 after the last `.` (`win-case`,
  `win-absolute`). The files of a directory have the case they have on disk.
- The working directory is the one nishfmt was started in, through links and
  substituted or mapped drives (`rbWorkingDir` in `src/ruby/config.ts`, which
  asks `cmd.exe` for it). In a UNC working directory, where `cmd.exe` cannot
  say, it is the path links resolve to.
- Refused: a path relative to another drive's working directory (`D:x.rb`) or
  a device path (`//?/`, `//./`), and an `inherit_from` that starts with one
  `/`, which names no drive.

Line endings are what `rubocop -a` leaves on Windows (`src/ruby/eol.ts`):

- A file it corrects is written with CRLF on every line, whatever it had
  (`win-lf-dirty`, `win-mixed`, `win-crlf`).
- `Layout/EndOfLine`'s style is `native`, which is CRLF: a file with an LF
  line that needs no correction is left as it is, and its offense fails the
  run (`win-lf-clean`, `win-mixed-clean`, `win-mixed-last`). `Enabled: false`
  turns that off; another `EnforcedStyle` is refused, as on every system.
- On other systems a file with a carriage return is left untouched, as it
  does not parse to nishfmt; on Windows only one with a carriage return that
  ends no line is.

## `AllCops`

| Key | What nishfmt does |
| --- | --- |
| `TargetRubyVersion` | followed: 3.3 only |
| `Include`, `Exclude` | followed, by the walk and by each cop's relevance (String patterns; a Regexp is refused) |
| `RubyInterpreters` | followed by the walk (an entry it cannot match is refused) |
| `NewCops` | followed: `enable`, `pending` or `disable` |
| `EnabledByDefault` | followed |
| `DisabledByDefault` | refused when true |
| `inherit_mode` | followed in the merge |
| `TargetRailsVersion`, `DefaultFormatter`, `DisplayCopNames`, `DisplayStyleGuide`, `StyleGuideBaseURL`, `DocumentationBaseURL`, `DocumentationExtension`, `ExtraDetails`, `SuggestExtensions`, `UseCache`, `CacheRootDirectory`, `AllowSymlinksInCacheRootDirectory`, `MaxFilesInCache`, `FailLevel`, `Severity` | ignored: they change RuboCop's report, never what `-a` writes |

Any other `AllCops` key off its default is refused (`AllCops: <key>`).

## Each cop

These keys of any cop's section are followed:

| Key | What nishfmt does |
| --- | --- |
| `Enabled` | `true`, `false`, `pending` (with `NewCops`) and `override_department`; `preview` is refused. Turning on a cop nishfmt does not hold is refused, and so is turning off a cop whose enabled state another cop reads. |
| `Include`, `Exclude` | whether the cop inspects the file (`Base#relevant_file?`), with the department's `Exclude` joined to the cop's |
| `AutoCorrect` | `false` or `disabled` leaves the cop's offenses uncorrected |
| `Safe`, `SafeAutoCorrect` | `false` leaves the cop's offenses uncorrected under `-a`; `true` on a cop whose correction is unsafe by default is refused (`<cop>: Safe`) |
| `Severity` | `info` keeps the cop's offenses from failing the run |
| `inherit_mode` | followed in the merge |

`Description`, `StyleGuide`, `References`, `Reference`, `VersionAdded`,
`VersionChanged`, `VersionRemoved`, `Details`, `StyleGuideBaseURL`,
`DocumentationBaseURL`, `DocumentationExtension`, `SupportedStyles`,
`SupportedStylesAlignWith`, `SupportedLastArgumentHashStyles`,
`SupportedStylesForMultiline`, `SupportedColonStyles`,
`SupportedHashRocketStyles`, `SupportedShorthandSyntax`,
`SupportedStylesForEmptyBraces` and `NewCops` are ignored: no cop reads
them (`RBC_NEUTRAL_KEYS` in `config.ts`). Every other parameter is followed
only where a table below lists it; set to anything but its default it is
refused (`<cop>: <key>`). That includes the other `Supported...` lists
(`SupportedStylesForClasses`, `SupportedStylesForModules`,
`SupportedStylesForLeadingUnderscores`), which `config.ts` does not
ignore.

## Departments

A department's section (`Metrics:`, `Style:`) may hold `Enabled`,
`Exclude`, `Include`, `NewCops`, `inherit_mode`, `Severity` and
`AutoCorrect`, which reach each of its cops as `Config#for_badge` merges
them (the department's `Exclude` joined to each cop's own). Any other
department key is refused (`the department parameter <Dept>: <key>`).

## Followed parameters

Each row is a cop parameter nishfmt follows at any value of the type it
lists. The kind says why it may be:

- `none`: the cop has no corrector, so the parameter changes only what the
  cop reports.
- `unsafe`: the cop's correction is unsafe, so `-a` does not apply it; the
  parameter is followed only while the cop's own section leaves it so
  (`AutoCorrect` false or `disabled`, or `Safe` or `SafeAutoCorrect`
  false, as `AutocorrectLogic` reads them). A section that turns the
  correction on gets the refusal for each changed parameter.
- `safe`: the cop corrects under `-a`, and nishfmt ports the correction at
  each value.

The type is what the cop reads the value as, and a value of another type
is refused, with the same message as a parameter not followed (a String
`Max`, which makes RuboCop's cop raise; a Float `Max`, which nishfmt does
not compare): `int`, an Integer of at most nine digits; `bool`, `true` or
`false`; `str`, a String; `strs`, a list of Strings; `pats`, a list of
pattern Strings. `scripts/check-ruby-config-doc.mjs` (run by `npm test`)
keeps the `none` and `unsafe` rows equal to `src/ruby/cfg_accept.ts`, and
the `safe` rows to `rbcFollowedParam` in `src/ruby/config.ts`.

### Metrics

| Cop | Key | Kind | Type | Why |
| --- | --- | --- | --- | --- |
| Metrics/MethodLength | Max | none | int | no corrector; the length above which a method is reported |
| Metrics/MethodLength | CountComments | none | bool | no corrector; whether a method's full-line comments count as lines |
| Metrics/MethodLength | CountAsOne | none | strs | no corrector; the constructs (`array`, `hash`, `heredoc`, `method_call`) a method's length counts as one line each, as `CodeLengthCalculator` folds them; any other entry, where RuboCop warns `Unknown foldable type`, is refused |
| Metrics/MethodLength | AllowedMethods | none | strs | no corrector; the method names (a `def`'s, or a `define_method` String or Symbol's) never reported |
| Metrics/MethodLength | AllowedPatterns | none | pats | no corrector; the patterns whose matching method names are never reported; a pattern outside `src/ruby/cfgregexp.ts`'s subset is refused |
| Metrics/BlockLength | CountComments | none | bool | no corrector; whether a block's full-line comments count as lines |
| Metrics/BlockLength | Max | none | int | no corrector; the length above which a block is reported |
| Metrics/BlockLength | CountAsOne | none | strs | no corrector; as MethodLength's, for a block |
| Metrics/BlockLength | AllowedMethods | none | strs | no corrector; the methods whose blocks are never reported, a `Receiver.method` entry naming the receiver as its source reads without whitespace (`method_receiver_excluded?`); a set value replaces the default `refine` |
| Metrics/BlockLength | AllowedPatterns | none | pats | no corrector; the patterns whose matching method names' blocks are never reported; a pattern outside `src/ruby/cfgregexp.ts`'s subset is refused |
| Metrics/ClassLength | CountComments | none | bool | no corrector; whether a class's full-line comments count as lines |
| Metrics/ClassLength | Max | none | int | no corrector; the length above which a class is reported |
| Metrics/ClassLength | CountAsOne | none | strs | no corrector; as MethodLength's, for a class |
| Metrics/ModuleLength | CountComments | none | bool | no corrector; whether a module's full-line comments count as lines |
| Metrics/ModuleLength | Max | none | int | no corrector; the length above which a module is reported |
| Metrics/ModuleLength | CountAsOne | none | strs | no corrector; as MethodLength's, for a module |
| Metrics/AbcSize | Max | none | int | no corrector; the ABC size above which a method is reported (`Math.sqrt(A² + B² + C²).round(2) > Max`); a Float `Max`, which RuboCop also takes, is refused |
| Metrics/AbcSize | CountRepeatedAttributes | none | bool | no corrector; `false` counts a repeated call with no arguments on the same receiver as one branch (`RepeatedAttributeDiscount`) |
| Metrics/AbcSize | AllowedMethods | none | strs | no corrector; the method names not checked |
| Metrics/AbcSize | AllowedPatterns | none | pats | no corrector; the patterns of method names not checked |
| Metrics/CyclomaticComplexity | Max | none | int | no corrector; the complexity above which a method is reported |
| Metrics/CyclomaticComplexity | AllowedMethods | none | strs | no corrector; the method names not checked |
| Metrics/CyclomaticComplexity | AllowedPatterns | none | pats | no corrector; the patterns of method names not checked |
| Metrics/PerceivedComplexity | Max | none | int | no corrector; the complexity above which a method is reported |
| Metrics/PerceivedComplexity | AllowedMethods | none | strs | no corrector; the method names not checked |
| Metrics/PerceivedComplexity | AllowedPatterns | none | pats | no corrector; the patterns of method names not checked |
| Metrics/ParameterLists | Max | none | int | no corrector; the parameter count above which a parameter list is reported |
| Metrics/ParameterLists | CountKeywordArgs | none | bool | no corrector; `false` leaves the named keyword parameters (`kwarg`, `kwoptarg`) out of the count |
| Metrics/ParameterLists | MaxOptionalParameters | none | int | no corrector; the optional parameter count above which a method is reported |

### Naming

| Cop | Key | Kind | Type | Why |
| --- | --- | --- | --- | --- |
| Naming/VariableNumber | EnforcedStyle | none | str | no corrector; `snake_case`, `normalcase` or `non_integer` picks the numbering format names must match (another value is refused: RuboCop's validator rejects it) |
| Naming/VariableNumber | CheckMethodNames | none | bool | no corrector; whether method names are checked |
| Naming/VariableNumber | CheckSymbols | none | bool | no corrector; whether symbols are checked |
| Naming/VariableNumber | AllowedIdentifiers | none | strs | no corrector; names (without `@` and `$`) never reported |
| Naming/VariableNumber | AllowedPatterns | none | pats | no corrector; names a pattern matches are never reported (see Patterns) |
| Naming/MethodParameterName | MinNameLength | none | int | no corrector; the length below which a parameter name is reported |
| Naming/MethodParameterName | AllowNamesEndingInNumbers | none | bool | no corrector; false reports a name ending in a digit |
| Naming/MethodParameterName | AllowedNames | none | strs | no corrector; names (without leading underscores) never reported |
| Naming/MethodParameterName | ForbiddenNames | none | strs | no corrector; names always reported |
| Naming/ClassAndModuleCamelCase | AllowedNames | none | pats | no corrector; the parts of a class or module name removed before it is checked for `_`. RuboCop joins them into one Regexp and removes its matches with `gsub`, which the pattern matcher cannot do, so a name holding a Regexp metacharacter (`\ ^ $ . \| ? * + ( ) [ ] { }`) is refused |
| Naming/FileName | ExpectMatchingDefinition | none | bool | no corrector; whether the file must define the class or module its path names |
| Naming/FileName | Regex | none | str | no corrector; the pattern basenames must match instead of snake_case (see Patterns); a `!ruby/regexp` value is refused |
| Naming/FileName | AllowedAcronyms | none | strs | no corrector; acronyms a definition's name may spell in capitals (with `ExpectMatchingDefinition`, one that is not ASCII is refused: its capitalization is Unicode's) |
| Naming/FileName | CheckDefinitionPathHierarchy | none | bool | no corrector; whether the definition must sit in the namespace of the path's directories |
| Naming/FileName | CheckDefinitionPathHierarchyRoots | none | strs | no corrector; the directories after the last of which the path names the namespace |
| Naming/FileName | IgnoreExecutableScripts | none | bool | no corrector; whether a file starting with `#!` may have any name |

### Style

| Cop | Key | Kind | Type | Why |
| --- | --- | --- | --- | --- |
| Style/StringLiterals | EnforcedStyle | safe | str | `single_quotes` or `double_quotes`: the cop's correction is ported for both, and the cops that write new string literals follow it (`StringLiteralsHelp`) |
| Style/StringLiteralsInInterpolation | EnforcedStyle | safe | str | `single_quotes` or `double_quotes`: the correction is ported for both |
| Style/Documentation | AllowedConstants | none | strs | no corrector; a class or module whose name's last segment is listed is not reported |
| Style/AccessModifierDeclarations | EnforcedStyle | unsafe | str | `group` or `inline` (another value makes the cop raise, and is refused): `SafeAutoCorrect: false`; which modifiers are reported, the inline style's as `select_grouped_def_nodes` and `inlinable?` decide them |
| Style/AccessModifierDeclarations | AllowModifiersOnSymbols | unsafe | bool | `SafeAutoCorrect: false`; whether `private :name` is allowed, and whether it counts as a later same modifier (`right_siblings_same_inline_method?`) |
| Style/AccessModifierDeclarations | AllowModifiersOnAttrs | unsafe | bool | `SafeAutoCorrect: false`; whether `private attr_reader :name` is allowed |
| Style/AccessModifierDeclarations | AllowModifiersOnAliasMethod | unsafe | bool | `SafeAutoCorrect: false`; whether `private alias_method :a, :b` is allowed |
| Style/HashEachMethods | AllowedReceivers | unsafe | strs | `Safe: false`; the receivers (as `AllowedReceivers#receiver_name` spells them) whose `keys.each` and `values.each` are not reported |
| Style/RaiseArgs | EnforcedStyle | unsafe | str | `exploded` or `compact` (another value is refused): `Safe: false`; which `raise` and `fail` calls are reported |
| Style/RaiseArgs | AllowedCompactTypes | unsafe | strs | `Safe: false`; under `exploded`, the exception classes (by `const_name`) whose `raise X.new(msg)` is not reported |
| Style/AndOr | EnforcedStyle | unsafe | str | `conditionals` or `always` (another value is refused): `SafeAutoCorrect: false`; whether `and` and `or` are reported everywhere or only in conditions |

Style/MultilineBlockChain has no corrector and no parameters: only the
keys every cop has (Each cop) reach it.

### Lint

Lint/DuplicateRequire and Lint/BooleanSymbol have `SafeAutoCorrect: false`
and no parameters: only the keys every cop has (Each cop) reach them, and
`SafeAutoCorrect` or `Safe` turned on is refused (`<cop>: Safe`).

## Patterns

`AllowedPatterns` and `Naming/FileName`'s `Regex` are Regexp sources, which
RuboCop compiles with `Regexp.new` and tests with `match?`. Nish has no
regex, so `src/ruby/cfgregexp.ts` matches a subset of Ruby 3.3's syntax,
checked against `Regexp#match?` itself by `tools/ruby/regexp/`. A pattern
outside it skips the file (`unsupported configuration: <cop>: <key>`)
rather than answering for a pattern Ruby might read another way.

The subset:

- literals, UTF-8 included; the escapes `\t \n \v \f \r \a \e`, `\0` and
  its octal forms, `\xH` and `\xHH` below 0x80, `\uHHHH` and `\u{H ...}`;
  an escaped ASCII punctuation or space character;
- `.`, and `\d \D \w \W \s \S \h \H` (ASCII, as Ruby reads them);
- bracket classes, with ranges, negation and the escapes above;
- the anchors `^ $ \A \z \Z`;
- groups `(...)` and `(?:...)`, and alternation;
- the quantifiers `* + ? {n} {n,} {n,m} {,m}` and their lazy forms.

Refused: lookaround, atomic groups and absence operators; backreferences
and subexpression calls; named groups; inline options and comments;
`\b \B \G \K`; Unicode properties and POSIX brackets; nested classes and
`&&`; possessive and nested quantifiers; `{n}?`; control and meta escapes;
an escaped letter or digit that is no escape above; a `{` that is no
interval; a `-` inside a class other than first or last; repeat counts above
1000 and patterns past 20,000 instructions; and every form Ruby itself
rejects (tools/ruby/NOTES.md, "Pattern parameters", says why each). Each would need what the matcher does not
keep (captures for backreferences and calls, backtracking order for atomic
groups, possessive quantifiers and absence operators, Unicode tables for
properties and POSIX brackets), or changes how the rest of the pattern
reads (inline options). `match?` asks only whether a match exists, so the
subset runs as a Thompson NFA, linear in the subject and the pattern.

## Refusals

Each leaves the file untouched with `skipped <path> (unsupported
configuration: <message>)`.

| Message | Why |
| --- | --- |
| `<cop>: <key>` | a cop parameter off its default that no table above lists, or listed with a value of another type, or of kind `unsafe` on a cop whose correction the section turns on |
| `<cop>: <key>`, for a pattern parameter | a pattern outside the subset under Patterns, or a value a followed parameter reads but RuboCop rejects (an `EnforcedStyle` outside `SupportedStyles`) |
| `<cop>: Safe` | `Safe` or `SafeAutoCorrect` true on a cop whose correction is unsafe by default: `-a` would apply a correction nishfmt does not port as safe |
| `<cop>: AllowedPatterns` | a pattern of a followed `pats` key outside the Regexp subset `src/ruby/cfgregexp.ts` matches (a lookbehind, a backreference, a named group, ...), for which nishfmt cannot say which names it matches |
| `<cop>, which nishfmt does not implement` | the configuration turns on a cop RuboCop does not enable by default, for this file or for one whose enabled state an implemented cop reads |
| `<cop>, which a directive opts in` | a directive comment opts in a cop nishfmt cannot run as RuboCop would |
| `<cop> disabled (another cop reads whether it is enabled)` | another cop's output depends on whether this one is enabled |
| `Enabled: preview for <cop>` | preview cops are not ported |
| `the department parameter <Dept>: <key>` | a department key other than those under Departments |
| `AllCops: <key>` | an `AllCops` key off its default that the AllCops table does not follow or ignore |
| `AllCops: DisabledByDefault` | the defaults' enabled states would all change |
| `AllCops: <key> that is no list`, `<key> that is no list` | an `Include` or `Exclude` that is no list |
| `the Regexp pattern <re> in <key>`, `the Regexp pattern <re> in AllCops: <key>` | Regexp file patterns are not matched |
| `the Exclude pattern <p>, which names a home directory` | `~` patterns depend on the user |
| `the RubyInterpreters entry <x>` | an interpreter name the walk cannot match |
| `TargetRubyVersion <v>`, `TargetRubyVersion`, `a TargetRubyVersion read from <gemspec>` | only Ruby 3.3 is ported (RuboCop's default with no version is 2.7) |
| `NewCops: <value>` | a value RuboCop does not read |
| `ERB in <file>`, `` `plugins` in <file> ``, `` `require` in <file> ``, `` `inherit_gem` in <file> `` | code, or cops and settings from outside the project |
| `inherit_from <f> in <file>`, `inherit_from in <file>`, `inherit_from nested too deeply` | a remote, glob or home inheritance, or one that is no list of paths |
| `inherit_from <f> in <file>, which names no drive` | on Windows, a path that depends on the current drive |
| `a path relative to another drive, or a device path` | on Windows, a file or directory given so |
| `Configuration file not found: <file>`, `Malformed configuration in <file>`, `<key> in <file>` | RuboCop's own load errors |
| `the obsolete cop name <name> in <file>` | RuboCop's obsoletion rules end its run |
| `<YAML problem> (<file>)` | YAML outside what `cfgval.ts` reads (a tag, an alias it does not take, a key that is no String, a merge key, more than one document) |
| `the default configuration of <cop>` | the generated default table cannot be read (a nishfmt bug) |
| `the working directory cannot be read` | RuboCop resolves paths against it |

## The cops of the plan

RuboCop 1.92.3's classification of the cops issue #110 names, from each
cop's source (`extend AutoCorrector`) and `config/default.yml`: whether
its parameters qualify by the rule above. Qualifying is not being
followed: the Followed parameters tables are the only list of what
nishfmt accepts, and every other parameter of these cops is refused. A
cop whose correction is safe under `-a` does not qualify; its parameters
stay refused until its correction is ported at each value.

| Cop | Correction | Qualifies | Why |
| --- | --- | --- | --- |
| Metrics/MethodLength, AbcSize, CyclomaticComplexity, PerceivedComplexity, ClassLength, ModuleLength, BlockLength, ParameterLists | none | yes | no `extend AutoCorrector` |
| Naming/VariableNumber, MethodParameterName, ClassAndModuleCamelCase, FileName | none | yes | no `extend AutoCorrector` |
| Style/Documentation, Style/MultilineBlockChain | none | yes | no `extend AutoCorrector` (MultilineBlockChain has no parameters) |
| Style/AccessModifierDeclarations | unsafe | while not turned on | `SafeAutoCorrect: false` |
| Style/HashEachMethods, Style/RaiseArgs | unsafe | while not turned on | `Safe: false` |
| Style/AndOr | unsafe | while not turned on | `SafeAutoCorrect: false` |
| Lint/DuplicateRequire, Lint/BooleanSymbol | unsafe | no parameters but `Enabled` | `SafeAutoCorrect: false` |
| Style/TrivialAccessors | safe | no | it corrects under `-a`, and each key changes what it rewrites |
| Layout/LineLength | safe | no | it corrects, and many cops read its `Max` |

## Cops whose parameters qualify, not followed yet

RuboCop 1.92.3 enables 68 cops by default that have parameters and whose
correction `-a` never applies (no corrector, or `Safe` or `SafeAutoCorrect`
false). The 17 of them with parameters that the previous table names are
not repeated here; the other 51 keep their parameters refused until each
is followed in the cop's detection.

| Cop | Correction | Parameters |
| --- | --- | --- |
| Bundler/GemFilename | none | EnforcedStyle |
| Layout/EndOfLine | none | EnforcedStyle |
| Lint/AssignmentInCondition | unsafe | AllowSafeAssignment |
| Lint/ConstantDefinitionInBlock | none | AllowedMethods |
| Lint/Debugger | none | DebuggerMethods, DebuggerRequires |
| Lint/DuplicateMethods | none | DelegatingMethods, AllowedCrossFilePaths |
| Lint/EmptyFile | none | AllowComments |
| Lint/EmptyWhen | none | AllowComments |
| Lint/InheritException | unsafe | EnforcedStyle |
| Lint/MissingCopEnableDirective | none | MaxRangeSize |
| Lint/MissingSuper | none | AllowedParentClasses |
| Lint/NestedMethodDefinition | none | AllowedMethods, AllowedPatterns |
| Lint/RaiseException | unsafe | AllowedImplicitNamespaces |
| Lint/RedundantSafeNavigation | unsafe | AllowedMethods, InferNonNilReceiver, AdditionalNilMethods |
| Lint/SafeNavigationConsistency | unsafe | AllowedMethods |
| Lint/SafeNavigationChain | unsafe | AllowedMethods |
| Lint/SelfAssignment | none | AllowRBSInlineAnnotation |
| Lint/ShadowedArgument | none | IgnoreImplicitReferences |
| Lint/SuppressedException | none | AllowComments, AllowNil |
| Lint/UnderscorePrefixedVariableName | none | AllowKeywordBlockArguments |
| Lint/UnreachableLoop | none | AllowedPatterns |
| Metrics/BlockNesting | none | CountBlocks, CountModifierForms, Max |
| Naming/AsciiIdentifiers | none | AsciiConstants |
| Naming/BlockParameterName | none | MinNameLength, AllowNamesEndingInNumbers, AllowedNames, ForbiddenNames |
| Naming/HeredocDelimiterNaming | none | ForbiddenDelimiters |
| Naming/MemoizedInstanceVariableName | unsafe | EnforcedStyleForLeadingUnderscores, SupportedStylesForLeadingUnderscores |
| Naming/MethodName | none | EnforcedStyle, AllowedPatterns, ForbiddenIdentifiers, ForbiddenPatterns |
| Naming/PredicatePrefix | none | NamePrefix, ForbiddenPrefixes, AllowedMethods, MethodDefinitionMacros, UseSorbetSigs |
| Naming/VariableName | none | EnforcedStyle, AllowedIdentifiers, AllowedPatterns, ForbiddenIdentifiers, ForbiddenPatterns |
| Style/CaseLikeIf | unsafe | MinBranchesCount |
| Style/ClassAndModuleChildren | unsafe | EnforcedStyle, EnforcedStyleForClasses, SupportedStylesForClasses, EnforcedStyleForModules, SupportedStylesForModules |
| Style/ClassEqualityComparison | unsafe | AllowedMethods, AllowedPatterns |
| Style/DoubleNegation | unsafe | EnforcedStyle |
| Style/ExponentialNotation | none | EnforcedStyle |
| Style/FloatDivision | unsafe | EnforcedStyle |
| Style/For | unsafe | EnforcedStyle |
| Style/FrozenStringLiteralComment | unsafe | EnforcedStyle |
| Style/GlobalVars | none | AllowedVariables |
| Style/HashLikeCase | none | MinBranchesCount |
| Style/InverseMethods | unsafe | InverseMethods, InverseBlocks |
| Style/RedundantFetchBlock | unsafe | SafeForConstants |
| Style/ModuleFunction | unsafe | EnforcedStyle, Autocorrect |
| Style/MutableConstant | unsafe | EnforcedStyle, Recursive |
| Style/NumericPredicate | unsafe | EnforcedStyle, AllowedMethods, AllowedPatterns |
| Style/OptionalBooleanParameter | none | AllowedMethods |
| Style/PreferredHashMethods | unsafe | EnforcedStyle |
| Style/SafeNavigation | unsafe | ConvertCodeThatCanStartToReturnNil, AllowedMethods, MaxChainLength |
| Style/SpecialGlobalVars | unsafe | RequireEnglish, EnforcedStyle |
| Style/StringConcatenation | unsafe | Mode |
| Style/SymbolProc | unsafe | AllowMethodsWithArguments, AllowedMethods, AllowedPatterns, AllowComments |
| Style/YodaCondition | unsafe | EnforcedStyle |
