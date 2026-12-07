// Whether a C# formatting run kept the code: CSharpier's own validation,
// ported as a backstop. Where CSharpier is known to write changed code (it
// reports "Failed formatting validation", then writes the file anyway),
// nishfmt keeps the code (tools/csharp/NOTES.md, "Keeping the code"); a file
// this finds changed is a nishfmt bug, which formatCSharp reports as a
// formatter fault.
//
// After CSharpier 1.4.0 (MIT License, Copyright (c) 2021 Bela VanderVoort):
// SyntaxNodeComparer.cs, its generated node walk (SyntaxNodeComparerGenerator.cs)
// and DisabledTextComparer.cs. CSharpier parses the input and the output and
// walks both trees; nishfmt lexes the output only and walks the two token
// streams side by side, the input's tree marking where an allowance applies.
// formatCSharp runs it on the whole run, without symbols as CSharpier does,
// and on each symbol set's pass, whose code the first sees as disabled text.
//
// The allowances, all of them here (tools/csharp/NOTES.md names a guard case
// for each):
//
// - whitespace and line breaks are not compared, nor whether a comment is a
//   token's trailing or the next one's leading trivia;
// - a comment is compared line by line, each line trimmed (CompareComment);
//   a directive by its text, trimmed at the end; disabled text squashed
//   (DisabledTextComparer.Squash: spaces kept only between words, a comma
//   before `}` or `]` dropped, and, nishfmt's own, one with only comments
//   between it and the `}` or `]`), and not at all once a pass sorted a
//   modifier list (ReorderedModifiers) or, nishfmt's own, a symbol set's pass
//   a list of usings (formatCSharp then compares the first pass's output);
// - a token by its text without `\r` (ValueText.Replace("\r", "")); a
//   multi-line raw string, and the text of a multi-line interpolated raw
//   string, by Roslyn's value, its indentation taken off; the end of an
//   interpolated raw string by whether its first char is whitespace;
// - a list's last separator, after its last element, may be added, dropped
//   or turned from `;` into `,` (CompareSeparators skips it);
// - a modifier list is compared as a multiset, with its comments
//   (CompareModifierLists sorts it);
// - a list of using directives is compared as a multiset of directives, each
//   with the #if branches it is in, and the trivia from the first directive's
//   leading trivia to the next token's as another multiset
//   (CompareUsingDirectives sorts the directives; CSharpier moves an #if
//   group of them as one).
//
// And a check of nishfmt's own: tokens the parser joined into one operator
// (`>` `>` into `>>`) must still touch.

import { add32, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import {
  F_CompilationUnit_Usings,
  F_FileScopedNamespaceDeclaration_Usings,
  F_NamespaceDeclaration_Usings,
  K_CompilationUnit,
  K_DisabledTextTrivia,
  K_ElifDirectiveTrivia,
  K_ElseDirectiveTrivia,
  K_EndIfDirectiveTrivia,
  K_EndOfLineTrivia,
  K_FileScopedNamespaceDeclaration,
  K_IfDirectiveTrivia,
  K_InterpolatedMultiLineRawStringStartToken,
  K_InterpolatedRawStringEndToken,
  K_InterpolatedSingleLineRawStringStartToken,
  K_InterpolatedStringEndToken,
  K_InterpolatedStringStartToken,
  K_InterpolatedStringTextToken,
  K_InterpolatedVerbatimStringStartToken,
  K_MultiLineCommentTrivia,
  K_MultiLineDocumentationCommentTrivia,
  K_MultiLineRawStringLiteralToken,
  K_NamespaceDeclaration,
  K_SingleLineCommentTrivia,
  K_SingleLineDocumentationCommentTrivia,
  K_WhitespaceTrivia,
  Y_ImplicitArrayCreationExpression,
  csKindType,
  csTypeShape,
} from "./kinds";
import { CsLexer, csCodePoint, csZeroI32s } from "./lexer";
import { CsBuf, csIsTrimByteAt, csRawValueOf, cswRawIndentEnd, cswRawIndentStart, cswTrimTrimEnd } from "./print";
import { CsTree } from "./tree";

// Token marks from the input's tree.
const CSX_TRAIL: i32 = 1; // a list's last separator, after its last element
const CSX_INSERT: i32 = 2; // the token after a list's last element, with no separator between
const CSX_MODS: i32 = 4; // the first of a modifier list (its length in reg)
const CSX_USINGS: i32 = 8; // the first token of a list of using directives (their count in reg)
const CSX_GLUED: i32 = 16; // joined by the parser with the token after it

/** FNV-1a's 64-bit offset basis, 0xcbf29ce484222325. */
const csxFnvOffset = (): u64 => {
  const hi: u64 = 3421674724;
  const lo: u64 = 2216829733;
  return (hi << toU64(32)) | lo;
};

const csxFnvPrime = (): u64 => 1099511628211;

const csxByte = (h: u64, b: i32): u64 => (h ^ toU64(b & 255)) * csxFnvPrime();

/** A second hash of an item's hash, so that a multiset is two sums. */
const csxMix = (h: u64): u64 => {
  const hi: u64 = 3210233709;
  const lo: u64 = 484763065;
  let x = h ^ (h >> toU64(29));
  x = x * ((hi << toU64(32)) | lo);
  return x ^ (x >> toU64(32));
};

/** A multiset of hashes. */
class CsxBag {
  n: i32 = 0;
  sum: u64 = 0;
  mix: u64 = 0;
  add(h: u64): void {
    this.n = add32(this.n, 1);
    this.sum = this.sum + h;
    this.mix = this.mix + csxMix(h);
  }
  same(o: CsxBag): boolean {
    return this.n === o.n && this.sum === o.sum && this.mix === o.mix;
  }
}

/** One side of the comparison: a lexed file. */
class CsxSide {
  lx: CsLexer;
  src: u8[];
  nt: i32;
  // For each text token of a multi-line interpolated raw string, its string's
  // end token; -1 elsewhere. Empty when the file has none.
  rawEnd: i32[];
  buf: CsBuf;
  skipDisabled: boolean;
  // the lexer's columns, read in place by the walk
  kind: i32[];
  start: i32[];
  end: i32[];
  l0: i32[];
  l1: i32[];
  t0: i32[];
  t1: i32[];
  trKind: i32[];
  trStart: i32[];
  trTextEnd: i32[];
  constructor(lx: CsLexer, nt: i32, skipDisabled: boolean) {
    this.skipDisabled = skipDisabled;
    this.lx = lx;
    this.src = lx.src;
    this.nt = nt;
    this.rawEnd = csxRawEnds(lx, nt);
    this.buf = new CsBuf(256);
    this.kind = lx.kind;
    this.start = lx.start;
    this.end = lx.end;
    this.l0 = lx.l0;
    this.l1 = lx.l1;
    this.t0 = lx.t0;
    this.t1 = lx.t1;
    this.trKind = lx.trKind;
    this.trStart = lx.trStart;
    this.trTextEnd = lx.trTextEnd;
  }
}

/**
 * The trivia between two compared tokens that the comparer compares, by
 * index: what the walk once hashed as it went, kept so that two gaps whose
 * trivia have the same kinds and bytes compare without hashing them.
 */
class CsxGap {
  ix: i32[] = [];
  n: i32 = 0;
  constructor() {}
  /** Adds S's trivia [a, b), but for what csxTrivia does not compare. */
  add(S: CsxSide, a: i32, b: i32): void {
    const kinds = S.trKind;
    if (a < 0 || b > kinds.length) {
      if (a < b) {
        fault();
      }
      return;
    }
    const skip = S.skipDisabled;
    for (let i = a; i < b && i < kinds.length; i++) {
      const k = kinds[i];
      if (k === K_WhitespaceTrivia || k === K_EndOfLineTrivia || (skip && k === K_DisabledTextTrivia)) {
        continue;
      }
      const ix = this.ix;
      const n = this.n;
      if (n >= 0 && n < ix.length) {
        ix[n] = i;
      } else if (n === ix.length) {
        ix.push(i);
      } else {
        fault();
        return;
      }
      this.n = add32(n, 1);
    }
  }
  /** Adds token t's leading trivia. */
  lead(S: CsxSide, t: i32): void {
    const l0 = S.l0;
    const l1 = S.l1;
    if (t >= 0 && t < l0.length && t < l1.length) {
      this.add(S, l0[t], l1[t]);
    } else {
      fault();
    }
  }
  /** Adds token t's trailing trivia. */
  trail(S: CsxSide, t: i32): void {
    const t0 = S.t0;
    const t1 = S.t1;
    if (t >= 0 && t < t0.length && t < t1.length) {
      this.add(S, t0[t], t1[t]);
    } else {
      fault();
    }
  }
  /** The hash the walk once folded over these trivia. */
  hash(S: CsxSide): u64 {
    let h = csxFnvOffset();
    const ix = this.ix;
    for (let k = 0; k < this.n && k < ix.length; k++) {
      h = csxTrivia(S, h, ix[k]);
    }
    return h;
  }
}

/** Whether gaps a (of I) and b (of O) hold the same trivia, as the comparer compares them. */
const csxSameGap = (I: CsxSide, a: CsxGap, O: CsxSide, b: CsxGap): boolean => {
  const n = a.n;
  if (n === 0 && b.n === 0) {
    return true;
  }
  if (n === b.n) {
    // trivia by trivia: the same kinds and bytes compare the same, and so do
    // comments with the same lines, or other trivia that hash the same; the
    // hashes of the whole gaps decide the rest
    const off = csxFnvOffset();
    const ax = a.ix;
    const bx = b.ix;
    const ik = I.trKind;
    const is = I.trStart;
    const ie = I.trTextEnd;
    const ok = O.trKind;
    const os = O.trStart;
    const oe = O.trTextEnd;
    let k = 0;
    while (k < n && k < ax.length && k < bx.length) {
      const x = ax[k];
      const y = bx[k];
      if (x < 0 || x >= ik.length || x >= is.length || x >= ie.length) {
        break;
      }
      if (y < 0 || y >= ok.length || y >= os.length || y >= oe.length) {
        break;
      }
      const kx = ik[x];
      if (kx !== ok[y]) {
        break;
      }
      const xa = is[x];
      const xb = ie[x];
      const ya = os[y];
      const yb = oe[y];
      if (!csxSameBytes(I.src, xa, xb, O.src, ya, yb)) {
        if (csxIsComment(kx)) {
          if (!csxSameComment(I.src, xa, xb, O.src, ya, yb)) {
            break;
          }
        } else if (kx === K_DisabledTextTrivia) {
          // Squash reads \r\n as it reads \n
          if (!csxSameButCr(I.src, xa, xb, O.src, ya, yb)) {
            const ib = I.buf;
            const ob = O.buf;
            csxSquash(I.src, xa, xb, ib);
            csxSquash(O.src, ya, yb, ob);
            if (!csxSameBytes(ib.buf, 0, ib.n, ob.buf, 0, ob.n)) {
              break;
            }
          }
        } else if (csxTrivia(I, off, x) !== csxTrivia(O, off, y)) {
          break;
        }
      }
      k++;
    }
    if (k >= n) {
      return true;
    }
  }
  return a.hash(I) === b.hash(O);
};

/** Whether x[x0, x1) and y[y0, y1) are the same once each \r\n is read as \n. */
const csxSameButCr = (x: u8[], x0: i32, x1: i32, y: u8[], y0: i32, y1: i32): boolean => {
  if (x0 < 0 || y0 < 0 || x1 > x.length || y1 > y.length) {
    return false;
  }
  let i = x0;
  let j = y0;
  while (i >= 0 && j >= 0 && i < x1 && j < y1 && i < x.length && j < y.length) {
    let a = toI32(x[i]);
    let b = toI32(y[j]);
    if (a === 13 && i + 1 < x1 && i + 1 < x.length && toI32(x[i + 1]) === 10) {
      i++;
      a = 10;
    }
    if (b === 13 && j + 1 < y1 && j + 1 < y.length && toI32(y[j + 1]) === 10) {
      j++;
      b = 10;
    }
    if (a !== b) {
      return false;
    }
    i = add32(i, 1);
    j = add32(j, 1);
  }
  return i >= x1 && j >= y1;
};

/** Whether x[x0, x1) and y[y0, y1) are the same bytes. */
const csxSameBytes = (x: u8[], x0: i32, x1: i32, y: u8[], y0: i32, y1: i32): boolean => {
  if (x0 < 0 || y0 < 0 || x1 > x.length || y1 > y.length || sub32(x1, x0) !== sub32(y1, y0)) {
    return false;
  }
  let i = x0;
  let j = y0;
  while (i < x1 && i < x.length && j < y.length && x[i] === y[j]) {
    i++;
    j++;
  }
  return i >= x1;
};

const csxIsStringStart = (k: i32): boolean =>
  k === K_InterpolatedStringStartToken ||
  k === K_InterpolatedVerbatimStringStartToken ||
  k === K_InterpolatedSingleLineRawStringStartToken ||
  k === K_InterpolatedMultiLineRawStringStartToken;

/** CsxSide.rawEnd. */
const csxRawEnds = (lx: CsLexer, nt: i32): i32[] => {
  const none: i32[] = [];
  let any = false;
  for (let t = 0; t < nt; t++) {
    if (lx.tokKind(t) === K_InterpolatedMultiLineRawStringStartToken) {
      any = true;
      break;
    }
  }
  if (!any || nt < 0) {
    return none;
  }
  // encl[t]: the start token of the string a text token is in; endOf[s]: the end token of start s
  const encl = csZeroI32s(nt);
  const endOf = csZeroI32s(nt);
  // the open strings, as a chain: under[s] is the string open around start token s
  const under = csZeroI32s(nt);
  let top = -1;
  for (let t = 0; t < nt && t < encl.length && t < endOf.length && t < under.length; t++) {
    encl[t] = -1;
    endOf[t] = -1;
    const k = lx.tokKind(t);
    if (csxIsStringStart(k)) {
      under[t] = top;
      top = t;
    } else if (k === K_InterpolatedStringEndToken || k === K_InterpolatedRawStringEndToken) {
      if (top >= 0 && top < endOf.length && top < under.length) {
        endOf[top] = t;
        top = under[top];
      }
    } else if (k === K_InterpolatedStringTextToken) {
      encl[t] = top;
    }
  }
  for (let t = 0; t < nt && t < encl.length; t++) {
    const s = encl[t];
    if (s >= 0 && s < endOf.length && lx.tokKind(s) === K_InterpolatedMultiLineRawStringStartToken) {
      encl[t] = endOf[s];
    } else {
      encl[t] = -1;
    }
  }
  return encl;
};

// ---- trivia ----

const csxCpLen = (c: i32): i32 => (c < 128 ? 1 : c < 224 ? 2 : c < 240 ? 3 : 4);

/** h with src[a, b) fed in. */
const csxRange = (h0: u64, src: u8[], a: i32, b: i32): u64 => {
  let h = h0;
  for (let i = a; i >= 0 && i < b && i < src.length; i++) {
    h = (h ^ toU64(src[i])) * csxFnvPrime();
  }
  return h;
};

/** h with src[a, b) fed in, its \r left out (ValueText.Replace("\r", "")). */
const csxRangeNoCr = (h0: u64, src: u8[], a: i32, b: i32): u64 => {
  let h = h0;
  for (let i = a; i >= 0 && i < b && i < src.length; i++) {
    const c = src[i];
    if (toI32(c) !== 13) {
      h = (h ^ toU64(c)) * csxFnvPrime();
    }
  }
  return h;
};

/** h with a comment fed in: each line (StringReader.ReadLine) trimmed, as CompareComment compares it. */
const csxComment = (h0: u64, src: u8[], a: i32, b: i32): u64 => {
  let h = h0;
  let ls = a;
  while (ls < b) {
    const le = csxLineEnd(src, ls, b);
    const s = csxTrimStart(src, ls, le);
    const e = cswTrimTrimEnd(src, s, le);
    h = csxByte(h, 76);
    h = csxRange(h, src, s, e);
    h = csxByte(h, 255);
    ls = csxNextLine(src, le, b);
  }
  return h;
};

/** The end of a comment's line from ls, the comment ending at b: its first \r or \n, else b. */
const csxLineEnd = (src: u8[], ls: i32, b: i32): i32 => {
  let le = ls;
  while (le < b && le >= 0 && le < src.length && toI32(src[le]) !== 10 && toI32(src[le]) !== 13) {
    le++;
  }
  return le;
};

/** The start of a comment's line from s to le, its leading whitespace (Trim) taken off. */
const csxTrimStart = (src: u8[], s0: i32, le: i32): i32 => {
  let s = s0;
  while (s < le && s >= 0 && s < src.length && csIsTrimByteAt(src, s, le)) {
    s = add32(s, csxCpLen(toI32(src[s])));
  }
  return s;
};

/** The start of the line after the one ending at le, past its \r\n, \r or \n; b when there is none. */
const csxNextLine = (src: u8[], le: i32, b: i32): i32 => {
  if (le >= b || le < 0 || le >= src.length) {
    return b;
  }
  const le1 = le + 1;
  if (toI32(src[le]) === 13 && le1 < b && le1 < src.length && toI32(src[le1]) === 10) {
    return add32(le1, 1);
  }
  return le1;
};

/** Whether comments x[a, b) and y[c, d) have the same lines, each trimmed: whether csxComment hashes them alike. */
const csxSameComment = (x: u8[], a: i32, b: i32, y: u8[], c: i32, d: i32): boolean => {
  let p = a;
  let q = c;
  while (p < b && q < d) {
    const pe = csxLineEnd(x, p, b);
    const qe = csxLineEnd(y, q, d);
    const ps = csxTrimStart(x, p, pe);
    const qs = csxTrimStart(y, q, qe);
    if (!csxSameBytes(x, ps, cswTrimTrimEnd(x, ps, pe), y, qs, cswTrimTrimEnd(y, qs, qe))) {
      return false;
    }
    p = csxNextLine(x, pe, b);
    q = csxNextLine(y, qe, d);
  }
  return p >= b && q >= d;
};

/** Whether c ends a squashed space (DisabledTextComparer.Squash's list). */
const csxSquashPunct = (c: i32): boolean => {
  // ( ) { } [ ] . , * + - = / % | & ! < > : ; ?, as bits: c < 64 in the
  // first mask, 64 <= c < 128 in the second
  if (c < 0 || c >= 128) {
    return false;
  }
  if (c < 64) {
    const lo: u64 = 4227923810;
    return (((lo << toU64(32)) >> toU64(c)) & toU64(1)) !== toU64(0);
  }
  const hh: u64 = 939524096;
  const hl: u64 = 671088640;
  const hi = (hh << toU64(32)) | hl;
  return ((hi >> toU64(c - 64)) & toU64(1)) !== toU64(0);
};

/**
 * Whether a block comment opens at src[i0] and closes before lim, with nothing
 * but whitespace and comments between its end and a `}` or `]`.
 */
const csxBlockBeforeClose = (src: u8[], i0: i32, lim0: i32): boolean => {
  const lim = lim0 < src.length ? lim0 : toI32(src.length);
  let i = i0;
  let first = true;
  while (i >= 0 && i < lim && i < src.length) {
    const c = toI32(src[i]);
    if (c === 32 || c === 9 || c === 13 || c === 10) {
      i++;
      continue;
    }
    if (c === 125 || c === 93) {
      return !first;
    }
    const i1 = i + 1;
    if (c !== 47 || i1 >= lim || i1 >= src.length) {
      return false;
    }
    const d = toI32(src[i1]);
    if (d === 47 && !first) {
      // a line comment, to its line's end
      i = i1;
      while (i < lim && i < src.length && toI32(src[i]) !== 13 && toI32(src[i]) !== 10) {
        i++;
      }
    } else if (d === 42) {
      // a block comment, past its `*/`
      let j = i1 + 1;
      let end = -1;
      while (j >= 0 && j < lim && j < src.length && end < 0) {
        const j1 = j + 1;
        if (toI32(src[j]) === 42 && j1 < lim && j1 < src.length && toI32(src[j1]) === 47) {
          end = j1 + 1;
        }
        j = j1;
      }
      if (end < 0) {
        return false;
      }
      i = end;
    } else {
      return false;
    }
    first = false;
  }
  return false;
};

/**
 * DisabledTextComparer.Squash of src[a, b) into buf. And nishfmt's own
 * allowance: a comma followed by nothing but comments before the `}` or `]`
 * is dropped too, as Squash drops one directly before it. CSharpier adds a
 * trailing comma before a last element's first trailing comment, line or
 * block (SeparatedSyntaxList, MembersWithForcedLines), and its validation
 * then fails, in an #if branch; that branch's own pass compared the code,
 * comma and all, token by token. A block comment counts only after such a
 * comma, and only when it closes and nothing but whitespace and comments
 * follows it before the `}` or `]` (csxBlockBeforeClose), so that a `/*` in a
 * string cannot hide the text after it.
 */
const csxSquash = (src: u8[], a: i32, b: i32, buf: CsBuf): void => {
  buf.n = 0;
  const lim = b < src.length ? b : toI32(src.length);
  if (a < 0 || a >= lim) {
    return;
  }
  // each byte adds at most one: room for them all, written in place
  buf.reserve(lim - a);
  const bb = buf.buf;
  let n = 0;
  // the comma followed by comments only, and whether a line comment, or a
  // block comment after that comma (from bs), is open
  let pc = -1;
  let inLine = false;
  let inBlock = false;
  let bs = 0;
  for (let i = a; i < lim && i < src.length; i++) {
    const c = toI32(src[i]);
    const last = n > 0 && n <= bb.length ? toI32(bb[n - 1]) : -1;
    let closes = false;
    if (inBlock) {
      // the `*/` past the opening `/*`
      const p = i - 1;
      closes = c === 47 && p > add32(bs, 1) && p >= 0 && p < src.length && toI32(src[p]) === 42;
    } else if (c === 13 || c === 10) {
      inLine = false;
    } else if (!inLine && c === 47 && i + 1 < lim && i + 1 < src.length && toI32(src[i + 1]) === 47) {
      inLine = true;
    } else if (!inLine && pc >= 0 && c === 47 && csxBlockBeforeClose(src, i, lim)) {
      inBlock = true;
      bs = i;
    } else if (!inLine && c !== 32 && c !== 9 && c !== 44 && c !== 125 && c !== 93) {
      pc = -1;
    }
    if (c === 32 || c === 9 || c === 13 || c === 10) {
      if (n > 0 && last !== 32 && !csxSquashPunct(last)) {
        if (n < 0 || n >= bb.length) {
          fault();
          return;
        }
        bb[n] = toU8(32);
        n++;
      }
    } else if (n > 0 && last === 32 && csxSquashPunct(c)) {
      if (n <= bb.length) {
        bb[n - 1] = toU8(c);
      } else {
        fault();
        return;
      }
    } else {
      if (n < 0 || n >= bb.length) {
        fault();
        return;
      }
      bb[n] = toU8(c);
      n++;
    }
    if (inBlock) {
      inBlock = !closes;
      continue;
    }
    if (inLine) {
      continue;
    }
    if (c === 44) {
      pc = sub32(n, 1);
    }
    // a trailing comma dropped, so that one added in an #if branch matches
    if (c === 125 || c === 93) {
      const m = n;
      if (m > 1 && m <= bb.length && toI32(bb[m - 2]) === 44) {
        bb[m - 2] = toU8(c);
        n = m - 1;
      } else if (pc >= 0 && pc < m && m <= bb.length) {
        for (let j = pc + 1; j > 0 && j < m && j < bb.length; j++) {
          bb[j - 1] = bb[j];
        }
        n = sub32(m, 1);
      }
      pc = -1;
    }
  }
  buf.n = n;
};

const csxIsComment = (k: i32): boolean =>
  k === K_SingleLineCommentTrivia ||
  k === K_MultiLineCommentTrivia ||
  k === K_SingleLineDocumentationCommentTrivia ||
  k === K_MultiLineDocumentationCommentTrivia;

/** h with trivia i fed in, as the comparer sees it; h itself when it does not compare it. */
const csxTrivia = (S: CsxSide, h0: u64, i: i32): u64 => {
  const lx = S.lx;
  const k = lx.trKindAt(i);
  if (k === K_WhitespaceTrivia || k === K_EndOfLineTrivia) {
    return h0;
  }
  const src = S.src;
  const a = lx.trStartAt(i);
  const b = lx.trTextEndAt(i);
  if (k === K_DisabledTextTrivia) {
    if (S.skipDisabled) {
      return h0;
    }
    const buf = S.buf;
    csxSquash(src, a, b, buf);
    return csxByte(csxRange(csxByte(h0, 68), buf.buf, 0, buf.n), 255);
  }
  if (csxIsComment(k)) {
    return csxComment(h0, src, a, b);
  }
  // a directive (or any other trivia): ToString().TrimEnd()
  return csxByte(csxRange(csxByte(h0, 80), src, a, cswTrimTrimEnd(src, a, b)), 255);
};

/** Adds each compared trivia of [a, b) to bag, one hash an item. */
const csxTriviaBag = (S: CsxSide, bag: CsxBag, a: i32, b: i32): void => {
  const off = csxFnvOffset();
  for (let i = a; i < b; i++) {
    const h = csxTrivia(S, off, i);
    if (h !== off) {
      bag.add(h);
    }
  }
};

// ---- tokens ----

/** h with token t's text fed in, its \r left out. */
const csxTokText = (S: CsxSide, h0: u64, t: i32): u64 => csxRangeNoCr(h0, S.src, S.lx.startAt(t), S.lx.endAt(t));

/** Whether token t's text is the one byte c. */
const csxTokIs = (S: CsxSide, t: i32, c: i32): boolean => {
  const a = S.lx.startAt(t);
  const b = S.lx.endAt(t);
  const src = S.src;
  return b === add32(a, 1) && a >= 0 && a < src.length && toI32(src[a]) === c;
};

/** Whether token t's text is `w`. */
const csxTokIsWord = (S: CsxSide, t: i32, w: string): boolean => {
  const a = S.lx.startAt(t);
  const b = S.lx.endAt(t);
  const src = S.src;
  const n = toI32(w.length);
  if (sub32(b, a) !== n) {
    return false;
  }
  let j = a;
  for (let i = 0; i < n; i++) {
    if (j < 0 || j >= src.length || toI32(src[j]) !== w.charCodeAt(i)) {
      return false;
    }
    j++;
  }
  return true;
};

/** The hash of Roslyn's value of a multi-line raw string literal: its lines between the quotes' lines, dedented. */
const csxRawLiteral = (S: CsxSide, t: i32): u64 => {
  const src = S.src;
  const a = S.lx.startAt(t);
  const b = S.lx.endAt(t);
  if (a < 0 || b > src.length || a > b) {
    fault();
    return 0;
  }
  let fe = a;
  while (fe < b && fe >= 0 && fe < src.length && toI32(src[fe]) !== 10 && toI32(src[fe]) !== 13) {
    fe++;
  }
  let ls = b;
  while (ls > a && ls > 0 && ls <= src.length && toI32(src[ls - 1]) !== 10 && toI32(src[ls - 1]) !== 13) {
    ls--;
  }
  let cs = add32(fe, 1);
  if (
    fe < b &&
    fe >= 0 &&
    fe < src.length &&
    toI32(src[fe]) === 13 &&
    cs < b &&
    cs >= 0 &&
    cs < src.length &&
    toI32(src[cs]) === 10
  ) {
    cs = add32(cs, 1);
  }
  let ce = sub32(ls, 1);
  if (ce > cs && ce >= 1 && ce < src.length && toI32(src[ce]) === 10 && toI32(src[ce - 1]) === 13) {
    ce = ce - 1;
  }
  const buf = S.buf;
  buf.n = 0;
  if (ce > cs) {
    csRawValueOf(src, buf, cs, ce, ls, cswRawIndentEnd(src, ls, b), true);
  }
  return csxRangeNoCr(csxFnvOffset(), buf.buf, 0, buf.n);
};

/** The hash of Roslyn's value of text token t of a multi-line interpolated raw string ending at token e. */
const csxRawText = (S: CsxSide, t: i32, e: i32): u64 => {
  const lx = S.lx;
  const src = S.src;
  const ea = lx.startAt(e);
  const eb = lx.endAt(e);
  if (ea < 0 || eb > src.length || ea >= eb) {
    fault();
    return 0;
  }
  const ia = cswRawIndentStart(src, ea, eb);
  const ib = cswRawIndentEnd(src, ia, eb);
  const buf = S.buf;
  buf.n = 0;
  const isFirst = t > 0 && lx.tokKind(t - 1) === K_InterpolatedMultiLineRawStringStartToken;
  csRawValueOf(src, buf, lx.startAt(t), lx.endAt(t), ia, ib, isFirst);
  return csxRangeNoCr(csxFnvOffset(), buf.buf, 0, buf.n);
};

/** The first char of an interpolated raw string's end token after its line breaks (TrimStart('\r', '\n')[0]). */
const csxEndFirst = (S: CsxSide, t: i32): i32 => {
  const src = S.src;
  let i = S.lx.startAt(t);
  const b = S.lx.endAt(t);
  while (i < b && i >= 0 && i < src.length && (toI32(src[i]) === 13 || toI32(src[i]) === 10)) {
    i++;
  }
  if (i >= b || i < 0 || i >= src.length) {
    return -1;
  }
  return csCodePoint(src, i, b);
};

/** Whether input token i and output token j are the same, as the comparer compares tokens. */
const csxSameTok = (I: CsxSide, i: i32, O: CsxSide, j: i32): boolean => {
  const ki = I.lx.tokKind(i);
  const ko = O.lx.tokKind(j);
  if (ki === K_InterpolatedRawStringEndToken || ko === K_InterpolatedRawStringEndToken) {
    if (ki !== ko) {
      return false;
    }
    // indentation added where there was none, or all of it taken away
    const a = csxEndFirst(I, i);
    const b = csxEndFirst(O, j);
    return a === b || ((a === 32 || a === 9) && (b === 32 || b === 9));
  }
  if (ki === K_MultiLineRawStringLiteralToken || ko === K_MultiLineRawStringLiteralToken) {
    return ki === ko && csxRawLiteral(I, i) === csxRawLiteral(O, j);
  }
  const ei = csxAt(I.rawEnd, i);
  const eo = csxAt(O.rawEnd, j);
  if (ei >= 0 || eo >= 0) {
    return ei >= 0 && eo >= 0 && csxRawText(I, i, ei) === csxRawText(O, j, eo);
  }
  return csxSameNoCr(I.src, I.lx.startAt(i), I.lx.endAt(i), O.src, O.lx.startAt(j), O.lx.endAt(j));
};

/** Whether x[x0, x1) and y[y0, y1) are the same text once each loses its \r (ValueText.Replace("\r", "")). */
const csxSameNoCr = (x: u8[], x0: i32, x1: i32, y: u8[], y0: i32, y1: i32): boolean => {
  if (x0 < 0 || y0 < 0 || x1 > x.length || y1 > y.length) {
    fault();
    return false;
  }
  // the same bytes, as nearly every token is
  if (csxSameBytes(x, x0, x1, y, y0, y1)) {
    return true;
  }
  let i = x0;
  let j = y0;
  while (true) {
    while (i < x1 && i < x.length && toI32(x[i]) === 13) {
      i++;
    }
    while (j < y1 && j < y.length && toI32(y[j]) === 13) {
      j++;
    }
    if (i >= x1 || j >= y1 || i >= x.length || j >= y.length) {
      return i >= x1 && j >= y1;
    }
    if (x[i] !== y[j]) {
      return false;
    }
    i++;
    j++;
  }
};

/** xs[i], or -1 past its end. */
const csxAt = (xs: i32[], i: i32): i32 => (i >= 0 && i < xs.length ? xs[i] : -1);

/** csxSameTok, the columns read in place for a token no raw string's rules apply to. */
const csxSameTokFast = (I: CsxSide, i: i32, O: CsxSide, j: i32): boolean => {
  const ik = I.kind;
  const ok = O.kind;
  if (i < 0 || j < 0 || i >= ik.length || j >= ok.length || I.rawEnd.length > 0 || O.rawEnd.length > 0) {
    return csxSameTok(I, i, O, j);
  }
  const ki = ik[i];
  const ko = ok[j];
  if (
    ki === K_InterpolatedRawStringEndToken ||
    ko === K_InterpolatedRawStringEndToken ||
    ki === K_MultiLineRawStringLiteralToken ||
    ko === K_MultiLineRawStringLiteralToken
  ) {
    return csxSameTok(I, i, O, j);
  }
  const is = I.start;
  const ie = I.end;
  const os = O.start;
  const oe = O.end;
  if (i >= is.length || i >= ie.length || j >= os.length || j >= oe.length) {
    return csxSameTok(I, i, O, j);
  }
  return csxSameNoCr(I.src, is[i], ie[i], O.src, os[j], oe[j]);
};

/** Whether token t touches the token after it. */
const csxTouches = (S: CsxSide, t: i32): boolean => {
  const lx = S.lx;
  const u = add32(t, 1);
  return u < S.nt && lx.t0At(t) === lx.t1At(t) && lx.l0At(u) === lx.l1At(u) && lx.endAt(t) === lx.startAt(u);
};

// ---- the input's marks ----

/** The marks of the input's tokens [0, nt) from its tree, with each region's length in reg. */
class CsxMarks {
  flags: i32[];
  reg: i32[];
  constructor(nt: i32) {
    this.flags = csZeroI32s(nt);
    this.reg = csZeroI32s(nt);
  }
  mark(t: i32, f: i32, r: i32): void {
    const flags = this.flags;
    const reg = this.reg;
    if (t >= 0 && t < flags.length && t < reg.length) {
      flags[t] = flags[t] | f;
      if (r > 0) {
        reg[t] = r;
      }
    }
  }
}

const csxUsingsSlot = (k: i32): i32 =>
  k === K_CompilationUnit
    ? F_CompilationUnit_Usings
    : k === K_NamespaceDeclaration
      ? F_NamespaceDeclaration_Usings
      : k === K_FileScopedNamespaceDeclaration
        ? F_FileScopedNamespaceDeclaration_Usings
        : -1;

/** Writes v at xs[sp] (pushed when sp is xs's length); answers sp + 1. */
const csxPush = (xs: i32[], sp: i32, v: i32): i32 => {
  if (sp >= 0 && sp < xs.length) {
    xs[sp] = v;
  } else if (sp === xs.length) {
    xs.push(v);
  } else {
    fault();
    return sp;
  }
  return add32(sp, 1);
};

/**
 * Token t, or for a token the parser joined (at nt or after), the first
 * (`last` false) or last of the lexer's tokens it joined; -1 for none.
 */
const csxLexed = (lx: CsLexer, nt: i32, t: i32, last: boolean): i32 => {
  if (t < nt) {
    return t;
  }
  const a = lx.startAt(t);
  const b = lx.endAt(t);
  let lo = 0;
  let hi = nt;
  while (lo < hi) {
    const mid = toI32((toU32(lo) + toU32(hi)) / toU32(2));
    if (lx.startAt(mid) < a) {
      lo = add32(mid, 1);
    } else {
      hi = mid;
    }
  }
  let u = lo;
  while (last && u < nt && lx.endAt(u) < b) {
    u = add32(u, 1);
  }
  return u < nt ? u : -1;
};

const csxMarks = (lx: CsLexer, nt: i32, tree: CsTree, root: i32): CsxMarks => {
  const M = new CsxMarks(nt);
  // the tree's columns, read in place: node n's slots are pool[slot[n], ...),
  // list l's entries pool[lsOff[l], lsOff[l] + lsLen[l])
  const kinds = tree.kind;
  const slots = tree.slot;
  const pool = tree.pool;
  const lsOff = tree.lsOff;
  const lsLen = tree.lsLen;
  // the tree from its root, so that no node a parse attempt left behind counts
  const todo: i32[] = [root];
  let sp = 1;
  while (sp > 0) {
    // the nodes to visit are todo[0, sp); a push past todo's end grows it
    sp = sp - 1;
    if (sp >= todo.length) {
      fault();
      break;
    }
    const n = todo[sp];
    if (n < 0) {
      continue;
    }
    if (n >= kinds.length || n >= slots.length) {
      fault();
      break;
    }
    const kind = kinds[n];
    const y = csKindType(kind);
    const shape = csTypeShape(y);
    const ns = toI32(shape.length);
    const us = csxUsingsSlot(kind);
    let p = slots[n];
    for (let i = 0; i < ns; i++) {
      if (p < 0 || p >= pool.length) {
        fault();
        return M;
      }
      const v = pool[p];
      p++;
      if (v < 0) {
        continue;
      }
      const c = shape.charCodeAt(i) | 32;
      if (c === 110) {
        sp = csxPush(todo, sp, v);
        continue;
      }
      if (c !== 108 && c !== 115 && (c !== 107 || y === Y_ImplicitArrayCreationExpression)) {
        continue;
      }
      // a list
      if (v >= lsOff.length || v >= lsLen.length) {
        fault();
        return M;
      }
      const lo = lsOff[v];
      const len = lsLen[v];
      if (lo < 0 || len < 0 || len > pool.length || lo > pool.length - len) {
        fault();
        return M;
      }
      if (c === 108) {
        for (let q = lo; q < pool.length && q - lo < len; q++) {
          sp = csxPush(todo, sp, pool[q]);
        }
        if (i === us && len >= 1 && lo < pool.length) {
          M.mark(tree.firstTok(pool[lo]), CSX_USINGS, len);
        }
      } else if (c === 115) {
        // a separated list: its elements at even entries, its separators at odd
        for (let q = lo; q < pool.length && q - lo < len; q++) {
          if (((q - lo) & 1) === 0) {
            sp = csxPush(todo, sp, pool[q]);
          }
        }
        // its last entry: a separator after the last element when len is even
        const le = sub32(add32(lo, len), 1);
        if (len <= 0 || le < 0 || le >= pool.length) {
          continue;
        }
        if ((len & 1) === 0) {
          M.mark(pool[le], CSX_TRAIL, 0);
        } else {
          const lt = csxLexed(lx, nt, tree.lastTok(pool[le]), true);
          if (lt >= 0 && lt < sub32(nt, 1)) {
            M.mark(lt + 1, CSX_INSERT, 0);
          }
        }
      } else if (len >= 2 && lo < pool.length) {
        // a modifier list: its tokens in a row
        const first = pool[lo];
        let inRow = first >= 0;
        for (let q = lo + 1; inRow && q < pool.length && q - lo < len; q++) {
          inRow = pool[q] === add32(first, q - lo);
        }
        if (inRow) {
          M.mark(first, CSX_MODS, len);
        }
      }
    }
  }
  // the tokens the parser joined (`>>`, `..`, ...), appended after the lexer's
  for (let t = nt; t < lx.nt; t++) {
    const b = lx.endAt(t);
    for (let u = csxLexed(lx, nt, t, false); u >= 0 && u < nt && lx.endAt(u) < b; u++) {
      M.mark(u, CSX_GLUED, 0);
    }
  }
  return M;
};

// ---- regions ----

/** A region's summary: its tokens and its trivia, as multisets. */
class CsxRegion {
  toks: CsxBag = new CsxBag();
  trivia: CsxBag = new CsxBag();
  end: i32 = -1; // the token after the region, -1 when it does not end well
  constructor() {}
  same(o: CsxRegion): boolean {
    return this.toks.same(o.toks) && this.trivia.same(o.trivia);
  }
}

/** The k modifiers from token s: their texts and their comments (each modifier's trailing trivia, the leading of all but the first). */
const csxModifiers = (S: CsxSide, s: i32, k: i32): CsxRegion => {
  const R = new CsxRegion();
  const off = csxFnvOffset();
  const lx = S.lx;
  const e = add32(s, k);
  if (e > S.nt) {
    return R;
  }
  for (let t = s; t < e; t++) {
    R.toks.add(csxTokText(S, off, t));
    if (t > s) {
      csxTriviaBag(S, R.trivia, lx.l0At(t), lx.l1At(t));
    }
    csxTriviaBag(S, R.trivia, lx.t0At(t), lx.t1At(t));
  }
  R.end = e;
  return R;
};

/**
 * The k using directives from token s, the leading trivia of the first and
 * of the token after the last included: each directive's tokens, hashed with
 * the #if branches it is in, as a multiset, and the trivia as another.
 * CSharpier sorts the directives, and moves an #if group of them as one, so
 * the branches a directive is in are what must stay.
 */
const csxUsings = (S: CsxSide, s: i32, k: i32): CsxRegion => {
  const R = new CsxRegion();
  const off = csxFnvOffset();
  const lx = S.lx;
  const branches: u64[] = [];
  let nb = 0; // the open branches are branches[0, nb)
  let left = k;
  let h = off;
  let atStart = true;
  for (let t = s; t < S.nt; t++) {
    // the leading trivia, and the branches its directives open and close
    const l1 = lx.l1At(t);
    for (let i = lx.l0At(t); i < l1; i++) {
      const tk = lx.trKindAt(i);
      const ih = csxTrivia(S, off, i);
      if (ih === off) {
        continue;
      }
      R.trivia.add(ih);
      if (csxIsDirective(S, i)) {
        if (tk === K_ElifDirectiveTrivia || tk === K_ElseDirectiveTrivia) {
          // the branch, with the #if (and #elif) before it
          if (nb > 0 && nb <= branches.length) {
            branches[nb - 1] = (branches[nb - 1] ^ ih) * csxFnvPrime();
          }
        } else if (tk === K_IfDirectiveTrivia) {
          if (nb >= 0 && nb < branches.length) {
            branches[nb] = ih;
          } else if (nb === branches.length) {
            branches.push(ih);
          }
          nb = add32(nb, 1);
        } else if (tk === K_EndIfDirectiveTrivia && nb > 0) {
          nb = nb - 1;
        }
      }
    }
    if (left === 0) {
      // the token after the directives, whose leading trivia (an #endif, say) is the region's too
      R.end = t;
      break;
    }
    if (atStart) {
      // a directive starts with `using` or `global using`
      if (!csxTokIsWord(S, t, "using") && !csxTokIsWord(S, t, "global")) {
        return R;
      }
      h = off;
      for (let b = 0; b < nb && b < branches.length; b++) {
        h = (h ^ branches[b]) * csxFnvPrime();
      }
      atStart = false;
    }
    h = csxByte(csxTokText(S, h, t), 255);
    csxTriviaBag(S, R.trivia, lx.t0At(t), lx.t1At(t));
    if (csxTokIs(S, t, 59)) {
      R.toks.add(h);
      left = sub32(left, 1);
      atStart = true;
    }
  }
  return R;
};

/** Whether trivia i is a directive (starts with `#`). */
const csxIsDirective = (S: CsxSide, i: i32): boolean => {
  const a = S.lx.trStartAt(i);
  const src = S.src;
  return a >= 0 && a < src.length && toI32(src[a]) === 35;
};

// ---- the walk ----

/**
 * Compares the input (lexed by `lx` with the symbols `syms`, its first
 * `nreal` tokens the lexer's, parsed into `tree`) with the formatted output
 * out[0, n); answers -1 when they hold the same code, else where in the input
 * they part. With `skipDisabled`, disabled text is not compared
 * (SyntaxNodeComparer with ReorderedModifiers).
 */
export const csCodeDiffers = (
  lx: CsLexer,
  nreal: i32,
  tree: CsTree,
  root: i32,
  out: u8[],
  n: i32,
  syms: string[],
  skipDisabled: boolean,
): i32 => {
  const copy: string[] = [];
  for (let i = 0; i < toI32(syms.length); i++) {
    copy.push(syms[i]);
  }
  // the output has about the input's tokens: columns of that size, rather than one in five bytes
  const cap = nreal >= 0 && nreal <= 1000000000 ? nreal + nreal / 16 + 64 : 0;
  const olx = new CsLexer(out, 0, n, copy, cap);
  olx.lexFile();
  if (olx.err) {
    return 0;
  }
  const I = new CsxSide(lx, nreal, skipDisabled);
  const O = new CsxSide(olx, olx.nt, skipDisabled);
  const M = csxMarks(lx, nreal, tree, root);
  const flags = M.flags;
  const reg = M.reg;
  // the trivia since the last compared token, on each side
  const gi = new CsxGap();
  const go = new CsxGap();
  let i = 0;
  let j = 0;
  // whether tokens i and j's leading trivia went into a using list's region
  let leadDone = false;
  const ni = I.nt;
  const no = O.nt;
  while (i < ni && j < no) {
    const f = i >= 0 && i < flags.length ? flags[i] : 0;
    const r = i >= 0 && i < reg.length ? reg[i] : 0;
    // read only under a mark
    const outComma = f !== 0 && csxTokIs(O, j, 44);
    if ((f & CSX_TRAIL) !== 0 && !outComma && !csxSameTok(I, i, O, j)) {
      // a list's last separator dropped
      if (!leadDone) {
        gi.lead(I, i);
      }
      gi.trail(I, i);
      i++;
      leadDone = false;
      continue;
    }
    if (outComma && (f & CSX_INSERT) !== 0 && j + 1 < no && csxSameTok(I, i, O, j + 1) && !csxTokIs(I, i, 44)) {
      // a comma added after a list's last element
      if (!leadDone) {
        go.lead(O, j);
      }
      go.trail(O, j);
      j++;
      leadDone = false;
      continue;
    }
    const usings = (f & CSX_USINGS) !== 0 && r > 0;
    if (!usings && !leadDone) {
      // a using list's region takes in the first directive's leading trivia
      gi.lead(I, i);
      go.lead(O, j);
    }
    leadDone = false;
    if (!csxSameGap(I, gi, O, go)) {
      return I.lx.startAt(i);
    }
    if (usings || ((f & CSX_MODS) !== 0 && r > 0)) {
      const a = usings ? csxUsings(I, i, r) : csxModifiers(I, i, r);
      const b = usings ? csxUsings(O, j, r) : csxModifiers(O, j, r);
      if (a.end < 0 || b.end < 0 || !a.same(b)) {
        return I.lx.startAt(i);
      }
      i = a.end;
      j = b.end;
      gi.n = 0;
      go.n = 0;
      leadDone = usings;
      continue;
    }
    if (!((f & CSX_TRAIL) !== 0 && outComma) && !csxSameTokFast(I, i, O, j)) {
      return I.lx.startAt(i);
    }
    if ((f & CSX_GLUED) !== 0 && !csxTouches(O, j)) {
      return I.lx.startAt(i);
    }
    gi.n = 0;
    gi.trail(I, i);
    go.n = 0;
    go.trail(O, j);
    i++;
    j++;
  }
  if (i !== ni || j !== no) {
    return i < ni ? I.lx.startAt(i) : I.lx.startAt(sub32(ni, 1));
  }
  return -1;
};
