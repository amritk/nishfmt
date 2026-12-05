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
file javac reports an error in. nishfmt must skip those files too.

`src/java/lexcheck.ts` (`jxLexOk`) checks each number, char, string, text
block and comment the way javac's JavaTokenizer and UnicodeReader scan it,
and requires that javac's token end where nishfmt's lexer ended it. It is
nishfmt's own code, written to make javac's decisions, not a port. It covers:

- **Number literals:** hex and binary need a digit, underscores may not lead
  or trail, octal literals are rescanned, a non-ASCII byte after a number is
  an error.
- **Char, string and text block literals:** an empty or unclosed char
  literal, illegal escapes, a text block with text after its opening `"""`.
- **Unicode escapes:** a broken escape is an error. An escape's digits
  are the ones Character.digit takes, as in the doc comments above:
  `"\uＡＡＡＡ"` is a valid escape on JDK 21. The reader's
  wasBackslash and wasUnicodeEscape state is emulated, including JDK 21's
  surrogate lookahead, which keeps the state the lookahead left
  (`skip_javac_unicode_surrogate_backslash`). A `\u000a` in a line comment
  ends the comment, and gjf then fails.

`JavacParser.literal`'s range checks are in `jxIntegerOk` and `jxFloatOk`,
which `literalAfter(neg)` in `src/java/parser.ts` calls:

- **Integers:** a decimal int or long is signed, with one more allowed after
  a unary minus. A hex, octal or binary one may use the full unsigned width.
- **Floats and doubles:** a value is too large if it rounds to infinity, and
  too small if it rounds to zero though some digit is not zero.
- **The undecidable float:** a float literal whose double value is
  2^128 - 2^103 or 2^-150 could round differently straight to f32, so the
  file is skipped.

The parse-time rejections are ported at JavacParser's own sites in
`src/java/parser.ts`. Each sets `rejected` where javac reports and parses
on.

- **Identifiers:**
  - `ident()` rejects keywords, `assert` and `enum` as names.
  - `_` is allowed only where javac's `identOrUnderscore` takes it: locals,
    lambda, catch and resource parameters, and patterns. A local named `_`
    needs an initializer, unless it is a `for (var _ : xs)` variable. `_[]`
    is an error.
  - `declIdent()` rejects `this`, `super`, `class` and `new` as declared
    names.
- **Members:**
  - An interface or annotation field needs `=`.
  - A record may not have an instance field or an instance initializer, and
    an interface may not have an initializer.
  - A `void` field, or a field with type parameters, is an error.
- **Parameters:**
  - Only the first parameter may be a receiver.
  - Varargs must come last, and may not take legacy `[]` or be a receiver.
  - A receiver may not take `[]`, and neither may a record component.
- **Statements:**
  - A `try` needs a catch, a finally or resources, and `try ()` is an error.
  - A resource expression must be a name or a field access.
  - A class declaration may not be a sub-statement (parseStatementAsBlock).
  - A switch rule's body must be an expression statement, a block or a
    throw.
  - `isYieldStatement` and `analyzePattern` are exact ports of javac's
    lookaheads. `analyzePattern` reads nishfmt's split tokens through
    `javacTokenAt`, which groups `>>`, `->`, `...` and the like as javac's
    tokens.
- **Lambdas:** var, explicitly typed and implicit parameters do not mix
  (LambdaClassifier).
- **Creators:**
  - An inner creator (`x.new`) takes a simple name.
  - A diamond takes no select after it, and there is no diamond or
    `new <T>` before an array.
  - `new int[]` needs an initializer, dims and an initializer do not mix,
    and `new int()` is an error.
- **Selectors:**
  - `.class` and `.this` follow only a plain qualified name.
  - `X.super` needs `(`, `::` or `.` after it.
  - A bare `super` needs `(`, `.` or `::`.
- **Imports:** an import needs a qualified name.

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
which javac 21 allows, so the restricted-type-name rejections must not skip
it.

`empty_file`, `javadoc_leading_block` and `javadoc_moe_strip` are files gjf
2.0.0 accepts and leaves as they are, so their `.expected` is their input and
they pass whether nishfmt formats them or skips them.

`javac_*` and `skip_javac_*` pin javac 21's parse-time rejections (#28),
ported at JavacParser's own sites in `src/java/parser.ts`: `typeName()` for
declared class, interface, enum, record, annotation and type parameter names;
`permitsClause` (a class or interface that is not `sealed`) and its
`qualidentList`, which takes names, so `permits var` is valid but `permits
B<T>` and `permits @A B` are not; `isInvalidUnqualifiedMethodIdentifier` for
`yield(1)` (`this.yield(1)` and `A.yield(1)` are calls); the explicit lambda
parameter check on `var x[]`; and `variableDeclaratorRest` for `var x[]` and
`var x = 1, y = 2`, which crashed the visitor before. A type in expression
position (`var[].class`, `record[]::new`) has no restricted-name check, as in
javac's term3. Most rejections set the parser's `rejected` flag rather than
failing at once, because javac reports them and parses on, and a lookahead
that parses past them must still succeed.

Expressions follow term3's modes. After an expression's leading type
annotations the type is read in EXPR mode, so `@A Outer.@B Inner::new` is
"<identifier> expected" (`hasDotAnnotation`), and on an array type (`@A
String[]::new`) gjf fails ("did not generate token"); `@Foo
java.lang.String::length` fails the same way and stays skipped. Type
arguments before `this(...)` or `super(...)` make an explicit constructor
call, and before anything else an illegal start; after `o.` they take
`super` but not `this`. Type arguments read in EXPR mode (a call's, a method
reference's, a creator's) are types, never a wildcard or `<>`
(`exprTypeArgs`), and a name in a type or an expression is never `_`
(`refIdent`), which javac allows only in declarations and patterns. After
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
`skip_javac_unicode_escape_nonascii_quote` is its rejected neighbour: an
escaped `'` in a char literal, written with Arabic-Indic digits, which gjf
rejects and 59bff4e formats.

The `skip_javac_*` cases each pin one kind of javac rejection from the
section above, and all of them fail on main's binary at 59bff4e, which
formats them.

The `javac_literal_edges`, `javac_unicode_escape_edges` and
`javac_accepts_*` cases are guards. gjf formats each of them, and each
passes on 59bff4e. They sit next to the new rejections, so a binary that
over-rejects skips them and fails. Each fails under the one-line mutation
listed for it (in `src/java/parser.ts` unless another file is named):

| Guard | Fails when |
| --- | --- |
| `javac_literal_edges` | the unary-minus fold calls `literalAfter(false)` instead of `literalAfter(true)` |
| `javac_unicode_escape_edges` | `lexcheck.ts` `nextInputCharacter` drops `\|\| this.wasEscape` |
| `javac_accepts_underscore_ok` | `varIdent()`'s `if (this.is("_"))` becomes `if (false)` |
| `javac_accepts_interface_fields` | `declarators`' `} else if (reqInit ...` becomes `} if (reqInit ...` |
| `javac_accepts_inner_creator` | `creator`'s `(encl >= 0 && (primitive \|\| array \|\| !this.isSimpleClassName(ty)))` becomes `(encl >= 0)`, or `diamond > 1` becomes `diamond > 0` |
| `javac_accepts_super` | `selectors`' `const pure = this.isPureName(e)` becomes `false` |
| `javac_accepts_yield` | `isYieldStatement`'s `return (!hasComma && i !== 3) \|\| this.op2At(i, "-", ">")` drops the `->` test |
| `javac_accepts_try` | `tryStatement`'s `&& !resources` is dropped |
| `javac_accepts_lambda` | `lambda`'s mixing test also fires on one category (`nVar > 0 && (...)` becomes `nVar > 0 \|\| (...)`) |
| `javac_accepts_record` | `member`'s `(ck === CK_RECORD && !this.is("static"))` becomes `(ck === CK_RECORD)` |
| `javac_accepts_statements` | `blockStatement`'s `if (this.isClassStart())` becomes `if (false)` |
| `javac_accepts_params` | `method`'s `this.formalParameter(first)` becomes `this.formalParameter(false)` |
| `javac_accepts_case_patterns` | `isPatternStart`'s `>` case answers `nk === JT_LPAREN` alone |
| `javac_accepts_keywords_near` | `ident()` also counts `record` as a keyword |

`DeepStringConcat.java` and `T8134007.java` (OpenJDK's tests, in the
language corpus) have no reference output: gjf overflows its stack on them.
nishfmt formats both, idempotently. In DeepStringConcat, 1960 lines become
2174, with the long `+` chain wrapped at 100 columns and each continuation
line starting with `+` at +4. In T8134007, 488 lines become 507.
