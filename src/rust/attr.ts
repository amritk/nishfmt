// Formatting attributes and meta items. Meta items are parsed from an
// attribute's tokens the way rustc_ast's `Attribute::meta` does.
//
// Ported from rustfmt 1.11.0 (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): attr.rs; and rustc_ast's attr/mod.rs (MIT OR Apache-2.0,
// Copyright The Rust Project Developers).

import { AT_DOC, AT_INNER, AT_UNSAFE, N_EX_LIT, N_META, N_META_LIT, N_PATH, N_SEG, RsAst, rsAstPut } from "./ast";
import { rsContainsComment, rsRecoverMissingCommentInSpan, rsRewriteDocComment } from "./comment";
import { RsCtx } from "./context";
import { rsRewriteLiteral, rsRewriteLiteralTok, rsSpanEndsWithComma } from "./expr";
import {
  DLT_HORIZONTAL,
  LT_HORIZONTAL_VERTICAL,
  RsListFormatting,
  RsListItem,
  SEP_COMMA,
  ST_ALWAYS,
  ST_NEVER,
  rsDefinitiveTactic,
  rsItemizeList,
  rsWriteList,
} from "./lists";
import { OC_META, rsRewriteWithParens } from "./overflow";
import {
  T_COLONCOLON,
  T_COMMA,
  T_EQ,
  T_FLOAT,
  T_IDENT,
  T_INT,
  T_LPAREN,
  T_RCSTR,
  KW_FALSE,
  KW_GEN,
  KW_TRUE,
  rsIsReserved,
  rsKeywordOf,
} from "./lexer";
import { RsShape, rsIndentStr, rsIndentStrNl } from "./shape";
import { rsCountNewlines, rsHasByte, rsIndexOfByte, rsWsLenAt } from "./str";
import { PC_TYPE, rsRewritePath } from "./types";
import { rsExprInnerBlock } from "./utils";
import { add32, atI32, atU8, sub32 } from "../core/arr";
import { fault } from "../core/fault";

// Meta item kinds: in N_META's `x`.
const MK_WORD: i32 = 0;
const MK_LIST: i32 = 1;
const MK_NV: i32 = 2;

/** Whether bytes [lo, hi) of `src` spell `w`. */
const rsBytesAre = (src: u8[], lo: i32, hi: i32, w: string): boolean => {
  if (lo < 0 || hi > src.length || sub32(hi, lo) !== toI32(w.length)) {
    return false;
  }
  for (let i = 0; i < w.length; i++) {
    const j = add32(lo, i);
    if (j < 0 || j >= src.length || toI32(src[j]) !== toI32(w.charCodeAt(i) & 255)) {
      return false;
    }
  }
  return true;
};

/** A float suffix filtered_float_lit takes. */
const isFloatSuffix = (src: u8[], lo: i32, hi: i32): boolean =>
  rsBytesAre(src, lo, hi, "f16") ||
  rsBytesAre(src, lo, hi, "f32") ||
  rsBytesAre(src, lo, hi, "f64") ||
  rsBytesAre(src, lo, hi, "f128");

/** An integer suffix integer_lit takes. */
const isIntSuffix = (src: u8[], lo: i32, hi: i32): boolean => {
  const names = ["isize", "i8", "i16", "i32", "i64", "i128", "usize", "u8", "u16", "u32", "u64", "u128"];
  for (const w of names) {
    if (rsBytesAre(src, lo, hi, w)) {
      return true;
    }
  }
  return false;
};

/** Whether bytes [lo, hi) of a token start with a `0x`, `0o` or `0b` base prefix. */
const hasBasePrefix = (src: u8[], lo: i32, hi: i32): boolean => {
  if (sub32(hi, lo) < 2 || atU8(src, lo) !== 48) {
    return false;
  }
  const b1 = atU8(src, add32(lo, 1));
  return b1 === 120 || b1 === 111 || b1 === 98;
};

/**
 * Whether integer token bytes [lo, hi) (no suffix) fit u128::from_str_radix,
 * after integer_lit strips underscores and the base prefix.
 */
const intDigitsFit = (src: u8[], lo: i32, hi: i32): boolean => {
  let base = 10;
  let p = lo;
  if (hasBasePrefix(src, lo, hi)) {
    const b1 = atU8(src, add32(lo, 1));
    base = b1 === 120 ? 16 : b1 === 111 ? 8 : 2;
    p = add32(lo, 2);
  }
  // The significant digits (leading zeros and underscores dropped), and for
  // a decimal of 39 of them, how it compares with u128::MAX.
  const max = "340282366920938463463374607431768211455";
  let n = 0;
  let any = false;
  let cmp = 0;
  let first = 0;
  for (let i = p; i < hi; i++) {
    const c = atU8(src, i);
    if (c === 95) {
      continue;
    }
    let d = 16;
    if (c >= 48 && c <= 57) {
      d = c - 48;
    } else if (c >= 97 && c <= 102) {
      d = c - 87;
    } else if (c >= 65 && c <= 70) {
      d = c - 55;
    }
    if (d >= base) {
      return false;
    }
    any = true;
    if (n === 0 && d === 0) {
      continue;
    }
    if (n === 0) {
      first = d;
    }
    if (base === 10 && cmp === 0 && n >= 0 && n < max.length) {
      const mc = max.charCodeAt(n) & 255;
      cmp = c < mc ? -1 : c > mc ? 1 : 0;
    }
    if (n < 1000) {
      n = n + 1;
    }
  }
  if (!any) {
    return false;
  }
  if (base === 16) {
    return n <= 32;
  }
  if (base === 2) {
    return n <= 128;
  }
  if (base === 8) {
    return n < 43 || (n === 43 && first <= 3);
  }
  return n < 39 || (n === 39 && cmp <= 0);
};

/**
 * LitKind::from_token_lit succeeds for literal token `i`: no suffix on a kind
 * that takes none, a known int or float suffix, an integer within u128, no
 * float suffix on a non-decimal integer. A literal that fails makes
 * Attribute::meta answer None (MetaItemKind::from_attr_args, list_from_tokens).
 */
const rsLitTokConverts = (ctx: RsCtx, i: i32): boolean => {
  const t = ctx.f.t;
  const src = ctx.f.src;
  const k = atI32(t.kind, i);
  const lo = atI32(t.lo, i);
  const hi = atI32(t.hi, i);
  const sf = atI32(t.suf, i);
  if (k === T_IDENT) {
    return true; // true / false
  }
  const hasSuffix = sf < hi;
  if (k === T_FLOAT) {
    return !hasSuffix || isFloatSuffix(src, sf, hi);
  }
  if (k !== T_INT) {
    return !hasSuffix;
  }
  if (hasSuffix && !isIntSuffix(src, sf, hi)) {
    // `1f32` is a float literal; any other suffix is an error.
    return atU8(src, sf) === 102 && !hasBasePrefix(src, lo, sf) && isFloatSuffix(src, sf, hi);
  }
  return intDigitsFit(src, lo, sf);
};

class MetaParser {
  ctx: RsCtx;
  p: i32;
  end: i32;
  failed: boolean = false;
  constructor(ctx: RsCtx, p: i32, end: i32) {
    this.ctx = ctx;
    this.p = p;
    this.end = end;
  }

  /** Steps past the token at `p`, which every caller has read as below `end`. */
  step(): void {
    const p = this.p;
    const end = this.end;
    if (p < end) {
      this.p = p + 1;
    } else {
      fault();
    }
  }

  kind(i: i32): i32 {
    return i < this.end ? atI32(this.ctx.f.t.kind, i) : -1;
  }

  isLitTok(i: i32): boolean {
    const k = this.kind(i);
    if (k >= T_INT && k <= T_RCSTR) {
      return true;
    }
    if (k === T_IDENT) {
      const kw = atI32(this.ctx.f.t.kw, i);
      return kw === KW_TRUE || kw === KW_FALSE;
    }
    return false;
  }

  /** A comma-separated list of inner items into N_META node `n`'s list. */
  list(n: i32): boolean {
    const ast = this.ctx.ast;
    const items: i32[] = [];
    while (this.p < this.end) {
      const it = this.inner();
      if (it < 0) {
        return false;
      }
      items.push(it);
      if (this.p >= this.end) {
        break;
      }
      if (this.kind(this.p) !== T_COMMA) {
        return false;
      }
      this.step();
    }
    rsAstPut(ast.ls, n, ast.addKids(items, 0, toI32(items.length)));
    rsAstPut(ast.ln, n, toI32(items.length));
    return true;
  }

  inner(): i32 {
    const ast = this.ctx.ast;
    const t = this.ctx.f.t;
    if (this.isLitTok(this.p)) {
      if (!rsLitTokConverts(this.ctx, this.p)) {
        return -1;
      }
      const n = ast.add(N_META_LIT, atI32(t.lo, this.p));
      rsAstPut(ast.hi, n, atI32(t.hi, this.p));
      rsAstPut(ast.d, n, this.p);
      this.step();
      return n;
    }
    return this.item(-1, -1);
  }

  /** A meta item; spanLo/spanHi override its span (the top-level attribute's). */
  item(spanLo: i32, spanHi: i32): i32 {
    const ast = this.ctx.ast;
    const t = this.ctx.f.t;
    const k = this.kind(this.p);
    if (k !== T_IDENT && k !== T_COLONCOLON) {
      return -1;
    }
    const path = ast.add(N_PATH, atI32(t.lo, this.p));
    const segs: i32[] = [];
    if (k === T_COLONCOLON) {
      rsAstPut(ast.fl, path, 1);
      this.step();
    }
    for (;;) {
      if (this.kind(this.p) !== T_IDENT) {
        return -1;
      }
      const sg = ast.add(N_SEG, atI32(t.lo, this.p));
      rsAstPut(ast.hi, sg, atI32(t.hi, this.p));
      rsAstPut(ast.d, sg, this.p);
      segs.push(sg);
      this.step();
      if (this.kind(this.p) === T_COLONCOLON) {
        this.step();
        continue;
      }
      break;
    }
    rsAstPut(ast.ls, path, ast.addKids(segs, 0, toI32(segs.length)));
    rsAstPut(ast.ln, path, toI32(segs.length));
    rsAstPut(ast.hi, path, atI32(ast.hi, atI32(segs, toI32(segs.length) - 1)));
    const n = ast.add(N_META, atI32(ast.lo, path));
    rsAstPut(ast.a, n, path);
    let hi = atI32(ast.hi, path);
    const k2 = this.kind(this.p);
    if (this.p < this.end && (k2 === T_LPAREN || k2 === 28 || k2 === 30)) {
      if (k2 !== T_LPAREN) {
        return -1;
      }
      const close = atI32(t.match, this.p);
      const p = this.p;
      // `(` is a token below `end`, and so is its match.
      if (p >= this.end || close < 0 || close > 1073741823) {
        fault();
        return -1;
      }
      const sub = new MetaParser(this.ctx, p + 1, close);
      if (!sub.list(n)) {
        return -1;
      }
      rsAstPut(ast.x, n, MK_LIST);
      hi = atI32(t.hi, close);
      this.p = close + 1;
    } else if (k2 === T_EQ) {
      this.step();
      if (!this.isLitTok(this.p) || !rsLitTokConverts(this.ctx, this.p)) {
        return -1;
      }
      rsAstPut(ast.x, n, MK_NV);
      rsAstPut(ast.d, n, this.p);
      hi = atI32(t.hi, this.p);
      this.step();
    } else {
      rsAstPut(ast.x, n, MK_WORD);
    }
    rsAstPut(ast.hi, n, hi);
    if (spanLo >= 0) {
      rsAstPut(ast.lo, n, spanLo);
      rsAstPut(ast.hi, n, spanHi);
    }
    return n;
  }
}

/** Attribute::meta for N_ATTR `a`: an N_META node, or -1. Cached in the attribute's `d`. */
export const rsAttrMeta = (ctx: RsCtx, a: i32): i32 => {
  const ast = ctx.ast;
  if ((atI32(ast.fl, a) & AT_DOC) !== 0) {
    return -1;
  }
  const cached = atI32(ast.d, a);
  if (cached >= 0) {
    return cached;
  }
  if (cached === -2) {
    return -1;
  }
  const t = ctx.f.t;
  const path = atI32(ast.a, a);
  const n = ast.add(N_META, atI32(ast.lo, a));
  rsAstPut(ast.hi, n, atI32(ast.hi, a));
  rsAstPut(ast.a, n, path);
  const tts = atI32(ast.b, a);
  const val = atI32(ast.c, a);
  let ok = true;
  if (tts >= 0) {
    const open = atI32(ast.a, tts);
    if (atI32(t.kind, open) !== T_LPAREN) {
      ok = false;
    } else {
      // `(` is a token, and tokens stay below 2^30.
      if (open > 1073741823) {
        fault();
        return -1;
      }
      const mp = new MetaParser(ctx, open + 1, atI32(ast.b, tts));
      ok = mp.list(n);
      rsAstPut(ast.x, n, MK_LIST);
    }
  } else if (val >= 0) {
    if (atI32(ast.kind, val) === N_EX_LIT && rsLitTokConverts(ctx, atI32(ast.d, val))) {
      rsAstPut(ast.x, n, MK_NV);
      rsAstPut(ast.d, n, atI32(ast.d, val));
    } else {
      ok = false;
    }
  } else {
    rsAstPut(ast.x, n, MK_WORD);
  }
  if (!ok) {
    rsAstPut(ast.d, a, -2);
    return -1;
  }
  rsAstPut(ast.d, a, n);
  return n;
};

/**
 * An identifier token as Ident's Display prints it: a raw identifier keeps
 * `r#` only when its name is a reserved word (is_raw_guess), so
 * `r#macros` prints `macros`.
 */
const identPrinted = (ctx: RsCtx, tok: i32): string => {
  const s = ctx.tokStr(tok);
  if (!s.startsWith("r#")) {
    return s;
  }
  const t = ctx.f.t;
  const k = rsKeywordOf(ctx.f.src, add32(atI32(t.lo, tok), 2), atI32(t.hi, tok));
  // `gen` is reserved from edition 2024.
  const reserved = rsIsReserved(k) || (k === KW_GEN && ctx.cfg.edition >= 2024);
  return reserved ? s : s.substring(2);
};

/** pprust::path_to_string for an attribute's path. */
const pathStr = (ctx: RsCtx, path: i32): string => {
  const ast = ctx.ast;
  let s = (atI32(ast.fl, path) & 1) !== 0 ? "::" : "";
  for (let i = 0; i < atI32(ast.ln, path); i++) {
    if (i > 0) {
      s = s + "::";
    }
    s = s + identPrinted(ctx, atI32(ast.d, ast.kid(path, i)));
  }
  return s;
};

const isSkipMeta = (ctx: RsCtx, m: i32): boolean => {
  const ast = ctx.ast;
  if (atI32(ast.kind, m) !== N_META) {
    return false;
  }
  const k = atI32(ast.x, m);
  const ps = pathStr(ctx, atI32(ast.a, m));
  if (k === MK_WORD) {
    return ps === "rustfmt::skip" || ps === "rustfmt_skip";
  }
  if (k === MK_LIST) {
    return pathStr(ctx, atI32(ast.a, m)) === "cfg_attr" && atI32(ast.ln, m) === 2 && isSkipMeta(ctx, ast.kid(m, 1));
  }
  return false;
};

/** contains_skip over all attributes of node `n`. */
export const rsAttrsContainSkip = (ctx: RsCtx, n: i32): boolean => {
  const ast = ctx.ast;
  for (let i = 0; i < atI32(ast.atn, n); i++) {
    const m = rsAttrMeta(ctx, ast.attr(n, i));
    if (m >= 0 && isSkipMeta(ctx, m)) {
      return true;
    }
  }
  return false;
};

/** contains_skip(&expr.attrs): with the inner attributes of a block-like expression. */
export const rsExprAttrsContainSkip = (ctx: RsCtx, e: i32): boolean => {
  if (rsAttrsContainSkip(ctx, e)) {
    return true;
  }
  const b = rsExprInnerBlock(ctx.ast, e);
  return b >= 0 && rsAttrsContainSkip(ctx, b);
};

export const rsAttrListContainsSkip = (ctx: RsCtx, attrs: i32[]): boolean => {
  for (const a of attrs) {
    const m = rsAttrMeta(ctx, a);
    if (m >= 0 && isSkipMeta(ctx, m)) {
      return true;
    }
  }
  return false;
};

/**
 * get_skip_names: the names listed by node `n`'s attributes whose path is
 * `path` (`rustfmt::skip::macros` or `rustfmt::skip::attributes`), each a
 * list item with a one-segment path (MetaItemInner::ident).
 */
const skipNames = (ctx: RsCtx, n: i32, path: string): string[] => {
  const ast = ctx.ast;
  const names: string[] = [];
  for (let i = 0; i < atI32(ast.atn, n); i++) {
    const m = rsAttrMeta(ctx, ast.attr(n, i));
    if (m < 0 || atI32(ast.x, m) !== MK_LIST || pathStr(ctx, atI32(ast.a, m)) !== path) {
      continue;
    }
    for (let j = 0; j < atI32(ast.ln, m); j++) {
      const k = ast.kid(m, j);
      if (atI32(ast.kind, k) !== N_META) {
        continue;
      }
      const p = atI32(ast.a, k);
      if (atI32(ast.ln, p) !== 1 || (atI32(ast.fl, p) & 1) !== 0) {
        continue;
      }
      // Ident's Display, as get_skip_names takes it.
      names.push(identPrinted(ctx, atI32(ast.d, ast.kid(p, 0))));
    }
  }
  return names;
};

const concatNames = (a: string[], b: string[]): string[] => {
  if (b.length === 0) {
    return a;
  }
  const r: string[] = [];
  for (const x of a) {
    r.push(x);
  }
  for (const x of b) {
    r.push(x);
  }
  return r;
};

/**
 * SkipContext::update_with_attrs over node `n`'s attributes (and, for a fn,
 * its body's inner attributes, which rustc keeps on the item). The caller
 * saves `ctx.f.skipMacros` and `ctx.f.skipAttrs` first and puts them back
 * after the item, as visit_item does.
 */
export const rsSkipContextUpdate = (ctx: RsCtx, n: i32, body: i32): void => {
  const f = ctx.f;
  f.skipMacros = concatNames(f.skipMacros, skipNames(ctx, n, "rustfmt::skip::macros"));
  f.skipAttrs = concatNames(f.skipAttrs, skipNames(ctx, n, "rustfmt::skip::attributes"));
  if (body >= 0) {
    f.skipMacros = concatNames(f.skipMacros, skipNames(ctx, body, "rustfmt::skip::macros"));
    f.skipAttrs = concatNames(f.skipAttrs, skipNames(ctx, body, "rustfmt::skip::attributes"));
  }
};

/** SkipNameContext::skip. */
export const rsSkipNamed = (names: string[], name: string): boolean => {
  for (const x of names) {
    if (x === name) {
      return true;
    }
  }
  return false;
};

/** Attribute::name: the symbol of a one-segment path (without `r#`). */
const attrName = (ctx: RsCtx, a: i32): string | null => {
  const ast = ctx.ast;
  const p = atI32(ast.a, a);
  if (atI32(ast.ln, p) !== 1 || (atI32(ast.fl, p) & 1) !== 0) {
    return null;
  }
  const s = ctx.tokStr(atI32(ast.d, ast.kid(p, 0)));
  return s.startsWith("r#") ? s.substring(2) : s;
};

export const rsIsSkipAttrPath = (ctx: RsCtx, path: i32): boolean => {
  const s = pathStr(ctx, path);
  return s === "rustfmt::skip";
};

const isDoc = (ast: RsAst, a: i32): boolean => (atI32(ast.fl, a) & AT_DOC) !== 0;

const isDerive = (ctx: RsCtx, a: i32): boolean => {
  const ast = ctx.ast;
  if (isDoc(ast, a)) {
    return false;
  }
  const p = atI32(ast.a, a);
  if (atI32(ast.ln, p) !== 1 || (atI32(ast.fl, p) & 1) !== 0) {
    return false;
  }
  // has_name compares the symbol, so `r#derive` is a derive too (and is
  // printed as `derive`).
  const s = ctx.tokStr(atI32(ast.d, ast.kid(p, 0)));
  return s === "derive" || s === "r#derive";
};

/** take_while_with_pred: how many attributes from `from` satisfy `pred` in one group. pred: 0 doc, 1 derive. */
const takeWhileWithPred = (ctx: RsCtx, attrs: i32[], from: i32, pred: i32): i32 => {
  const ast = ctx.ast;
  let len = 0;
  if (from < 0) {
    fault();
    return 0;
  }
  for (let i = from; i >= 0 && i < toI32(attrs.length); i++) {
    const a = attrs[i];
    const ok = pred === 0 ? isDoc(ast, a) : isDerive(ctx, a);
    if (ok) {
      // At most `i - from + 1` attributes are counted.
      if (len > i) {
        fault();
        return 0;
      }
      len++;
    } else {
      break;
    }
    if (i + 1 < toI32(attrs.length)) {
      const sn = ctx.snippet(atI32(ast.hi, a), atI32(ast.lo, attrs[i + 1]));
      if (rsCountNewlines(sn) >= 2 || rsHasByte(sn, 47)) {
        break;
      }
    }
  }
  return len;
};

const attrPrefix = (ast: RsAst, a: i32): string => ((atI32(ast.fl, a) & AT_INNER) !== 0 ? "#!" : "#");

/** has_newlines_before_after_comment: [before, after] as "\n" or "". */
const newlinesBefore = (comment: string): string => {
  const cb = rsIndexOfByte(comment, 47, 0);
  const len = cb < 0 ? toI32(comment.length) : cb;
  return rsCountNewlines(comment.substring(0, len)) > 1 ? "\n" : "";
};

const newlinesAfter = (comment: string): string => {
  const cb = rsIndexOfByte(comment, 47, 0);
  if (cb < 0) {
    return newlinesBefore(comment);
  }
  let k = 0;
  let i = toI32(comment.length) - 1;
  while (i >= 0) {
    const c = comment.charCodeAt(i);
    if (!(c === 32 || (c >= 9 && c <= 13))) {
      break;
    }
    // Two newlines settle the answer.
    if (c === 10 && k < 2) {
      k++;
    }
    i--;
  }
  return k > 1 ? "\n" : "";
};

const formatDerive = (ctx: RsCtx, derives: i32[], shape: RsShape): string | null => {
  const ast = ctx.ast;
  const cfg = ctx.cfg;
  const all: RsListItem[] = [];
  for (const a of derives) {
    const m = rsAttrMeta(ctx, a);
    if (m < 0 || atI32(ast.x, m) !== MK_LIST) {
      return null;
    }
    const n = atI32(ast.ln, m);
    const items = rsItemizeList(
      ctx,
      n,
      ")",
      ",",
      (i: i32): i32 => atI32(ast.lo, ast.kid(m, i)),
      (i: i32): i32 => atI32(ast.hi, ast.kid(m, i)),
      (i: i32): string | null => ctx.snippet(atI32(ast.lo, ast.kid(m, i)), atI32(ast.hi, ast.kid(m, i))),
      ctx.spanAfter(atI32(ast.lo, a), atI32(ast.hi, a), "("),
      atI32(ast.hi, a),
      false,
    );
    for (const it of items) {
      all.push(it);
    }
  }
  const prefix = attrPrefix(ast, atI32(derives, 0));
  const argShape = shape.blockIndent(cfg.tabSpaces).withMaxWidth(cfg);
  const ol0 = shape.offsetLeft(add32(10, toI32(prefix.length)));
  if (ol0 === null) {
    return null;
  }
  const ol = ol0.subWidth(3);
  if (ol === null) {
    return null;
  }
  const tactic = rsDefinitiveTactic(all, LT_HORIZONTAL_VERTICAL, SEP_COMMA, argShape.width);
  const fmt = new RsListFormatting(argShape, cfg);
  fmt.tactic = tactic;
  fmt.trailingSeparator = ST_ALWAYS;
  fmt.endsWithNewline = false;
  const itemStr = rsWriteList(all, fmt);
  if (itemStr === null) {
    return null;
  }
  const nested = rsHasByte(itemStr, 10) || toI32(itemStr.length) > ol.width;
  let result = prefix + "[derive(";
  if (nested) {
    result = result + rsIndentStrNl(cfg, argShape.bi, argShape.al) + itemStr + rsIndentStrNl(cfg, shape.bi, shape.al);
  } else if (itemStr.endsWith(",")) {
    result = result + itemStr.substring(0, sub32(toI32(itemStr.length), 1));
  } else {
    result = result + itemStr;
  }
  return result + ")]";
};

/** Rewrite for ast::MetaItem / MetaItemInner (N_META or N_META_LIT). */
export const rsRewriteMetaItem = (ctx: RsCtx, m: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  if (atI32(ast.kind, m) === N_META_LIT) {
    return rsRewriteLiteralTok(ctx, atI32(ast.d, m), shape);
  }
  const k = atI32(ast.x, m);
  const path = rsRewritePath(ctx, PC_TYPE, -1, atI32(ast.a, m), shape);
  if (path === null) {
    return null;
  }
  if (k === MK_WORD) {
    return path;
  }
  if (k === MK_LIST) {
    const hasTrailingComma = rsSpanEndsWithComma(ctx, atI32(ast.lo, m), atI32(ast.hi, m));
    const s = shape.subWidth(1);
    if (s === null) {
      return null;
    }
    const items: i32[] = [];
    for (let i = 0; i < atI32(ast.ln, m); i++) {
      items.push(ast.kid(m, i));
    }
    return rsRewriteWithParens(
      ctx,
      path,
      items,
      OC_META,
      s,
      atI32(ast.lo, m),
      atI32(ast.hi, m),
      ctx.cfg.attrFnLikeWidth,
      hasTrailingComma ? ST_ALWAYS : ST_NEVER,
    );
  }
  const ls = shape.shrinkLeft(add32(toI32(path.length), 3));
  if (ls === null) {
    return null;
  }
  const lit = atI32(ast.d, m);
  const v = rsRewriteLiteral(ctx, lit, ls);
  return `${path} = ${v !== null ? v : ctx.tokStr(lit)}`;
};

/** Rewrite for ast::Attribute. */
export const rsRewriteAttr = (ctx: RsCtx, a: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  const snippet = ctx.snippet(atI32(ast.lo, a), atI32(ast.hi, a));
  if (isDoc(ast, a)) {
    return rsRewriteDocComment(snippet, shape.comment(ctx.cfg), ctx.cfg);
  }
  const prefix = attrPrefix(ast, a);
  let name: string | null = null;
  if (ctx.f.skipAttrs.length > 0) {
    name = attrName(ctx, a);
  }
  if ((name !== null && rsSkipNamed(ctx.f.skipAttrs, name)) || rsContainsComment(snippet)) {
    return snippet;
  }
  const m = rsAttrMeta(ctx, a);
  if (m < 0) {
    return snippet;
  }
  const s = shape.offsetLeft(add32(toI32(prefix.length), 1));
  if (s === null) {
    return null;
  }
  const rw = rsRewriteMetaItem(ctx, m, s);
  if (rw === null) {
    return snippet;
  }
  if ((atI32(ast.fl, a) & AT_UNSAFE) !== 0) {
    return `${prefix}[unsafe(${rw})]`;
  }
  return `${prefix}[${rw}]`;
};

/** Rewrite for [ast::Attribute]. */
export const rsRewriteAttrs = (ctx: RsCtx, attrs: i32[], shape: RsShape): string | null => {
  const ast = ctx.ast;
  const cfg = ctx.cfg;
  let result = "";
  let i = 0;
  const n = toI32(attrs.length);
  const indent = rsIndentStr(cfg, shape.bi, shape.al);
  while (i < n) {
    const docLen = takeWhileWithPred(ctx, attrs, i, 0);
    if (docLen > 0) {
      // The doc comments' lines, joined once (a doc block can run to hundreds of lines).
      const lines: string[] = [];
      for (let k = 0; k < docLen; k++) {
        const a = atI32(attrs, add32(i, k));
        lines.push(ctx.snippet(atI32(ast.lo, a), atI32(ast.hi, a)));
      }
      const snippet = lines.join("\n");
      const ds = rsRewriteDocComment(snippet, shape.comment(cfg), cfg);
      if (ds === null) {
        return null;
      }
      result = result + ds;
      const end = add32(i, docLen);
      // docLen > 0, so `end` passes `i` unless the sum faulted.
      if (end <= i || end <= 0) {
        return null;
      }
      if (end < n) {
        const lo = atI32(ast.hi, atI32(attrs, end - 1));
        const hi = atI32(ast.lo, atI32(attrs, end));
        const sn = ctx.snippet(lo, hi);
        const mla = newlinesBefore(sn);
        const mlb = newlinesAfter(sn);
        const c = rsRecoverMissingCommentInSpan(sn, shape.withMaxWidth(cfg), cfg, 0);
        if (c === null) {
          return null;
        }
        result = result + (c.length === 0 ? "\n" + mlb : mla + c + "\n" + mlb) + indent;
      }
      i = end;
      continue;
    }
    // `#[rustfmt::skip::attributes(derive)]`: derives are not merged.
    if (!rsSkipNamed(ctx.f.skipAttrs, "derive") && isDerive(ctx, atI32(attrs, i))) {
      const dl = takeWhileWithPred(ctx, attrs, i, 1);
      const derives: i32[] = [];
      for (let k = 0; k < dl; k++) {
        derives.push(atI32(attrs, add32(i, k)));
      }
      const ds = formatDerive(ctx, derives, shape);
      if (ds === null) {
        return null;
      }
      result = result + ds;
      const end = add32(i, dl);
      // dl > 0 (attrs[i] is a derive), so `end` passes `i` unless the sum faulted.
      if (end <= i || end <= 0) {
        return null;
      }
      if (end < n) {
        const lo = atI32(ast.hi, atI32(attrs, end - 1));
        const next = atI32(attrs, end);
        const sn = ctx.snippet(lo, atI32(ast.lo, next));
        const c = rsRecoverMissingCommentInSpan(sn, shape.withMaxWidth(cfg), cfg, 0);
        if (c === null) {
          return null;
        }
        result = result + c;
        if (isDoc(ast, next)) {
          result = result + newlinesAfter(sn);
        }
        result = result + "\n" + indent;
      }
      i = end;
      continue;
    }
    const fa = rsRewriteAttr(ctx, atI32(attrs, i), shape);
    if (fa === null) {
      return null;
    }
    result = result + fa;
    if (i + 1 < n) {
      const next = atI32(attrs, i + 1);
      const sn = ctx.snippet(atI32(ast.hi, atI32(attrs, i)), atI32(ast.lo, next));
      const c = rsRecoverMissingCommentInSpan(sn, shape.withMaxWidth(cfg), cfg, 0);
      if (c === null) {
        return null;
      }
      result = result + c;
      if (isDoc(ast, next)) {
        result = result + newlinesAfter(sn);
      }
      result = result + "\n" + indent;
    }
    i++;
  }
  return result;
};

/** The attributes of node `n` (all of them), rewritten. */
export const rsRewriteNodeAttrs = (ctx: RsCtx, n: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  if (atI32(ast.atn, n) === 0) {
    return "";
  }
  const attrs: i32[] = [];
  for (let i = 0; i < atI32(ast.atn, n); i++) {
    attrs.push(ast.attr(n, i));
  }
  return rsRewriteAttrs(ctx, attrs, shape);
};

export const rsAttrTrimmedWs = (s: string): boolean => rsWsLenAt(s, 0) > 0;
export const rsAttrIsHorizontal = (t: i32): boolean => t === DLT_HORIZONTAL;
