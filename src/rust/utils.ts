// rustfmt's utils.rs: visibility and keyword formatting, small string
// tests, and expression classifications used across the formatter.
//
// Ported from rustfmt 1.11.0 (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): utils.rs.

import {
  AT_INNER,
  FN_ASYNC,
  FN_CONST,
  FN_DEFAULT,
  FN_FINAL,
  FN_EXTERN,
  FN_GEN,
  FN_SAFE,
  FN_UNSAFE,
  N_EX_ADDR_OF,
  N_EX_ARRAY,
  N_EX_ASSIGN,
  N_EX_ASSIGN_OP,
  N_EX_ASYNC,
  N_EX_BINARY,
  N_EX_BLOCK,
  N_EX_CALL,
  N_EX_CAST,
  N_EX_CLOSURE,
  N_EX_CONST_BLOCK,
  N_EX_FIELD,
  N_EX_FOR,
  N_EX_IF,
  N_EX_INDEX,
  N_EX_LIT,
  N_EX_LOOP,
  N_EX_MAC,
  N_EX_MATCH,
  N_EX_METHOD,
  N_EX_PAREN,
  N_EX_RANGE,
  N_EX_STRUCT,
  N_EX_TRY,
  N_EX_TRY_BLOCK,
  N_EX_UNARY,
  N_EX_WHILE,
  N_EX_YIELD,
  N_PATH,
  PATH_GLOBAL,
  RsAst,
  VIS_CRATE,
  VIS_IN,
  VIS_RESTRICTED,
} from "./ast";
import { add32, atI32, atU8, bytesText, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { rsTrimmedLastLineWidth } from "./comment";
import { RsCtx } from "./context";
import { T_RSTR } from "./lexer";
import { rsStrContentOk } from "./litcheck";
import { rsFirstLineOpt, rsHasByte, rsIndexOfByte, rsLastLineOpt, rsTrim, rsWsLenAt } from "./str";

/** rewrite_ident: the snippet of the ident token `tok`. */
export const rsIdentStr = (ctx: RsCtx, tok: i32): string => {
  if (tok < 0) {
    return "";
  }
  return ctx.tokStr(tok);
};

/** The text of a path's segments joined by `::` (pprust-like, no generic args). */
export const rsPathSegmentsStr = (ctx: RsCtx, path: i32): string => {
  const ast = ctx.ast;
  let out = "";
  const n = atI32(ast.ln, path);
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      out = out + "::";
    }
    out = out + rsIdentStr(ctx, atI32(ast.d, ast.kid(path, i)));
  }
  return out;
};

/** Whether `src[lo, hi)`, a span that holds no literal, holds a comment. */
export const rsSpanHasComment = (ctx: RsCtx, lo: i32, hi: i32): boolean => {
  const src = ctx.f.src;
  for (let i = lo; i >= 0 && i < hi && i + 1 < src.length; i++) {
    if (toI32(src[i]) === 47) {
      const d = toI32(src[i + 1]);
      if (d === 47 || d === 42) {
        return true;
      }
    }
  }
  return false;
};

/**
 * A restriction's path (`pub(in a::b)`, `mut(..)`, `impl(..)`), its segments
 * joined as format_visibility joins them. rustfmt drops a global
 * path's leading `::` (its `{{root}}` segment is skipped); nishfmt keeps it.
 */
export const rsRestrictionPathStr = (ctx: RsCtx, path: i32): string => {
  const segs = rsPathSegmentsStr(ctx, path);
  return (atI32(ctx.ast.fl, path) & PATH_GLOBAL) !== 0 ? "::" + segs : segs;
};

/** format_visibility for vis node `v` (or -1 for inherited). */
export const rsFormatVisibility = (ctx: RsCtx, v: i32): string => {
  if (v < 0) {
    return "";
  }
  const ast = ctx.ast;
  const f = atI32(ast.fl, v);
  if ((f & (VIS_CRATE | VIS_RESTRICTED)) === 0) {
    return "pub ";
  }
  // rustfmt drops a comment in `pub(..)`; nishfmt keeps the
  // visibility as written then.
  if (rsSpanHasComment(ctx, atI32(ast.lo, v), atI32(ast.hi, v))) {
    return rsTrim(ctx.snippet(atI32(ast.lo, v), atI32(ast.hi, v))) + " ";
  }
  const pa = atI32(ast.a, v);
  const path = pa >= 0 && atI32(ast.kind, pa) === N_PATH ? rsRestrictionPathStr(ctx, pa) : "";
  const isKw = path === "crate" || path === "self" || path === "super";
  const inStr = isKw ? "" : "in ";
  return `pub(${inStr}${path}) `;
};

/** is_same_visibility. */
export const rsIsSameVisibility = (ctx: RsCtx, a: i32, b: i32): boolean => {
  if (a < 0 || b < 0) {
    return a < 0 && b < 0;
  }
  const ast = ctx.ast;
  const ra = (atI32(ast.fl, a) & (VIS_CRATE | VIS_RESTRICTED)) !== 0;
  const rb = (atI32(ast.fl, b) & (VIS_CRATE | VIS_RESTRICTED)) !== 0;
  if (ra && rb) {
    return rsPathSegmentsStr(ctx, atI32(ast.a, a)) === rsPathSegmentsStr(ctx, atI32(ast.a, b));
  }
  return !ra && !rb;
};

/** The value of hex digit byte `c`, or -1. */
const hexVal = (c: i32): i32 => {
  if (c >= 48 && c <= 57) {
    return c - 48;
  }
  if (c >= 97 && c <= 102) {
    return c - 87;
  }
  if (c >= 65 && c <= 70) {
    return c - 55;
  }
  return -1;
};

/** Pushes code point `cp` (at most 0x10FFFF) to `out` as UTF-8. */
const pushUtf8 = (out: u8[], cp: i32): void => {
  if (cp < 128) {
    out.push(toU8(cp & 127));
  } else if (cp < 2048) {
    out.push(toU8(192 | ((cp >> 6) & 31)));
    out.push(toU8(128 | (cp & 63)));
  } else if (cp < 65536) {
    out.push(toU8(224 | ((cp >> 12) & 15)));
    out.push(toU8(128 | ((cp >> 6) & 63)));
    out.push(toU8(128 | (cp & 63)));
  } else {
    out.push(toU8(240 | ((cp >> 18) & 7)));
    out.push(toU8(128 | ((cp >> 12) & 63)));
    out.push(toU8(128 | ((cp >> 6) & 63)));
    out.push(toU8(128 | (cp & 63)));
  }
};

/**
 * rustc_literal_escaper's unescape_str over the body of a cooked string
 * literal (the lexer has checked every escape): `\n`, `\r`, `\t`, `\\`, `\0`,
 * `\'`, `\"`, `\xNN`, `\u{...}`, and `\` before a newline, which drops the
 * newline and the whitespace after it.
 */
const unescapeStr = (s: string, a: i32, e: i32): string => {
  if (a < 0 || e > s.length || a > e) {
    fault();
    return "";
  }
  const out: u8[] = [];
  let i = a;
  while (i < e) {
    const c = s.charCodeAt(i) & 255;
    if (c !== 92 || i + 1 >= e) {
      out.push(toU8(c));
      i++;
      continue;
    }
    const d = s.charCodeAt(i + 1) & 255;
    i = i + 2;
    if (d === 110) {
      out.push(10);
    } else if (d === 114) {
      out.push(13);
    } else if (d === 116) {
      out.push(9);
    } else if (d === 48) {
      out.push(0);
    } else if (d === 120) {
      // At most two hex digits: v stays below 256.
      let v: u32 = 0;
      for (let k = 0; k < 2 && i < e; k++) {
        const h = hexVal(s.charCodeAt(i) & 255);
        if (h < 0) {
          break;
        }
        v = v * 16 + toU32(h);
        i++;
      }
      out.push(toU8(v & 255));
    } else if (d === 117) {
      // v grows only while below 0x110000, so it stays below 2^25.
      let v: u32 = 0;
      if (i < e && (s.charCodeAt(i) & 255) === 123) {
        i++;
      }
      while (i < e && (s.charCodeAt(i) & 255) !== 125) {
        const h = hexVal(s.charCodeAt(i) & 255);
        if (h >= 0 && v < 1114112) {
          v = v * 16 + toU32(h);
        }
        i++;
      }
      if (i < e) {
        i++; // }
      }
      pushUtf8(out, v < 1114112 ? toI32(v) : 65533);
    } else if (d === 10) {
      while (i < e) {
        const w = s.charCodeAt(i) & 255;
        if (w !== 32 && w !== 9 && w !== 10 && w !== 13) {
          break;
        }
        i++;
      }
    } else {
      out.push(toU8(d)); // \\, \', \"
    }
  }
  return bytesText(out, 0, toI32(out.length));
};

/** Abi::symbol_unescaped: the value of an ABI string literal token. */
export const rsAbiStr = (ctx: RsCtx, tok: i32): string =>
  rsAbiValue(ctx.tokStr(tok), atI32(ctx.f.t.kind, tok) === T_RSTR);

/** The value of string literal `s`, raw (`r"..."`, `r#"..."#`) when `raw`: StrLit::symbol_unescaped. */
export const rsAbiValue = (s: string, raw: boolean): string => {
  const n = toI32(s.length);
  if (raw) {
    let i = 1;
    while (i < n && s.charCodeAt(i) === 35) {
      i++;
    }
    // r, i - 1 hashes, `"`, the text, `"` and the hashes again.
    if (i >= n) {
      fault();
      return "";
    }
    return rsStrCut(s, i + 1, n - i);
  }
  return n >= 2 ? unescapeStr(s, 1, n - 1) : rsStrCut(s, 1, n - 1);
};

/** `s.slice(a, e)`, or "" after a fault where the slice would have panicked. */
export const rsStrCut = (s: string, a: i32, e: i32): string => {
  if (a >= 0 && a <= e && e <= s.length) {
    return s.substring(a, e);
  }
  fault();
  return "";
};

/** format_extern with force_explicit_abi = true: `extern` flag, abi token or -1. */
export const rsFormatExtern = (ctx: RsCtx, isExtern: boolean, abi: i32): string => {
  if (!isExtern && abi < 0) {
    return "";
  }
  if (abi < 0) {
    return 'extern "C" ';
  }
  if (!rsAbiLitOk(ctx, abi)) {
    // parse_abi drops an ABI string the lexer rejects (an invalid escape),
    // so rustfmt would write none: no file with this token formats so.
    ctx.unsupported("an ABI string with a literal error");
    return "";
  }
  // format_extern writes the ABI by its value, `"{symbol_unescaped}"`, so
  // `r"C"` and `"\x43"` are `"C"`. A value holding a `"`, a `\` or a CR
  // would not read back as itself (rustfmt writes `extern "a"b"` for
  // `extern "a\"b"`): nishfmt keeps that literal as written.
  const v = rsAbiStr(ctx, abi);
  if (!rsAbiPlain(v)) {
    return `extern ${ctx.snippet(atI32(ctx.f.t.lo, abi), atI32(ctx.f.t.hi, abi))} `;
  }
  return `extern "${v}" `;
};

/** Whether string value `v`, written between `"`s as it is, is a string literal of that value: no `"`, `\` or CR. */
export const rsAbiPlain = (v: string): boolean => {
  for (let i = 0; i < toI32(v.length); i++) {
    const c = v.charCodeAt(i);
    if (c === 34 || c === 92 || c === 13) {
      return false;
    }
  }
  return true;
};

/** Whether ABI string token `tok` (no suffix: parse_abi takes none) holds no literal error. */
const rsAbiLitOk = (ctx: RsCtx, tok: i32): boolean => {
  const src = ctx.f.src;
  const lo = atI32(ctx.f.t.lo, tok);
  const hi = atI32(ctx.f.t.hi, tok);
  if (atI32(ctx.f.t.kind, tok) !== T_RSTR) {
    return rsStrContentOk(src, add32(lo, 1), sub32(hi, 1), false);
  }
  // r, the hashes and `"`, the text, then `"` and the hashes again.
  let h = 0;
  while (add32(add32(lo, 1), h) < hi && atU8(src, add32(add32(lo, 1), h)) === 35) {
    h = add32(h, 1);
  }
  return rsStrContentOk(src, add32(add32(lo, 2), h), sub32(sub32(hi, 1), h), true);
};

/** FnSig::to_str for N_FN or N_TY_FN flags. */
export const rsFnHeaderStr = (ctx: RsCtx, vis: i32, fl: i32, abi: i32): string => {
  let r = rsFormatVisibility(ctx, vis);
  if ((fl & FN_DEFAULT) !== 0) {
    r = r + "default ";
  } else if ((fl & FN_FINAL) !== 0) {
    r = r + "final ";
  }
  if ((fl & FN_CONST) !== 0) {
    r = r + "const ";
  }
  if ((fl & FN_ASYNC) !== 0) {
    r = r + "async ";
  }
  // format_coro: `gen ` (after `async `: `async gen `).
  if ((fl & FN_GEN) !== 0) {
    r = r + "gen ";
  }
  if ((fl & FN_UNSAFE) !== 0) {
    r = r + "unsafe ";
  } else if ((fl & FN_SAFE) !== 0) {
    r = r + "safe ";
  }
  r = r + rsFormatExtern(ctx, (fl & FN_EXTERN) !== 0, abi);
  return r;
};

export const rsIsSingleLineStr = (s: string): boolean => !rsHasByte(s, 10);

export const rsFirstLineContainsSingleLineComment = (s: string): boolean => {
  const l = rsFirstLineOpt(s);
  return l !== null && l.indexOf("//") >= 0;
};

export const rsLastLineContainsSingleLineComment = (s: string): boolean => {
  const l = rsLastLineOpt(s);
  return l !== null && l.indexOf("//") >= 0;
};

export const rsIsAttributesExtendable = (s: string): boolean =>
  !rsHasByte(s, 10) && !rsLastLineContainsSingleLineComment(s);

/** last_line_extendable. */
export const rsLastLineExtendable = (s: string): boolean => {
  if (s.endsWith('"#')) {
    return true;
  }
  for (let i = toI32(s.length) - 1; i >= 0; i--) {
    const c = s.charCodeAt(i);
    if (c === 40 || c === 41 || c === 93 || c === 125 || c === 63 || c === 62) {
      continue;
    }
    if (c === 10) {
      break;
    }
    if (rsWsLenAt(s, i) > 0) {
      continue;
    }
    return false;
  }
  return true;
};

/** extra_offset. */
export const rsExtraOffset = (text: string, usedWidth: i32): i32 => {
  let i = toI32(text.length) - 1;
  while (i >= 0 && text.charCodeAt(i) !== 10) {
    i--;
  }
  if (i < 0) {
    return toI32(text.length);
  }
  const r = sub32(toI32(text.length), add32(i + 1, usedWidth));
  return r < 0 ? 0 : r;
};

export const rsStartsWithNewline = (s: string): boolean => s.startsWith("\n") || s.startsWith("\r\n");

export const rsFirstLineEndsWith = (s: string, c: i32): boolean => {
  const l = rsFirstLineOpt(s);
  if (l === null) {
    return false;
  }
  const t: string = l;
  const n = toI32(t.length);
  return n > 0 && t.charCodeAt(n - 1) === c;
};

/**
 * `!expr.attrs.is_empty()`: rustc keeps a block-like expression's inner
 * attributes (those of its block) in the expression's attributes too.
 */
export const rsExprHasAttrs = (ast: RsAst, e: i32): boolean => {
  if (atI32(ast.atn, e) > 0) {
    return true;
  }
  const b = rsExprInnerBlock(ast, e);
  return b >= 0 && atI32(ast.atn, b) > 0;
};

/** The block whose inner attributes rustc files under block-like expression `e`, or -1. */
export const rsExprInnerBlock = (ast: RsAst, e: i32): i32 => {
  const k = atI32(ast.kind, e);
  if (k === N_EX_BLOCK || k === N_EX_ASYNC || k === N_EX_TRY_BLOCK || k === N_EX_CONST_BLOCK) {
    return atI32(ast.a, e);
  }
  if (k === N_EX_WHILE || k === N_EX_LOOP) {
    return atI32(ast.b, e);
  }
  if (k === N_EX_FOR) {
    return atI32(ast.c, e);
  }
  return -1;
};

/** Whether node `n` has outer attributes. */
export const rsHasOuterAttrs = (ast: RsAst, n: i32): boolean => {
  const na = atI32(ast.atn, n);
  for (let i = 0; i < na; i++) {
    if ((atI32(ast.fl, ast.attr(n, i)) & AT_INNER) === 0) {
      return true;
    }
  }
  return false;
};

/** Whether node `n` has inner attributes. */
export const rsHasInnerAttrs = (ast: RsAst, n: i32): boolean => {
  const na = atI32(ast.atn, n);
  for (let i = 0; i < na; i++) {
    if ((atI32(ast.fl, ast.attr(n, i)) & AT_INNER) !== 0) {
      return true;
    }
  }
  return false;
};

/** The first outer attribute of `n`, or -1. */
export const rsFirstOuterAttr = (ast: RsAst, n: i32): i32 => {
  const na = atI32(ast.atn, n);
  for (let i = 0; i < na; i++) {
    const a = ast.attr(n, i);
    if ((atI32(ast.fl, a) & AT_INNER) === 0) {
      return a;
    }
  }
  return -1;
};

/** Spanned::span lo for a node with attributes (span_with_attrs). */
export const rsLoWithAttrs = (ast: RsAst, n: i32): i32 => {
  const a = rsFirstOuterAttr(ast, n);
  return a >= 0 ? atI32(ast.lo, a) : atI32(ast.lo, n);
};

/** left_most_sub_expr. */
export const rsLeftMostSubExpr = (ast: RsAst, e0: i32): i32 => {
  let e = e0;
  for (;;) {
    const k = atI32(ast.kind, e);
    if (
      k === N_EX_CALL ||
      k === N_EX_BINARY ||
      k === N_EX_CAST ||
      k === N_EX_ASSIGN ||
      k === N_EX_ASSIGN_OP ||
      k === N_EX_FIELD ||
      k === N_EX_INDEX ||
      k === N_EX_TRY
    ) {
      e = atI32(ast.a, e);
      continue;
    }
    if (k === N_EX_RANGE && atI32(ast.a, e) >= 0) {
      e = atI32(ast.a, e);
      continue;
    }
    return e;
  }
};

/** is_block_expr. */
export const rsIsBlockExpr = (ctx: RsCtx, e: i32, repr: string): boolean => {
  const ast = ctx.ast;
  const k = atI32(ast.kind, e);
  if (
    k === N_EX_MAC ||
    k === N_EX_CALL ||
    k === N_EX_METHOD ||
    k === N_EX_ARRAY ||
    k === N_EX_STRUCT ||
    k === N_EX_WHILE ||
    k === N_EX_IF ||
    k === N_EX_BLOCK ||
    k === N_EX_CONST_BLOCK ||
    k === N_EX_ASYNC ||
    k === N_EX_LOOP ||
    k === N_EX_FOR ||
    k === N_EX_TRY_BLOCK ||
    k === N_EX_MATCH
  ) {
    return rsHasByte(repr, 10);
  }
  if (k === N_EX_PAREN || k === N_EX_UNARY || k === N_EX_TRY) {
    return rsIsBlockExpr(ctx, atI32(ast.a, e), repr);
  }
  if (k === N_EX_BINARY || k === N_EX_INDEX) {
    return rsIsBlockExpr(ctx, atI32(ast.b, e), repr);
  }
  if (k === N_EX_YIELD) {
    return atI32(ast.a, e) >= 0 ? rsIsBlockExpr(ctx, atI32(ast.a, e), repr) : false;
  }
  if (k === N_EX_CLOSURE) {
    return rsIsBlockExpr(ctx, atI32(ast.a, e), repr);
  }
  if (k === N_EX_LIT) {
    return rsHasByte(repr, 10) && rsTrimmedLastLineWidth(repr) <= ctx.cfg.tabSpaces;
  }
  if (k === N_EX_ADDR_OF) {
    return false;
  }
  return false;
};

/** The index of the first non-whitespace char in `s`, or -1. */
export const rsFirstNonWs = (s: string): i32 => {
  const n = toI32(s.length);
  let i = 0;
  while (i < n) {
    const w = rsWsLenAt(s, i);
    if (w === 0) {
      return i;
    }
    // w (1 to 3) bytes of whitespace at i, inside s: the u32 sum is exact.
    i = toI32(toU32(i) + toU32(w));
  }
  return -1;
};

export const rsContainsNl = (s: string): boolean => rsIndexOfByte(s, 10, 0) >= 0;
