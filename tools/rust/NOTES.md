# Rust port notes

rustfmt 1.10.0 (the rustfmt of Rust 1.99.1, `rustfmt 1.10.0-stable (58cf8f9c35
2026-10-13)`) with `edition = "2024"`, `style_edition = "2024"` and
`max_width = 120`, everything else at its default, as
`rustfmt +1.99.1 --edition 2024 --config style_edition=2024,max_width=120 < file`
formats one file. (`--edition 2024` alone implies style edition 2024.)

`RsConfig` (`shape.ts`) carries `edition`, `styleEdition` and the widths
`rsConfigWithMaxWidth` derives from `max_width`; `run.ts` sets them, and the
dev driver takes `FFEDITION`, `FFSTYLE` and `FFWIDTH` to try others. The
style edition 2021 paths stay in the port, as rustfmt keeps them.

## Status

The first two rows are against the configuration above. The others were
measured against rustfmt 1.9.0 at the default configuration and edition
2021, before the move to edition 2024, and have not been re-run.

| Corpus | Identical (cmp.sh) | Skipped by the port |
| --- | --- | --- |
| `bench/work/corpus/rust` (sources as found) | 8321 / 8321 | 0 |
| `bench/work/corpus/rust2` (sources reformatted first, see below) | 8321 / 8321 | 0 |
| rustfmt's own `tests/source` and `tests/target` inputs (dev driver) | 1850 / 1850 | 53 |
| the same, given the rust2 treatment | 1839 / 1839 | 51 |
| the crates in `~/.cargo/registry/src` | 3306 / 3306 | 0 |
| the same, given the rust2 treatment | 3306 / 3306 | 0 |
| a third of `rust/raw` with every line's indentation removed | 2647 / 2647 | 0 |

Both corpora leave out the 28 files rustfmt itself rejects (`failed.txt`):
unstable syntax rustc's parser does not take, `gen` used as an identifier
(reserved in 2024), and the trailing whitespace rustfmt leaves on a
frontmatter fence (`format_lines`). nishfmt formats one of them,
regex-automata's `tests/lib.rs`, whose only error is `mod gen;` (an error
rustc goes on from: see "Errors rustc goes on from" below), as rustfmt
formats it with another name there, and leaves the rest untouched; `cmp.sh`
does not look at them, so check it with `nishfmt --check` over each path in
`failed.txt`.

`rust2` is built by `tools/rust/mk2.sh`: each file of `rust/raw` is first
formatted with one of five non-default rustfmt configurations (narrow and
wide `max_width`, hard tabs, 2/3/8-space indents, `Max`/`Off` heuristics,
vertical params, leading match pipes, CRLF, no import reordering, …) and the
reference is then the default rustfmt run over that. Raw files there are
far from their formatted form, so far more of the formatter is exercised
than on `rust`. Each of the five configurations is the base
(`style_edition=2024,max_width=120`) followed by its own options, which
override it, and every run is at `--edition 2024`.

The third set is every `.rs` under `/opt/ref/rustfmt-src/tests/{source,target}`
that the reference binary formats at the default config through stdin (the
`// rustfmt-*` option comments there are ignored outside rustfmt's test
harness). It is full of rare syntax and comment placements; the 53 skipped
files use syntax the parser does not take (unstable features such as
`mut ref`, pin sugar, postfix match, guard patterns, unsafe binders,
`final`/`impl` restrictions), or `rustfmt::skip::macros`/`attributes`.
(`super let`, unsafe fields, macros 2.0, `mut ref`, pin sugar, postfix
match, unsafe binders, `impl` restrictions and the skip context were among
them when this was measured; they are ported now, see the sections below.)

## The reference source

The binary is built from `src/tools/rustfmt` at the Rust release tag (1.99.1
for rustfmt 1.10.0), not from a tag of the rustfmt repository; port from that
tree. A sparse, blobless clone fetches it with the parser:

```bash
v=1.99.1; mkdir -p $TMPDIR/rustsrc/$v && cd $TMPDIR/rustsrc/$v && git init -q &&
  git remote add origin https://github.com/rust-lang/rust &&
  git sparse-checkout set --no-cone /src/tools/rustfmt/ /compiler/rustc_parse/ /compiler/rustc_lexer/ &&
  git fetch -q --depth 1 --filter=blob:none origin refs/tags/$v && git checkout -q FETCH_HEAD
```

Behaviors of rustfmt 1.10.0 that look like bugs, which the port keeps
(`binary_quirks`; later rustfmt sources change several of them):

- only an impl's associated type alias prints `default`, before its
  visibility and added after the rest is laid out (so its first line can
  pass `max_width`); a free, trait or foreign type alias drops it
  (`default_type_alias`); an opaque (`impl Trait`) type alias in an impl
  drops its visibility;
- a fn pointer type looks for its parameter list from the start of the
  whole type (so a `(` in a `for<#[attr] 'a>` binder is taken for it);
- a fn pointer type's list item for an unnamed param starts at its type, so
  a block comment after the param's attributes makes them a pre-comment
  too and they are printed twice (`fn(#[a] /* c */ i32)`; the output is
  not a fixed point, so `tests/run.sh` cannot hold it as a case);
- a struct pattern field's missing-comment span runs up to the pattern, so
  `ident:` is duplicated after a comment between attribute and field;
- loop bodies drop their inner attributes;
- parentheses are added before `.method()` only, not before `.field`/`.await`;
- nested parentheses are removed even when they carry attributes (dropped);
- empty generic args are dropped inside macros too;
- generic const items are kept as written;
- `for  await` (not exactly one space) panics, so such files are skipped;
- light_rewrite_comment keeps the whitespace char before a leading `*`
  (none when the `*` is at column 0) instead of inserting a space;
- CharClasses takes any `r#` for a raw-string prefix, and the closing quote
  of a raw string without `#`s is normal code;
- an enum whose variant list fails is pushed as header, then the body's
  snippet on a new line at the (still raised) variant indent; generics that
  fail there panic (the file is skipped). The header keeps the item's own
  indent: visit_item writes it before the list raises the block indent
  (`enum_default_field_values`; a variant field with a default value is one
  way to fail the list);
- a foreign fn with a body (which rustc parses and rejects later) has its
  body's inner attributes in its `attrs`: they are printed before the fn,
  and with no outer attribute the item is pushed from the inner one, so the
  fn's header goes out twice (`binary_quirks_foreign_fn_body`; the output
  does not parse, so the case's `.expected` is skipped, not reformatted);
- a closure body that `rewrite_closure_with_block` wraps (a loop, say) is
  visited with `body.attrs` as the synthetic block's inner attributes, and
  in rustc a block-like expression's attrs hold its block's inner ones: the
  attribute is pushed, and the loop then asks for an inverted span, a panic
  (#6209; `closures.ts`, `skip_closure_loop_inner_attr*`).

## rustfmt 1.10.0

The source diff from Rust 1.97.0 (rustfmt 1.9.0) to 1.99.1, and where each
change that reaches the default config went (`tests/cases/rust/v1_10_*`):

- rustc 1.99 reads `const` and `unsafe` only before `impl`
  (`check_impl_frontmatter`, then `const` then `unsafe`): `impl const S` is
  an impl of the bare trait object type `const S` (`parseTyCommon`, whose
  rewrite drops a comment after `const`, as rustfmt does), a trait impl
  whose trait is not a plain path is an error (`impl const Tr for T`), and
  `const unsafe impl` and `const impl !Tr` are trait impls: `parser.ts`
  `parseImpl` and the item dispatch (`v1_10_inherent_impl_const`,
  `skip_impl_const_trait`);
- rustc 1.99 parses the inputs of parenthesized generic args as params with
  an optional name (`Fn(a: u32)`, feature-gated after parsing), and rustfmt
  formats them as params: `parser.ts` `parseParenArgs`, `types.ts`
  `formatFunctionType` (`v1_10_named_fn_params`);
- range patterns are formatted by `range.rs` `rewrite_range`, as range
  expressions are (#6871): `expr.ts` `rsRewriteRange`, from `patterns.ts`;
- a trait impl's `const` comes before `unsafe` and `impl`
  (`const impl Tr for T`): `items.ts` `formatImplRefAndType`;
- an unnamed param keeps its attributes (`fn(#[a] i32)`): `items.ts`
  `rsRewriteParam`, with the list item starting where `Spanned` puts it
  (`types.ts`, `rsParamSpannedLo`);
- `macro_rules!` headers keep a comment before the name as written
  (`header.rs`, #6457): `macros.ts` `rsRewriteMacroDef`.

Not ported, and why:

- The long-return-type fix (#6835) is style edition 2027 only. (#6840, a
  commented single fn parameter, is in the style edition 2024 path of
  `rewrite_fn_base`, ported below.)
- Unstable syntax: field representing types, pattern types, direct
  const args,
  `cfg_select!` (formatted on nightly only). Such files stay skipped. Try
  blocks are formatted: the `expr.rs` try-block arms are the same in 1.9.0
  and 1.10.0, so the forms the parser takes need no change.
- Options nishfmt does not read: `--file-lines` (the `missed_spans.rs`,
  `visitor.rs` and `formatting.rs` changes), `hex_literal_case` (now
  stable, default `Preserve`), `doc_comment_code_block_small_heuristics`,
  and `string.rs`'s whitespace test, which `rewrite_string` uses only for
  `format_strings` and `wrap_comments`.
- `modules.rs` skipping a missing out-of-line module with a custom
  attribute: formatting through stdin resolves no modules.

## Unstable syntax from rust-analyzer's parser tests

rust-analyzer's parser tests at aa198229289901e5718e7c0a8d4115638cc1900c
(`crates/parser/test_data/parser/{inline/ok,ok}`,
`crates/syntax/test_data/parser/validation`) hold syntax rustfmt formats and
the port skipped. Each is ported from rustc_parse at 1.99.1 with its nearby
rejections (probed against rustfmt's exit status) and rustfmt 1.10.0's
rewrite:

| Syntax | rustc_parse / rustfmt | Port | Cases |
| --- | --- | --- | --- |
| `x.0. await`, `x.1e2` | `break_up_float`'s TrailingDot and Single; `mk_expr_tuple_field_access` rejects a suffix | `parser.ts` `parseDotSuffix` | `tuple_index_float`, `skip_tuple_index_suffix`, `skip_tuple_index_float_suffix` |
| `Box<(?Sized) + Copy>` | `parse_ty_tuple_or_parens`: a parenthesized bare trait object of one bound goes on with its bounds, and the parens are not the bound's (rustfmt drops them) | `parseTyCommon` | `paren_bounds` |
| `(Trait)` bounds, `[const]` | `parse_generic_bound` (a parenthesized lifetime, `use<..>` or nested parens is an error), `parse_bound_constness`, PolarityAndModifiers; `BoundConstness::as_str` prints `~const` as `[const]` | `parseBound`, `types.ts` `rewritePolyTraitRef` | `paren_bounds`, `tilde_const_bound`, `const_async_bound`, `skip_paren_lifetime_type`, `skip_paren_lifetime_bound`, `skip_nested_paren_bound`, `skip_const_maybe_bound`, `skip_paren_use_bound` |
| `&dyn` | `is_explicit_dyn_type`: from 2018 `dyn` always starts a trait object, whose bounds may be empty (rustfmt prints `dyn `) | `parseTyCommon` | `paren_bounds` |
| `Item<T>: Bound`, `Item::<T> = Item`, `S<'static + Trait>` | `parse_angle_arg` / `get_ident_from_generic_arg`; `parse_generic_arg`'s lifetime check | `parseGenericArg` | `generic_arg_constraints` |
| `Fn::(i32) -> ()`, `method::(..): Send`, `foo::(x)` | `parse_path_segment`: `::(` in any but a module path; a return type after `(..)` is an error | `parsePathSegments`, `parseParenArgs` | `fn_sugar_path` |
| `super let` | `parse_stmt_without_recovery`, `Local::rewrite` (which drops a comment between the keywords) | `parseFullStmt`, `items.ts` `rsRewriteLocal` | `super_let` |
| `unsafe c: u8`, `mut(super) i: i32` | `parse_field_def`, `parse_mut_restriction`, `parse_unsafe_field` (not `safe`, which the port took); `rewrite_struct_field_prefix` | `parseRecordBody`, `parseTupleBody`, `items.ts` `structFieldPrefix` | `field_modifiers`, `skip_safe_field` |
| `pub unsafe static` | `parse_global_static_front_matter`, also as a statement (`safe static` is not one) | `parseItemKind`, `isItemStartForStmt` | `unsafe_static`, `skip_safe_static_stmt` |
| `gen {}`, `async gen move {}` | `parse_gen_block`, `is_gen_block`; `ExprKind::Gen`'s rewrite, which drops a `use` capture clause; `is_simple_block` gets `expr.attrs`, so an attribute keeps the block multi-line (async and try blocks too) | `parseGenBlock`, `expr.ts` `rewritePrefixedBlockExpr` | `gen_blocks`, `async_block_attrs`, `try_block_attrs` |
| `macro m($i:ident) {}`, `macro m { .. }` | `parse_item_decl_macro` (params and body become one branch); `rewrite_macro_def`'s header, single-branch form and separator-less branches; `MacroParser` needs every token tree in a branch | `macros.ts` `rsRewriteMacroDef` | `macros2`, `macro_rules_trailing_tokens` |

`fn foo<T: for<'a> [const] async Trait>() {}` panicked the binary: the
`index out of range: 18446744073709551615 >= 64` was the parser's, not the
compiler's. When `parseGenerics` fails it answers -1, and `parseWhereInto`
indexed the AST with it (reached from fns, enums, traits, trait aliases and
type aliases). `parseWhereInto` now returns when the parse has failed, so
such a file is skipped (`skip_generics_double_comma_params`,
`skip_generics_macro_bounds`, which panic on the base binary), and the
`[const]` bound itself now parses and formats (`const_async_bound`).

Guard cases (they pass on the base binary):

- `skip_safe_static_stmt`: `safe static` in a block is a path expression in
  rustc, not an item; it fails on the intermediate head that also made
  `safe static` an item start in `isItemStartForStmt`.

Two rust-analyzer inputs rustc rejects are still taken, as before this
change (written back unchanged, not reported skipped):
`const_param_default_path.rs` (`struct A<const N: i32 = i32::MAX>;`, an
unbraced path as a const param default) and `0038_endless_inclusive_range.rs`
(`0..=;`).

## rust-lang/rust

Formatting every `.rs` of rust-lang/rust (82fc181, 40,020 files, 38,126 of
which rustfmt formats) at nishfmt's style found these, each now ported:

| What differed | rustfmt / rustc | Case |
| --- | --- | --- |
| `::m!()` lost its `::` | rustc gives `::m` a `{{root}}` segment, so `rewrite_macro_name` prints it with pprust | `global_macro_path` |
| `const _: () = () where;` lost `where` | `WhereClause::is_empty` needs no `where` token either, so `rewrite_static` keeps the item | `const_bare_where` |
| `pub m!();` and `pub macro_rules!` lost `pub` | `complain_if_pub_macro` (an error rustc recovers from) | `skip_pub_macro_item`, `skip_pub_macro_rules`, `skip_pub_macro_assoc`, `macro_rules_pub_macro_call` |
| `#[cfg(x)] const { 5 }` joined | the ConstBlock arm passes `expr.attrs` to `rewrite_block` | `const_block_attrs` |
| `#![a = 5z]` respaced | a literal `LitKind::from_token_lit` rejects makes `Attribute::meta` None | `attr_invalid_literal` |
| `#[r#derive(..)]`, `extern "\x43"` kept | `has_name` compares symbols; `format_extern` writes `symbol_unescaped` | `raw_derive_abi_escapes` |
| `return { a }// c ()` kept | `parse_expr_opt` clears the statement restriction for `return`, `break`, `yield`, `become` | `jump_operand_restrictions` |
| `type F = fn(self);` faulted | a `self` param has no type node | `fn_ptr_self_param` |

The rest is unstable syntax the parser does not take (fn delegation, `impl`
restrictions, `gen fn`, postfix match, unsafe binders, …), almost all in
`tests/ui` and rustfmt's own tests, which rust-lang/rust's `x fmt` ignores.

### Files rustfmt rejects

`cmp.sh` leaves out the files rustfmt rejects, so it cannot see nishfmt
formatting one. Formatting rust-lang/rust with nishfmt and then running
rustfmt 1.10.0 over every file through stdin found 32 that rustfmt rejects
and nishfmt had formatted. Each rejection was ported from rustc 1.99.1, with
a `skip_*` case. Those that only mirror rustc's strictness were taken out
again later (the next section); these stay, since rustc builds another tree
for the file, or none, or its tokens differ:

- a `_` suffix on a quoted literal, which rustc drops from the token (and
  `format_extern` would then drop from an ABI string);
- a raw lifetime that cannot be raw (`'r#_`, which rustc makes `'_`) or that
  a `'` follows (a char literal then), and `break 'l: loop {}` without
  parentheses;
- `parse_ident` where rustc does not recover: a field (`fn: u8`), a variant
  (`Self`; `_` is allowed there), a `ref`/`mut` binding, a shorthand field
  in a pattern or a struct expression; `self` past the first param, or in
  parenthesized args; `...` inside a type (NestedCVariadicType); `where<T>`
  (`choose_generics_over_qpath`, now exactly rustc's); a suffix on an ABI
  string.

`.use` and a postfix `.yield` are parsed as rustc parses them: `N_EX_AWAIT`
with `x` set, which the chain code writes as rustfmt's `ChainItemKind::Use`
and `Yield` (`.await`'s twins). They had been field accesses, which printed
the same.

Guard case (it passes on the base binary): `lexer_parser_rejection_guards`
holds the forms beside the new rejections that rustc takes. It failed on two
intermediate heads: one that read a variant name with `parse_ident` (a `_`
variant, which corpus2's rust-analyzer files have, was skipped) and one that
rejected every reserved word after `.` (`.use`, `.yield`).

### Errors rustc goes on from

rustfmt rejects a file when rustc reports any error, one it goes on from
included. Where rustc goes on with the tree it builds for the same file with
a valid token of the same width in place of the bad one, rustfmt's output
for that file is defined, and nishfmt writes it: the objective is that
rustfmt finds nothing to change once nishfmt has run, and its only complaint
about the result is the one it had about the source. These checks are gone:

- the lexer's (`lexer.ts`): `cook_lexer_literal`'s escapes and char counts
  of every quoted literal, raw ones included; no digits after `0x`, `0o`,
  `0b`, a digit outside the base, a float in another base, an exponent with
  no digits (any `e` after a decimal int starts one, so `1e` is a float);
  `'1` (a lifetime with a number first); an unknown prefix (`f"x"`,
  `return"y"`, from edition 2021, which rustc makes the identifier it was
  before); a guarded string prefix (`#"x"#`, `##`, from edition 2024, where
  `maybe_report_guarded_str` rolls back to the `#`, leaving the tokens of
  2021). An ABI string with a literal error stays skipped, from `utils.ts`
  `rsFormatExtern` (`litcheck.ts`, now for strings only): `parse_abi` drops
  it, so rustfmt would write no ABI;
- the parser's, in the file's own parse only (`RsParser.lenient`, which
  `rsFormatSource` sets for the file): KeywordLifetime (`'let`), KeywordLabel
  (`'fn:`, `'static:`, `'_:`), `parse_ident`'s recovery of a reserved word
  as an item or generic param name (`fn match`, `struct S<_>`,
  `macro_rules! try`, `const for`), as a rename (`use a as self`,
  `extern crate a as fn`, a delegation's), after `.` (`42._`, `x.fn()`) and
  as a field name before `:` in a struct expression or pattern; and
  `ban_pat_range_if_ambiguous` for `..=` after `&` or `box`, laid out as
  `...` is (`..` there has no form of its width that rustc takes, so it
  stays skipped).

rustfmt takes any reported error in a macro argument (`parse_macro_arg`
asks `has_errors`) or a `macro_rules!` body (`format_snippet`'s
`parse_crate`) as a parse failure and keeps the code as written, so those
parses keep every check. A reserved word as a path segment (`a::fn`) is an
error rustc goes on from too, but the parser's lookahead before `::` does
not take it: such a file stays skipped.

Cases: `lexer_errors` and `recovered_parse_errors`, each `.expected`
rustfmt's output for the input with each bad token replaced by a valid one
of the same width, the bad ones put back. Each fails on the base binary,
which skipped them; `recovered_parse_errors` also fails when macro
arguments or `macro_rules!` bodies are parsed leniently (both mutations
run). Guard cases (they pass on the base binary; each failed under a
one-line mutation that was run): `skip_abi_literal_error` (no ABI check),
`skip_ref_dotdot_range_pat` (any range op after `&`),
`skip_expr_field_shorthand_reserved` (a reserved shorthand field taken) and
`skip_pat_field_reserved` (a reserved shorthand binding taken).

Checked beyond the cases, against the corpus: every `\n` made `\q` in the
1037 files that hold one, and every `'a` made `'1` in 1279, gave rustfmt's
output with the same replacement for each file. Every identifier `id` made
`if` in 966 files: 488 stay skipped (a binding or a struct field named
`if`), and each of the 478 formatted equals rustfmt's output, for the file
itself when rustfmt takes it (`if` only inside macro arguments) or with the
`if`s outside macro arguments renamed.

## Fn delegation

rustfmt 1.10.0 does not format `reuse` items: `visit_item` and
`visit_assoc_item` push their span as written (a TODO). The parser takes
them as rustc 1.99.1 does (`is_reuse_item`, `parse_path_like_delegation`,
`parse_impl_delegation`: `parser.ts` `isReuseItem`, `parseDelegation`,
`parseImpl`), with its rejections: `reuse impl` of an inherent impl, or in
a trait, impl or extern block; any delegation in an extern block; an inner
attribute in a delegation body (`parse_block`); a reserved word as a
rename; three qualifiers before `impl` (check_impl_frontmatter looks two
tokens ahead). `reuse` is a contextual keyword (`KW_REUSE`), and `parse_qpath`
stops before `::{` and `::*`.

`reuse impl Trait for S ...` is an impl with one item, a glob delegation
whose span starts at `reuse`. `format_impl` fails when the item's text has
no `{` (`reuse impl Trait for S;` is kept as written); with one it visits
that item and panics on the inverted span back to `reuse` (`broken`, which
`format_snippet` and `rewrite_macro` catch).

Cases: `delegation`; skip cases for the rejections and the panic. The skip
cases pass on the base binary, which took no `reuse`: they guard the new
acceptance, each failing under a one-line mutation that was run: dropping
the inherent-impl check (`skip_delegation_inherent_impl`), the body's
inner attribute check (`skip_delegation_inner_attr`), looking three tokens
ahead (`skip_delegation_impl_three_quals`), and not flagging the impl as a
reuse impl in `rsFormatImpl`, which then wrote `impl Trait for S {}`
(`skip_delegation_impl_block`). The delegation forms in an extern block and
an impl were left without cases: a second check (the formatter takes no
such item there) rejects them too, so no one-line change shows them. A
reserved word as a rename (`skip_delegation_rename_reserved` then) is an
error rustc goes on from, which the file's parse now takes
(`recovered_parse_errors`).

Trait aliases now take rustc's rejections: `auto`, `unsafe`, and any `:`
before the `=`, with bounds or none (`skip_trait_alias_*`; the base binary
formatted them, dropping `auto` and `unsafe`).

## Trait front matter

`check_trait_front_matter` and the front of `parse_item_trait` are ported
whole (`parser.ts` `isTraitFront`, `parseTraitFront`): an `impl` restriction
(`impl(in path)`, or `impl(crate|self|super)` before a trait), then
`const`, `unsafe`, `auto`, `trait`, which also brings `const unsafe trait`.
`format_trait` writes the restriction after the visibility, through
`format_impl_restriction` (`in ` unless it was the shorthand; a global
path loses its `::`, as for `mut` restrictions). Rejected as rustc does:
any other `impl(path)` (IncorrectImplRestriction), and a restriction or
`unsafe` on a trait alias. Cases: `trait_front_matter`; guard cases
`skip_impl_restriction_path` and `skip_impl_restriction_alias` (the base
binary took no restriction; each failed under a one-line mutation that let
the form through).

## Postfix match, unsafe binders and other expressions

`do yeet` (`is_do_yeet`, then `parse_expr_opt`), `try bikeshed Ty {..}`
(`is_try_block`; `TryBlock(block, Some(ty))` shapes the type after the
keyword, then the block as a try block's), `move(expr)` (`parse_expr_move`,
a prefix expression written as a call to `move`) and `use` closures
(`CaptureBy::Use`; `is_use_closure` keeps `use ||` at a statement's start
from being a `use` item). `yeet` and `bikeshed` are contextual keywords
(`KW_YEET`, `KW_BIKESHED`). Cases: `do_yeet_try_bikeshed`,
`move_expr_use_closures`, and the guard case `skip_do_catch` (the base
binary took no `do`; it failed under a mutation that read `do` before any
identifier as `do yeet`, which wrote `do yeet {}`).


`expr.match { .. }` (MatchKind::Postfix) is an `N_EX_MATCH` with
`MATCH_POSTFIX`, parsed in `parseDotSuffix` with the receiver as its
scrutinee. `rewrite_match` writes `cond.match {`, but with no arms it writes
the prefix `match cond {}`; `rewrite_cond` takes only the prefix kind
(`postfix_match`).

`unsafe<'a> T` (`parse_unsafe_binder_ty`, after every other type form) is
`N_TY_UNSAFE_BINDER`, written `unsafe<params> inner`, or `unsafe<> inner`;
params that fail to rewrite drop the binder, as rustfmt 1.10 does
(`unsafe_binder_type`). `builtin # wrap_binder(..)` is not parsed (the
file is skipped); rustfmt keeps every `builtin #` expression as written.

## Pin ergonomics and const blocks

`pin` is a contextual keyword (`KW_PIN`) read only where
`parse_pin_and_mut` reads it: `pin` then `mut` or `const` after `&` in a
reference type, a borrow, a `&` pattern, a self param (`&'a pin mut self`)
and after `ref` in a binding. `parse_pat_ident_mut` and `parse_byref` are
ported whole (`parseBindingMode`), so `mut ref` and `mut ref mut` bindings
parse, and `rewrite_ident_pat` (`patterns.ts`) writes the binding mode's
three parts with the comments between them. `&pin` alone is a borrow of
`pin`.

A const block is a generic arg (`check_const_arg`: `const {` is a
`ConstBlock` arg, written as the expression) and, where `AllowConstBlockItems`
is Yes (a module's items), an item, `N_CONST_BLOCK_ITEM`. rustfmt pushes it
over the item's span as `const ` plus the block, so a `pub` before it is
lost. Rejected as rustc does: an inner attribute in the block, and `pub const
{}` where items do not allow it (a statement). Cases: `pin_ergonomics`,
`const_block_args_items`; guard cases `skip_const_block_item_inner_attr` and
`skip_const_block_item_stmt_vis` (the base binary took no const block item;
each failed under a one-line mutation that dropped the rejection).

## Where-predicate attributes, the skip context and contracts

`parse_where_clause_common` reads outer attributes before each predicate;
the predicate's span starts after them, and `Spanned` (`span_with_attrs`)
brings them back for the list. `Rewrite for WherePredicate` was already
ported: each attribute goes on its own line, since `inline_attribute_width`
is 0, unless a comment sits between the last one and the predicate.
Attributes with no predicate after them are rejected
(AttrWithoutWherePredicates). Case: `where_predicate_attrs`.

`SkipContext` (`skip.rs`) lives on the file (`RsFile.skipMacros`,
`skipAttrs`): the crate's inner attributes start it, and `visitItem` adds
an item's `rustfmt::skip::macros(..)`/`rustfmt::skip::attributes(..)`
names (with a fn body's inner attributes, which rustc keeps on the item)
for the item and puts the old lists back after it, as `visit_item` does;
assoc and foreign items add nothing. A named macro is left as written
(`SkipFormatting`, not a macro rewrite failure), a named attribute too, and
`derive` stops derives from being merged. Case: `rustfmt_skip_names`.

`contract_requires { .. }` and `contract_ensures expr` after a fn's decl
(`parse_contract`) leave no node rustfmt reads: their text is the gap
between the return type and the body, which `rewrite_fn_base` keeps after a
return type and drops without one or with a where clause. The keyword table
now reads identifiers up to 17 bytes. Cases: `fn_contracts`; guard case
`skip_contract_inner_attr` (the base binary took no contract; it failed
under a one-line mutation that let the inner attribute through).

## `final`, guard patterns, never-pattern arms and other parser gaps

`final` is a reserved word that `parse_defaultness` eats before any item
(`parseFinalItem`). A fn (`FN_FINAL`), a const item and a trait impl
(`IT_FINAL`) keep it through `format_defaultness`; `rewrite_type_alias`
prints only `default`, so a type alias's `final` is dropped, and rustc drops
an inherent impl's. Any other item is InappropriateFinal (a delegation would
take it, but is skipped). Cases: `final_defaultness`; guard case
`skip_final_struct` (the base binary took no `final`; it failed under a
mutation that parsed any item after it).

Guard patterns (`N_PAT_GUARD`, `parse_pat_allow_top_guard`) are read in
parenthesized, tuple, slice and tuple-struct patterns, after a struct
field's `:` and in a `for` head, and written as their snippet;
`($pat if $cond) =>` is ParenthesesInMatchPat. Cases: `guard_patterns`;
guard case `skip_paren_guard_arm` (the base binary took no guard pattern;
it failed under a mutation that dropped the check).

`parse_arm` takes an arm with no body after a pattern that
`could_be_never_pattern` (`couldBeNeverPat`, the walk's last verdict), or
before `,` or `}`; `rewrite_match_arm` then fails, so the match is kept as
written. A `,` right after an arm's alternative that could not be a never
pattern stays an error (`maybe_recover_unexpected_comma`). Case:
`never_pattern_arms`; guard case `skip_arm_pattern_comma` (it passes on the
base binary and failed on the intermediate head without that check).

Also ported: a unary operator's or a borrow's operand may be a prefix
range (`parse_expr_prefix_common`, `&..0`); closure params end at `|` or the
first half of `||` (`|_||x| x`); doc comments are expression attributes;
`impl <T as Tr>::A {}` is a qualified path unless `choose_generics_over_qpath`
says generics (the parser read generics either way). `rewrite_static`'s
comments span now ends at `expr.span.lo()`, after the expression's
attributes, as rustfmt's does. `mk_range` and `parse_pat_range_begin_with`
reject `..=` with no end (`skip_inclusive_range_no_end`,
`skip_inclusive_range_no_end_prefix`, `skip_inclusive_range_pat_no_end`,
which the base binary formatted). Cases: `prefix_range_operands`,
`closure_params_oror`, `expr_doc_attrs`, `impl_qpath_self_ty`.

With doc comments read as expression attributes, a macro argument that
starts with one parsed as an expression. rustfmt's `parse_macro_arg` first
asks `nonterminal_may_begin_with`, which a doc comment fails for an
expression, a type and a pattern, so only the item parse is tried, and it
fails. Guard case `macro_doc_comment_arg` (it passes on the base binary and
failed on the intermediate head that read doc comments on expressions).

## The last files nishfmt skipped in rust-lang/rust

After the batches above, nishfmt still skipped ten files rustfmt formats;
each is ported now except the one rustfmt hangs on.

- `&1...2` and `box a...b`: `parse_pat_with_range_pat` parses a range after
  `&` and `box` too, and `ban_pat_range_if_ambiguous` exempts the `...`
  form. Case `ref_dotdotdot_range_pat`. (`..=` there, an error rustc goes
  on from, is now taken too: see "Errors rustc goes on from".)
- `safe fn()` and `safe extern "C" fn()` types (`parse_safety` in the fn
  pointer front matter; rustc rejects them only in AST validation). Case
  `safe_fn_ptr_types`.
- `impl Trait for .. {}`: a `TyKind::Dummy` self type (`N_TY_DUMMY`),
  written as its snippet. Case `impl_for_dotdot`.
- `async gen`, `gen` and `static gen` closures (`parse_coroutine_kind`). Case
  `async_gen_closures`.
- `type const` items (`IT_TYPE_CONST`, prefix `type const`). Case
  `type_const_items`.
- An identifier with a multi-byte char made a span lookup fail:
  `rsFindUncommentedIn` matched one byte of each char read through the
  comment scanner, where `find_uncommented` compares whole chars. Case
  `non_ascii_span_lookup`.
- `#![rustfmt::skip]` on the crate: rustfmt echoes the input
  (`echo_back_stdin`) with no `format_lines` pass, so trailing whitespace in
  it is no error (`RsFormatted.echoed`). The output is the input either way,
  so no case can pin it; only the skip message changes. At the start of a
  macro body the same echo goes to rustfmt's own stdout, ahead of the file:
  nishfmt skips such a file (`skip_macro_body_crate_skip`, which the base
  binary formatted).
- `tests/ui/closures/deeply-nested_closures.rs` (96 nested closures): rustfmt
  does not finish on it, and nishfmt runs out of memory, so the file is left
  as written.

## Review fixes

- Attribute paths and skip names are compared as Ident's Display prints
  them (`identPrinted` in `attr.ts`): `r#` stays only on a reserved word, so
  `#[rustfmt::skip::r#macros(m)]` and `#[r#rustfmt::skip]` count. Case
  `rustfmt_skip_raw_idents`.
- `check_const_closure`: `const` starts a closure only before `move`, `use`,
  `static`, `|` or `||`, in an expression, at a statement's start and as an
  item. `const gen ||` and `const async ||` are rejected
  (`skip_const_gen_closure`, `skip_const_async_closure`, which the base
  binary formatted), and `const use ||` at a statement's start is a closure.
  A statement that starts with `final` is an item. Case `final_const_use_stmts`.
- `recover_from_await_method_call` and `recover_from_use`: `x.await()` and
  `x.use()` are rejected (`skip_await_method_call`, `skip_use_method_call`,
  which the base binary formatted).

## Edition 2024

Parsing (rustc_lexer, rustc_parse at 1.99.1): `gen` is reserved, guarded
string prefixes (`#"`, `##`) are lexing errors, and let chains parse in `if`
and `while` conditions; before 2024 a let chain there is an error. Let
chains in match guards parse at every edition
(`expect_match_arm_guard_cond`, `LetChainsPolicy::AlwaysAllowed`).

Formatting: `pairs.rs` `rewrite_all_pairs` writes a `&&` chain holding a
`let` one operand per line unless it is exactly `ident_or_bool && let …`
(`let_chain_count`, `can_rewrite_let_chain_single_line`): `pairs.ts`
`rsRewriteAllPairs` (`edition2024_let_chains`). A global path (`::a`) is
not an ident there: rustc gives it a `{{root}}` segment.

`gen` blocks and `async gen` blocks (the unstable gen_blocks, which rustc
parses at 2024) are ported (`gen_blocks`), and so are `gen fn` and
`async gen fn`: `parse_coroutine_kind` reads `gen` after `async` or alone,
and `FnSig::to_str` writes `format_coro` after `const` (`gen_fn`; guard
case `skip_gen_async_fn`, which the base binary skipped for its `gen`, and
which failed under a mutation that read `async` after `gen`).

## Style edition 2024

Every `StyleEdition` branch of rustfmt 1.10.0 outside `config/`, and where
it went. Branches on `Edition2027` keep their pre-2027 path; the
`config_option_with_style_edition_default!` defaults that change at 2024
are `style_edition` itself and `version` (Two), which no formatting code
reads.

| rustfmt | What changes at 2024 | Port | Case |
| --- | --- | --- | --- |
| `sort.rs` `version_sort`; `imports.rs` `Ord for UseSegment` | imports sort by version sort, raw identifiers by name | `sort.ts` `rsVersionSort`; `imports.ts` `cmpSeg` | `style2024_version_sort` |
| `reorder.rs` `compare_items` | (`mod` and `extern crate` keep the plain order until 2027) | `reorder.ts` | `style2024_version_sort` |
| `matches.rs` `rewrite_match` | inner attributes at the arms' indent | `matches.ts` `rsRewriteMatch` | `style2024_match` |
| `matches.rs` `rewrite_match_body` | arrow comment after the last uncommented `=>`; `;` after a wrapped `return`/`break`/`continue` body | `matches.ts` `rewriteMatchBody`, `combineNextLine` | `style2024_match` |
| `utils.rs` `trim_left_preserve_layout`, `indent_next_line` | lines of a string inside a comment are not re-indented | `comment.ts` `rsTrimLeftPreserveLayout`, `rsIndentNextLine` | `style2024_commented_strings` |
| `macros.rs` `MacroBranch::rewrite` | a block-bodied branch reserves ` => {{` (6) | `macros.ts` `rewriteBranch` | `style2024_macros` |
| `overflow.rs` `special_cases` | `trace!` is a special-case macro | `overflow.ts` `specialCaseArgs` | `style2024_macros` |
| `overflow.rs` `try_overflow_last_item` | a method chain as a macro's last arg is forced onto one line | `overflow.ts` `tryOverflowLastItem` | `style2024_macros` |
| `overflow.rs` `wrap_items` | args inside a macro are not forced onto one line | `overflow.ts` `wrapItems` | `style2024_macros` |
| `visitor.rs` `close_block` | a comment after a block's last line stays on that line | `visitor.ts` `closeBlock` | `style2024_strings_comments` |
| `missed_spans.rs` `process_comment` | a comment on the line of the code before it keeps the block indent | `visitor.ts` `processComment` | `style2024_strings_comments` |
| `chains.rs` `ChainItem::rewrite` | no space in `x.0.1` | `chains.ts` | `style2024_chains` |
| `closures.rs` `is_block_closure_forced_inner` | a `loop` body forces a block | `closures.ts` `forcedInner` | `style2024_closures` |
| `patterns.rs` `Pat::rewrite` | a slice pattern is an overflowable list | `patterns.ts` `rsRewritePat` | `style2024_patterns` |
| `patterns.rs` `is_short_pattern_inner` | (unchanged until 2027) | | |
| `types.rs` `Ty::rewrite` | a paren type that does not fit is broken; `impl Trait` bounds are joined without the extra indent | `types.ts` `rsRewriteTy` | `style2024_types` |
| `types.rs` `join_bounds_inner` | one bound with a multi-item list is retried on new lines | `types.ts` `joinBounds` | `style2024_types` |
| `stmt.rs` `Stmt::rewrite` | a block's last expression is a sub-expression | `expr.ts` `rsFormatStmt` | `style2024_strings_comments` |
| `expr.rs` `rewrite_string_lit` | a string whose lines all end in `\` is kept as written | `expr.ts` `rsRewriteLiteralTok` | `style2024_strings_comments` |
| `items.rs` `Local::rewrite` | a let-else is measured from `let` (#5901) | `items.ts` `rsRewriteLocal` | `style2024_let_else` |
| `items.rs` `format_variant` | variant attributes get the full width (#5801) | `items.ts` `formatVariant` | `style2024_items` |
| `items.rs` `format_impl_ref_and_type` | impl generics are not shaped as a block | `items.ts` `formatImplRefAndType` | `style2024_items` |
| `items.rs` `FnRetTy::rewrite` | the return type is shaped after `-> ` | `items.ts` `rsRewriteFnRetTy` | `style2024_types` |
| `items.rs` `rewrite_fn_base` | the `)` and return type of an overlong param-less fn (#6840); the return type indent | `items.ts` `rewriteFnBase` | `style2024_items` |
| `items.rs` `rewrite_bounds_on_where_clause` | blank lines between predicates go | `items.ts` `rewriteWhereClause` | `style2024_items` |

Each case fails when its branch is put back on the 2021 path, except three
branches no input can show at this configuration, ported all the same:

- the version sort of an alias (`a as b`, `self as b`): `Ord for UseTree`
  returns a segment's order only when the segments also differ with their
  aliases removed, so an alias never decides;
- the 6-column ` => {{` reserve of a block-bodied `macro_rules!` branch: it
  differs from 5 only when the shape is 5 wide, and with 4-space indents at
  width 120 a shape is a multiple of 4 wide;
- `FnRetTy::rewrite`'s shape after `-> ` (`offset_left` for `Shape::legacy`):
  types break at `shape.block()`, which drops the alignment the two differ in.

## Speed

The 8349 files of `bench/work/corpus/rust/raw` (108 MB) at nishfmt's style,
on a shared 4-core machine; nishfmt the best of three, rustfmt one run.

| | 4 cores | 1 core (`taskset -c 0`, nishfmt `-j 1`) |
| --- | --- | --- |
| nishfmt (`-i -q` on a copy of raw) | 1.89 s | 7.06 s |
| rustfmt, 100 files per process (`xargs -n 100`) | 19.8 s | 45.6 s |

The same machine ran the edition 2021 binary at 1.51 s / 5.23 s. At the
old configuration (`FFEDITION=2021 FFSTYLE=2021 FFWIDTH=100`) the dev driver
is within 2% of it; the rest is the configuration, chiefly the 422 files
with let chains that now parse and are formatted.

rustfmt given file arguments also formats each file's out-of-line modules,
so the batch numbers include some repeated work; stdin per file is the
reference's own definition but pays a process start per file.

What mattered, in order: no quadratic string building (`write_list`,
`trim_tries`, macro-definition helpers append into a byte buffer);
`find_uncommented` and `CommentCodeSlices` scan the source bytes lazily and
stop where rustfmt's iterators stop, instead of classifying whole snippets;
memoized code point widths; line lookups by table; keyword matching by first
byte.

## Layout

- `lexer.ts`, `parser.ts`, `ast.ts`: rustc_lexer / rustc_parse into a
  struct-of-arrays AST with rustc's spans (an item's span starts after its
  outer attributes, a param's before them, …). The parser fails wherever rustc
  reports an error, including the errors rustc recovers from (chained
  comparisons, `...` ranges, let chains before 2024, bad frontmatter), since
  rustfmt treats any reported error as a parse failure — and, for macro
  arguments, as "not an expression". The exceptions are the errors rustc
  goes on from with the tree of a file it takes, which the file's own parse
  takes (see "Errors rustc goes on from").
- `visitor.ts` (visitor.rs, missed_spans.rs), `items.ts`, `expr.ts`,
  `chains.ts`, `closures.ts`, `matches.ts`, `patterns.ts`, `types.ts`,
  `pairs.ts`, `overflow.ts`, `lists.ts`, `comment.ts`, `attr.ts`,
  `imports.ts`, `reorder.ts`, `macros.ts`, `shape.ts`, `utils.ts`, `str.ts`:
  the rustfmt modules of the same names, following its control flow and Shape
  arithmetic. Rewrites answer `string | null` like rustfmt's `Option<String>`.
- `format.ts`: `rsFormatSource` formats a whole source (a file, or a
  snippet); `rsFormatSnippet` / `rsFormatCodeBlock` are rustfmt's
  `format_snippet` / `format_code_block`, used for `macro_rules!` bodies.
- `run.ts`: normalizes CRLF and a BOM away (rustc does), then formats.

## Details worth knowing

- **Array growth.** `ast.a[n] = this.parseX()` reads `ast.a` before the call;
  if the call adds nodes and the arrays grow, the store goes to the old
  array. Every store whose right-hand side may add nodes is hoisted into a
  temp (`gvN`). Keep it that way in new parser code.
- **format_macro_bodies is on by default** (rustfmt's config table says
  `false` in the stability column; the default is `true`). Each branch body
  is renamed (`$x` → `zx`), formatted as a snippet at the reduced width, then
  as a code block inside `fn main`, and must pass format_snippet's checks
  (no macro failure, no lost comment, no trailing whitespace outside skipped
  lines). A branch that fails keeps the whole definition as written.
  `$(` in a body always fails (replace_names).
- **is_macro_def** reaches only the top-level visitor of a macro body and the
  contexts it makes; visitors made for nested blocks start with it off, so
  `return` gets its `;` there (rustfmt does the same).
- **Panics.** Where rustfmt panics the port sets `broken`. A file that
  breaks is skipped, but `format_snippet` (macro_rules bodies) and
  `rewrite_macro` run under `catch_unwind`: there a panic fails only the
  snippet or the macro call, which is kept as written (`macros.ts`
  `rsRewriteMacro`; guard case `closure_panic_in_macro`, which a file skip
  fails, as it did under a mutation that dropped the catch).
- **skipped_range** is kept per visitor (source line of the start, *output*
  line count of the visitor's buffer for the end, as rustfmt computes it),
  merged from block visitors only, and is consulted by macro-body indentation
  and the trailing-whitespace check.
- **macro_rewrite_failure** propagates the way rustfmt's `with_context` and
  `FmtVisitor::drop` do (statements, impls, traits, macros, nested visitors);
  fn signatures and other `get_context()` rewrites do not propagate.
- Newline style Auto looks at rustc's normalized source, so output is always
  LF, even for CRLF input.
- `lazy_static!` is formatted as rustfmt formats it; a parse failure falls
  back to ordinary macro handling, a formatting failure is a macro failure.
  `cfg_select!` is only special on nightly, so it is not here.

## Not ported (the file is skipped: `formatRust` answers false)

None of these occur in the two corpora.

- The rest of rust-analyzer's parser tests at aa198229 that rustfmt formats
  (`type const` items): unstable syntax the parser does not take. (`final`,
  `impl` restrictions, `try bikeshed`, `do yeet` and `gen fn` are ported
  now.)

- Foreign items other than fns, statics, type aliases and macro calls.
- Where-clause equality predicates (rustc rejects them too).
- Expression, pattern and type kinds the dispatchers do not know
  (`rewrite of node kind`, `expr kind`, `pattern kind`, `type kind`).

## Known differences

None on the corpora. Approximations that could show elsewhere:

- Unicode is taken from the crates rustc and rustfmt use, through tables
  generated from their sources (read as data, never compiled):
  identifiers are rustc_lexer's (XID_Start / XID_Continue from
  unicode-ident 1.0.24, emoji from unicode-properties 0.1.4, rustc_parse's
  confusables; `uident_table.ts`, `tools/rust/uident/mk.py`), whitespace its
  Pattern_White_Space, and widths unicode-width 0.1.14's (`uwidth.ts`,
  `tools/rust/uwidth/mk.py`). A non-ASCII char outside literals and comments
  that rustc_lexer makes an Unknown token, or a lone confusable emoji, fails
  the lex, as rustc reports it.
- `replace_names` treats non-ASCII bytes as alphanumeric.

## Tests

`tests/cases/rust/*.rs` with `*.expected` from
`rustfmt +1.99.1 --edition 2024 --config style_edition=2024,max_width=120`:
macro_rules bodies, macro arguments rustc rejects or recovers from, a
frontmatter after a shebang, raw-ident mod order, long attribute literals,
where clauses that grow the AST arrays, the rustfmt 1.10.0 behaviors
above (`binary_quirks`), the 1.10.0 changes (`v1_10_*`), each style
edition 2024 branch group (`style2024_*`), let chains
(`edition2024_let_chains`), the widths max_width 120 derives
(`width120_lines`) and display width (`unicode_width`). Every `.expected`
is a fixed point of the reference; `tests/run.sh` formats each `.rs` and
each `.expected` and compares (`unicode_idents` and
`macro_unicode_trailing_ws` cover the Unicode tables). Each `skip_*.rs` (no
`.expected`) is a file nishfmt cannot format as the reference would, which
it must report skipped and leave byte for byte as it is: one the reference
rejects with no file of the same tokens that it formats the same way
(`lexer_errors` and `recovered_parse_errors` hold the rejected files that do
have one), or one it panics on or rejects its own output for.

## Iterating

```bash
NISH=.nish/bin/nish
$NISH tools/dev/rust.ts --no-warn-performance --link /tmp/rustdev
FFDEBUG=1 /tmp/rustdev file.rs     # reason on stderr when skipped
FFSTYLE=2021 FFEDITION=2021 FFWIDTH=100 /tmp/rustdev file.rs   # another config
FFDUMP=1 /tmp/rustdev file.rs      # the AST
FFPARSE=1 /tmp/rustdev file.rs     # parse only
/tmp/rustdev a.rs b.rs ...         # format all, print nothing (profiling)
$NISH tools/dev/rust.ts -g --profile debug --link /tmp/rustdbg   # gdb backtraces
```

`valgrind --tool=callgrind /tmp/rustprof <files>` on a `-g` speed build
gives usable profiles.
