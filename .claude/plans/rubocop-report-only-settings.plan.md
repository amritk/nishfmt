---
name: Accept RuboCop settings that cannot change rubocop -a output
overview: nishfmt refuses every .rubocop.yml parameter but a few. Accept, and follow in detection, every parameter of a cop whose correction -a never applies (no corrector, or Safe/SafeAutoCorrect/AutoCorrect false and not flipped), so a consumer can tune limits instead of writing hundreds of disable directives. Keep refusing the rest with today's error.
stages:
  - id: params-core
    title: Per-cop parameters reach the cops
    goal: A table of accepted cop keys, a typed parameter channel from the file's configuration to each cop, refusal of everything else unchanged, and Metrics/MethodLength Max followed end to end as the exemplar
    verification: npm run build && npm test && npm run lint && bash bench/corpus/cmp.sh dist/nishfmt rb
    todos:
      - id: core-accept-table
        content: Add src/ruby/cfg_accept.ts — one line per cop naming its accepted keys and its kind (none = no corrector; unsafe = accepted only while the cop's own section leaves -a off, read from Safe, SafeAutoCorrect and AutoCorrect in the section as AutocorrectLogic does, not from noFix, which rbcDecide fills later); rbcChangedParam skips an accepted key only when its kind holds, for enabled and disabled cops and in rbConfigOptIn alike
      - id: core-channel
        content: Carry each running cop's resolved section (rbcForBadge, department Exclude merged as for_badge does) on RbFileConfig and hand it to the cop per file; give RbCop typed readers (int, bool, string, string list, pattern list) with defaults, and a configure step whose failure skips the file with unsupported configuration naming cop and key; team.ts changes go through tools/ruby/genteam.py, and regenerating team.ts leaves git diff clean
      - id: core-value-check
        content: Refuse an accepted key whose value has a type the cop does not read as RuboCop does (a String Max, a scalar where a list is read), with today's error naming cop and key, pinned by a refused case
      - id: core-method-length-max
        content: Follow Metrics/MethodLength Max in src/ruby/cops/metrics_method_length.ts through the new channel
      - id: core-cases
        content: Project cases — tests/cases/ruby/proj-params-max with redundant Metrics/MethodLength directives at, under and over a configured Max and a department Exclude reaching each Metrics cop; one tests/cases/ruby/proj-params-refused-NAME directory per refused setting (Layout/LineLength Max 80, Style/TrivialAccessors ExactNameMatch false, an unsafe-kind key with SafeAutoCorrect flipped true, a String Max), each source with an .untouched holding today's reason
      - id: core-worker-case
        content: Worker case tests/cases/worker/ruby-params-leak — a file under a configured Max followed by one under the default, so a parameter one file sets cannot reach the next
      - id: core-no-panic
        content: Add cfg_accept.ts to package.json nish.noPanic with node scripts/no-panic-list.mjs --write, and check that the one-language driver tools/dev/ruby.ts still builds
      - id: core-config-doc
        content: Write docs/ruby-config.md, the one exact reference of what nishfmt reads from .rubocop.yml and why — the rule (a setting is followed only where nishfmt writes what rubocop -a writes under it, and a report-only key is followed in detection because Lint/RedundantCopDisableDirective reads offenses); the files and AllCops keys read and those ignored; the per-cop keys followed (Enabled, Include, Exclude, AutoCorrect, Safe, SafeAutoCorrect, Severity) and department keys; one section per department with a table of each followed parameter, its cop, its kind and why (the quote styles and MethodLength Max now, rows the cop stages append); every refusal with its exact message and reason; the classification table of every cop the brief names; and the 47 cops whose settings qualify but are not followed yet. Check each statement against config.ts and cfgval.ts, not against README
      - id: core-doc-check
        content: Add scripts/check-ruby-config-doc.mjs, run from tests/run.sh, which fails when the cops and keys in docs/ruby-config.md's accepted-parameter tables differ from cfg_accept.ts in either direction
      - id: core-docs
        content: Replace the parameter lists in README.md's Ruby configuration paragraph and docs/languages.md's Ruby section with a pointer to docs/ruby-config.md, grepping docs, CLAUDE.md and source comments for every other statement of what the Ruby configuration accepts, so the fact lives in one place
  - id: ruby-regexp
    title: A Ruby Regexp subset matcher for pattern parameters
    goal: src/ruby/cfgregexp.ts compiles a Ruby Regexp source string, answers match? as Ruby 3.3 does for every pattern it accepts, and refuses every pattern outside its subset
    verification: npm run build && npm test && npm run lint && bash bench/corpus/cmp.sh dist/nishfmt rb
    todos:
      - id: rx-matcher
        content: Write src/ruby/cfgregexp.ts — compile (null for a pattern outside the subset) and match? over UTF-8 bytes, with literals, escapes, dot, classes and ranges, anchors, groups, alternation, greedy and lazy quantifiers; refuse lookaround, backreferences, named groups, inline options, Unicode properties and POSIX brackets
      - id: rx-oracle
        content: Add tools/ruby/regexp/ — a Ruby generator writing pattern, subject and Regexp#match? results under Ruby 3.3 to a committed data file (CI has no Ruby), and a Nish checker that runs cfgregexp.ts over it; tests/run.sh compiles the checker with .nish/bin/nish (CI's setup-nish provides it) and fails on any mismatch
      - id: rx-no-panic
        content: Add cfgregexp.ts and allowed_help.ts to package.json nish.noPanic with node scripts/no-panic-list.mjs --write
      - id: rx-allowed-help
        content: Add src/ruby/cops/allowed_help.ts — AllowedMethods and AllowedPatterns as RuboCop's AllowedMethods and AllowedPattern mixins decide them, over plain string lists and compiled patterns, with no dependency on the configuration channel
      - id: rx-first-consumer
        content: Route Metrics/BlockLength's hard-coded default AllowedMethods (refine) and empty AllowedPatterns through allowed_help.ts in src/ruby/cops/metrics_block_length.ts, so the program imports the new modules as nish.noPanic and no-panic-list.mjs require, with output unchanged (corpus gate identical to the base)
  - id: metrics-length
    title: Metrics length cops follow their parameters
    goal: Metrics/MethodLength, ClassLength, ModuleLength and BlockLength follow CountComments, Max, CountAsOne, AllowedMethods and AllowedPatterns as RuboCop 1.92.3 counts them
    verification: npm run build && npm test && npm run lint && bash bench/corpus/cmp.sh dist/nishfmt rb
    todos:
      - id: ml-count-as-one
        content: Port CodeLengthCalculator's CountAsOne folding (array, hash, heredoc, method_call) into src/ruby/cops/metrics_help.ts
      - id: ml-cops
        content: Follow CountComments, Max, CountAsOne, AllowedMethods, AllowedPatterns in metrics_method_length.ts and metrics_block_length.ts, and CountComments, Max, CountAsOne in metrics_class_length.ts and metrics_module_length.ts; append their keys to cfg_accept.ts
      - id: ml-doc
        content: Append each cop's followed keys, kind and reason to the Metrics section of docs/ruby-config.md
      - id: ml-cases
        content: Project case tests/cases/ruby/proj-metrics-length — every key at a non-default value, with redundant and needed directives each side of the configured limits, references from tools/ruby/genproj.sh
  - id: metrics-complexity
    title: Metrics complexity and parameter cops follow their parameters
    goal: Metrics/AbcSize, CyclomaticComplexity, PerceivedComplexity and ParameterLists follow their parameters as RuboCop 1.92.3 does
    verification: npm run build && npm test && npm run lint && bash bench/corpus/cmp.sh dist/nishfmt rb
    todos:
      - id: mc-abc
        content: Follow Max, CountRepeatedAttributes, AllowedMethods, AllowedPatterns in metrics_abc_size.ts and its calculator in metrics_complexity_help.ts
      - id: mc-complexity
        content: Follow Max, AllowedMethods, AllowedPatterns in metrics_cyclomatic_complexity.ts and metrics_perceived_complexity.ts
      - id: mc-params
        content: Follow Max, CountKeywordArgs, MaxOptionalParameters in metrics_parameter_lists.ts; append all keys to cfg_accept.ts
      - id: mc-doc
        content: Append each cop's followed keys, kind and reason to the Metrics section of docs/ruby-config.md
      - id: mc-cases
        content: Project case tests/cases/ruby/proj-metrics-complexity — every key at a non-default value, directives at, under and over each configured Max
  - id: naming
    title: Naming cops follow their parameters
    goal: Naming/VariableNumber, MethodParameterName, ClassAndModuleCamelCase and FileName follow their parameters as RuboCop 1.92.3 does
    verification: npm run build && npm test && npm run lint && bash bench/corpus/cmp.sh dist/nishfmt rb
    todos:
      - id: nm-variable-number
        content: Follow EnforcedStyle (snake_case, normalcase, non_integer), CheckSymbols, CheckMethodNames, AllowedIdentifiers, AllowedPatterns in naming_variable_number.ts
      - id: nm-param-name
        content: Follow MinNameLength, AllowedNames, ForbiddenNames, AllowNamesEndingInNumbers in naming_method_parameter_name.ts, and AllowedNames in naming_class_and_module_camel_case.ts
      - id: nm-file-name
        content: Follow ExpectMatchingDefinition, Regex, AllowedAcronyms, CheckDefinitionPathHierarchy, CheckDefinitionPathHierarchyRoots, IgnoreExecutableScripts in naming_file_name.ts; append all keys to cfg_accept.ts
      - id: nm-doc
        content: Append each cop's followed keys, kind and reason to the Naming section of docs/ruby-config.md, and write its Patterns section from src/ruby/cfgregexp.ts — the Regexp syntax AllowedPatterns and Regex accept, what is refused, and why
      - id: nm-cases
        content: Project case tests/cases/ruby/proj-naming — every key at a non-default value, including a dashed gem entry file and wire-style names like section_1, with redundant and needed directives
  - id: style-lint
    title: Report-only Style and Lint cops follow their parameters
    goal: Style/Documentation, AccessModifierDeclarations, HashEachMethods, RaiseArgs and AndOr follow their parameters; MultilineBlockChain, DuplicateRequire and BooleanSymbol are confirmed accepted
    verification: npm run build && npm test && npm run lint && bash bench/corpus/cmp.sh dist/nishfmt rb
    todos:
      - id: sl-documentation
        content: Follow AllowedConstants in style_documentation.ts
      - id: sl-unsafe
        content: Follow EnforcedStyle, AllowModifiersOnSymbols, AllowModifiersOnAttrs, AllowModifiersOnAliasMethod in style_access_modifier_declarations.ts, AllowedReceivers in style_hash_each_methods.ts, EnforcedStyle and AllowedCompactTypes in style_raise_args.ts, and EnforcedStyle in style_and_or.ts; append all keys to cfg_accept.ts with their kind
      - id: sl-doc
        content: Append each cop's followed keys, kind and reason to the Style and Lint sections of docs/ruby-config.md, including the cops already accepted with no parameters to follow
      - id: sl-cases
        content: Project case tests/cases/ruby/proj-style-report-only — every key at a non-default value; Enabled true with Exclude on MultilineBlockChain, DuplicateRequire, BooleanSymbol as guard cases listed in tools/ruby/NOTES.md
---

## Context

nishfmt formats Ruby as `rubocop -a` 1.92.3 does under the project's `.rubocop.yml`. [src/ruby/config.ts](src/ruby/config.ts) `rbcChangedParam` refuses any cop parameter outside `RBC_NEUTRAL_KEYS` that differs from the default, except the two quote styles (`rbcFollowedParam`). Every candidate cop below is already ported as detection only, with its defaults hard-coded (for example [metrics_method_length.ts](src/ruby/cops/metrics_method_length.ts) passes `10`).

A report-only parameter still changes `-a` output through one channel: `Lint/RedundantCopDisableDirective` removes a `# rubocop:disable` whose cop reports nothing in its range. So "accept and ignore" is not enough: each accepted key must be followed by the cop's detection, or a directive the reference keeps would be removed (or the reverse). That is why every stage ports the parameter rather than only whitelisting it.

## Classification (verified against RuboCop 1.92.3's source and `config/default.yml`)

| cop | autocorrect | accepted | why |
|---|---|---|---|
| Metrics/MethodLength, AbcSize, CyclomaticComplexity, PerceivedComplexity, ClassLength, ModuleLength, BlockLength, ParameterLists | none | yes | no `extend AutoCorrector` |
| Naming/VariableNumber, MethodParameterName, ClassAndModuleCamelCase, FileName | none | yes | no `extend AutoCorrector` |
| Style/Documentation, Style/MultilineBlockChain | none | yes | no `extend AutoCorrector` (MultilineBlockChain has no parameters) |
| Style/AccessModifierDeclarations | unsafe | yes, while not flipped | `SafeAutoCorrect: false`; also has `AllowModifiersOnAliasMethod` |
| Style/HashEachMethods, Style/RaiseArgs | unsafe | yes, while not flipped | `Safe: false` (AutocorrectLogic#safe_autocorrect? reads Safe and SafeAutoCorrect) |
| Lint/DuplicateRequire, Lint/BooleanSymbol | unsafe | already accepted | `SafeAutoCorrect: false`, no parameters but Enabled |
| Style/TrivialAccessors | safe | no | corrects under `-a`, and nishfmt ports the correction; each key changes what it rewrites |
| Style/AndOr | unsafe | yes, while not flipped | `SafeAutoCorrect: false`; see Decision |
| Layout/LineLength | safe | no | corrects, and many cops read its `Max` |

No cop reads another's parameters for any cop above (`for_cop` / `for_enabled_cop` grep of 1.92.3's `lib/`).

### Decision (sign-off)

`Style/AndOr` `EnforcedStyle` qualifies under the brief's own rule (`SafeAutoCorrect: false`, and nishfmt's port is detection only), so it is accepted. The refused cases are `Layout/LineLength` `Max: 80` and `Style/TrivialAccessors` `ExactNameMatch: false`.

## Approach

- **Kinds.** A key is accepted for a cop of kind `none` always, and for kind `unsafe` only while the file's configuration leaves the cop's correction off (the cop is in `RbFileConfig.noFix`). A project that sets `SafeAutoCorrect: true`, `Safe: true` or `AutoCorrect: true` on an unsafe cop gets today's refusal for its changed keys. `Safe`, `SafeAutoCorrect` and `AutoCorrect` stay as they are today (followed, not ignored).
- **One table, line per cop.** [src/ruby/cfg_accept.ts](src/ruby/cfg_accept.ts) holds one line per cop, so the four cop stages append without conflicts.
- **Patterns.** Nish has no regex, so `AllowedPatterns` and `Regex` need a matcher. `ruby-regexp` writes a subset matcher checked against Ruby 3.3's `Regexp#match?`; a pattern outside it skips the file (`unsupported configuration: <cop>: <key>`), never a guess.
- **Department parameters** other than today's (`Enabled`, `Exclude`, `Include`, ...) stay refused; `for_badge`'s department `Exclude` merge is kept and pinned by a case.
- **Scope.** RuboCop 1.92.3 has 68 enabled-by-default cops with parameters that qualify by the rule; this plan covers every parameter of the 21 the brief names (CountComments included, since it qualifies). The other 47 go to a follow-up issue at close-out.
- **Release.** After the last merge the lead runs the release, as sign-off decides: close and reopen release-please's PR so CI runs on it, then merge it on green, which tags `v<version>` and publishes.
- **Documentation.** [docs/ruby-config.md](docs/ruby-config.md) is the one place that says exactly what nishfmt follows in a `.rubocop.yml`, what it refuses, and why; README and docs/languages.md point to it, and a check in `tests/run.sh` keeps its accepted-parameter tables equal to `cfg_accept.ts`.
- **Release notes.** Each stage's PR body carries a `BEGIN_COMMIT_OVERRIDE` with one `feat(ruby): accept <Cop> <keys>` line per cop, so release-please's changelog and the GitHub release list every newly accepted cop and key.

**Shared (append-only):** `src/ruby/cfg_accept.ts`, `docs/ruby-config.md` (after params-core creates it), `tools/ruby/NOTES.md`, `package.json` (the `nish.noPanic` list only), `tests/run.sh`

## Per-cop parameters reach the cops

**Owns:** `src/ruby/config.ts` `src/ruby/cfgval.ts` `src/ruby/run.ts` `src/ruby/team.ts` `tools/ruby/genteam.py` `src/ruby/cop.ts` `src/ruby/cfg_accept.ts` `src/ruby/cops/metrics_method_length.ts` `tests/cases/ruby/proj-params-*/**` `tests/cases/ruby/proj-styles/**` `tests/cases/worker/ruby-params-*/**` `README.md` `docs/ruby-config.md` `docs/languages.md` `scripts/check-ruby-config-doc.mjs`

`proj-styles` pins today's refusal of changed parameters; if any of its keys becomes accepted, the case is changed here. Cop stages never edit `config.ts`, `run.ts`, `team.ts` or `cop.ts`: everything a cop needs arrives through `RbCop`'s readers.

## A Ruby Regexp subset matcher

**Owns:** `src/ruby/cfgregexp.ts` `src/ruby/cops/allowed_help.ts` `tools/ruby/regexp/**` `src/ruby/cops/metrics_block_length.ts` (amended: a program module must import the new modules; metrics-length takes the file over after this merges)

Written fresh, not ported from Onigmo, so no notice; semantics follow Ruby 3.3 (`Regexp.new(str).match?(name)`, as `AllowedPattern#matches_allowed_pattern?` calls it). The oracle has at least the patterns every case in this plan uses, plus anchors, classes, alternation and multibyte subjects.

## Metrics length cops

**Owns:** `src/ruby/cops/metrics_method_length.ts` `src/ruby/cops/metrics_class_length.ts` `src/ruby/cops/metrics_module_length.ts` `src/ruby/cops/metrics_block_length.ts` `src/ruby/cops/metrics_help.ts` `tests/cases/ruby/proj-metrics-length/**`

Depends on params-core and ruby-regexp (start). Leave `mtxBody`, `mtxDefineMethodName`, `mtxIterating` and `MtxCsend` in metrics_help.ts as they are: metrics_complexity_help.ts imports them. BlockLength's `AllowedMethods` accepts `Receiver.method` entries (`method_receiver_excluded?`).

## Metrics complexity cops

**Owns:** `src/ruby/cops/metrics_abc_size.ts` `src/ruby/cops/metrics_complexity_help.ts` `src/ruby/cops/metrics_cyclomatic_complexity.ts` `src/ruby/cops/metrics_perceived_complexity.ts` `src/ruby/cops/metrics_parameter_lists.ts` `tests/cases/ruby/proj-metrics-complexity/**`

Depends on params-core and ruby-regexp (start).

## Naming cops

**Owns:** `src/ruby/cops/naming_variable_number.ts` `src/ruby/cops/naming_method_parameter_name.ts` `src/ruby/cops/naming_class_and_module_camel_case.ts` `src/ruby/cops/naming_file_name.ts` `src/ruby/cops/naming_help.ts` `tests/cases/ruby/proj-naming/**`

Depends on params-core and ruby-regexp (start). `Naming/FileName` reports at line 1 of the file; `Regex` takes a string (a `!ruby/regexp` value is refused unless cfgval already carries its source without flags).

## Report-only Style and Lint cops

**Owns:** `src/ruby/cops/style_documentation.ts` `src/ruby/cops/style_access_modifier_declarations.ts` `src/ruby/cops/style_hash_each_methods.ts` `src/ruby/cops/style_raise_args.ts` `src/ruby/cops/style_and_or.ts` `tests/cases/ruby/proj-style-report-only/**`

Depends on params-core (start).

## Out of scope

What each would take:

- **`Layout/LineLength` `Max`**: it corrects under `-a`, and `RBC_ENABLE_READ` lists it because many cops read its `Max` (GuardClause, IfUnlessModifier, RedundantLineContinuation, ...). nishfmt would have to follow `Max` in LineLength's own correction and in every reader: a port across many cops, plus a corpus run at the new width.
- **`Style/AndOr` `EnforcedStyle`** with its correction turned on (`SafeAutoCorrect: true`): port the correction for both styles.
- **`EnforcedStyle` on a safely correcting cop**: port that style's detection and correction for each cop, one by one, with the cops that read it.
- **`Style/TrivialAccessors`** keys: parameterise the existing detection and correction port.
- **Department-level parameters** (`Metrics: Max`): refused today and kept refused.

## Tests

Mirror [tests/cases/ruby/proj-double-quotes](tests/cases/ruby/proj-double-quotes): a `.rubocop.yml`, a `sources` list, references from `bash tools/ruby/genproj.sh <case>` under RuboCop 1.92.3. Every formatted input differs from its `.expected`; a refused source carries an `.untouched` with the reason instead, one refused setting per case directory, since the first refusal ends the decision. Every case and each case is run against the base binary (main at the plan's base SHA) before committing: it must fail there. Guard cases are listed in [tools/ruby/NOTES.md](tools/ruby/NOTES.md).

## Verification

`npm run build`, `npm test`, `npm run lint`, and `bash bench/corpus/cmp.sh dist/nishfmt rb` with `differ.txt` compared to the base run, per CLAUDE.md. Each cop stage also runs the Ruby corpus once, in scratch outside the checkout, under a config that sets its keys to non-default values: `rubocop -a -c <that config>` over a copy of the corpus sources as `bench/corpus/mk.sh` runs it, and nishfmt over another copy with that config as its `.rubocop.yml`, reporting identical/differ counts in its PR. Nothing in `bench/` changes.
