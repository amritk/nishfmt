// Whether a Dart formatting run kept the code.
//
// dart_style checks its own output: DartFormatter.formatSource throws
// UnexpectedOutputException when the output differs from the input in more
// than whitespace, commas, `[`, `]`, `{`, `}` and `;` (string_compare.dart's
// equalIgnoringWhitespace), and dart format writes nothing for such a file.
// Where dart_style drops a token its tree has no place for (a `late` before
// `factory`, say), nishfmt keeps it, so nishfmt's output passes that check.
//
// That check ignores every comma, bracket, brace and semicolon, so it would
// pass a run that dropped them. dtSameCode is the stricter net, and it
// holds dart_style's check too: the input and the output, scanned, must hold
// the same tokens in the same order, byte for byte, and the same comment
// text once whitespace is set aside, the same between each two tokens that
// hold a byte dart_style's check does not skip (dtIsAnchor). The scanner
// skips nothing but ASCII whitespace and a byte order mark, which that check
// skips too, and the tokens dtSameCode leaves out are commas and semicolons,
// so a run dtSameCode passes passes equalIgnoringWhitespace, which need not
// run. A run that fails it is a nishfmt bug: formatDart faults, and the file
// is reported as a formatter fault and left untouched. What dart format
// changes by design is left out of the comparison, all of it in DtCodeWalk
// and dtSameCode:
//
// - a trailing comma, which the tall style adds and removes: a `,` before
//   `)`, `]` or `}`, or before the `;` that ends an enum's values (the last
//   value's comma, which goes when members follow). A record with one
//   positional field and no named one keeps its comma, which the language
//   requires (`(a,)`, the type `(int,)`, the pattern `(x,)`): which `(`
//   opens one is read off the input's tree (dtOneFieldRecords), and every
//   other `(`, an argument or parameter list whatever comes before it, a
//   parenthesized expression or pattern, or a record with a named field,
//   may gain or lose its trailing comma.
// - the `;` that ends an enum's values when no member follows, which the
//   tall style removes.
// - whitespace in a comment (dart_style re-indents a comment and trims the
//   whitespace at the end of its lines), and where one comment ends and the
//   next starts (`//` and `/*` stay in the text): the analyzer ends a `//`
//   comment at a bare `\r` but starts no line there, so dart_style writes
//   `// a\r// b` as one line. A comment may move across a comma, bracket,
//   brace or semicolon, as dart_style's check lets it.
// - how `>`s part: the scanner splits a `>>` that closes two angle brackets
//   only where it can tell, the parser splits the rest, and `> >` is two
//   tokens, so a run of them with no comment between counts as one.
// - how a line break in a string is written: dart_style writes the file's
//   line ending at each `\r\n`, `\r` and `\n` in a string, and the Dart spec
//   gives each the value U+000A. A line break after an escaping `\` is the
//   character itself, so it is compared as written (dtSameStringValue);
//   formatDart writes it back where dart_style rewrites it
//   (dtRestoreStrings).
//
// The comparison walks both token lists once, side by side, and compares
// bytes where they are: nothing is copied or hashed.
//
// Ported in part (dtWsLen, and the bytes dtIsAnchor skips) from dart_style
// 3.1.14-wip at 5a9534fad9ff, the commit Dart SDK 3.14.1 pins
// (BSD-3-Clause, Copyright the Dart project authors).

import { add32, newBools, sliceU8s, sub32 } from "../core/arr";
import {
  DtAst,
  N_RECORD_LITERAL,
  N_RECORD_LITERAL_NAMED_FIELD,
  N_RECORD_PATTERN,
  N_RECORD_TYPE_ANNOTATION,
  dtSig,
} from "./ast";
import { fault } from "../core/fault";
import { Out } from "../core/out";
import { DtTokens, dtScan } from "./scanner";
import {
  K_ENUM,
  T_BOF,
  T_COMMA,
  T_EOF,
  T_GE,
  T_GT,
  T_IDENT,
  T_INTERP_EXPR,
  T_INTERP_IDENT,
  T_LBRACE,
  T_LBRACKET,
  T_LPAREN,
  T_RBRACE,
  T_RBRACKET,
  T_RPAREN,
  T_SEMI,
  T_STRING,
  T_SHR,
  T_SHR_EQ,
  T_USHR,
  T_USHR_EQ,
} from "./tokens";

/**
 * The byte length of the whitespace code point at `src[i]` (before `e`), or
 * 0: string_compare.dart's `_isWhitespace` (String.trim's set) without the
 * punctuation it adds, in UTF-8.
 */
const dtWsLen = (src: u8[], i: i32, e: i32): i32 => {
  if (i < 0 || i >= e || i >= src.length) {
    return 0;
  }
  const c = toI32(src[i]);
  if ((c >= 9 && c <= 13) || c === 32) {
    return 1;
  }
  if (c < 0xc2) {
    return 0;
  }
  const i1 = add32(i, 1);
  if (i1 < 0 || i1 >= e || i1 >= src.length) {
    return 0;
  }
  const c1 = toI32(src[i1]);
  if (c === 0xc2) {
    // U+0085, U+00A0.
    return c1 === 0x85 || c1 === 0xa0 ? 2 : 0;
  }
  const i2 = add32(i, 2);
  if (i2 < 0 || i2 >= e || i2 >= src.length) {
    return 0;
  }
  const c2 = toI32(src[i2]);
  if (c === 0xe1) {
    // U+1680.
    return c1 === 0x9a && c2 === 0x80 ? 3 : 0;
  }
  if (c === 0xe2 && c1 === 0x80) {
    // U+2000 to U+200A, U+2028, U+2029, U+202F.
    return (c2 >= 0x80 && c2 <= 0x8a) || c2 === 0xa8 || c2 === 0xa9 || c2 === 0xaf ? 3 : 0;
  }
  if (c === 0xe2 && c1 === 0x81) {
    // U+205F.
    return c2 === 0x9f ? 3 : 0;
  }
  if (c === 0xe3) {
    // U+3000.
    return c1 === 0x80 && c2 === 0x80 ? 3 : 0;
  }
  if (c === 0xef) {
    // U+FEFF.
    return c1 === 0xbb && c2 === 0xbf ? 3 : 0;
  }
  return 0;
};

/** The length of the line break at `src[j]` (before `e`): 2 for `\r\n`, 1 for `\r` or `\n`, else 0. */
const dtBreakLen = (src: u8[], j: i32, e: i32): i32 => {
  if (j < 0 || j >= e || j >= src.length) {
    return 0;
  }
  const c = toI32(src[j]);
  if (c === 10) {
    return 1;
  }
  if (c !== 13) {
    return 0;
  }
  const j1 = add32(j, 1);
  return j1 >= 0 && j1 < e && j1 < src.length && toI32(src[j1]) === 10 ? 2 : 1;
};

/**
 * Whether string token `x` of `t` opens its literal, rather than going on
 * after an interpolation: the scanner starts that piece right after the
 * name of `$name`, or after the `}` that closes `${`.
 */
const dtPieceOpens = (t: DtTokens, x: i32): boolean => {
  const kind = t.kind;
  const start = t.start;
  const end = t.end;
  if (x <= 0 || x >= t.count || x >= kind.length || x >= start.length || x >= end.length) {
    return true;
  }
  const p = sub32(x, 1);
  if (p < 0 || p >= end.length || p >= kind.length || end[p] !== start[x]) {
    return true;
  }
  const k = kind[p];
  if (k === T_IDENT) {
    const q = sub32(p, 1);
    return !(q >= 0 && q < kind.length && kind[q] === T_INTERP_IDENT);
  }
  if (k !== T_RBRACE) {
    return true;
  }
  // Whether that `}` closes a `${` or a `{`.
  let depth = 0;
  for (let i = p; i >= 0 && i < kind.length; i = sub32(i, 1)) {
    const ki = kind[i];
    if (ki === T_RBRACE) {
      depth = add32(depth, 1);
    } else if (ki === T_LBRACE || ki === T_INTERP_EXPR) {
      depth = sub32(depth, 1);
      if (depth === 0) {
        return ki !== T_INTERP_EXPR;
      }
    }
  }
  return true;
};

/**
 * Where escapes start to count in string token `x` of `t`, `src[a, e)`:
 * -1 in a raw string, which has none; past the first line of a multi-line
 * string when the language ignores that line, line break and all (blanks,
 * each maybe after a `\`, then maybe a `\`, then the line break: the Dart
 * spec, "Strings"); else `a`.
 */
const dtEscapesFrom = (t: DtTokens, x: i32, a: i32, e: i32): i32 => {
  const src = t.src;
  if (!dtPieceOpens(t, x) || a < 0 || a >= e || a >= src.length) {
    return a;
  }
  if (toI32(src[a]) === 114) {
    return -1; // r'...'
  }
  const q = toI32(src[a]);
  const a1 = add32(a, 1);
  const a2 = add32(a, 2);
  const a3 = add32(a, 3);
  if (a3 > e || a1 < 0 || a2 < 0 || a1 >= src.length || a2 >= src.length || a3 > src.length) {
    return a;
  }
  if (toI32(src[a1]) !== q || toI32(src[a2]) !== q) {
    return a;
  }
  let j = a3;
  while (j >= 0 && j < e && j < src.length) {
    let c = toI32(src[j]);
    if (c === 92) {
      j = add32(j, 1);
      if (j < 0 || j >= e || j >= src.length) {
        return a;
      }
      c = toI32(src[j]);
    }
    if (c === 32 || c === 9) {
      j = add32(j, 1);
      continue;
    }
    const k = dtBreakLen(src, j, e);
    return k > 0 ? add32(j, k) : a;
  }
  return a;
};

/**
 * Whether string token `x` of `t`, `src[a, e)`, holds a line break right
 * after an escaping `\`. The Dart spec makes that the character itself
 * (`\` then `\r` is U+000D), where any other line break is U+000A however
 * it is written; so writing it another way changes the string's value.
 */
const dtHoldsEscapedBreak = (t: DtTokens, x: i32, a: i32, e: i32): boolean => {
  const src = t.src;
  const from = dtEscapesFrom(t, x, a, e);
  if (from < 0) {
    return false;
  }
  let j = from;
  while (j >= 0 && j < e && j < src.length) {
    if (toI32(src[j]) === 92) {
      const j1 = add32(j, 1);
      if (dtBreakLen(src, j1, e) > 0) {
        return true;
      }
      j = add32(j1, 1);
    } else {
      j = add32(j, 1);
    }
  }
  return false;
};

/** Whether `a[i, i + k)` and `b[j, j + k)` hold the same bytes. */
const dtSameRange = (a: u8[], i: i32, b: u8[], j: i32, k: i32): boolean => {
  for (let d = 0; d < k; d++) {
    const p = add32(i, d);
    const q = add32(j, d);
    if (p < 0 || p >= a.length || q < 0 || q >= b.length || a[p] !== b[q]) {
      return false;
    }
  }
  return true;
};

/**
 * Whether string tokens `x` of `a` and `y` of `b` hold the same value, the
 * line breaks in them written alike or not: dart format writes the file's
 * line ending at each `\r\n`, `\r` and `\n` in a string (TextPiece.append
 * in the tall style, SourceVisitor._writeStringLiteral in the short; the
 * TextPiece comment: "so that line endings are normalized"), and the Dart
 * spec gives each one value ("A line break introduces a single newline
 * character (U+000A) into the string value"). A line break after an
 * escaping `\` is the character itself (dtHoldsEscapedBreak), compared
 * byte for byte.
 */
const dtSameStringValue = (a: DtTokens, x: i32, b: DtTokens, y: i32): boolean => {
  const as = a.src;
  const bs = b.src;
  const xa = a.startAt(x);
  const xe = a.endAt(x);
  const ya = b.startAt(y);
  const ye = b.endAt(y);
  const fa = dtEscapesFrom(a, x, xa, xe);
  const fb = dtEscapesFrom(b, y, ya, ye);
  // Both raw or neither, and the first line ignored on both or neither.
  if (fa < 0 !== fb < 0 || (fa === xa) !== (fb === ya)) {
    return false;
  }
  let i = xa;
  let j = ya;
  let escaped = false;
  while (i < xe && j < ye) {
    const la = dtBreakLen(as, i, xe);
    const lb = dtBreakLen(bs, j, ye);
    if (la > 0 || lb > 0) {
      if (la === 0 || lb === 0) {
        return false;
      }
      if (escaped && i >= fa && j >= fb && (la !== lb || !dtSameRange(as, i, bs, j, la))) {
        return false;
      }
      i = add32(i, la);
      j = add32(j, lb);
      escaped = false;
      continue;
    }
    if (i < 0 || i >= as.length || j < 0 || j >= bs.length) {
      return false;
    }
    const c = toI32(as[i]);
    if (c !== toI32(bs[j])) {
      return false;
    }
    escaped = !escaped && c === 92 && fa >= 0;
    i = add32(i, 1);
    j = add32(j, 1);
  }
  return i >= xe && j >= ye;
};

/**
 * Whether the input, scanned as `t`, holds a string whose value dart
 * format changes: one with an escaped line break (dtHoldsEscapedBreak)
 * that dart format writes as the file's line ending (`crlf`), as it writes
 * every line break in a string. (Inside `// dart format off` the text is
 * copied as written.) formatDart then writes those line breaks back as
 * they were, dtRestoreStrings.
 */
export const dtStringBreaksChange = (t: DtTokens, crlf: boolean): boolean => {
  const src = t.src;
  const kind = t.kind;
  const start = t.start;
  const end = t.end;
  const count = t.count;
  for (let i = 0; i < count && i < kind.length && i < start.length && i < end.length; i++) {
    if (kind[i] !== T_STRING) {
      continue;
    }
    const e = end[i];
    // First the bytes: a `\` before a line break the file's ending is not.
    let found = false;
    for (let j = start[i]; j >= 0 && j < e && j < src.length; j = add32(j, 1)) {
      if (toI32(src[j]) === 92) {
        const j1 = add32(j, 1);
        const k = dtBreakLen(src, j1, e);
        if (k === 2 ? !crlf : k === 1 && (crlf || (j1 >= 0 && j1 < src.length && toI32(src[j1]) === 13))) {
          found = true;
          break;
        }
      }
    }
    if (found && dtHoldsEscapedBreak(t, i, start[i], e)) {
      return true;
    }
  }
  return false;
};

/**
 * Writes each escaped line break (dtHoldsEscapedBreak) of the input,
 * scanned as `before`, back into the output in `out` as the input writes
 * it: dart_style writes the file's line ending (`eol`) there, as at every
 * line break in a string, which changes the string's value. The string's
 * other line breaks stay as dart format writes them, and a string the
 * output holds as the input does (in `// dart format off`) stays too.
 * Answers false when the output's strings do not pair with the input's
 * one for one.
 */
export const dtRestoreStrings = (before: DtTokens, out: Out, eol: string): boolean => {
  const m = out.n;
  const was = out.buf;
  if (m < 0 || m > was.length) {
    return false;
  }
  const text = sliceU8s(was, 0, m);
  const after = dtScan(text, m, "");
  if (after.failed) {
    return false;
  }
  const src = before.src;
  const bk = before.kind;
  const bs = before.start;
  const be = before.end;
  const ak = after.kind;
  const as = after.start;
  const ae = after.end;
  const bn = before.count;
  const an = after.count;
  if (bn > bk.length || bn > bs.length || bn > be.length || an > ak.length || an > as.length || an > ae.length) {
    return false;
  }
  out.n = 0;
  let from = 0; // the output written so far, up to here
  let j = 0;
  for (let i = 0; i < bn && i < bk.length && i < bs.length && i < be.length; i++) {
    if (bk[i] !== T_STRING) {
      continue;
    }
    while (j < an && j < ak.length && ak[j] !== T_STRING) {
      j++;
    }
    if (j >= an || j >= as.length || j >= ae.length) {
      return false;
    }
    const a0 = as[j];
    const a1 = ae[j];
    const b0 = bs[i];
    const b1 = be[i];
    j++;
    const k = sub32(b1, b0);
    if (!dtHoldsEscapedBreak(before, i, b0, b1) || (sub32(a1, a0) === k && dtSameRange(text, a0, src, b0, k))) {
      continue;
    }
    out.range(text, from, a0);
    from = a1;
    // The input's string, its line breaks written as dart format writes
    // them but the escaped ones.
    const esc = dtEscapesFrom(before, i, b0, b1);
    let p = b0;
    let run = b0;
    let escaped = false;
    while (p >= 0 && p < b1 && p < src.length) {
      const lb = dtBreakLen(src, p, b1);
      if (lb > 0) {
        if (!escaped || p < esc) {
          out.range(src, run, p);
          out.str(eol);
          run = add32(p, lb);
        }
        p = add32(p, lb);
        escaped = false;
        continue;
      }
      escaped = !escaped && toI32(src[p]) === 92 && esc >= 0;
      p = add32(p, 1);
    }
    out.range(src, run, b1);
  }
  while (j < an && j < ak.length) {
    if (ak[j] === T_STRING) {
      return false;
    }
    j++;
  }
  out.range(text, from, m);
  return true;
};

/** A token that may close angle brackets: a `>`, alone or with others. */
const dtIsGt = (k: i32): boolean =>
  k === T_GT || k === T_SHR || k === T_USHR || k === T_GE || k === T_SHR_EQ || k === T_USHR_EQ;

/**
 * For each `(` of `t`, in order, whether it opens a record with one
 * positional field and no named one (`(a,)`, the type `(int,)`, the
 * pattern `(x,)`), whose trailing comma the language requires and dart
 * format keeps, read off `t`'s tree `a` from `unit`. Every other `(` opens
 * an argument or parameter list, a parenthesized expression or pattern, or
 * a record with a named field, whose trailing comma the tall style may add
 * or remove.
 */
export const dtOneFieldRecords = (a: DtAst, t: DtTokens, unit: i32): boolean[] => {
  const count = t.count;
  const kind = t.kind;
  const at = newBools(count);
  dtMarkOneFieldRecords(a, unit, at);
  const recs: boolean[] = [];
  for (let i = 0; i < count && i < kind.length && i < at.length; i++) {
    if (kind[i] === T_LPAREN) {
      recs.push(at[i]);
    }
  }
  return recs;
};

/** Marks in `at` the `(` of each record in `node`'s tree with one positional field and no named one. */
const dtMarkOneFieldRecords = (a: DtAst, node: i32, at: boolean[]): void => {
  const k = a.kindOf(node);
  let lp = -1;
  if (k === N_RECORD_LITERAL) {
    // const, lp, fields, rp
    const fs = a.f(node, 2);
    if (a.len(fs) === 1 && a.kindOf(a.at(fs, 0)) !== N_RECORD_LITERAL_NAMED_FIELD) {
      lp = a.f(node, 1);
    }
  } else if (k === N_RECORD_TYPE_ANNOTATION) {
    // lp, positional, named, rp, question
    if (a.len(a.f(node, 1)) === 1 && a.f(node, 2) < 0) {
      lp = a.f(node, 0);
    }
  } else if (k === N_RECORD_PATTERN) {
    // lp, fields, rp; a positional PatternField has no name.
    const fs = a.f(node, 1);
    if (a.len(fs) === 1 && a.f(a.at(fs, 0), 0) < 0) {
      lp = a.f(node, 0);
    }
  }
  if (lp >= 0) {
    if (lp < at.length) {
      at[lp] = true;
    } else {
      fault();
    }
  }
  const sig = dtSig(k);
  for (let i = 0; i < toI32(sig.length); i++) {
    const c = sig.charCodeAt(i);
    if (c === 78) {
      const v = a.f(node, i);
      if (v >= 0) {
        dtMarkOneFieldRecords(a, v, at);
      }
    } else if (c === 76) {
      const v = a.f(node, i);
      for (let j = 0; v > 0 && j < a.len(v); j++) {
        dtMarkOneFieldRecords(a, a.at(v, j), at);
      }
    }
  }
};

// What each open bracket is, on DtCodeWalk's stack.
const DT_OPEN_PAREN: i32 = 0;
const DT_OPEN_BRACKET: i32 = 1;
const DT_OPEN_BRACE: i32 = 2;
const DT_OPEN_ENUM: i32 = 3; // an enum declaration's body
const DT_OPEN_RECORD: i32 = 4; // a `(` that opens a record with one positional field

/**
 * One file's side of dtSameCode: a walk over its scanned tokens that stops
 * at each token the comparison keeps. The allowances, what dart format may
 * change without changing the code, are made here (see the top of this
 * file).
 */
class DtCodeWalk {
  t: DtTokens;
  // For each `(`, in order, whether it opens a record with one positional
  // field (dtOneFieldRecords), and the `(`s walked past so far. Both sides
  // read the input's: each `(` is a token the comparison keeps, so until
  // the walks part, which fails it, the output's nth `(` is the input's.
  recs: boolean[];
  parens: i32 = 0;
  // What each open bracket is.
  open: i32[] = [];
  // The next token to look at.
  i: i32 = 0;
  // After `enum`, until its body opens at the same depth.
  enumAt: i32 = -1;
  // The comments before the tokens walked so far, and the first of them
  // not yet compared.
  cSeen: i32 = 0;
  cDone: i32 = 0;
  // A token kept and walked past that next answers first, or -1.
  pend: i32 = -1;
  constructor(t: DtTokens, recs: boolean[]) {
    this.t = t;
    this.recs = recs;
  }

  /**
   * Walks to the next token kept (EOF, last, included) and answers its
   * index, the comments before it counted in cSeen; -1 when the tokens run
   * out before EOF.
   */
  next(): i32 {
    const pend = this.pend;
    if (pend >= 0) {
      this.pend = -1;
      return pend;
    }
    const t = this.t;
    const kind = t.kind;
    const cFirst = t.cFirst;
    const cCount = t.cCount;
    const count = t.count;
    let i = this.i;
    while (i >= 0 && i < count && i < kind.length && i < cFirst.length && i < cCount.length) {
      // The comments before the token, EOF's included: the scanner numbers
      // them in order.
      const cn = cCount[i];
      if (cn > 0) {
        if (cFirst[i] !== this.cSeen) {
          fault();
          return -1;
        }
        this.cSeen = add32(this.cSeen, cn);
      }
      const k = kind[i];
      const i1 = add32(i, 1);
      if (k === T_EOF) {
        this.i = i1;
        return i;
      }
      if (k !== T_BOF && this.step(i, k)) {
        this.i = i1;
        return i;
      }
      i = i1;
    }
    this.i = i;
    return -1;
  }

  /**
   * Notes token `i`, of kind `k` (not BOF or EOF), in the open brackets,
   * and answers whether the comparison keeps it.
   */
  step(i: i32, k: i32): boolean {
    const t = this.t;
    const open = this.open;
    const depth = toI32(open.length);
    let keep = true;
    if (k === T_COMMA || k === T_SEMI) {
      const count = t.count;
      const i1 = add32(i, 1);
      const nextKind = i1 < count ? t.kindAt(i1) : T_EOF;
      const top = depth > 0 && depth - 1 < open.length ? open[depth - 1] : -1;
      if (k === T_COMMA) {
        if (nextKind === T_RPAREN) {
          // A record's one positional field keeps its comma, `(a,)`.
          keep = top === DT_OPEN_RECORD;
        } else if (nextKind === T_RBRACKET || nextKind === T_RBRACE || (nextKind === T_SEMI && top === DT_OPEN_ENUM)) {
          keep = false;
        }
      } else {
        if (top === DT_OPEN_ENUM && nextKind === T_RBRACE) {
          keep = false;
        }
        if (this.enumAt === depth) {
          this.enumAt = -1;
        }
      }
    } else if (k === T_IDENT) {
      if (t.kwAt(i) === K_ENUM) {
        this.enumAt = depth;
      }
    } else if (k === T_LPAREN) {
      // The brackets.
      const recs = this.recs;
      const p = this.parens;
      open.push(p >= 0 && p < recs.length && recs[p] ? DT_OPEN_RECORD : DT_OPEN_PAREN);
      this.parens = add32(p, 1);
    } else if (k === T_LBRACKET) {
      open.push(DT_OPEN_BRACKET);
    } else if (k === T_LBRACE || k === T_INTERP_EXPR) {
      if (k === T_LBRACE && this.enumAt === depth) {
        open.push(DT_OPEN_ENUM);
        this.enumAt = -1;
      } else {
        open.push(DT_OPEN_BRACE);
      }
    } else if (k === T_RPAREN || k === T_RBRACKET || k === T_RBRACE) {
      if (open.length > 0) {
        open.pop();
      }
    }
    return keep;
  }

  /**
   * The end of the run of `>`s that starts at the kept token `g`: the
   * tokens after it that are `>`s with no comment before them. Walks past
   * them (no allowance looks at a `>`).
   */
  gtRun(g: i32): i32 {
    const t = this.t;
    const kind = t.kind;
    const cCount = t.cCount;
    const count = t.count;
    let j = add32(g, 1);
    while (j >= 0 && j < count && j < kind.length && j < cCount.length && dtIsGt(kind[j]) && cCount[j] === 0) {
      j++;
    }
    this.i = j;
    return j;
  }
}

/** Whether tokens `[a0, a1)` of `a`, run together, are the bytes of tokens `[b0, b1)` of `b`, run together. */
const dtSameTokenBytes = (a: DtTokens, a0: i32, a1: i32, b: DtTokens, b0: i32, b1: i32): boolean => {
  const as = a.src;
  const bs = b.src;
  const ast = a.start;
  const aen = a.end;
  const bst = b.start;
  const ben = b.end;
  if (a0 < 0 || a1 > ast.length || a1 > aen.length || b0 < 0 || b1 > bst.length || b1 > ben.length) {
    fault();
    return false;
  }
  let ta = a0;
  let tb = b0;
  let pa = a0 < a1 && a0 < ast.length ? ast[a0] : 0;
  let pb = b0 < b1 && b0 < bst.length ? bst[b0] : 0;
  while (true) {
    while (ta < a1 && ta < aen.length && pa >= aen[ta]) {
      ta++;
      pa = ta < a1 && ta < ast.length ? ast[ta] : 0;
    }
    while (tb < b1 && tb < ben.length && pb >= ben[tb]) {
      tb++;
      pb = tb < b1 && tb < bst.length ? bst[tb] : 0;
    }
    if (ta >= a1 || tb >= b1) {
      return ta >= a1 && tb >= b1;
    }
    if (pa < 0 || pa >= as.length || pb < 0 || pb >= bs.length) {
      fault();
      return false;
    }
    if (as[pa] !== bs[pb]) {
      return false;
    }
    pa = pa + 1;
    pb = pb + 1;
  }
};

/**
 * Whether token `x` of `a` and token `y` of `b` are the same: the same bytes,
 * or strings of the same value (dtSameStringValue).
 */
const dtSameToken = (a: DtTokens, x: i32, b: DtTokens, y: i32): boolean =>
  dtSameTokenText(a, x, b, y) ||
  (a.kindAt(x) === T_STRING && b.kindAt(y) === T_STRING && dtSameStringValue(a, x, b, y));

/** Whether token `x` of `a` and token `y` of `b` are the same bytes. */
const dtSameTokenText = (a: DtTokens, x: i32, b: DtTokens, y: i32): boolean => {
  const as = a.src;
  const bs = b.src;
  const xa = a.startAt(x);
  const xe = a.endAt(x);
  const ya = b.startAt(y);
  const ye = b.endAt(y);
  if (sub32(xe, xa) !== sub32(ye, ya)) {
    return false;
  }
  let i = xa;
  let j = ya;
  while (i >= 0 && i < xe && i < as.length && j >= 0 && j < bs.length) {
    if (as[i] !== bs[j]) {
      return false;
    }
    i = i + 1;
    j = j + 1;
  }
  return i >= xe;
};

/**
 * Whether the token `x` of `t` holds a byte dart_style's check of its own
 * output does not skip: anything but whitespace, `,`, `[`, `]`, `{`, `}`
 * and `;`. A comment may move across a token that holds none, as that
 * check lets it.
 */
const dtIsAnchor = (t: DtTokens, x: i32): boolean => {
  const src = t.src;
  const e = t.endAt(x);
  let i = t.startAt(x);
  while (i >= 0 && i < e && i < src.length) {
    const c = toI32(src[i]);
    if (c === 44 || c === 91 || c === 93 || c === 123 || c === 125 || c === 59) {
      i = i + 1;
      continue;
    }
    if (c > 32 && c < 0x80) {
      return true;
    }
    const k = dtWsLen(src, i, e);
    if (k <= 0) {
      return true;
    }
    i = add32(i, k);
  }
  return false;
};

/** A walk over the bytes of a file's comments `[c, c1)` that are not whitespace. */
class DtCommentBytes {
  t: DtTokens;
  c: i32;
  c1: i32;
  p: i32 = 0;
  // The end of comment `c`, once next has found a byte in it.
  e: i32 = 0;
  constructor(t: DtTokens, c0: i32, c1: i32) {
    this.t = t;
    this.c = c0;
    this.c1 = c1;
  }

  /** Walks to the next byte that is not whitespace, from `p` on, and answers its index; -1 past the last comment. */
  next(): i32 {
    const t = this.t;
    const src = t.src;
    const cs = t.cStart;
    const ce = t.cEnd;
    const c1 = this.c1;
    let c = this.c;
    let p = this.p;
    let e = 0;
    while (c >= 0 && c < c1 && c < cs.length && c < ce.length) {
      e = ce[c];
      if (p < cs[c]) {
        p = cs[c];
      }
      if (p >= e) {
        c++;
        continue;
      }
      if (p >= 0 && p < src.length) {
        const b = toI32(src[p]);
        if (b < 0x80 && !((b >= 9 && b <= 13) || b === 32)) {
          break;
        }
      }
      const k = dtWsLen(src, p, e);
      if (k <= 0) {
        break;
      }
      p = add32(p, k);
    }
    this.c = c;
    this.p = p;
    this.e = e;
    return c >= 0 && c < c1 ? p : -1;
  }
}

/**
 * Whether comments `[a0, a1)` of `a` and `[b0, b1)` of `b` hold the same
 * text once whitespace is set aside, `//` and `/*` included, wherever one
 * comment ends and the next starts.
 */
const dtSameComments = (a: DtTokens, a0: i32, a1: i32, b: DtTokens, b0: i32, b1: i32): boolean => {
  if (a0 >= a1 && b0 >= b1) {
    return true;
  }
  const as = a.src;
  const bs = b.src;
  const wa = new DtCommentBytes(a, a0, a1);
  const wb = new DtCommentBytes(b, b0, b1);
  while (true) {
    const pa = wa.next();
    const pb = wb.next();
    if (pa < 0 || pb < 0) {
      return pa < 0 && pb < 0;
    }
    if (pa >= as.length || pb >= bs.length) {
      fault();
      return false;
    }
    if (as[pa] !== bs[pb]) {
      return false;
    }
    // The bytes after, while both are the same ASCII byte and not
    // whitespace, inside both comments: what next would find one by one.
    let i = pa + 1;
    let j = pb + 1;
    const ea = wa.e;
    const eb = wb.e;
    while (i < ea && j < eb && i < as.length && j < bs.length) {
      const c = toI32(as[i]);
      if (c !== toI32(bs[j]) || c >= 0x80 || c <= 32) {
        break;
      }
      i = i + 1;
      j = j + 1;
    }
    wa.p = i;
    wb.p = j;
  }
};

/**
 * Whether DtCodeWalk.step has nothing to note for a token of kind `k` and
 * keyword `kw`, and keeps it: not a bracket, `,` or `;`, and not `enum`.
 */
const dtPlain = (k: i32, kw: i32): boolean =>
  k !== T_INTERP_EXPR && (k < T_LPAREN || k > T_COMMA) && !(k === T_IDENT && kw === K_ENUM);

/**
 * Walks `wa` and `wb` past the tokens they start with that are the same on
 * both sides, after no comment, and not BOF, EOF or a `>`: what dtSameCode
 * would do one by one, with no comment waiting to be compared. Where one
 * side keeps such a token and the other does not (a trailing comma), the
 * one kept waits in its walk's `pend`.
 */
const dtSkipSame = (wa: DtCodeWalk, wb: DtCodeWalk): void => {
  const a = wa.t;
  const b = wb.t;
  const as = a.src;
  const ak = a.kind;
  const akw = a.kw;
  const acc = a.cCount;
  const ast = a.start;
  const aen = a.end;
  const an = a.count;
  const bs = b.src;
  const bk = b.kind;
  const bkw = b.kw;
  const bcc = b.cCount;
  const bst = b.start;
  const ben = b.end;
  const bn = b.count;
  let i = wa.i;
  let j = wb.i;
  while (true) {
    // Again after each step, which may grow or shrink arrays as far as the
    // compiler can tell.
    if (
      i < 0 ||
      an > ak.length ||
      an > akw.length ||
      an > acc.length ||
      an > ast.length ||
      an > aen.length ||
      j < 0 ||
      bn > bk.length ||
      bn > bkw.length ||
      bn > bcc.length ||
      bn > bst.length ||
      bn > ben.length
    ) {
      break;
    }
    // The same plain tokens, up to one that is not plain (`k`) or differs.
    let k = T_EOF;
    while (i < an && j < bn) {
      const ki = ak[i];
      if (ki !== bk[j] || ki === T_BOF || ki === T_EOF || acc[i] !== 0 || bcc[j] !== 0 || dtIsGt(ki)) {
        break;
      }
      const x1 = aen[i];
      let p = ast[i];
      let q = bst[j];
      if (p < 0 || q < 0 || x1 > as.length || sub32(x1, p) !== sub32(ben[j], q)) {
        break;
      }
      while (p < x1 && q < bs.length && as[p] === bs[q]) {
        p = p + 1;
        q = q + 1;
      }
      if (p < x1) {
        break;
      }
      if (!dtPlain(ki, akw[i]) || !dtPlain(ki, bkw[j])) {
        k = ki;
        break;
      }
      i = i + 1;
      j = j + 1;
    }
    if (k === T_EOF) {
      break;
    }
    const keepA = wa.step(i, k);
    const keepB = wb.step(j, k);
    if (keepA !== keepB) {
      if (keepA) {
        wa.pend = i;
      } else {
        wb.pend = j;
      }
    }
    i = add32(i, 1);
    j = add32(j, 1);
    if (keepA !== keepB) {
      break;
    }
  }
  wa.i = i;
  wb.i = j;
};

/**
 * Whether the scanned `a` and `b` hold the same code (see the top of this
 * file): the same tokens in the same order once the allowances are made, a
 * run of `>`s counting as one, and before each token dart_style's check
 * cannot skip, the same comment text since the last. `recs` is `a`'s
 * dtOneFieldRecords.
 */
export const dtSameCode = (a: DtTokens, b: DtTokens, recs: boolean[]): boolean => {
  const wa = new DtCodeWalk(a, recs);
  const wb = new DtCodeWalk(b, recs);
  while (true) {
    if (wa.cDone === wa.cSeen && wb.cDone === wb.cSeen && wa.pend < 0 && wb.pend < 0) {
      dtSkipSame(wa, wb);
    }
    const x = wa.next();
    const y = wb.next();
    if (x < 0 || y < 0) {
      return false;
    }
    const kx = a.kindAt(x);
    const ky = b.kindAt(y);
    let anchor = true;
    if (kx === T_EOF || ky === T_EOF) {
      if (kx !== ky) {
        return false;
      }
    } else if (dtIsGt(kx) || dtIsGt(ky)) {
      if (!dtIsGt(kx) || !dtIsGt(ky)) {
        return false;
      }
      const xe = wa.gtRun(x);
      const ye = wb.gtRun(y);
      if (!dtSameTokenBytes(a, x, xe, b, y, ye)) {
        return false;
      }
    } else {
      if (!dtSameToken(a, x, b, y)) {
        return false;
      }
      anchor = dtIsAnchor(a, x);
    }
    if (anchor) {
      if (!dtSameComments(a, wa.cDone, wa.cSeen, b, wb.cDone, wb.cSeen)) {
        return false;
      }
      wa.cDone = wa.cSeen;
      wb.cDone = wb.cSeen;
    }
    if (kx === T_EOF) {
      return true;
    }
  }
};
