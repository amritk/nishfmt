# Kotlin port notes

`src/kotlin/` ports ktfmt 0.65 in its kotlinlang style (`--kotlinlang-style`,
`Formatter.KOTLINLANG_FORMAT`), on a lexer and parser ported from the Kotlin
compiler 2.4.10. It first ported 0.65 in the default (Meta) style; the
sections below on 0.65's changes were measured in that style, and
[Kotlinlang style](#kotlinlang-style) says what moving to kotlinlang changed.

## Versions

- **ktfmt 0.65** is tag `v0.65` (`adee029c`) of
  <https://github.com/facebook/ktfmt>. Its jar is only on the GitHub release,
  <https://github.com/facebook/ktfmt/releases/download/v0.65/ktfmt-0.65-with-dependencies.jar>;
  Maven Central stops at 0.64. 0.65 moved the sources from
  `com.facebook.ktfmt` to `org.jetbrains.kotlinx.ktfmt` and split
  `KotlinInputAstVisitor.kt` into `format/visitor/*Formatter.kt`, so most of
  the 0.64 to 0.65 diff is a move; the port follows behaviour, not files.
  `format/visitor/kotlinlang/` runs only behind the undocumented
  `--experimental-engine` flag and is not ported.
- **Kotlin 2.4.10**, not the newest Kotlin, because it is the version ktfmt
  0.65 builds against (`gradle/libs.versions.toml`: `kotlin = "2.4.10"`;
  0.64 had `"2.3.20"`). nishfmt has to parse as the ktfmt it copies does.
  Both compiler versions build with IntelliJ SDK 251.27812.49, so the
  `PsiBuilderImpl` behind `builder.ts` is unchanged.
- google-java-format stays 1.23.0 under ktfmt 0.65, so `src/gdoc/` keeps its
  engine; the one addition is a tok flag for a comment that is neither `//`
  nor `/*` (the shebang), which Java never sets.

### `src/gdoc/`'s version

`src/gdoc/` is credited to google-java-format 1.28.0, the sources it was
ported from, in each module's header and in THIRD_PARTY_NOTICES.md. Kotlin
runs it as ktfmt 0.65's bundled 1.23.0, and Java uses its token input and
comment helpers under 2.0.0 (Java's layout is `src/java/layout/`). Diffing
the three versions' sources for what `src/gdoc/` ports:

| `src/gdoc/` | Ports | 1.23.0 to 1.28.0 | 1.28.0 to 2.0.0 |
| --- | --- | --- | --- |
| `engine.ts` | `OpsBuilder`, `DocBuilder`, `Doc`, `Indent`, `Output`, `JavaOutput`, `CommentsHelper`, `Newlines` | comments and formatting only | the engine is rewritten as 2.0.0's `layout/`, which Java runs (`src/java/layout/`); what Java still takes from `engine.ts` (its constants, the failure flag, `CommentsHelper.reformatParameterComment`, an identifier test) is unchanged, and `Newlines` only gains methods |
| `input.ts` | `Input`, `InputOutput`, `JavaInput`'s toks | only how javac's diagnostics are read | none in these classes' toks; `JavaInput`'s javadoc test (`///` only on JDK 23 or newer) is in `src/java/lexer.ts` and its range formatting in `src/java/partial.ts`, both credited to 2.0.0 |
| `comments.ts` | `JavaCommentsHelper`'s line-comment, block-comment and javadoc re-indentation, `Newlines` | none in these helpers (1.28.0 trims `//` lines at both ends, in `src/java/comments.ts`) | the `noinspection` / `$NON-NLS-n$` test is split in two with the same result; widths and indents come from options whose defaults are the old constants; Markdown javadoc positions, empty on JDK 21 |

So under nishfmt's fixed settings (Google style, 100 columns, JDK 21) the
ported parts give the same output in all three versions, and one credit,
1.28.0, holds for both languages.

## Corpus

The corpus is the kt repositories of the first corpus,
`bench/corpus/repos.txt`, 9604 files, of which the reference rejects 2 (with
0.64 and with 0.65).

| | ktfmt 0.64 reference | ktfmt 0.65 reference |
| --- | ---: | ---: |
| nishfmt at the 0.64 port | 9602 / 9602 | 7547 / 9602 |
| nishfmt at the 0.65 port | | 9602 / 9602 |

ktfmt 0.65's own test cases (`core/src/test/resources/cases/**/*.input`,
540 files, each formatted with the 0.65 jar at its defaults, `.kts` where
the case says `FILE_TYPE SCRIPT`) are a second check: 537 match, and
nishfmt skips the other 3. One is a `.kt` file with a top-level statement,
which ktfmt 0.65 rejects too. The other two are enum entries ending in
`;` with nothing after it (`enum class A { X; }`), which nishfmt rejected
before this port as well: the passes around the pretty printer leave text
that does not parse, so the file is skipped, never mis-formatted. That was
true of the Meta-style port only: in kotlinlang style the trailing-comma
pass reads the `;` as dropped, and nishfmt formats `enum class A { X; }` as
`enum class A {\n    X,\n}`, as `ktfmt --kotlinlang-style` does.

## What 0.65 changed, and where it is ported

From the Kotlin compiler, 2.3.20 to 2.4.10:

| Upstream | nishfmt |
| --- | --- |
| `KotlinParsing.parseMemberDeclaration`: `companion {` parses as `parseCompanionBlock()`, a class body under `COMPANION_BLOCK` (`KtNodeTypes`) | `parser.ts` `parseCompanionBlock`, `types.ts` `N_COMPANION_BLOCK`. ktfmt has no formatter for `KtCompanionBlock`, so `KtTreeVisitorVoid` visits its modifier list and class body, as the visitor's default case does |
| `KotlinParsing`: `COMMA_RPAR_COLON_EQ_SET` becomes `COMMA_RPAR_RBRACKET_COLON_EQ_SET` in the destructuring-entry modifier recovery | `parser.ts` |
| `KDoc.flex`, `_KDocLexer.java`, `KDocLexer.java`: fences of three or more backticks or tildes, closed only by the same character and length; fences start only at the start of a line; backtick runs open code spans (`CODE_SPAN_TEXT`), so a link inside one is no link; a backslash escapes any ASCII punctuation | `kdoclinks.ts`, the KDoc links that keep an import used |

From ktfmt, 0.64 to 0.65:

| Upstream | nishfmt |
| --- | --- |
| `KotlinCode`, `Parser.parse` (ad4a256): the file's extension picks the parse, `.kt` a regular file (`parseFile`), anything else, standard input included, a script; 0.64 parsed everything as a script | `run.ts` `e.script`, `parser.ts` `parseFile`, `parseTopLevelDeclaration` |
| `FileFormatter.formatFile` (169ba5c): files and scripts share one loop, a forced break and `shouldPreserveLineBreak` before each child (preserve after nothing and between properties, none after a `context(...)` initializer, a blank line otherwise) | `visitor.ts` `formatFile` |
| `Formatter`, `KotlinTok.isComment` (e79ee63): the shebang is no longer cut off and put back; it is a comment tok of the parsed file, so its trailing spaces go and a blank line after it is kept before a comment | `run.ts`, `input.ts`, `gdoc/input.ts` `TF_OTHER_COMMENT` |
| `TrailingCommas` (#461, be9edc1): a comma is added to a one-item list that is on more than one line | `passes.ts` |
| `Formatter.prettyPrintAndManageTrailingCommas` (#636, fa27680): the layout runs again while the trailing-comma pass adds commas | `run.ts` |
| `CallFormatter.formatChainedScopingFunction` (#640, 2bb150d): the break before each chained selector is outside its block, at the lambda's level | `visitor.ts` `visitChainedScopingFunction` |
| `DeclarationFormatter.formatDestructuringDeclarationEntry` (#637, beabfde): an entry's own `val`/`var` | `visitor.ts` |
| `DeclarationFormatter.formatDestructuringDeclaration` (3e1dfeb): annotations on a destructuring declaration, then a forced break | `visitor.ts` `visitDestructuringDeclaration` |
| `TypeFormatter.formatType` (6fb59be): every modifier list of a type, inside and outside its parentheses | `visitor.ts` `visitTypeReference` |
| `AnnotationFormatter` (b7a6bde): an annotated expression's top-level `@[A B]` groups and `@C` entries, in order | `visitor.ts` `visitAnnotatedExpression` |

The block-like call formatting of a95ec2e was reverted before the release
(e11fc40, dba5965) and changes nothing. 874c483 removed dead tabular
alignment code. `FormattingOptions` gained only `experimentalEngine`.

## Kotlinlang style

`--kotlinlang-style` selects `Formatter.KOTLINLANG_FORMAT`, which is
`FormattingOptions(blockIndent = 4, continuationIndent = 4)` with every other
field at its default. nishfmt formats Kotlin only in this style, and has no
flag for Meta or Google style. The options live in `src/kotlin/options.ts`.

| Option | META_FORMAT | KOTLINLANG_FORMAT |
| --- | --- | --- |
| `maxWidth` | 100 | 100 |
| `blockIndent` | 2 | **4** |
| `continuationIndent` | 4 | 4 |
| `trailingCommaManagementStrategy` | `ONLY_ADD` | **`COMPLETE`** |
| `removeUnusedImports` | true | true |
| `preserveLambdaBreaks` | true | true |

Every read of an option on the path `--kotlinlang-style` takes (`format/`
and `kdoc/` at v0.65, not `format/visitor/kotlinlang/`, which only
`--experimental-engine` reaches), from
`grep -rn 'options\.\|blockIndent\|continuationIndent\|manageTrailingCommas\|removeRedundantTrailingCommas'`:

| Upstream | Styles differ? | nishfmt |
| --- | --- | --- |
| `FormatterState`: `blockIndent = Indentation.Const(options.blockIndent)`, read through `helpers.kt:109` everywhere a block opens: class, function and accessor bodies, `{` and `}` tokens, `ControlFlowExpressionFormatter.kt:102-107` (`when`), `DeclarationFormatter.kt:532` (property accessors), `:682-695` (`emitBracedBlock`), `CallFormatter.kt:267` (a lambda's `}`) | yes, 2 against 4 | `visitor.ts` `KVisitor.blockIndent`, from `K_BLOCK_INDENT` |
| `CallFormatter.kt:240`: a lambda's body indent `Indentation.If(brokeBeforeBrace, blockIndent + expressionBreakIndent, blockIndent)` | yes, through `blockIndent` | `visitor.ts` `blockPlusExpressionBreakIndent`, `K_BLOCK_INDENT + K_CONTINUATION_INDENT` |
| `FormatterState`: `expressionBreakIndent = Indentation.Const(options.continuationIndent)`, and its negations and doubles | no, 4 in both | `K_CONTINUATION_INDENT` |
| `RedundantElementManager.kt:52`: `trailingCommaManagementStrategy.removeRedundantTrailingCommas` runs `TrailingCommas.Detector`, which drops the trailing comma of every managed list (value arguments and parameters, lambda parameters, type arguments and parameters, collection literals, `when` entries, enum entries) before the layout | yes: true for `COMPLETE`, false for `ONLY_ADD` | `passes.ts` `detectTrailingCommas` and `managedTrailingComma`, in `dropRedundant` and the combined passes (which mark the dropped commas so the comma pass reads the tree as if they were gone) |
| `RedundantElementManager.kt:97` (`addRedundantElements`), `ListFormatter.kt:155-218`, `ExpressionFormatter.kt:373`, `ControlFlowExpressionFormatter.kt:344`, `helpers.kt:566`: `manageTrailingCommas`, which is `strategy != NONE` | no, true in both | unchanged: the comma pass still adds a comma to a list on more than one line, and the visitor never wraps lists in a block |
| `RedundantElementManager.kt:39`: `removeUnusedImports` | no, true in both | unchanged |
| `CallFormatter.kt:311`: `preserveLambdaBreaks` | no, true in both | unchanged |
| `Formatter.kt:101,123`: `MultilineStringFormatter(options.continuationIndent)` | no, 4 in both | `mlstring.ts`, from `K_CONTINUATION_INDENT` |
| `GroupInfo.kt:31-122`: `computeGroups(continuationIndent)`, a short first part groups with the next when shorter than the continuation indent | no, 4 in both | `visitor.ts`, from `K_CONTINUATION_INDENT` |
| `Formatter.kt:156,166`: `KDocCommentsHelper(lineSeparator, options.maxWidth)` and `computeBreaks(..., options.maxWidth, ...)` | no, 100 in both | `run.ts` sets the engine's `maxWidth`, `kdoc.ts` its table width, from `K_MAX_WIDTH` |
| `kdoc/KDocWriter.kt:58`: `KDocWriter(blockIndentCount, ...)` | no: nothing constructs a `KDocWriter` | not ported |
| `kdoc/*`: the `KDocFormattingOptions` reads (`convertMarkup`, `collapseSpaces`, `hangingIndent`, ...) | no: `KDocCommentsHelper` builds the same `KDocFormattingOptions` from `maxWidth` alone in every style | unchanged |
| `Formatter.kt:162,180`: `debuggingPrintOpsAfterFormatting`, `useExperimentalEngine` | no, false in both | not ported |

Because `COMPLETE` drops a trailing comma before the layout, a list that
fits on one line loses it, and the visitor no longer forces it onto one item
per line (`forceMultiline = trailingComma != null`); the comma pass after the
layout puts the comma back where the list still breaks. An enum's `;` after
its last entry is a redundant semicolon in both styles, so `A, B,;` becomes
`A, B,` on lines of their own.

### Corpus

The kt repositories of the first corpus, `bench/corpus/repos.txt`, again,
the reference built by `mk.sh kt` with `--kotlinlang-style`: 9604 files, of
which the reference rejects 2.

| | ktfmt 0.65, kotlinlang reference |
| --- | ---: |
| nishfmt at the Meta port (main at 4ded8fb) | 734 / 9602 |
| nishfmt in kotlinlang style | 9602 / 9602 |

## Tests

Each change above has a case in `tests/cases/kotlin/`. Every `.expected`
comes from the 0.65 jar with `--kotlinlang-style`, including the cases the
Meta port added, which were regenerated; `trailing_comma_relayout.kt` got a
new input, whose comma pushes the line to 101 columns at 4-space indent. The
`kotlinlang_*` cases cover the style: block indent in classes, functions,
accessors, control flow and `when`; a lambda's body indent after a break
before its brace; trailing commas removed from lists that fit, of every
managed kind; commas kept or put back on lists that break; and KDoc and
multiline strings under 4-space blocks. Each fails on the Meta port. The
`unclosed_*.kts` cases keep their input as expected: ktfmt rejects them in
every style.

## Reparsing the layout

`addRedundantElements` parses the pretty printed code, so nishfmt parses
every layout that changed (`formatKotlin0` in `src/kotlin/run.ts`). Most
layouts change only whitespace and comments, which the parser barely
reads, so `KBuilder.reuse` builds the layout's tree from the markers of the
parse it was printed from when it can show the parser would decide the
same. The parser reads the text through the types of the lexemes that are
not whitespace, their text (`tokenIs`, `softKeyword`), offsets it only
compares (whitespace of another length keeps their order), whether the
last comment is closed (`checkUnclosedBlockComment`), and the reads the
builder logs: each newline scan of `newlineBefore`, each raw lookup and
raw test (`rawLookup`, `rawIs`, `rawTriviaBefore`), and each remap. When
the two texts' lexemes that are not whitespace match one for one (in type
and text, a comment only in type and closedness) and every logged read
answers as it did at the matching lexeme, the markers are the layout's:
`build` binds their whitespace again over the new text. Anything else
parses the layout as before; a break before a call's `(` fails its newline
scan, so the `skip_reparse_*` cases still parse it: with the replay of the
newline scans cut (`false &&` before `this.newlineScan(c)` in `reuse`), all
four fail. On 2,400 corpus files, 1,508 of the 2,035 layouts that changed
were reused.

## JetBrains/kotlin

Running nishfmt over JetBrains/kotlin (71,625 files, of which ktfmt rejects
23,400) found the differences below, each fixed with a case in
`tests/cases/kotlin/`:

| Case | What ktfmt 0.65 does |
| --- | --- |
| `function_body_line_comment` | `emitFunctionDeclaration` formats an expression body through `formatInitializerExpression`, as a property's initializer, so a `//` after `=` leaves the body at the continuation indent (0.64's INDEPENDENT break inside the indented block did not) |
| `bom_changed` | `KotlinCode(file)` drops a leading byte order mark, and `Main` writes a file only when the result differs from `code.toString()`: a changed file loses its mark |
| `unused_imports_only` | `JavaOutput.getFormatReplacements` makes no replacement in a text with no token and no comment, so what the removed imports leave comes back as it was |
| `next_line_char` | on the JVM, `Char.isWhitespace` is `Character.isWhitespace` or `isSpaceChar`: U+0085 is neither, in KDoc and in multiline strings |
| `property_blank_line` | 0.65's `emitPropertyDeclaration` wishes no blank line around a property (0.64's conditional wish kept the input's) |
| `kdoc_link_errors` | `Parser.parse` collects every `PsiErrorElement`, which parses each KDoc's `MARKDOWN_LINK` with `KDocLinkParser`, so ktfmt rejects a file with `[Foo€]` or `@see Foo€` (a KDoc identifier character past ASCII is Java's, a Kotlin one `Character.isLetter` or `isDigit`), `[A.]`, `@see A.` or `[A.B.C...]`. A link is only text in the comment and changes nothing ktfmt's layout decides, so nishfmt formats these files as ktfmt formats the same file with the link fixed: the case's expected output is ktfmt's for that file, with the links put back |
| `skip_reparse_local_property_call`, `skip_reparse_interface_in_expression`, `skip_reparse_class_in_expression`, `skip_reparse_import_comment` | `addRedundantElements` parses the pretty printed code, so a layout that changes the parse (a break before a call's `(`, an import split over lines) is a `ParseError`; nishfmt now parses every changed layout rather than reading it through the input's tree |

Guards, each passing on main at 59bff4e, and the one-line mutation of the
fix each was run against:

| Guard | What it holds | Fails on |
| --- | --- | --- |
| `bom_unchanged` | a formatted file keeps its byte order mark | `formatKotlin` never answering the file as it was (`false &&` before `ktSameAsCode`) |
| `mixed_line_breaks_changed` | a changed file with mixed line breaks is written with the guessed separator | `ktSameAsCode` answering true |
| `mixed_line_breaks_formatted` | a formatted file with mixed line breaks is left as it is (`Main` compares the result with `toString()`, which joins the lines with the guessed separator); its input is its expected output, so a skip passes it too, and `mixed_line_breaks_changed` holds the other side | base 59bff4e, which rewrites its line breaks |
| `reparse_accepted` | layouts that parse again, and the trailing comma the tree of the reparsed layout adds to a call the layout broke | no trailing-comma pass after the reparse (`if (false)` for `if (e.parsed)`) |

`binaryOpStackOverflow.kt` (a chain of about 2,500 `+`) is not a rejection:
ktfmt throws `StackOverflowError` in `Parser.parse`'s recursive
`collectDescendantsOfType` walk, a limit of the JVM's thread stack that
nishfmt does not copy, so nishfmt formats the file.

## Keeping the code

nishfmt formats; it does not change the code. ktfmt changes it in a few
places, and there nishfmt keeps every token and comment and lays the kept
code out the way ktfmt lays out the nearest form it handles. Each case's
`.expected` is nishfmt's output, which main at 4bf1edc does not write; the
last column says what ktfmt 0.65 does when run on that output:

| Case | What ktfmt does | ktfmt on nishfmt's output |
| --- | --- | --- |
| `for_empty_body_semicolon` | `RedundantSemicolonDetector` keeps the `;` that is the empty body of an `if` or a `while` but not of a `for`, so `for (x in xs);` and the next statement become `for (x in xs) println(1)`. nishfmt keeps it, as `for (x in xs) ;` (ktfmt's layout of `while (c) ;`). A bug: the detector leaves `KtForExpression` out | drops it again |
| `invoked_lambda_semicolon` | the detector keeps a `;` before a lambda, or before a dot-qualified expression whose receiver is a lambda, but not before `{ ... }()` or `{ ... } + 1`, which then becomes the previous call's trailing lambda. nishfmt keeps the `;` before any expression whose leftmost operand is a lambda (`isExtraSemicolon` in `passes.ts`). A bug | drops it again |
| `primary_constructor_modifier` | `class Foo private () : Bar` parses as a primary constructor with a modifier and no `constructor` keyword (the compiler rejects it; JetBrains/kotlin's PSI tests have it). ktfmt breaks before the modifiers only with the keyword, and writes `class Fooprivate ()`, another name. nishfmt keeps the space (`visitPrimaryConstructor`). A bug, on code that does not compile | joins them again |
| `mlstring_template_lines` | `MultilineStringFormatter`'s template pattern misses a `${` before `(`, so it re-indents a `trimMargin()` string whose template's code spans lines, and puts a `\|` margin into that code (before a nested `"""` line), which no longer parses as the same program. nishfmt leaves such a string as ktfmt leaves one whose template the pattern sees (`mlstring.ts`, `codeLines`). A bug | corrupts it again |
| `mlstring_template_nested_string` | the same miss in a `trimIndent()` string re-indents the template's code, which changes nothing but its whitespace, but for a string inside that code that spans lines: `${("""` and its lines move, and the nested string's value with them. nishfmt leaves such a string as it is (`codeLines`), and re-indents one whose template's code alone spans lines, as ktfmt does (`mlstring_template_lines_indent`). A bug | changes the value again |
| `labeled_lambda_semicolon` | the detector keeps a `;` before a lambda, but not before a labeled or annotated one (`foo(); l@{ ... }`, `foo(); @Ann { ... }()`): a trailing lambda may have a label and annotations, so it becomes `foo()`'s. nishfmt keeps the `;` before an expression whose leftmost operand is a lambda through labels and annotations too (`isExtraSemicolon`), and lays the statement out as ktfmt lays out one that starts a block (`l@ { ... }()`). A bug | drops it again |

A byte order mark is not code: ktfmt writes a changed file without it
(`bom_changed`), and nishfmt does too.

The imports ktfmt removes by design go with their own comments, as ktfmt
removes them, and nishfmt does the same (`src/kotlin/passes.ts`, a port).
An import directive's text holds the comments inside it and, through the
`TrailingCommentsBinder` the compiler's `KotlinParsing.parseImportDirective`
sets on it (`B_TRAILING_COMMENTS` in `src/kotlin/parser.ts`), the `//` and
block comments after it on its line;
a comment on a line of its own is the import list's, and
`sortedAndDistinctImports` moves it before the imports:

| Case | What ktfmt does |
| --- | --- |
| `import_repeated_comment_dropped` | `sortedAndDistinctImports` sorts the directives by their canonical text (name, alias, `*`) and keeps the first of equal ones (`distinctBy`): the other goes with its text, the comment inside it with it |
| `unused_import_comment_dropped` | `dropRedundantElements` deletes the text of each directive `RedundantImportDetector` finds unused, the comment inside it with it |
| `import_comments_dropped`, `import_semicolon_comment_dropped` | the same two, in a list with other comments (an own-line `// between` moved first, a used import's `// keep me` kept), with comments after a repeat (`/* c2 */`) and an unused import (`// c4`) on their line, and with `;`s, through the combined pass and through the passes one at a time (`sortImports`, `redundantImports`) |

### The safety net

`src/kotlin/samecode.ts` checks every changed file: `formatKotlin0` prints
the input's code (`kscPrint`, over the lexemes the parser read), and
`formatKotlin` lexes the output with a second `KLexemes`, prints it, and
compares (`kscSame`). A print hashes the code tokens in order and the
comments' text apart from them; what ktfmt changes by design is allowed,
each allowance listed at the top of the module. A mismatch is a formatter
fault: the file is left as it was and nishfmt reports it. It catches each
change in the table above with its fix reverted (each case then fails with
"the output's code is not the input's"), and fires on no file of either
corpus. Comments go through `src/gdoc/samecode.ts`, which Java shares.

Each allowance has a guard case that fails under the one-line mutation of
`samecode.ts` that removes it (`src/gdoc/samecode.ts` for the slashes):

| Allowance | Mutation | Guards that fail |
| --- | --- | --- |
| a soft keyword reads as an identifier (the parser retypes the input's lexemes) | `kscType` answers `ty` | most cases, `net_import_order` among them |
| a `;` among the imports | `break` for `i++` in the header loop | `import_semicolon_comment_dropped`, `net_semicolons` |
| imports as a set | the header area hashed in order | `net_import_order`, `net_import_unused` |
| an import that went was unused | the removal check always fires | `net_import_unused`, `unused_imports_only` |
| ... or from the file's package without an alias | `free` always false | `net_import_unused` |
| a declaration's name is no use: after `class` and the like, a property's name, a function's name, an enum entry | each of the four tests off | `net_import_unused` |
| ... nor a parameter's, a type parameter's, a `for` variable, a destructured entry, a lambda's parameter, a label (`kscDeclared`) | `kscDeclared` not read | `unused_import_declared_names` |
| an import's names without backticks | hashed with them | `import_repeated_backticks` |
| comments among the imports, as words | the region test off | `import_comments_dropped` |
| ... less those of a directive that went unused | the test `bi.indexOf(u) < 0` gone from `kscKeptWords` | `unused_import_comment_dropped`, `import_comments_dropped`, `import_semicolon_comment_dropped` |
| ... or repeated | the test `ai.indexOf(u) !== j` gone | `import_repeated_comment_dropped`, `import_comments_dropped`, `import_semicolon_comment_dropped` |
| ... with the comments after it on its line | `kscBoundEnd` binds none | `import_comments_dropped` |
| a redundant `;` | the drop test off | `net_semicolons`, `kotlinlang_trailing_comma_removed` |
| ... and the `;` of `if (c) ; else` | the `else` test off | `net_semicolons` |
| ... and the `;` after a `do`'s `while (...)`, read as the parser reads it | no `while` a `do`'s | `do_while_semicolon` |
| a trailing comma | not before `)` | `net_trailing_comma`, `kotlinlang_trailing_comma_kept`, `kotlinlang_trailing_comma_removed` |
| a re-indented raw string, by its trimmed value | hashed as tokens | `kotlinlang_kdoc_mlstring`, `next_line_char` |
| ... `trimMargin()` by its margin | read as `trimIndent()` | `net_trim_string` |
| ... its `?.trimIndent()` as `.trimIndent()` | the `?` hashed | `trim_string_safe_call` |
| KDoc as a multiset of words | KDoc read as a comment | `net_kdoc`, `kdoc_link_errors` |
| ... a table's `\|`, its `-` and `:` row, a quote's `>`, a banner's stars | each test off | `net_kdoc` |
| a line comment's slashes (a wrapped `//` comment) | slashes kept | `net_comments`, `next_line_char` |
| a shebang line's trailing whitespace | not trimmed | `shebang_comment` |

The semicolons the net keeps (before a lambda, labeled or annotated too,
after `else`, after an `if`, `while` or `for` header) are what
`for_empty_body_semicolon`, `invoked_lambda_semicolon` and
`labeled_lambda_semicolon` hold: with either fix reverted, the net rejects
the case. `mlstring_template_nested_string` is a guard (it passes at
5843dce): it fails, the net rejecting the re-indented nested string, when
`trimIndent()` strings never set `codeLines`.

An import that went must be unused, as `RedundantImportDetector` reads use:
a reference expression without PSI children, a name after `.`, a named
argument's (`g(name = 1)`) and a file annotation's included; a name the code
declares is none, and neither is a label, whose reference holds its `@`.
`kscNameUsed` reads that off the output's tokens, and where they cannot tell
(a setter's parameter, `set(v)`, reads like a call) it counts the name as a
use. `unused_import_declared_names` pins the declarations (it faulted, 5, at
5843dce). The use side was probed with the remover mutated to remove every
import (`!isUsed` read as `true` in `passes.ts`): the check faults (5) on
each of 64 one-use files, among them a named argument, a call argument,
`when` branches (`name ->`, `1, name ->`), a `where` constraint's subject,
a bound, type arguments, a function type's parameter type, `@Foo` before a
top-level declaration and on a file annotation (`@file:Foo`, `@file:[Foo]`,
`@file:Bar(Foo::class)`, which the header loop used to skip), a nullable
receiver type (`val Foo?.x`), `super<Foo>`, and a lambda's body; and the
unmutated binary writes ktfmt's output for 26 one-declaration files. `primary_constructor_modifier` also holds ktfmt's layout where no
two tokens join (`class Baz<T>private`, `class Ann@Ann`): it fails when the
space is also written after type parameters or before an annotation.

The check costs about 6% of a run: corpus/kt with `-j 1` on one core, the
median of 5 interleaved runs, went from 10.82 s to 11.50 s of CPU (on a
shared machine).

In the language corpus, 14 files now differ from ktfmt's output, each for
one of the cases above: 7 with an empty `for` body (`emptyFor.kt`, the four
`storeStackBeforeInline` tests, two in `js.translator`), 2 with an invoked
lambda after a `;` (`kt42482.kt`, `cleaner_workers.kt`), 4 with
`Foo private ()` (PSI and raw FIR test data), and 1 with a nested
`trimMargin()` string (`ComplexDataFlowBenchmark.kt`).
