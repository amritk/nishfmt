# Java port notes

google-java-format 2.0.0, default (Google) style, run on JDK 21, as
`java -jar google-java-format-2.0.0-all-deps.jar - < file` formats one file.
Its CLI calls `Formatter.formatSource(input, ranges, removeUnusedImports,
sortImports, reflowLongStrings)` with all three on and the whole file as the
range, and 2.0.0 also turns `--cleanup` on by default.

## Status

| Corpus | Identical (cmp.sh) |
| --- | --- |
| `bench/work/corpus/java`, rebuilt with 2.0.0, on main before the upgrade (1.28 port) | 7157 / 7627 |
| the same, after the layout changes, before the javadoc port merged | 7604 / 7627 (the 23 left are javadoc only) |
| the same, with both | 7627 / 7627 |

The 4 files google-java-format rejects (`failed.txt`) are left out. The
corpus was rebuilt with `GJF=.../google-java-format-2.0.0-all-deps.jar bash
bench/corpus/mk.sh java` on OpenJDK 21.0.13; the 1.28 corpus is not kept.
OpenJDK 21.0.13.1, the patched update, writes the same reference output for
every file (docs/benchmarks.md, "Reference tools").

## What 1.29 to 2.0.0 changed, and what nishfmt does with it

From the release notes, checked against the source diff of 1.28.0 and 2.0.0:

- **1.29**: JDK 21 is the minimum to run the formatter; no formatting
  changes. JDK 21 matters, though: javac 21 rejects a stray `;` before an
  import ("extraneous semicolon") and an import after a type, so the parser
  does too, and the visitor no longer handles them (2.0.0 dropped that code).
- **1.30**: `import module` (#1213). javac 21 does not parse it (`'.'
  expected`), so a file with one fails in google-java-format's first pass;
  nishfmt's parser rejects it too and leaves the file alone. ImportOrderer's
  third group (static, module, normal) and RemoveUnusedImports' skipping of
  module imports are therefore not ported.
- **1.31, 1.33**: no formatting changes. **1.32**: AOSP style for Eclipse.
- **1.34**: instance main methods (JEP 512). javac 21 parses a file of
  top-level fields and methods as an implicitly declared class (JEP 445,
  preview, which google-java-format enables): the parser builds it
  (`FL_IMPLICIT`) and the visitor writes its members without braces
  (`visitImplicitClass`). A package declaration in such a file is an error.
- **1.35**: JDK 27 EA support; nothing for JDK 21.
- **1.36, 1.37**: Markdown (`///`) javadoc. On JDK 21 `///` is a line
  comment, not javadoc (`Runtime.version().feature() >= 23` guards both
  JavaInput.isJavadocComment and the visitor's javadoc positions), so the
  visitor records no Markdown javadoc positions. 1.37 adds `--max-line-length`
  and `--style`, which nishfmt does not take.
- **2.0.0**:
  - A new layout engine (`layout.Doc`, `Docs`, `LayoutBuilder`,
    `LayoutSolver`): greedy, one pass, with choices for hugging. Ported as
    `src/java/layout/engine.ts` (`JlEngine`). The 1.x engine still ships and
    ktfmt (0.65 now) still runs on it, so `src/gdoc/engine.ts` stays as it was.
    With the 1.28 visitor's ops the new engine gives the same output on the
    whole corpus; what changed is what the 2.0.0 visitor asks of it.
  - A sole lambda argument stays on the call's line (#19): `addArguments`
    opens a huggable level, the lambda marks its hug point after `->`, and
    `doNotHug` keeps a block lambda from hugging when its call stays on a
    chain's first line with dereferences after it, or the call has an
    anonymous class body. Statement headers (`if`, `while`, `for`, `switch`,
    `synchronized`, `try` resources) carry header marks, so nothing hugs on
    a header's first line.
  - Comment indentation after `assert`, enum constants, `for` initializers,
    `try` resources, multi-catch and type arguments: comment fences in the
    visitor (`fence()`), which keep a comment inside the level it is in.
  - Text blocks are indented in the main pass (`visitTextBlock`, `Doc.Lines`)
    rather than by StringWrapper.
  - `--cleanup`, on by default (#762): `src/java/cleanups.ts` ports
    CleanupScanner (redundant semicolons, `@Foo()`, `(x) ->`). The passes run
    in `Cleanups.enabledPasses` order: remove unused imports, AST cleanups,
    reorder modifiers, sort imports; 1.28 sorted imports first. Each later
    pass reads the text the one before left. Edit's range mapping and the
    re-indentation of statements outside the range (`reindent`) do nothing
    for a whole-file range, so they are not ported.
  - StringWrapper: an escaped backslash is no longer a split point
    (#1186, #1253, #1439), a run of escaped newlines ends the piece before
    it, and columns count a tab as one (`visualLength` without tabs).
  - The visitor also: takes a token for a modifier only when the
    declaration's modifiers hold it (`isModifier(token, flags)`), treats
    `logVarargs` chains as log statements, adds partial-format marks before
    the closing brace of enums, switches and modules, and writes `var`
    before considering a type's dimensions.
  - Value classes (JEP 401) and the `value` modifier: javac 21 rejects them
    (`value` is not a `Modifier` on JDK 21), so nishfmt leaves such files
    alone.
  - JavaOutput's `touchesEof` token range never happens for StringWrapper's
    string-literal ranges, so it is not ported.
  - Javadoc: see below.

Flags nishfmt does not use: `--max-line-length`, `--style`/`--aosp`,
`--cleanup=false`, `--lines`/`--offset`, `--skip-*`.

## Javadoc

From the javadoc port (#17), in `src/java/javadoc.ts` and `src/java/comments.ts`:

- **JavadocFormatter**: `classicCommentText` runs before lexing. It strips
  `/**`, and `*/` with any stars just before it (`/** foo **/` becomes
  `/** foo */`, #67). It strips each continuation line's leading `*`; a
  line with no star loses only the shortest common prefix, so `<pre>{@code}`
  lines without a `*` keep their relative indentation. Then it strips the
  leading whitespace every line shares (`jdClassicCommentText`,
  `jdStripCommonLeadingWhitespace`).
- **JavadocLexer**: `NEWLINE_PATTERN` is `[ \t]*\n`, since the stars are
  gone. Contexts (pre, code, table, snippet, brace, inline tag) are a
  `NestingStack`; a close tag pops back to its context, so
  `<pre><code>…</pre>` now lexes and is formatted. A word hyphenated across
  one line break is joined (`thread-\nsafe`), except before `and` or `or`.
- **JavadocWriter**: requested whitespace is dropped until something
  significant is written (no blank line before a leading `<ul>` or `<pre>`);
  a list item's continuation lines indent by the width of its tag as
  written; `<blockquote>` takes a blank line outside and a newline inside;
  a multi-line HTML comment is written line by line after ` * `; the MOE
  strip markers count as significant output.
- **JavaCommentsHelper**: no change to default-style output on JDK 21. When
  the hyphen join needs `Character.isLetterOrDigit` of a BMP character
  beyond Latin-1, `formatJavadoc` answers null and the file is skipped.
- **Markdown (`///`) javadoc** is not ported: on JDK 21 `///` is a line
  comment, and the Markdown path also needs a CommonMark parser. If the
  reference moves to JDK 23 or later, it needs a CommonMark port, and the
  visitor must record the Markdown javadoc positions.

## Unused imports and doc comments

RemoveUnusedImports keeps an import a doc comment uses: `usedInJavadoc`
takes the names in the `DCReference`s of the doc comment trees javac attaches
to the trees its scanner visits. `src/java/docrefs.ts` decides which names
those are. It is not a port: it is nishfmt's own code, written to make the
decisions javac 21 makes (the comment text JavadocTokenizer gives,
DocCommentParser's tree and ReferenceParser's signatures) without
translating javac's code. It builds no tree. It walks the comment the way
DocCommentParser does and keeps the qualifier's first name and the
parameter types' names of each reference (`{@link}`, `{@linkplain}`,
`{@value}`, `@see`, `@throws`, `@exception`, `@provides`, `@uses`,
`@serialField`). It drops the names inside a part javac turns into an
erroneous node: an unterminated `{@return ...`, a `@see` with a qualified
parameter type that does not resolve, a malformed `{@value}` format.
`src/java/imports.ts` finds the comments: the package's, the module's, the
compilation unit's, and each class's, method's, field's and enum constant's.
Locals, parameters, record components and initializers get none.

javac reads a doc comment with a UnicodeReader of its own, so a unicode
escape in it counts as the character it names (`{\u0040link Foo}` keeps
`Foo`, and `{\\u0040link Foo}` is text). An escape's four digits are the
ones Character.digit takes in base 16, which include other scripts' decimal
digits and the fullwidth forms.

A signature is parsed the way javac's parseType reads one:

- A blank ends an identifier.
- Selects after a primitive or array type parse (`X[].length` counts `X`).
- In a qualifier, type annotations are part of the tree, so their names
  count (`List<@A String>` counts `List`, `A` and `String`).
- An annotation right after a name's identifier is illegal unless `[`
  follows (`X@Y` is an error).
- In parameter types, any annotation is an error
  (`dc.ref.annotations.not.allowed`).

`removeUnused` answers -1, and the file is skipped, for any of these:

- an escape that is broken or names a surrogate;
- a signature form the walker does not model (an annotation with
  arguments, `.class`, a type annotation before an array's brackets);
- a non-ASCII character whose java.lang.Character class matters.

`src/java/jchar_table.ts` holds, for every UTF-16 unit, JDK 21's
java.lang.Character answers: isWhitespace, the identifier start and part
tests, and Character.digit in base 16. `tools/java/jchar/Mk.java`
generates it.

## Keeping the code

nishfmt formats; it does not change the code. google-java-format changes it
in one place, and there nishfmt keeps every token and lays the kept code out
the way gjf lays out the nearest form it handles. The case's `.expected` is
nishfmt's output, which main at 4bf1edc does not write; the last column says
what gjf 2.0.0 does when run on that output:

| Case | What gjf does | gjf on nishfmt's output |
| --- | --- | --- |
| `string_split_octal` | StringWrapper re-flows `"\0" + "1..."` into literals that spell `"\01..."`, an octal escape with another value; gjf's own check then fails ("Something has gone terribly wrong", exit 1), on the input and on nishfmt's output alike. nishfmt leaves a chain whose value a re-flow would change as it is (`keepingValues` in `src/java/strings.ts`) and wraps the rest. A bug in gjf, which its check catches | rejects it (exit 1), as it rejects the input |

The imports gjf removes by design go with their own comments, as gjf
removes them, and nishfmt does the same (`src/java/imports.ts`, a port):

| Case | What gjf does |
| --- | --- |
| `unused_import_comment_dropped` | `RemoveUnusedImports.buildReplacements` deletes an unused import from its start to its end (`getEndPosition`, after the `;`), then the spaces and one line break after it: a comment inside that range goes, one after the `;` stays (`// kept`), and trails the import before once the line is gone |
| `import_repeated_comment_dropped` | `ImportOrderer.scanImports` adds each import, with its trailing text (the spaces, a line break, and the `//` comment lines that follow, `Import.trailing`), to an `ImmutableSortedSet` ordered by type and name, which keeps the first of two equal imports: the second goes with its trailing comment lines (`// second`, `// own line`). A `/* */` comment after an import is no part of it and stays (`/* blk */`) |
| `import_repeated_unused_comment_dropped` | the two together: once RemoveUnusedImports deleted the unused imports after a repeated one, their trailing comment lines (`// u`, `// own`) are the repeat's, and go with it |

### The safety net

`src/java/samecode.ts` checks every changed file: `formatJava` prints the
input's code from its first lex (`jscPrint`, once needed: before a pass
lexes another text, or at the check), and at the end lexes the output into
a second `GInput` (`lexJavaCode`, which keeps only tokens and comments),
prints it and compares (`jscSame`). A print
hashes the code tokens in order and the comments' text apart from them;
what gjf changes by design is allowed, each allowance listed at the top of
the module, and the comment text goes through `src/gdoc/samecode.ts`, which
Kotlin shares. A mismatch is a formatter fault: the file is left as it was
and nishfmt reports it. It catches `string_split_octal` with its fix
reverted, and fires on no file of either corpus.

An import that went must have been unused, as RemoveUnusedImports reads
use: its UnusedImportScanner counts each JCIdent, a simple name javac
parses as an expression or a type, and nothing else. A name the code
declares is none: a field, a method, a parameter, a local, a lambda's
parameter, an enum constant, a type parameter, a label (and the one `break`
and `continue` name), a catch parameter, a pattern's binding, a record
component; nor is a member's name after `.` or `::`. `jscIsUse` reads that
off the output's tokens, and where they cannot tell (a constructor's name,
`f(a < b, c > x)`, which reads like a parameter `Map<K, V> x`) it counts the
name as a use, so the check faults rather than accept a removal gjf would
not make. `unused_import_declared_names` and
`unused_import_field_named_alike` pin the declarations (both faulted, 5,
at 5843dce). The use side was probed with the remover mutated to remove
every import (`|| used.has(simple)` gone in `src/java/imports.ts`): the
check faults (5) on each of 68 one-use files, among them a call argument,
`case X ->` and `case A, X ->`, `case B b when X`, `f(a < b, c > X)`,
`@A X x` and `@A(1) X x`, a lambda's body, a cast, `new X()`, `List<X>`,
`throws X`, `extends X`, `X::m`, `this.<X>m()`, `{X}`, `X:` after `?`, `yield
X`, `@B(X = 1)` (an annotation's element name is a JCIdent), Mockito's
`when(...)`, and `g(switch (x) {...} < X, y)`; and the unmutated binary
writes gjf's output for 33 one-declaration files.

The comments among the imports are a multiset of words, less the words of
the comments that go with a removed import: those inside an import that
went, and the trailing comment lines (`jscTrail`, as `scanImports` reads
them) of a repeated import that went, with those of the unused imports
after it that RemoveUnusedImports deleted.

Javadoc's paragraph markup counts as reflow: JavadocFormatter infers `<p>`
at a blank line, drops it before the first text, standardizes `<P>` and
`<p/>`, drops the closing `</p>`, `</li>`, `</dt>` and `</dd>`, and writes
`<br>` its own way. That is HTML's paragraph structure, not the comment's
words, and writing it is the javadoc formatter's documented job, so the net
reads javadoc without it.

Each allowance has a guard case that fails under the one-line mutation that
removes it (in `src/java/samecode.ts`, or `src/gdoc/samecode.ts` for the
last three):

| Allowance | Mutation | Guards that fail |
| --- | --- | --- |
| imports as a set | compared in order | `net_import_order`, `net_import_implicit`, `import_repeated_comment_dropped` |
| an import that went was unused | the removal check always fires | `net_import_unused`, `pass_order_unused_import`, `unused_import_declared_names`, `unused_import_field_named_alike` |
| ... or from `java.lang` or the file's package | `free` not read | `net_import_implicit` |
| comments among the imports, as words | the region test off | `net_import_order`, `import_repeated_comment_dropped` |
| ... less those inside an unused import | `left.take(own[j])` gone for an import that went | `unused_import_comment_dropped` |
| ... and a repeat's trailing comment lines | `left.take(trail[j])` gone | `import_repeated_comment_dropped`, `import_repeated_unused_comment_dropped` |
| ... with those of the unused imports deleted after it | `left.take(cont[x])` gone | `import_repeated_unused_comment_dropped` |
| a `;` after an import | the import loop stops at it | `net_import_semicolon` |
| a run of modifiers, sorted | not sorted | `net_modifier_order` |
| a redundant `;` | kept | `cleanup_redundant_semicolons` |
| `@Foo()` and `(x) ->` | each test off | `cleanup_annotation_parens`, `cleanup_lambda_parens` |
| a string chain, by its value | hashed as tokens | `net_string_wrap`, `string_split_octal` |
| a text block, by its value | hashed as a token | `text_block_hugged` and four more |
| `> >` | the `>` test off | `net_type_args_space` |
| javadoc's `<p>` and closing tags, and `<br>` | each test off | `net_comments` |
| a line comment's slashes | kept | `net_comments`, `hug_lambda_comment` |
| a `/**` comment's leading stars | kept | `net_comments`, `javadoc_blockquote` and more |
| ... and the stars before its `*/` | kept | `javadoc_trailing_stars` |

The check first cost about 10% of a run: corpus/java with `-j 1` on one
core, the median of 7 interleaved runs, went from 8.54 s to 9.40 s of CPU
(on a shared machine). A lighter lex of the output, the input printed only
when needed, and keeping the lex when ImportOrderer writes the same text
brought a run back under main's before the check (9.45 s against 9.77 s,
5 pairs; instructions on a quarter of the corpus 18.38 G against 18.50 G).

## Files that are not UTF-8

google-java-format reads its input with `new String(bytes, UTF_8)`, which
replaces each malformed sequence with U+FFFD, and writes the result. A
string or char literal or a comment holding such bytes would come out
holding U+FFFD instead: a different program, and bytes nishfmt cannot know
were meant. `formatJava` skips a file that is not UTF-8 as Java's decoder
takes it (`jIsUtf8` in `src/java/run.ts`): no stray continuation byte, no
overlong form, no surrogate, nothing past U+10FFFF, no sequence cut short.
`skip_invalid_utf8` pins it.

## javac's lexical and parse rejections

google-java-format parses with javac 21 (preview features on) and refuses a
file javac reports an error in. nishfmt need not: what matters is that gjf
finds nothing to change once nishfmt has run, so a file gjf rejects is
formatted as gjf formats the same file with the error fixed, wherever that
fix changes no layout (CLAUDE.md, "A file the reference rejects may be
formatted"). nishfmt skips a file only where javac reads a different
program than nishfmt's parser, or no fix of the same shape gives a file gjf
formats the way nishfmt would.

### Formatted

Each of these is a check javac makes on a token or a tree it reads as
nishfmt does; the check's outcome decides no layout. The cases'
`.expected` files are gjf's output for the same file with each error fixed
by tokens of the same kind and width (`0b` as `02`, `var` as `vax`, `_` as
`z`), with the errors put back.

- **Literals** (`javac_literal_errors`): a hex or binary literal without
  digits, a misplaced underscore, a malformed exponent, an integer out of
  range, a floating-point literal that rounds to infinity or to zero, an
  illegal escape, a broken unicode escape (javac reads it as a backslash up
  to its first bad digit), JDK 21's surrogate lookahead
  (`"\ud800\\u1234"`), and an empty or unclosed character literal. The
  literal's text stays as it is.
- **Restricted names** (`javac_restricted_names`, `implicit_restricted_names`):
  `var`, `yield` and `permits` as a type; `var`, `yield`, `record`, `sealed`
  and `permits` as a declared class, type parameter or constructor-shaped
  member name; `(var x[]) ->`; an unqualified `yield(1)` call.
- **Names** (`javac_misplaced_names`): `_` wherever javac's ident() reads
  it as a name (a field, a parameter, an expression, `_[]`, a local without
  an initializer, `case _`), and `this` as a declared name.
- **Declarations** (`javac_declaration_checks`): an interface field without
  an initializer, an initializer in an interface, an instance field or
  instance initializer in a record, `permits` on a class or interface that
  is not `sealed`, a sealed or non-sealed local class, and varargs before
  the last parameter or record component.

### Skipped

`src/java/lexcheck.ts` (`jxLexOk`) reads each number, char, string, text
block and comment the way javac's JavaTokenizer and UnicodeReader scan it,
and requires that javac's token end where nishfmt's lexer ended it. It is
nishfmt's own code, written to make javac's decisions, not a port. Where
javac ends a token elsewhere, it reads a different program, and the file is
skipped:

- **Numbers:** `08` is `0` and `8` to javac (an octal literal is rescanned
  from its `0`); a non-ASCII character after a number is not modelled.
- **Strings and comments:** a unicode escape that ends a string, a comment
  or a line early (`\u0022`, `*\u002f`, `\u000a` in a line comment), also
  after an error earlier in the token (`skip_javac_escape_error_then_quote`,
  `skip_javac_escape_error_then_newline`). An escape's digits are the ones
  Character.digit takes, as in the doc comments above: `"\uＡＡＡＡ"` is a
  valid escape on JDK 21. The reader's wasBackslash and wasUnicodeEscape
  state is emulated, including JDK 21's surrogate lookahead, which keeps the
  state the lookahead left.
- **Character literals** are the exception: javac's ends after one
  character, so any other end is an error in the literal, and nishfmt
  formats it as one malformed token.
- A string that escapes its line break, a string template (`\{`), and a
  text block with text after its opening `"""` (gjf would drop trailing
  blanks there, and no fix of the same shape keeps the text).

The parse-time rejections are ported at JavacParser's own sites in
`src/java/parser.ts`. Each sets `rejected` where javac reports and parses
on, or `fail()` where nishfmt's parser cannot follow. What stays skipped:

- **Syntax errors**, where javac's tree is not the one nishfmt builds:
  - A keyword as a name (`ident()`), and `super`, `class` and `new` as a
    declared name (`declIdent()`). `assert` and `enum` too, though javac
    reads them as names: ImportOrderer and the visitor read them as
    keywords (`import a.enum.B;` stops the import sort).
  - A `void` field or a field with type parameters.
  - Not a statement (`x;`, `int[].class;`, a switch rule's `-> 1;`, `for`
    updates), a class as a sub-statement, a switch rule that is not an
    expression, a block or a throw.
  - A `try` without catch, finally or resources, and a resource that is not
    a name or a field access.
  - Creators: an inner creator (`x.new`) with a qualified name, a diamond
    with a select after it or on an array, `new int()`, `new int[]` without
    an initializer, dims with an initializer.
  - Selectors: `.class` and `.this` after anything but a plain name,
    `X.super` without `(`, `::` or `.`, a bare `super`, `o.this()`, and
    type arguments that are a wildcard or `<>` in an expression.
  - Annotations before an expression that is not a method reference, and on
    a class literal's dims.
  - An import without a qualified name.
- **Restricted names as types that change the parse or a pass:** `record`
  (where an identifier follows it, javac reads a record declaration:
  `skip_javac_record_field_type`), and `sealed`, which ModifierOrderer reads
  as a modifier (`final sealed x;` would become `sealed final x;`,
  `skip_javac_sealed_ctor`). `var` with brackets where the visitor
  writes the `var` keyword (`var[] x`, a local `var x[]`, `var...`) fails
  the layout, and a compound `var` local is a parse error.
- **No fix of the same shape:** a repeated modifier (what ModifierOrderer
  does with one is not checked against gjf), varargs on a receiver,
  brackets on a receiver, legacy `[]` on varargs or a record component,
  mixed lambda parameter kinds, a top-level field list, constructor or
  initializer in an implicitly declared class.

## Where each class went

| google-java-format 2.0.0 | nishfmt |
| --- | --- |
| `layout/{Doc,Docs,LayoutBuilder,LayoutSolver}`, `OpsBuilder`, `Indent`, `Output.BreakTag`, `JavaOutput` | `src/java/layout/engine.ts` |
| `JavaInputAstVisitor`, `DimensionHelpers`, `TypeNameClassifier` | `src/java/visitor.ts` |
| `JavacTokens`, `JavaInput`, javac's parser and scanner checks | `src/java/lexer.ts`, `src/java/parser.ts`, `src/java/ast.ts`, `src/java/lexcheck.ts`, `src/gdoc/input.ts` |
| `Cleanups`, `CleanupPass`, `CleanupScanner`, `Edit`, `Formatter` | `src/java/cleanups.ts`, `src/java/run.ts` |
| `ImportOrderer`, `RemoveUnusedImports` | `src/java/imports.ts`; the javadoc references `src/java/docrefs.ts`, `src/java/jchar_table.ts` |
| `ModifierOrderer` | `src/java/modifiers.ts` |
| `StringWrapper` | `src/java/strings.ts`, `src/java/partial.ts` |
| `javadoc/*`, `JavaCommentsHelper` | `src/java/javadoc.ts`, `src/java/comments.ts`, `src/gdoc/comments.ts` |

`src/java/lexer.ts` is a port of `JavaInput`'s and `JavacTokens`'
tokenization and carries their header. `src/java/parser.ts` and
`src/java/ast.ts` are not ports and carry no ported-module header: they are
nishfmt's own recursive-descent parser and tree, built to give the javac tree
shapes the visitor reads and to make javac's parse decisions, without
translating javac's code. `src/gdoc/` credits google-java-format 1.28.0; why
that holds for Java's 2.0.0 is in
[tools/kotlin/NOTES.md](../kotlin/NOTES.md#srcgdocs-version).

## Working on it

```bash
.nish/bin/nish tools/dev/java.ts --allow-panics --link dist/javadev   # the Java formatter alone, in seconds
dist/javadev file.java | diff - <(java -jar $GJF - < file.java)
```

`FFDEBUG=1` makes the driver say why it skipped a file (a lex or parse
error, imports not contiguous, a layout failure).

## Regression cases

`tests/cases/java/<name>.java` formats to `<name>.expected`, gjf 2.0.0's
output on JDK 21. `tests/cases/java/skip_<name>.java` is a file gjf 2.0.0
rejects: it has no `.expected`, and `tests/run.sh` checks that `-i` reports it
skipped and leaves it byte for byte as it is.

`var_variable_name` is a control: it passes on 275573b (the 1.28 port) as
well and pins no 2.0.0 change. It has `var` as a parameter and variable name,
which javac 21 allows.

`empty_file`, `javadoc_leading_block` and `javadoc_moe_strip` are files gjf
2.0.0 accepts and leaves as they are, so their `.expected` is their input and
they pass whether nishfmt formats them or skips them.

`javac_*` and `skip_javac_*` pin javac 21's parse-time rejections (#28),
ported at JavacParser's own sites in `src/java/parser.ts`: `permitsClause`'s
`qualidentList`, which takes names, so `permits var` is valid but `permits
B<T>` and `permits @A B` are not; and `variableDeclaratorRest` for `var x[]`
and `var x = 1, y = 2`, which crashed the visitor before. Most rejections set
the parser's `rejected` flag rather than failing at once, because javac
reports them and parses on, and a lookahead that parses past them must still
succeed.

The checks whose outcome decides no layout are no longer ported (see "javac's
lexical and parse rejections" above), and these cases format files gjf
rejects for them. Each `.expected` is gjf's output for the input with every
error replaced by tokens of the same kind and width, then put back:

| Case | What it formats |
| --- | --- |
| `javac_literal_errors` | literals javac's scanner reports: no digits, misplaced underscores, out of range, illegal and broken escapes, empty and unclosed char literals |
| `javac_restricted_names` | `var`, `yield` and `permits` as a type; restricted names as declared class, type parameter and constructor-shaped names; `(var x[]) ->`; `yield(1)` |
| `implicit_restricted_names` | the same in an implicitly declared class |
| `javac_misplaced_names` | `_` as a name, `this` as a declared name |
| `javac_declaration_checks` | interface fields without initializers, interface and record initializers, record instance fields, `permits` without `sealed`, sealed local classes, varargs before the last parameter |

Expressions follow term3's modes. After an expression's leading type
annotations the type is read in EXPR mode, so `@A Outer.@B Inner::new` is
"<identifier> expected" (`hasDotAnnotation`), and on an array type (`@A
String[]::new`) gjf fails ("did not generate token"); `@Foo
java.lang.String::length` fails the same way and stays skipped. Type
arguments before `this(...)` or `super(...)` make an explicit constructor
call, and before anything else an illegal start; after `o.` they take
`super` but not `this`. Type arguments read in EXPR mode (a call's, a method
reference's, a creator's) are types, never a wildcard or `<>`
(`exprTypeArgs`). After
an identifier only dims take annotations, `String @A []::new`, and
bracketsSuffix rejects an annotated dim on a class literal. `isUnboundMemberRef` decides whether `<`
after a name starts a method reference's type: its type arguments must close
before `.`, `[` or `::`, so `List<String> @A []::new` is a less-than. And
blockStatement has no case for `static`: a local `static class` or `static
int x` is an illegal start of expression, also after ModifierOrderer turns
`final static` into `static final` (`abstract static class` and `@A static
class` stay legal).

Four of #43's cases are guards (#44): they pass on e32d0ff and pin the
boundary the change moved, not the fix. `javac_near_miss_statements` holds
inputs gjf formats next to the new rejections (`sealed` and `non` as names,
`non - sealed`, a local `abstract sealed class`, array declarations, an
annotated method reference, arrow cases). A binary that over-rejects skips
it and fails: dropping `k === N_ASSIGNMENT ||` from `checkExprStat` in
`src/java/parser.ts` does. `skip_javac_primitive_array_class_statement`,
`skip_javac_primitive_2d_array_class_statement` and
`skip_javac_primitive_array_ctor_ref_statement` are the bare statements
`int[].class;`, `int[][].class;` and `int[]::new;`, which gjf rejects ("not
a statement"). e32d0ff skipped them only because `isLocalVarDecl` took them
for declarations. #43's first head, 9e7e7ad, made
`javac_primitive_array_class_literal_statement` (`int[].class.foo(2);`)
format and, by #42's record, formatted these too. Dropping `this.rejected =
true;` from `checkExprStat` formats all three, which these cases catch.

The `unused_import_*` cases pin the doc comment references:

| Case | What it pins |
| --- | --- |
| `unused_import_module_doc` | the module's doc comment |
| `unused_import_package_doc` | the package declaration's doc comment |
| `unused_import_unit_doc` | the compilation unit's doc comment, before an import |
| `unused_import_value_format` | `{@value}` with a format |
| `unused_import_see_qualified_param` | a `@see` signature with a qualified parameter type |
| `unused_import_unterminated_return` | an unterminated `{@return`, which turns erroneous |
| `unused_import_doc_tree` | which trees get a doc comment, and block tags that are not references |
| `unused_import_doc_unicode_escape` | unicode escapes read as javac's comment reader reads them |
| `unused_import_doc_signature_forms` | a blank that ends a parameter type or name; a select after an array or primitive type; type annotations in a qualifier, counted or illegal |

`javac_unicode_escape_nonascii` pins escapes whose digits are not ASCII:
two in strings, and one in a doc comment that keeps an import. It fails on
59bff4e, whose import removal does not read the escape.
An escaped `'` in a char literal written with Arabic-Indic digits, which gjf
rejects (javac reads `'\'` and an unclosed literal), was its skipped
neighbour; it is one malformed char literal to nishfmt and is now formatted
in `javac_literal_errors`.

The `skip_javac_*` cases each pin one kind of javac rejection from the
section above, and all of them fail on main's binary at 59bff4e, which
formats them, except three guards that hold the line the formatted rejections
moved (they pass on the binary before it, which skipped them for the error
nishfmt now formats):

| Guard | Fails when |
| --- | --- |
| `skip_javac_escape_error_then_quote` | `jxLexOk`'s string test `rd.stringEnd(a) !== e` becomes `rd.stringEnd(a) !== e && !rd.err` (`src/java/lexcheck.ts`) |
| `skip_javac_escape_error_then_newline` | the same for the comment test |
| `skip_javac_record_field_type` | `type()` no longer rejects `record` |
| `skip_javac_sealed_ctor` | `type()` no longer rejects `sealed` (it fails on 59bff4e too) |

`javac_unicode_escape_edges`, `javac_accepts_underscore_ok`,
`javac_accepts_interface_fields` and `javac_accepts_record` were guards for
rejections that are no longer ported; they stay as ordinary cases.

The `javac_literal_edges` and `javac_accepts_*` cases are guards. gjf
formats each of them, and each
passes on 59bff4e. They sit next to the new rejections, so a binary that
over-rejects skips them and fails. Each fails under the one-line mutation
listed for it (in `src/java/parser.ts` unless another file is named):

| Guard | Fails when |
| --- | --- |
| `javac_literal_edges` | `lexcheck.ts` `JxNum`'s `} else if (digitRadix === 10 && c === 46) {` becomes `radix === 10` |
| `javac_accepts_inner_creator` | `creator`'s `(encl >= 0 && (primitive \|\| array \|\| !this.isSimpleClassName(ty)))` becomes `(encl >= 0)`, or `diamond > 1` becomes `diamond > 0` |
| `javac_accepts_super` | `selectors`' `const pure = this.isPureName(e)` becomes `false` |
| `javac_accepts_yield` | `isYieldStatement`'s `return (!hasComma && i !== 3) \|\| this.op2At(i, "-", ">")` drops the `->` test |
| `javac_accepts_try` | `tryStatement`'s `&& !resources` is dropped |
| `javac_accepts_lambda` | `lambda`'s mixing test also fires on one category (`nVar > 0 && (...)` becomes `nVar > 0 \|\| (...)`) |
| `javac_accepts_statements` | `blockStatement`'s `if (this.isClassStart())` becomes `if (false)` |
| `javac_accepts_params` | `formalParameter`'s receiver test `(jtGet(t.flags, v) & FL_VARARGS) !== 0 \|\| this.is("[")` becomes `=== 0 \|\|` |
| `javac_accepts_case_patterns` | `isPatternStart`'s `>` case answers `nk === JT_LPAREN` alone |
| `javac_accepts_keywords_near` | `ident()` also counts `record` as a keyword |

`DeepStringConcat.java` and `T8134007.java` (OpenJDK's tests, in the
language corpus) have no reference output: gjf overflows its stack on them.
nishfmt formats both, idempotently. In DeepStringConcat, 1960 lines become
2174, with the long `+` chain wrapped at 100 columns and each continuation
line starting with `+` at +4. In T8134007, 488 lines become 507.
