// Whether a Rust formatting run kept the code. formatRust lexes the source
// and its output again and compares their prints: the tokens in order, with
// punctuation taken a char at a time (rustc_lexer's own tokens, so `>>` and
// `> >` are the same), and the comments as a multiset of their non-whitespace
// text (rustfmt re-indents a block comment's lines and may move a comment
// past a delimiter). A run whose prints differ is a nishfmt bug, and its
// output is not used: the file is reported as a formatter fault.
//
// rustfmt's own normalizations at nishfmt's settings, which keep the
// meaning, are the allowances. Both prints are made in the same canonical
// form, so each allowance is one rule here, and nowhere else:
//
// - `use` declarations, `extern crate` and `mod name;` items are taken out of
//   the order (reorder_imports, reorder_modules): each is a unit of a
//   multiset, with its attributes and visibility. A `use` tree counts as the
//   set of its flattened paths, so `a::{b}` is `a::b`, an empty `a::{}`
//   (which rustfmt removes) is nothing, a nested list is its paths, and a
//   path written twice in one tree counts once (UseTree::normalize);
// - a trailing comma before `)`, `]`, `}`, `>` or a closure's closing `|`,
//   and at the end of a where clause, is not code, but for the one comma of
//   a one-element tuple `(a,)`: a group that is not a call's or a tuple
//   struct's arguments;
// - in a match block, the commas between arms and an arm's leading `|`
//   (match_arm_leading_pipes = Never) are not code, and an arm body or a
//   closure body `{ expr }` that is one expression is that expression
//   (match_arm_blocks, a closure's block added or removed);
// - a `;` after `return`, `break` or `continue` at a block's end
//   (trailing_semicolon), an empty statement `;`, a `;` after a `loop`,
//   `while` or `for` statement, and the `;` after a `macro_rules!` body's
//   last rule are not code;
// - nested parentheses `((e))` are `(e)` (remove_nested_parens), but for a
//   call's;
// - parentheses around a receiver that ends in `.` or `..` (a float `1.`,
//   a closure `|| a..`), before a `.`, are not code: rustfmt adds them
//   (chains.rs should_add_parens), and without them the `.` that follows
//   applies to the same expression (a range is not an operand, so the `.`
//   after `|| a..` applies to the closure);
// - parentheses around a bound that starts a bare trait object, before a
//   `+` (`(?Sized) + Send`, `(for<'a> Fn(&'a u8)) + Send`), are not code:
//   rustc's parse_ty_tuple_or_parens takes the bound alone, and rustfmt
//   writes it without them. A group counts by its first tokens, which start
//   a bound and no expression: `?`, `~const`, `[const]`, a lifetime, `use`,
//   `const` or `async` before a name, and `for<..>` with no `|` at its
//   level (which a closure's binder has);
// - `#[derive(A, B)]` is `#[derive(A)] #[derive(B)]` (merge_derives);
// - `extern` without an ABI is `extern "C"` (force_explicit_abi);
// - `pub(in crate)`, `pub(in self)` and `pub(in super)` are `pub(crate)`,
//   `pub(self)` and `pub(super)` (format_visibility);
// - empty generic args `<>` are not code, and neither is the `::` before
//   generic args or parenthesized args (`Vec::<u8>`, `Fn::(u8)`), which a
//   type path may have and rustfmt leaves out (in an expression, `f<T>(x)`
//   for `f::<T>(x)` would not compile);
// - `~const` is `[const]` (BoundConstness::as_str);
// - a raw identifier whose name is not a reserved word is that name (rustfmt
//   prints some paths with pprust, which writes `r#` only where it is needed).
//
// And in the tokens themselves: a float after `.` (`x.0.1`) is the tuple
// indexes rustc reads it as (`x.0 .1`); a quoted literal leaves out the
// whitespace after a `\` that ends a line, which rustc's unescaping skips and
// rustfmt re-indents in a macro's arguments; a doc comment is its
// non-whitespace text, as rustfmt re-indents a block doc comment's lines;
// and the unicode Pattern_White_Space between tokens is whitespace.
//
// A form rustfmt changes beyond these, nishfmt keeps where it is written
// (`tools/rust/NOTES.md`, "Code rustfmt changes"), so that the print never
// meets it.

import { add32, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { stableSort } from "../core/sort";
import {
  KW_ASYNC,
  KW_BREAK,
  KW_CONST,
  KW_CONTINUE,
  KW_CRATE,
  KW_EXTERN,
  KW_FN,
  KW_FOR,
  KW_GEN,
  KW_IN,
  KW_LET,
  KW_LOOP,
  KW_MATCH,
  KW_MACRO_RULES,
  KW_MOD,
  KW_MOVE,
  KW_PUB,
  KW_RETURN,
  KW_SELF,
  KW_SELF_TY,
  KW_SUPER,
  KW_UNSAFE,
  KW_USE,
  KW_WHERE,
  KW_WHILE,
  RsTokens,
  T_DOC_BLOCK_INNER,
  T_DOC_BLOCK_OUTER,
  T_DOC_LINE_INNER,
  T_DOC_LINE_OUTER,
  T_EOF,
  T_FLOAT,
  T_IDENT,
  T_INT,
  T_LIFETIME,
  T_PERCENTEQ,
  T_SEMI,
  T_BSTR,
  T_CSTR,
  T_STR,
  rsIsReserved,
  rsIsWs,
  rsKeywordOf,
  rsUnicodeWsLen,
  skipBlockComment,
} from "./lexer";

// The kinds of the print's tokens: a punctuation char is its byte (33..126).
const EK_IDENT: i32 = 256;
const EK_LIFETIME: i32 = 257;
const EK_LIT: i32 = 258;
const EK_DOC_OUTER: i32 = 259;
const EK_DOC_INNER: i32 = 260;

// A literal token's `kw`: a float that ends in `.` (`1.`).
const LIT_DOT_END: i32 = 1;

// What a group of tokens is, for the rules that read it.
const GK_FILE: i32 = 0;
const GK_BLOCK: i32 = 1; // `{ }` but a match's or a macro_rules! body
const GK_MATCH: i32 = 2;
const GK_RULES: i32 = 3;
const GK_PAREN: i32 = 4;
const GK_BRACKET: i32 = 5;

/** FNV-1a's 64-bit offset basis, 0xcbf29ce484222325. */
const rsFnvOffset = (): u64 => {
  const hi: u64 = 3421674724;
  const lo: u64 = 2216829733;
  return (hi << toU64(32)) | lo;
};

/** FNV-1a's 64-bit prime. */
const rsFnvPrime = (): u64 => 1099511628211;

/** splitmix64's first multiplier, 0xbf58476d1ce4e5b9. */
const rsMixMul = (): u64 => {
  const hi: u64 = 3210233709;
  const lo: u64 = 484763065;
  return (hi << toU64(32)) | lo;
};

const rsFnvByte = (h: u64, b: i32): u64 => (h ^ toU64(b & 255)) * rsFnvPrime();

/** A second hash of a unit's hash, so that a multiset is two sums. */
const rsMix = (h: u64): u64 => {
  let x = h ^ (h >> toU64(29));
  x = x * rsMixMul();
  return x ^ (x >> toU64(32));
};

/** Folds token hash `v` into running hash `h`. */
const rsFold = (h: u64, v: u64): u64 => rsMix((h ^ v) * rsFnvPrime());

const rsCmpU64 = (a: u64, b: u64): i32 => (a < b ? -1 : a > b ? 1 : 0);

/** A print of a source's code: its tokens in their canonical order, and the multisets. */
export class RsCodePrint {
  // The canonical tokens' hashes, and where each is in its source.
  seq: u64[] = [];
  at: i32[] = [];
  // The `use` paths, `extern crate` and `mod` items, as a multiset.
  unitSum: u64 = 0;
  unitMix: u64 = 0;
  nUnit: i32 = 0;
  // The comments, by their non-whitespace text, as a multiset.
  comSum: u64 = 0;
  comMix: u64 = 0;
  nCom: i32 = 0;
  // Set when the source could not be printed (it does not lex).
  bad: boolean = false;
  constructor() {}

  addUnit(h: u64): void {
    this.unitSum = this.unitSum + h;
    this.unitMix = this.unitMix + rsMix(h);
    if (this.nUnit < 2147483647) {
      this.nUnit = add32(this.nUnit, 1);
    }
  }

  addComment(h: u64): void {
    this.comSum = this.comSum + h;
    this.comMix = this.comMix + rsMix(h);
    if (this.nCom < 2147483647) {
      this.nCom = add32(this.nCom, 1);
    }
  }
}

/** The tokens a print reads: a punctuation token a char at a time, with matched delimiters. */
class RsCodeToks {
  k: i32[] = [];
  kw: i32[] = [];
  h: u64[] = [];
  at: i32[] = [];
  m: i32[] = [];
  constructor() {}
}

/** The byte at `src[i]`, or -1 outside it. */
const scByte = (src: u8[], i: i32): i32 => (i >= 0 && i < src.length ? toI32(src[i]) : -1);

/** The hash of bytes `src[a, e)`, after `h`; with `noWs`, whitespace left out. */
const rsHashBytes = (h0: u64, src: u8[], a: i32, e: i32, noWs: boolean): u64 => {
  let h = h0;
  for (let i = a; i >= 0 && i < e && i < src.length; i++) {
    const c = toI32(src[i]);
    if (noWs && rsIsWs(c)) {
      continue;
    }
    h = rsFnvByte(h, c);
  }
  return h;
};

/**
 * The hash of quoted literal `src[a, e)` after `h`: the whitespace after a
 * `\` that ends a line is not in the string (rustc's unescape skips it), so
 * it is left out, and rustfmt may re-indent such a line.
 */
const rsHashQuoted = (h0: u64, src: u8[], a: i32, e: i32): u64 => {
  let h = h0;
  let i = a;
  while (i >= 0 && i < e && i < src.length) {
    const c = toI32(src[i]);
    h = rsFnvByte(h, c);
    i++;
    if (c !== 92 || i >= e || i >= src.length) {
      continue;
    }
    const d = toI32(src[i]);
    if (d !== 10) {
      // An escape: its second byte is not the start of another.
      h = rsFnvByte(h, d);
      i++;
      continue;
    }
    while (i < e && i < src.length) {
      const w = toI32(src[i]);
      if (w !== 32 && w !== 9 && w !== 10 && w !== 13) {
        break;
      }
      i++;
    }
  }
  return h;
};

/** The hash of literal text `s` of kind `kind`, as rsCodeToks hashes a literal token. */
const rsLitHashStr = (kind: i32, s: string): u64 => {
  let h = rsFnvByte(rsFnvByte(rsFnvOffset(), 3), kind);
  for (let i = 0; i < toI32(s.length); i++) {
    h = rsFnvByte(h, s.charCodeAt(i));
  }
  return h;
};

/** Pushes one print token. */
const rsTokPush = (x: RsCodeToks, k: i32, kw: i32, h: u64, at: i32): void => {
  x.k.push(k);
  x.kw.push(kw);
  x.h.push(h);
  x.at.push(at);
  x.m.push(-1);
};

/** Whether float `src[a, e)` follows a `.` and is digits and dots only: a tuple index pair. */
const rsTupleIndexFloat = (x: RsCodeToks, src: u8[], a: i32, e: i32): boolean => {
  const ks = x.k;
  const n = toI32(ks.length);
  if (n <= 0 || n > ks.length || ks[n - 1] !== 46) {
    return false;
  }
  for (let j = a; j < e; j++) {
    if (j < 0 || j >= src.length) {
      return false;
    }
    const c = toI32(src[j]);
    if (c !== 46 && (c < 48 || c > 57)) {
      return false;
    }
  }
  return true;
};

/** The print tokens of lexed source `t`; false when it did not lex. */
const rsCodeToks = (t: RsTokens, x: RsCodeToks): boolean => {
  if (t.failed) {
    return false;
  }
  const src = t.src;
  const kind = t.kind;
  const lo = t.lo;
  const hi = t.hi;
  const kws = t.kw;
  const nt = t.nt;
  for (let i = 0; i < nt && i < kind.length && i < lo.length && i < hi.length && i < kws.length; i++) {
    const k = kind[i];
    const a = lo[i];
    const e = hi[i];
    if (k === T_EOF) {
      break;
    }
    if (k >= T_SEMI && k <= T_PERCENTEQ) {
      for (let j = a; j >= 0 && j < e && j < src.length; j++) {
        const c = toI32(src[j]);
        rsTokPush(x, c, 0, rsFnvByte(rsFnvByte(rsFnvOffset(), 1), c), j);
      }
    } else if (k === T_IDENT) {
      let from = a;
      let kw = kws[i];
      // `r#name`: the name, unless it is a reserved word (pprust's is_raw_guess).
      if (e > add32(a, 2) && scByte(src, a) === 114 && scByte(src, add32(a, 1)) === 35) {
        let bare = rsKeywordOf(src, add32(a, 2), e);
        if (bare === KW_GEN) {
          bare = 1; // reserved at edition 2024
        }
        if (!rsIsReserved(bare)) {
          from = add32(a, 2);
        }
        kw = 0;
      }
      rsTokPush(x, EK_IDENT, kw, rsHashBytes(rsFnvByte(rsFnvOffset(), 2), src, from, e, false), a);
    } else if (k === T_LIFETIME) {
      rsTokPush(x, EK_LIFETIME, 0, rsHashBytes(rsFnvByte(rsFnvOffset(), 5), src, a, e, false), a);
    } else if (k === T_DOC_LINE_OUTER || k === T_DOC_BLOCK_OUTER || k === T_DOC_LINE_INNER || k === T_DOC_BLOCK_INNER) {
      const inner = k === T_DOC_LINE_INNER || k === T_DOC_BLOCK_INNER;
      const h = rsHashBytes(rsFnvByte(rsFnvByte(rsFnvOffset(), 4), k), src, a, e, true);
      rsTokPush(x, inner ? EK_DOC_INNER : EK_DOC_OUTER, 0, h, a);
    } else if (k === T_FLOAT && rsTupleIndexFloat(x, src, a, e)) {
      // `x.0.1`: rustc reads the float `0.1` after `.` as `0`, `.`, `1`
      // (break_up_float), and `x.0 .1` is the same code.
      let s = a;
      for (let j = a; j <= e; j = add32(j, 1)) {
        if (j === e || (j >= 0 && j < src.length && toI32(src[j]) === 46)) {
          if (s < j) {
            rsTokPush(x, EK_LIT, 0, rsHashBytes(rsFnvByte(rsFnvByte(rsFnvOffset(), 3), T_INT), src, s, j, false), s);
          }
          if (j < e) {
            rsTokPush(x, 46, 0, rsFnvByte(rsFnvByte(rsFnvOffset(), 1), 46), j);
          }
          s = add32(j, 1);
        }
      }
    } else if (k === T_STR || k === T_BSTR || k === T_CSTR) {
      rsTokPush(x, EK_LIT, 0, rsHashQuoted(rsFnvByte(rsFnvByte(rsFnvOffset(), 3), k), src, a, e), a);
    } else {
      const h = rsHashBytes(rsFnvByte(rsFnvByte(rsFnvOffset(), 3), k), src, a, e, false);
      const dotEnd = k === T_FLOAT && e > a && scByte(src, sub32(e, 1)) === 46;
      rsTokPush(x, EK_LIT, dotEnd ? LIT_DOT_END : 0, h, a);
    }
  }
  // The delimiters, matched (the lexer has checked that they balance).
  const ks = x.k;
  const m = x.m;
  const stack: i32[] = [];
  let sp = 0;
  for (let i = 0; i < ks.length && i < m.length; i++) {
    const c = ks[i];
    if (c === 40 || c === 91 || c === 123) {
      if (sp >= 0 && sp < stack.length) {
        stack[sp] = i;
      } else {
        stack.push(i);
      }
      if (sp < 2147483647) {
        sp++;
      }
    } else if (c === 41 || c === 93 || c === 125) {
      if (sp <= 0 || sp > stack.length) {
        return false;
      }
      sp = sub32(sp, 1);
      const o = sp >= 0 && sp < stack.length ? stack[sp] : -1;
      if (o < 0 || o >= m.length) {
        return false;
      }
      m[o] = i;
      m[i] = o;
    }
  }
  return sp === 0;
};

/** The comments of lexed source `t`, into `p`: what lies between its tokens but whitespace. */
const rsCodeComments = (t: RsTokens, p: RsCodePrint): void => {
  const src = t.src;
  const n = t.n;
  const lo = t.lo;
  const hi = t.hi;
  const nt = t.nt;
  if (n > src.length) {
    fault();
    return;
  }
  let from = 0;
  for (let ti = 0; ti <= nt; ti = add32(ti, 1)) {
    let to = n;
    if (ti < nt) {
      if (ti < 0 || ti >= lo.length || ti >= hi.length) {
        fault();
        return;
      }
      to = lo[ti];
    }
    let i = from;
    while (i >= 0 && i < to && i < n) {
      const c = toI32(src[i]);
      if (rsIsWs(c)) {
        i++;
        continue;
      }
      const uw = c >= 128 ? rsUnicodeWsLen(src, n, i) : 0;
      if (uw > 0) {
        i = add32(i, uw);
        continue;
      }
      const d = scByte(src, add32(i, 1));
      let e = add32(i, 1);
      if (c === 47 && d === 47) {
        e = i;
        while (e < to && e < n && toI32(src[e]) !== 10) {
          e++;
        }
      } else if (c === 47 && d === 42) {
        e = skipBlockComment(src, n, i);
        if (e < 0 || e > to) {
          e = to;
        }
      } else {
        // A shebang or a frontmatter: a run of text.
        while (e >= 0 && e < to && e < n && !rsIsWs(toI32(src[e])) && rsUnicodeWsLen(src, n, e) === 0) {
          e++;
        }
      }
      if (e <= i) {
        fault();
        return;
      }
      p.addComment(rsHashBytes(rsFnvByte(rsFnvOffset(), 6), src, i, e, true));
      i = e;
    }
    if (ti < nt && ti >= 0 && ti < hi.length) {
      from = hi[ti];
    }
  }
};

/** The canonical walk over one source's print tokens (the rules at the top of this file). */
class RsCodeWalk {
  x: RsCodeToks;
  p: RsCodePrint;
  // The hash of the string `"C"`, which force_explicit_abi writes.
  abiC: u64;
  bracketOpen: u64;
  bracketClose: u64;
  constructor(x: RsCodeToks, p: RsCodePrint) {
    this.x = x;
    this.p = p;
    this.abiC = rsLitHashStr(T_STR, '"C"');
    this.bracketOpen = rsFnvByte(rsFnvByte(rsFnvOffset(), 1), 91);
    this.bracketClose = rsFnvByte(rsFnvByte(rsFnvOffset(), 1), 93);
  }

  kAt(i: i32): i32 {
    const k = this.x.k;
    return i >= 0 && i < k.length ? k[i] : 0;
  }

  kwAt(i: i32): i32 {
    const k = this.x.k;
    const kw = this.x.kw;
    return i >= 0 && i < k.length && i < kw.length && k[i] === EK_IDENT ? kw[i] : -1;
  }

  /** Whether token `i` is a float that ends in `.`. */
  dotLitAt(i: i32): boolean {
    const k = this.x.k;
    const kw = this.x.kw;
    return i >= 0 && i < k.length && i < kw.length && k[i] === EK_LIT && kw[i] === LIT_DOT_END;
  }

  mAt(i: i32): i32 {
    const m = this.x.m;
    if (i >= 0 && i < m.length) {
      return m[i];
    }
    fault();
    return -1;
  }

  hAt(i: i32): u64 {
    const h = this.x.h;
    if (i >= 0 && i < h.length) {
      return h[i];
    }
    fault();
    return 0;
  }

  emit(i: i32): void {
    const at = this.x.at;
    this.p.seq.push(this.hAt(i));
    this.p.at.push(i >= 0 && i < at.length ? at[i] : -1);
  }

  emitHash(h: u64, i: i32): void {
    const at = this.x.at;
    this.p.seq.push(h);
    this.p.at.push(i >= 0 && i < at.length ? at[i] : -1);
  }

  /** The hash of tokens [a, e) folded after `h`. */
  foldRange(h0: u64, a: i32, e: i32): u64 {
    let h = h0;
    for (let i = a; i < e; i++) {
      h = rsFold(h, this.hAt(i));
    }
    return h;
  }

  /** Whether the group opened at `o` holds a call's or a tuple struct's arguments, by the token before it. */
  callLike(o: i32): boolean {
    const p = sub32(o, 1);
    const kp = this.kAt(p);
    if (kp === 41 || kp === 93 || kp === 33) {
      return true;
    }
    if (kp === 62) {
      // `>` closing generics; not `->` or `=>`.
      const kq = this.kAt(sub32(p, 1));
      return kq !== 45 && kq !== 61;
    }
    if (kp === EK_IDENT) {
      const w = this.kwAt(p);
      return w === 0 || w >= 60 || w === KW_SELF_TY || w === KW_SELF || w === KW_SUPER || w === KW_CRATE || w === KW_FN;
    }
    return false;
  }

  /**
   * Whether the group `(..)` from `o` to `c` holds a receiver that ends in
   * `.` or `..`: a float `1.`, or a closure whose body ends in `..`.
   */
  dotReceiver(o: i32, c: i32): boolean {
    if (c === add32(o, 2)) {
      return this.dotLitAt(add32(o, 1));
    }
    // (A closure whose body is a float `|| 1.` is not one: `|| 1. .m()` is
    // `|| (1.).m()`.)
    if (!(this.kAt(sub32(c, 1)) === 46 && this.kAt(sub32(c, 2)) === 46)) {
      return false;
    }
    let i = add32(o, 1);
    while (i < c && (this.kwAt(i) === KW_MOVE || this.kwAt(i) === KW_ASYNC)) {
      i++;
    }
    if (this.kAt(i) !== 124) {
      return false;
    }
    // The closure's parameters, then a body with no `,` or `;` at its level.
    if (this.kAt(add32(i, 1)) === 124) {
      i = add32(i, 2);
    } else {
      i = add32(i, 1);
      while (i < c && this.kAt(i) !== 124) {
        const q = this.kAt(i) === 40 || this.kAt(i) === 91 || this.kAt(i) === 123 ? this.mAt(i) : i;
        i = q > i ? add32(q, 1) : add32(i, 1);
      }
      i = add32(i, 1);
    }
    while (i < c) {
      const k = this.kAt(i);
      if (k === 44 || k === 59) {
        return false;
      }
      const q = k === 40 || k === 91 || k === 123 ? this.mAt(i) : i;
      i = q > i ? add32(q, 1) : add32(i, 1);
    }
    return true;
  }

  /** Whether the group `(..)` from `o` to `c` holds one bound that no expression starts like. */
  boundGroup(o: i32, c: i32): boolean {
    const k = this.kAt(add32(o, 1));
    const w = this.kwAt(add32(o, 1));
    const k2 = this.kAt(add32(o, 2));
    if (k === 63 || (k === 126 && this.kwAt(add32(o, 2)) === KW_CONST)) {
      return true;
    }
    if (k === 91) {
      return this.kwAt(add32(o, 2)) === KW_CONST && this.kAt(add32(o, 3)) === 93;
    }
    if (k === EK_LIFETIME) {
      return k2 !== 58;
    }
    if (w === KW_USE) {
      return k2 === 60;
    }
    if (w === KW_CONST || w === KW_ASYNC) {
      const w2 = this.kwAt(add32(o, 2));
      return k2 === EK_IDENT && w2 !== KW_MOVE && w2 !== KW_ASYNC && w2 !== KW_UNSAFE && w2 !== KW_GEN;
    }
    if (w !== KW_FOR || k2 !== 60) {
      return false;
    }
    let i = add32(o, 1);
    while (i < c) {
      const q = this.kAt(i) === 40 || this.kAt(i) === 91 || this.kAt(i) === 123 ? this.mAt(i) : i;
      if (this.kAt(i) === 124) {
        return false;
      }
      i = q > i ? add32(q, 1) : add32(i, 1);
    }
    return true;
  }

  /** Whether the `]` at `i` ends an inner attribute `#![..]`. */
  innerAttrEnd(i: i32): boolean {
    if (this.kAt(i) !== 93) {
      return false;
    }
    const o = this.mAt(i);
    return this.kAt(sub32(o, 1)) === 33 && this.kAt(sub32(o, 2)) === 35;
  }

  /** Whether the statement that starts at `s` is a `loop`, `while` or `for`, labeled or not. */
  isLoopStmt(s: i32): boolean {
    let q = s;
    if (this.kAt(q) === EK_LIFETIME && this.kAt(add32(q, 1)) === 58) {
      q = add32(q, 2);
    }
    const w = this.kwAt(q);
    return w === KW_LOOP || w === KW_WHILE || w === KW_FOR;
  }

  /** Whether the statement that starts at `s` is a `return`, `break` or `continue`. */
  isJumpStmt(s: i32): boolean {
    const w = this.kwAt(s);
    return w === KW_RETURN || w === KW_BREAK || w === KW_CONTINUE;
  }

  /** Whether block `{ }` from `o` to `c` holds one expression (with a jump's `;`, which goes). */
  simpleBlock(o: i32, c: i32): boolean {
    const a = add32(o, 1);
    if (a >= c) {
      return false;
    }
    const ka = this.kAt(a);
    if (ka === 35 || this.kwAt(a) === KW_LET) {
      return false;
    }
    let i = a;
    while (i < c) {
      const k = this.kAt(i);
      if (k === 40 || k === 91 || k === 123) {
        const q = this.mAt(i);
        if (q <= i) {
          return false;
        }
        i = add32(q, 1);
        continue;
      }
      if (k === 59 && !(i === sub32(c, 1) && this.isJumpStmt(a))) {
        return false;
      }
      i++;
    }
    return true;
  }

  /** The end (after its `;`) of the use, extern crate or mod unit that starts at `i`, or -1. */
  unitEnd(i: i32, b: i32): i32 {
    let j = i;
    for (;;) {
      const k = this.kAt(j);
      if (j < b && k === EK_DOC_OUTER) {
        j++;
      } else if (add32(j, 1) < b && k === 35 && this.kAt(add32(j, 1)) === 91) {
        const q = this.mAt(add32(j, 1));
        if (q <= j) {
          return -1;
        }
        j = add32(q, 1);
      } else {
        break;
      }
    }
    if (j < b && this.kwAt(j) === KW_PUB) {
      j++;
      if (j < b && this.kAt(j) === 40) {
        const q = this.mAt(j);
        if (q <= j) {
          return -1;
        }
        j = add32(q, 1);
      }
    }
    if (j >= b) {
      return -1;
    }
    const w = this.kwAt(j);
    if (w === KW_USE) {
      // `use ||` and `use |x|` are closures.
      if (this.kAt(add32(j, 1)) === 124) {
        return -1;
      }
    } else if (w === KW_EXTERN) {
      if (this.kwAt(add32(j, 1)) !== KW_CRATE) {
        return -1;
      }
    } else if (w === KW_MOD) {
      if (this.kAt(add32(j, 1)) !== EK_IDENT || this.kAt(add32(j, 2)) !== 59) {
        return -1;
      }
    } else {
      return -1;
    }
    let e = add32(j, 1);
    while (e < b) {
      const k = this.kAt(e);
      if (k === 40 || k === 91 || k === 123) {
        const q = this.mAt(e);
        if (q <= e) {
          return -1;
        }
        e = add32(q, 1);
        continue;
      }
      if (k === 59) {
        return add32(e, 1);
      }
      e++;
    }
    return -1;
  }

  /** Puts the unit [i, u) into the multiset: a `use` as its flattened paths. */
  emitUnit(i: i32, u: i32): void {
    // The keyword: after the attributes and the visibility.
    let j = i;
    while (j < u && this.kwAt(j) !== KW_USE && this.kwAt(j) !== KW_EXTERN && this.kwAt(j) !== KW_MOD) {
      const k = this.kAt(j);
      if (k === 40 || k === 91 || k === 123) {
        const q = this.mAt(j);
        if (q <= j) {
          fault();
          return;
        }
        j = add32(q, 1);
        continue;
      }
      j++;
    }
    if (j >= u || this.kwAt(j) !== KW_USE) {
      this.p.addUnit(this.foldRange(rsFnvOffset(), i, u));
      return;
    }
    const prefix = this.foldRange(rsFnvByte(rsFnvOffset(), 7), i, add32(j, 1));
    const leaves: u64[] = [];
    // The tree, without its `;`.
    this.useLeaves(add32(j, 1), sub32(u, 1), prefix, leaves);
    stableSort(leaves, rsCmpU64);
    for (let q = 0; q < leaves.length; q++) {
      const h = leaves[q];
      if (q > 0 && q - 1 < leaves.length && leaves[q - 1] === h) {
        continue;
      }
      this.p.addUnit(h);
    }
  }

  /** The paths of use tree [a, b) after prefix hash `ph`, into `leaves`. */
  useLeaves(a: i32, b: i32, ph: u64, leaves: u64[]): void {
    let g = -1;
    let i = a;
    while (i < b) {
      const k = this.kAt(i);
      if (k === 123) {
        g = i;
        break;
      }
      if (k === 40 || k === 91) {
        const q = this.mAt(i);
        if (q <= i) {
          fault();
          return;
        }
        i = add32(q, 1);
        continue;
      }
      i++;
    }
    if (g < 0) {
      if (a < b) {
        leaves.push(this.foldRange(ph, a, b));
      }
      return;
    }
    const c = this.mAt(g);
    if (c <= g || c >= b) {
      fault();
      return;
    }
    const ph2 = this.foldRange(ph, a, g);
    let s = add32(g, 1);
    let j = add32(g, 1);
    while (j < c) {
      const k = this.kAt(j);
      if (k === 40 || k === 91 || k === 123) {
        const q = this.mAt(j);
        if (q <= j) {
          fault();
          return;
        }
        j = add32(q, 1);
        continue;
      }
      if (k === 44) {
        this.useLeaves(s, j, ph2, leaves);
        s = add32(j, 1);
      }
      j++;
    }
    this.useLeaves(s, c, ph2, leaves);
    if (add32(c, 1) < b) {
      // Tokens after a list (not a use tree rustc takes): as written.
      leaves.push(this.foldRange(rsFold(ph2, 1), add32(c, 1), b));
    }
  }

  /** `#[derive(..)]` at `i` as one `#[derive(x)]` for each of its paths; the token after it, or -1. */
  derive(i: i32, b: i32): i32 {
    if (
      this.kAt(i) !== 35 ||
      this.kAt(add32(i, 1)) !== 91 ||
      this.kAt(add32(i, 2)) !== EK_IDENT ||
      this.kAt(add32(i, 3)) !== 40
    ) {
      return -1;
    }
    const close = this.mAt(add32(i, 1));
    const pc = this.mAt(add32(i, 3));
    if (close >= b || pc !== sub32(close, 1) || !this.isWord(add32(i, 2), "derive")) {
      return -1;
    }
    let s = add32(i, 4);
    let j = add32(i, 4);
    while (j <= pc) {
      const k = this.kAt(j);
      if (j < pc && (k === 40 || k === 91 || k === 123)) {
        const q = this.mAt(j);
        if (q <= j) {
          fault();
          return -1;
        }
        j = add32(q, 1);
        continue;
      }
      if (j === pc || k === 44) {
        if (s < j) {
          for (let q = i; q < add32(i, 4); q++) {
            this.emit(q);
          }
          for (let q = s; q < j; q++) {
            this.emit(q);
          }
          this.emit(pc);
          this.emit(close);
        }
        s = add32(j, 1);
      }
      j = add32(j, 1);
    }
    return add32(close, 1);
  }

  /** Whether identifier token `i` is `w` (by its hash). */
  isWord(i: i32, w: string): boolean {
    let h = rsFnvByte(rsFnvOffset(), 2);
    for (let q = 0; q < toI32(w.length); q++) {
      h = rsFnvByte(h, w.charCodeAt(q));
    }
    return this.hAt(i) === h;
  }

  /** The first `{` at this level from `i`, before a `;`, or -1. */
  braceFrom(i0: i32, b: i32): i32 {
    let i = i0;
    while (i < b) {
      const k = this.kAt(i);
      // (Not a block of the scrutinee's: `match unsafe { f() } {`.)
      const w = this.kwAt(sub32(i, 1));
      if (k === 123 && w !== KW_UNSAFE && w !== KW_CONST && w !== KW_ASYNC && w !== KW_MOVE && w !== KW_LOOP) {
        return i;
      }
      if (k === 59) {
        return -1;
      }
      if (k === 40 || k === 91 || k === 123) {
        const q = this.mAt(i);
        if (q <= i) {
          return -1;
        }
        i = add32(q, 1);
        continue;
      }
      i++;
    }
    return -1;
  }

  /** Emits the delimited group opened at `o` of kind `gk`, nested parentheses collapsed. */
  emitGroup(o0: i32, gk: i32): void {
    let o = o0;
    let c = this.mAt(o);
    if (gk === GK_PAREN && !this.callLike(o)) {
      while (this.kAt(add32(o, 1)) === 40 && this.mAt(add32(o, 1)) === sub32(c, 1)) {
        o = add32(o, 1);
        c = sub32(c, 1);
      }
    }
    if (c <= o) {
      fault();
      return;
    }
    const after = this.kAt(add32(c, 1));
    if (
      gk === GK_PAREN &&
      !this.callLike(o) &&
      ((after === 46 && this.dotReceiver(o, c)) || (after === 43 && this.boundGroup(o, c)))
    ) {
      this.walk(add32(o, 1), c, gk, o);
      return;
    }
    this.emit(o);
    this.walk(add32(o, 1), c, gk, o);
    this.emit(c);
  }

  /** Emits tokens [a, b) of a group of kind `gk` opened at `open` (-1 for the file). */
  walk(a: i32, b: i32, gk: i32, open: i32): void {
    const stmts = gk === GK_FILE || gk === GK_BLOCK;
    // The one comma of a one-element tuple stays.
    let tupleComma = false;
    if (gk === GK_PAREN && !this.callLike(open)) {
      let commas = 0;
      let last = -1;
      let i = a;
      while (i < b) {
        const k = this.kAt(i);
        last = i;
        if (k === 40 || k === 91 || k === 123) {
          const q = this.mAt(i);
          if (q <= i) {
            fault();
            return;
          }
          last = q;
          i = add32(q, 1);
          continue;
        }
        // (A trailing comma before `>` or `|` is not counted: it may go.)
        const nk = this.kAt(add32(i, 1));
        if (k === 44 && commas < 2 && nk !== 62 && nk !== 124) {
          commas++;
        }
        i++;
      }
      tupleComma = commas === 1 && this.kAt(last) === 44;
    }
    // A match block's arm separators: the last comma at this level before
    // each `=>` (a pattern holds none outside its delimiters).
    const seps: i32[] = [];
    if (gk === GK_MATCH) {
      let lastComma = -1;
      let i = a;
      while (i < b) {
        const k = this.kAt(i);
        if (k === 40 || k === 91 || k === 123) {
          const q = this.mAt(i);
          if (q <= i) {
            fault();
            return;
          }
          i = add32(q, 1);
          continue;
        }
        if (k === 44) {
          lastComma = i;
        } else if (k === 61 && this.kAt(add32(i, 1)) === 62) {
          if (lastComma >= 0) {
            seps.push(lastComma);
          }
          lastComma = -1;
        }
        i++;
      }
    }
    let nextSep = 0;
    let prev = -1;
    let stmtFirst = -1;
    let inWhere = false;
    let matchOpen = -1;
    let rulesOpen = -1;
    let i = a;
    while (i < b) {
      const k = this.kAt(i);
      const kp = prev >= 0 ? this.kAt(prev) : 0;
      const atStart = prev < 0 || kp === 59 || kp === 125 || kp === EK_DOC_INNER || this.innerAttrEnd(prev);
      if (stmts && atStart && k !== 59) {
        const u = this.unitEnd(i, b);
        if (u > i) {
          this.emitUnit(i, u);
          prev = sub32(u, 1);
          stmtFirst = -1;
          i = u;
          continue;
        }
        if (k < 33 || k > 126 || kp !== 125) {
          stmtFirst = i;
        }
      }
      if (k === 44) {
        let drop = false;
        while (nextSep >= 0 && nextSep < seps.length && seps[nextSep] < i) {
          nextSep++;
        }
        if (nextSep >= 0 && nextSep < seps.length && seps[nextSep] === i) {
          drop = true;
        }
        if (add32(i, 1) === b) {
          drop = drop || !tupleComma;
        } else {
          const nk = this.kAt(add32(i, 1));
          drop = drop || nk === 62 || nk === 124 || (inWhere && (nk === 123 || nk === 59 || nk === 61));
        }
        if (!drop) {
          this.emit(i);
        }
        prev = i;
        i++;
        continue;
      }
      if (k === 59) {
        inWhere = false;
        let drop = false;
        if (stmts && (prev < 0 || kp === 59)) {
          drop = true; // an empty statement
        } else if (stmts && kp === 125 && stmtFirst >= 0 && this.isLoopStmt(stmtFirst)) {
          drop = true;
        } else if (gk === GK_BLOCK && add32(i, 1) === b && stmtFirst >= 0 && this.isJumpStmt(stmtFirst)) {
          drop = true;
        } else if (gk === GK_RULES && add32(i, 1) === b) {
          drop = true;
        }
        if (!drop) {
          this.emit(i);
        }
        prev = i;
        stmtFirst = -1;
        i++;
        continue;
      }
      const afterAttr = (kp === 93 && this.kAt(sub32(this.mAt(prev), 1)) === 35) || kp === EK_DOC_OUTER;
      if (k === 124 && gk === GK_MATCH && (prev < 0 || kp === 44 || kp === 125 || afterAttr)) {
        // An arm's leading `|`.
        prev = i;
        i++;
        continue;
      }
      if (
        k === 58 &&
        this.kAt(add32(i, 1)) === 58 &&
        (this.kAt(add32(i, 2)) === 60 || this.kAt(add32(i, 2)) === 40) &&
        add32(i, 2) < b
      ) {
        // `::<` and `::(`: rustfmt writes a type path's generic args without the `::`.
        prev = add32(i, 1);
        i = add32(i, 2);
        continue;
      }
      if (k === 126 && this.kwAt(add32(i, 1)) === KW_CONST && add32(i, 1) < b) {
        // `~const` is `[const]` (BoundConstness::as_str).
        this.emitHash(this.bracketOpen, i);
        this.emit(add32(i, 1));
        this.emitHash(this.bracketClose, add32(i, 1));
        prev = add32(i, 1);
        i = add32(i, 2);
        continue;
      }
      if (k === 60 && this.kAt(add32(i, 1)) === 62 && add32(i, 1) < b) {
        prev = add32(i, 1);
        i = add32(i, 2);
        continue;
      }
      if (k === EK_IDENT) {
        const w = this.kwAt(i);
        if (w === KW_MATCH) {
          matchOpen = this.braceFrom(add32(i, 1), b);
        } else if (w === KW_MACRO_RULES) {
          if (this.kAt(add32(i, 1)) === 33 && this.kAt(add32(i, 2)) === EK_IDENT && this.kAt(add32(i, 3)) === 123) {
            rulesOpen = add32(i, 3);
          }
        } else if (w === KW_WHERE) {
          inWhere = true;
        } else if (w === KW_EXTERN) {
          const nk = this.kAt(add32(i, 1));
          if (add32(i, 1) < b && (nk === 123 || this.kwAt(add32(i, 1)) === KW_FN)) {
            this.emit(i);
            this.emitHash(this.abiC, i);
            prev = i;
            i++;
            continue;
          }
        } else if (w === KW_PUB && this.kAt(add32(i, 1)) === 40 && this.mAt(add32(i, 1)) === add32(i, 4)) {
          const w3 = this.kwAt(add32(i, 3));
          if (this.kwAt(add32(i, 2)) === KW_IN && (w3 === KW_CRATE || w3 === KW_SELF || w3 === KW_SUPER)) {
            this.emit(i);
            this.emit(add32(i, 1));
            this.emit(add32(i, 3));
            this.emit(add32(i, 4));
            prev = add32(i, 4);
            i = add32(i, 5);
            continue;
          }
        }
      }
      if (k === 35) {
        const d = this.derive(i, b);
        if (d > i) {
          prev = sub32(d, 1);
          i = d;
          continue;
        }
      }
      if (k === 40 || k === 91 || k === 123) {
        const q = this.mAt(i);
        if (q <= i || q >= b) {
          fault();
          return;
        }
        if (k === 123) {
          // (A const arg's block is in the where clause.)
          if (this.kwAt(prev) !== KW_CONST) {
            inWhere = false;
          }
          const arm =
            gk === GK_MATCH && sub32(i, 2) >= a && this.kAt(sub32(i, 1)) === 62 && this.kAt(sub32(i, 2)) === 61;
          const closure = sub32(i, 1) >= a && this.kAt(sub32(i, 1)) === 124;
          if ((arm || closure) && this.simpleBlock(i, q)) {
            // `{ { e } }` is `e` too: rustfmt takes a closure body's blocks off.
            let o = i;
            let c = q;
            while (
              this.kAt(add32(o, 1)) === 123 &&
              this.mAt(add32(o, 1)) === sub32(c, 1) &&
              this.simpleBlock(add32(o, 1), sub32(c, 1))
            ) {
              o = add32(o, 1);
              c = sub32(c, 1);
            }
            if (this.kAt(add32(o, 1)) === 123 && this.mAt(add32(o, 1)) === sub32(c, 1)) {
              this.emitGroup(add32(o, 1), GK_BLOCK);
            } else {
              this.walk(add32(o, 1), c, GK_BLOCK, o);
            }
          } else {
            this.emitGroup(i, i === matchOpen ? GK_MATCH : i === rulesOpen ? GK_RULES : GK_BLOCK);
          }
        } else {
          this.emitGroup(i, k === 40 ? GK_PAREN : GK_BRACKET);
        }
        prev = q;
        i = add32(q, 1);
        continue;
      }
      this.emit(i);
      prev = i;
      i++;
    }
  }
}

/** Prints the code of lexed source `t` into `p`; `p.bad` when it cannot be printed. */
export const rsCodePrint = (t: RsTokens, p: RsCodePrint): void => {
  const x = new RsCodeToks();
  if (!rsCodeToks(t, x)) {
    p.bad = true;
    return;
  }
  rsCodeComments(t, p);
  const w = new RsCodeWalk(x, p);
  w.walk(0, toI32(x.k.length), GK_FILE, -1);
};

/** Whether two prints are of the same code. */
export const rsSameCode = (a: RsCodePrint, b: RsCodePrint): boolean => {
  if (a.bad || b.bad) {
    return false;
  }
  if (
    a.unitSum !== b.unitSum ||
    a.unitMix !== b.unitMix ||
    a.nUnit !== b.nUnit ||
    a.comSum !== b.comSum ||
    a.comMix !== b.comMix ||
    a.nCom !== b.nCom
  ) {
    return false;
  }
  const sa = a.seq;
  const sb = b.seq;
  if (sa.length !== sb.length) {
    return false;
  }
  for (let i = 0; i < sa.length && i < sb.length; i++) {
    if (sa[i] !== sb[i]) {
      return false;
    }
  }
  return true;
};

/** Where two prints first differ, for FFDEBUG: the byte offsets in each source, or what differs. */
export const rsSameCodeWhy = (a: RsCodePrint, b: RsCodePrint): string => {
  if (a.bad || b.bad) {
    return "the output does not lex";
  }
  if (a.nUnit !== b.nUnit || a.unitSum !== b.unitSum || a.unitMix !== b.unitMix) {
    return `the use, extern crate and mod items differ (${a.nUnit} and ${b.nUnit})`;
  }
  if (a.nCom !== b.nCom || a.comSum !== b.comSum || a.comMix !== b.comMix) {
    return `the comments differ (${a.nCom} and ${b.nCom})`;
  }
  const sa = a.seq;
  const sb = b.seq;
  for (let i = 0; i < sa.length && i < sb.length && i < a.at.length && i < b.at.length; i++) {
    if (sa[i] !== sb[i]) {
      return `the code differs at byte ${a.at[i]} of the input, ${b.at[i]} of the output`;
    }
  }
  return `the code differs in length (${sa.length} and ${sb.length} tokens)`;
};
