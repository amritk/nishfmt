// Whether a Dart formatting run kept the code.
//
// dart_style checks its own output: DartFormatter.formatSource throws
// UnexpectedOutputException when the output differs from the input in more
// than whitespace, commas, `[`, `]`, `{`, `}` and `;` (string_compare.dart's
// equalIgnoringWhitespace, ported here as dtEqualIgnoringWhitespace), and
// dart format writes nothing for such a file. Where dart_style drops a token
// its tree has no place for (a `late` before `factory`, say), nishfmt keeps
// it, so nishfmt's output passes that check: one that fails it is a nishfmt
// bug, and formatDart faults.
//
// That check ignores every comma, bracket, brace and semicolon, so it would
// pass a run that dropped them. dtCodePrint is the stricter net: the input
// and the output, scanned, must hold the same tokens in the same order, and
// the same comment text in the same order once whitespace is set aside. A
// run that differs is a nishfmt bug: formatDart faults, and the file is
// reported as a formatter fault and left untouched. What dart format
// changes by design is left out of the print, all of it in dtCodePrint:
//
// - a trailing comma, which the tall style adds and removes: a `,` before
//   `)`, `]` or `}`, or before the `;` that ends an enum's values (the last
//   value's comma, which goes when members follow). A one-element record
//   keeps its comma: in `(a,)` after anything but a name, a `)`, `]`, `>`
//   or `!` (a call's arguments or a declaration's parameters), and before
//   anything but `{`, `=>`, `async` or `sync` (a function expression's
//   parameters), the comma stays in the print, unless the element is
//   named (`(a: 1,)`).
// - the `;` that ends an enum's values when no member follows, which the
//   tall style removes.
// - whitespace in a comment (dart_style re-indents a comment and trims the
//   whitespace at the end of its lines), and where one comment ends and the
//   next starts (`//` and `/*` stay in the text): the analyzer ends a `//`
//   comment at a bare `\r` but starts no line there, so dart_style writes
//   `// a\r// b` as one line.
// - how `>`s part: the scanner splits a `>>` that closes two angle brackets
//   only where it can tell, the parser splits the rest, and `> >` is two
//   tokens, so a run of them counts as one.
//
// Ported in part (dtEqualIgnoringWhitespace) from dart_style 3.1.14-wip at
// 5a9534fad9ff, the commit Dart SDK 3.14.1 pins (BSD-3-Clause, Copyright the
// Dart project authors).

import { add32, sliceU8s } from "../core/arr";
import { fault } from "../core/fault";
import { Out } from "../core/out";
import { DtTokens, dtScan } from "./scanner";
import {
  K_ASSERT,
  K_ASYNC,
  K_AWAIT,
  K_ENUM,
  K_LAST_RESERVED,
  K_NONE,
  K_SUPER,
  K_SYNC,
  K_THIS,
  K_YIELD,
  T_ARROW,
  T_BANG,
  T_BOF,
  T_COLON,
  T_COMMA,
  T_EOF,
  T_GE,
  T_GT,
  T_IDENT,
  T_INTERP_EXPR,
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

/** `_isWhitespace`'s length at `src[i]`: dtWsLen, or 1 for `,`, `[`, `]`, `{`, `}` and `;`. */
const dtLooseWsLen = (src: u8[], i: i32, e: i32): i32 => {
  if (i >= 0 && i < e && i < src.length) {
    const c = toI32(src[i]);
    if (c === 44 || c === 91 || c === 93 || c === 123 || c === 125 || c === 59) {
      return 1;
    }
  }
  return dtWsLen(src, i, e);
};

/** The index of the first byte at or after `i` that `_isWhitespace` does not take, or `e`. */
const dtSkipLooseWs = (src: u8[], i0: i32, e: i32): i32 => {
  let i = i0;
  while (i < e) {
    const k = dtLooseWsLen(src, i, e);
    if (k <= 0) {
      return i;
    }
    i = add32(i, k);
  }
  return e;
};

/**
 * string_compare.dart's equalIgnoringWhitespace over `a[0, an)` and
 * `b[0, bn)`: the same characters once whitespace, `,`, `[`, `]`, `{`, `}`
 * and `;` are skipped. (It compares UTF-16 code units; on UTF-8 bytes, with
 * whole code points skipped, the answer is the same.)
 */
export const dtEqualIgnoringWhitespace = (a: u8[], an: i32, b: u8[], bn: i32): boolean => {
  if (an < 0 || an > a.length || bn < 0 || bn > b.length) {
    fault();
    return false;
  }
  let i1 = 0;
  let i2 = 0;
  while (true) {
    i1 = dtSkipLooseWs(a, i1, an);
    i2 = dtSkipLooseWs(b, i2, bn);
    if (i1 >= an || i2 >= bn) {
      return i1 >= an === i2 >= bn;
    }
    if (i1 < 0 || i1 >= a.length || i2 < 0 || i2 >= b.length) {
      fault();
      return false;
    }
    if (a[i1] !== b[i2]) {
      return false;
    }
    i1 = i1 + 1;
    i2 = i2 + 1;
  }
};

/**
 * Whether dart format may change a string literal's value by rewriting a
 * line break in it: TextPiece.append (the tall style) and
 * SourceVisitor._writeStringLiteral (the short style) split a string's
 * lexeme at each `\r\n`, `\r` and `\n` and write the file's line ending
 * (`crlf`) at each split. (Inside `// dart format off` the text is copied
 * as written.) formatDart then puts the strings back as written,
 * dtRestoreStrings.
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
    let j = start[i];
    while (j >= 0 && j < e && j < src.length) {
      const c = toI32(src[j]);
      j = j + 1;
      if (c === 13) {
        if (j < e && j < src.length && toI32(src[j]) === 10) {
          if (!crlf) {
            return true;
          }
          j = j + 1;
        } else {
          return true;
        }
      } else if (c === 10 && crlf) {
        return true;
      }
    }
  }
  return false;
};

/**
 * Writes each string literal of the output in `out` as it is written in the
 * input, scanned as `before`: dart_style lays a multi-line string out by its
 * lines, which the port follows, and writes the file's line ending between
 * them; nishfmt keeps the line breaks the string holds, which are part of
 * its value. Answers false when the output's strings do not pair with the
 * input's one for one.
 */
export const dtRestoreStrings = (before: DtTokens, out: Out): boolean => {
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
    out.range(text, from, a0);
    out.range(src, b0, b1);
    from = a1;
    j++;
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

/** FNV-1a's 64-bit offset basis, 0xcbf29ce484222325. */
const dtFnvOffset = (): u64 => {
  const hi: u64 = 3421674724;
  const lo: u64 = 2216829733;
  return (hi << toU64(32)) | lo;
};

/** FNV-1a's 64-bit prime. */
const dtFnvPrime = (): u64 => 1099511628211;

const dtFnvByte = (h: u64, b: i32): u64 => (h ^ toU64(b & 255)) * dtFnvPrime();

/**
 * The code of a scanned file: its tokens, and its comments' text as one
 * stream, `//` and `/*` included, each hashed in order.
 */
export class DtCodePrint {
  code: u64 = 0;
  nCode: i32 = 0;
  com: u64 = 0;
  constructor() {}
}

/** Whether two prints are of the same code. */
export const dtSameCode = (a: DtCodePrint, b: DtCodePrint): boolean =>
  a.code === b.code && a.nCode === b.nCode && a.com === b.com;

/** A token that may close angle brackets: a `>`, alone or with others. */
const dtIsGt = (k: i32): boolean =>
  k === T_GT || k === T_SHR || k === T_USHR || k === T_GE || k === T_SHR_EQ || k === T_USHR_EQ;

/**
 * Whether a `(` after the token of kind `k` and keyword `kw` may open a
 * record, whose one element keeps its trailing comma, rather than a call's
 * arguments or a declaration's parameters, whose trailing comma the tall
 * style may add or remove.
 */
const dtRecordContext = (k: i32, kw: i32): boolean => {
  if (k === T_IDENT) {
    if (kw === K_NONE || kw === K_ASSERT || kw === K_SUPER || kw === K_THIS) {
      return false;
    }
    // A built-in identifier names a method or a type; `await` and `yield` start an operand.
    return kw <= K_LAST_RESERVED || kw === K_AWAIT || kw === K_YIELD;
  }
  return !(k === T_RPAREN || k === T_RBRACKET || k === T_BANG || dtIsGt(k));
};

// What each open bracket is, on dtCodePrint's stack.
const DT_OPEN_PAREN: i32 = 0;
const DT_OPEN_BRACKET: i32 = 1;
const DT_OPEN_BRACE: i32 = 2;
const DT_OPEN_ENUM: i32 = 3; // an enum declaration's body
const DT_OPEN_RECORD: i32 = 4; // a `(` that may open a record

/** Hashes bytes `[a, e)` of `src` into `h`, leaving out whitespace when `dropWs`. */
const dtHashRange = (h0: u64, src: u8[], a: i32, e: i32, dropWs: boolean): u64 => {
  let h = h0;
  let i = a < 0 ? 0 : a;
  while (i >= 0 && i < e && i < src.length) {
    if (dropWs) {
      const k = dtWsLen(src, i, e);
      if (k > 0) {
        i = add32(i, k);
        continue;
      }
    }
    h = dtFnvByte(h, toI32(src[i]));
    i = i + 1;
  }
  return h;
};

/**
 * Prints the code of the scanned `t` into `p`. The allowances, what dart
 * format may change without changing the code, are made here (see the top
 * of this file).
 */
export const dtCodePrint = (t: DtTokens, p: DtCodePrint): void => {
  const src = t.src;
  const kind = t.kind;
  const kws = t.kw;
  const start = t.start;
  const end = t.end;
  const cFirst = t.cFirst;
  const cCount = t.cCount;
  const cStart = t.cStart;
  const cEnd = t.cEnd;
  const count = t.count;
  if (
    count > kind.length ||
    count > kws.length ||
    count > start.length ||
    count > end.length ||
    count > cFirst.length ||
    count > cCount.length
  ) {
    fault();
    return;
  }
  let code = dtFnvOffset();
  let com = dtFnvOffset();
  let nCode = 0;
  // The open brackets: what each is, and for a `(` the commas in it so far.
  const open: i32[] = [];
  const commas: i32[] = [];
  const openAt: i32[] = [];
  // After `enum`, until its body opens at the same depth.
  let enumAt = -1;
  let prevGt = false;
  for (let i = 0; i < count && i < kind.length && i < kws.length && i < start.length && i < end.length; i++) {
    // The comments before the token, EOF's included.
    if (i < cFirst.length && i < cCount.length) {
      const c0 = cFirst[i];
      const cn = cCount[i];
      for (let j = 0; j < cn && j < 1000000; j++) {
        const c = add32(c0, j);
        if (c < 0 || c >= cStart.length || c >= cEnd.length) {
          fault();
          return;
        }
        com = dtHashRange(com, src, cStart[c], cEnd[c], true);
      }
    }
    const k = kind[i];
    if (k === T_BOF || k === T_EOF) {
      continue;
    }
    const kw = kws[i];
    const nextKind = add32(i, 1) < count ? t.kindAt(add32(i, 1)) : T_EOF;
    const depth = toI32(open.length);
    const top = depth > 0 && depth - 1 < open.length ? open[depth - 1] : -1;
    let keep = true;
    if (k === T_COMMA) {
      // Whether the group's first element is named, `(name: e`.
      let named = false;
      if (top === DT_OPEN_PAREN || top === DT_OPEN_RECORD) {
        const d = depth - 1;
        if (d >= 0 && d < commas.length && d < openAt.length) {
          commas[d] = add32(commas[d], 1);
          const o = openAt[d];
          named = t.kindAt(add32(o, 1)) === T_IDENT && t.kindAt(add32(o, 2)) === T_COLON;
        }
      }
      if (nextKind === T_RPAREN) {
        // A record's one element keeps its comma: `(a,)`, but for a
        // function expression's parameters, `(a,) {`, `=>`, `async`, `sync`.
        const d = depth - 1;
        const one = top === DT_OPEN_RECORD && d >= 0 && d < commas.length && commas[d] === 1 && !named;
        const i2 = add32(i, 2);
        const after = i2 < count ? t.kindAt(i2) : T_EOF;
        const afterKw = i2 < count ? t.kwAt(i2) : K_NONE;
        const fn = after === T_LBRACE || after === T_ARROW || afterKw === K_ASYNC || afterKw === K_SYNC;
        keep = one && !fn;
      } else if (nextKind === T_RBRACKET || nextKind === T_RBRACE || (nextKind === T_SEMI && top === DT_OPEN_ENUM)) {
        keep = false;
      }
    } else if (k === T_SEMI) {
      if (top === DT_OPEN_ENUM && nextKind === T_RBRACE) {
        keep = false;
      }
      if (enumAt === depth) {
        enumAt = -1;
      }
    } else if (k === T_IDENT && kw === K_ENUM) {
      enumAt = depth;
    }
    // The brackets.
    if (k === T_LPAREN) {
      const pk = i > 0 && i - 1 < kind.length ? kind[i - 1] : T_BOF;
      const pkw = i > 0 && i - 1 < kws.length ? kws[i - 1] : K_NONE;
      open.push(dtRecordContext(pk, pkw) ? DT_OPEN_RECORD : DT_OPEN_PAREN);
      commas.push(0);
      openAt.push(i);
    } else if (k === T_LBRACKET) {
      open.push(DT_OPEN_BRACKET);
      commas.push(0);
      openAt.push(i);
    } else if (k === T_LBRACE || k === T_INTERP_EXPR) {
      if (k === T_LBRACE && enumAt === depth) {
        open.push(DT_OPEN_ENUM);
        enumAt = -1;
      } else {
        open.push(DT_OPEN_BRACE);
      }
      commas.push(0);
      openAt.push(i);
    } else if (k === T_RPAREN || k === T_RBRACKET || k === T_RBRACE) {
      if (open.length > 0) {
        open.pop();
      }
      if (commas.length > 0) {
        commas.pop();
      }
      if (openAt.length > 0) {
        openAt.pop();
      }
    }
    if (!keep) {
      continue;
    }
    if (i >= start.length || i >= end.length) {
      fault();
      return;
    }
    const a = start[i];
    const e = end[i];
    // A run of `>`s counts as one token, however the scanner and the
    // parser parted it.
    const gt = dtIsGt(k);
    if (!(gt && prevGt)) {
      code = dtFnvByte(code, 1);
      nCode = add32(nCode, 1);
    }
    prevGt = gt;
    code = dtHashRange(code, src, a, e, false);
  }
  p.code = code;
  p.nCode = nCode;
  p.com = com;
};
