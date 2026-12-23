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
//   multiset, with its attributes and visibility (printed by the rules
//   below, as any item's are). A `use` tree counts as the set of its
//   flattened paths, so `a::{b}` is `a::b`, an empty `a::{}`
//   (which rustfmt removes) is nothing, a nested list is its paths, and a
//   path written twice in one tree counts once (UseTree::normalize);
// - a trailing comma before `)`, `]`, `}`, `>` or a closure's closing `|`,
//   and at the end of a where clause, is not code, but for the one comma of
//   a one-element tuple `(a,)`: a group `(..)` that is not a list (a call's
//   or a macro's arguments, a tuple struct's fields, a fn's parameters),
//   which the token before it tells as rustc's parser does (callLike), and
//   for a `(` after `}`, whether that `}` ended a statement (stmtEnd);
// - in a match block, the commas between arms and an arm's leading `|`
//   (match_arm_leading_pipes = Never) are not code, and an arm body or a
//   closure body `{ expr }` that is one expression is that expression
//   (match_arm_blocks, a closure's block added or removed);
// - a `;` after `return`, `break` or `continue` at a block's end
//   (trailing_semicolon), an empty statement `;`, a `;` after a `loop`,
//   `while` or `for` statement, and the `;` after a `macro_rules!` body's
//   last rule are not code;
// - nested parentheses `((e))` are `(e)` (remove_nested_parens), but for a
//   list's;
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
// - `extern` without an ABI is `extern "C"` (force_explicit_abi), and an
//   ABI string is the plain string of its value (format_extern writes
//   `"{symbol_unescaped}"`: `r"C"` and `"\x43"` are `"C"`) where that reads
//   back as the same value (no `"`, `\` or CR in it);
// - `pub(in crate)`, `pub(in self)` and `pub(in super)` are `pub(crate)`,
//   `pub(self)` and `pub(super)` (format_visibility);
// - empty generic args `<>` are not code, and neither is the `::` before
//   generic args or parenthesized args (`Vec::<u8>`, `Fn::(u8)`), which a
//   type path may have and rustfmt leaves out (in an expression, `f<T>(x)`
//   for `f::<T>(x)` would not compile);
// - `~const` is `[const]` (BoundConstness::as_str);
// - a raw identifier whose name is not a reserved word is that name (rustfmt
//   prints some paths with pprust, which writes `r#` only where it is needed);
// - a macro 2.0 definition with one branch, `macro m(args) { body }`, is
//   its braced form `macro m { (args) => { body } }`, which rustc makes of
//   it (parse_item_decl_macro) and rustfmt writes as it (rewrite_macro_def),
//   the branch's body in braces whatever its delimiters;
// - a `macro_rules!` rule's body `( .. )` or `[ .. ]` is `{ .. }`, which
//   rustfmt writes for every rule it formats (MacroBranch::rewrite), and
//   which rustc expands the same;
// - the `|` that starts a pattern, where rustc's parse_pat_allow_top_alt
//   takes one, is not code: a `let`'s or `for`'s pattern, an element of a
//   tuple, slice or tuple struct pattern, a struct pattern's field after its
//   `:` (markVerts tells it from a closure's `|`);
// - the `+` after the last of a list of bounds, and the `:` of an empty one
//   (`<T:>`, `trait A: {}`, `type X: ;`), are not code. The `:` of a where
//   predicate or an associated type's bound (`Iterator<Item:>`) is.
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

import { add32, bytesText, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { stableSort } from "../core/sort";
import {
  KW_AS,
  KW_ASYNC,
  KW_AUTO,
  KW_AWAIT,
  KW_BIKESHED,
  KW_BREAK,
  KW_CONST,
  KW_CONTINUE,
  KW_CRATE,
  KW_DEFAULT,
  KW_DO,
  KW_DYN,
  KW_ELSE,
  KW_ENUM,
  KW_EXTERN,
  KW_FALSE,
  KW_FN,
  KW_FOR,
  KW_GEN,
  KW_IF,
  KW_IMPL,
  KW_IN,
  KW_LET,
  KW_LOOP,
  KW_MATCH,
  KW_MACRO,
  KW_MACRO_RULES,
  KW_MOD,
  KW_MOVE,
  KW_PUB,
  KW_RETURN,
  KW_SAFE,
  KW_SELF,
  KW_SELF_TY,
  KW_STRUCT,
  KW_SUPER,
  KW_TRAIT,
  KW_TRUE,
  KW_TRY,
  KW_TYPE,
  KW_UNDERSCORE,
  KW_UNION,
  KW_UNSAFE,
  KW_USE,
  KW_WHERE,
  KW_WHILE,
  KW_YEET,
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
  T_RBRACE,
  T_RBRACKET,
  T_RPAREN,
  T_SEMI,
  T_BSTR,
  T_CSTR,
  T_RSTR,
  T_STR,
  rsIsReserved,
  rsIsWs,
  rsKeywordOf,
  rsUnicodeWsLen,
  skipBlockComment,
} from "./lexer";
import { rsAbiPlain, rsAbiValue } from "./utils";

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
  // The canonical tokens' hashes, and where each is in its source (with
  // `track` only, for FFDEBUG).
  seq: u64[] = [];
  at: i32[] = [];
  track: boolean = false;
  // With `cmp`, the tokens are not kept but compared, as they come, with
  // `ref` (another print's `seq`) from `pos`; `ok` until one differs.
  cmp: boolean = false;
  ref: u64[] = [];
  pos: i32 = 0;
  ok: boolean = true;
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

  /** Adds token hash `h`, from byte `at` of the source. */
  add(h: u64, at: i32): void {
    if (!this.cmp) {
      this.seq.push(h);
      if (this.track) {
        this.at.push(at);
      }
      return;
    }
    const r = this.ref;
    const pos = this.pos;
    if (this.ok && pos >= 0 && pos < r.length && r[pos] === h) {
      this.pos = pos + 1;
    } else {
      this.ok = false;
    }
  }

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

/**
 * The tokens a print reads: a punctuation token a char at a time, with
 * matched delimiters. Each is its kind `k`, `kw` (an identifier's keyword,
 * a literal's LIT_DOT_END) and `lt`, the lexed token of `t` it is (a part
 * of); its hash is made when it is read (rsTokHash). The arrays hold `n`
 * tokens and may be longer, with zeroes after.
 */
class RsCodeToks {
  t: RsTokens;
  n: i32 = 0;
  k: i32[];
  kw: i32[];
  lt: i32[];
  m: i32[];
  // The first print token of each lexed token, and `n` from the end on.
  first: i32[];
  // A token's span (rsTokSpan).
  sa: i32 = 0;
  se: i32 = 0;
  constructor(t: RsTokens, cap: i32) {
    this.t = t;
    this.k = rsZeroI32s(cap);
    this.kw = rsZeroI32s(cap);
    this.lt = rsZeroI32s(cap);
    this.m = rsZeroI32s(cap);
    this.first = rsZeroI32s(add32(t.nt, 1));
  }
}

/** `n` zeros; a negative or huge `n` faults and answers an empty array. */
const rsZeroI32s = (n: i32): i32[] => {
  if (n >= 0 && n <= 268435455) {
    return new Array<i32>(n);
  }
  fault();
  return [];
};

/** `xs` in an array of `cap` elements, with zeroes after. */
const rsGrowI32s = (xs: i32[], cap: i32): i32[] => {
  const out = rsZeroI32s(cap);
  for (let i = 0; i < xs.length && i < out.length; i++) {
    out[i] = xs[i];
  }
  return out;
};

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

/** Makes room in `x` for `cap` print tokens. */
const rsGrowToks = (x: RsCodeToks, cap: i32): void => {
  x.k = rsGrowI32s(x.k, cap);
  x.kw = rsGrowI32s(x.kw, cap);
  x.lt = rsGrowI32s(x.lt, cap);
  x.m = rsGrowI32s(x.m, cap);
};

/** Adds print token `k` with `kw` of lexed token `j` to `x`. */
const rsTokPush = (x: RsCodeToks, k: i32, kw: i32, j: i32): void => {
  const i = x.n;
  if (i < 0 || i >= 268435455) {
    fault();
    return;
  }
  if (i >= x.k.length || i >= x.kw.length || i >= x.lt.length || i >= x.m.length) {
    rsGrowToks(x, add32(add32(i, i), 16));
  }
  const ks = x.k;
  const kws = x.kw;
  const lts = x.lt;
  if (i < ks.length && i < kws.length && i < lts.length) {
    ks[i] = k;
    kws[i] = kw;
    lts[i] = j;
    x.n = i + 1;
  } else {
    fault();
  }
};

/** Whether float `src[a, e)`, after a `.` or not, is digits and dots only: a tuple index pair. */
const rsTupleIndexFloat = (afterDot: boolean, src: u8[], a: i32, e: i32): boolean => {
  if (!afterDot) {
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

/** The print tokens of lexed source `t`; null when it did not lex. */
const rsCodeToks = (t: RsTokens): RsCodeToks | null => {
  if (t.failed) {
    return null;
  }
  const nt = t.nt;
  const x = new RsCodeToks(t, add32(add32(nt, nt >> 2), 16));
  const src = t.src;
  const kind = t.kind;
  const lo = t.lo;
  const hi = t.hi;
  const tkw = t.kw;
  const match = t.match;
  const first = x.first;
  // The arrays start as zeroes: a 0 `kw` is not stored.
  let ks = x.k;
  let kws = x.kw;
  let lts = x.lt;
  let n = 0;
  let j = 0;
  while (j < nt && j < kind.length && j < lo.length && j < hi.length && j < tkw.length && j < match.length) {
    const k = kind[j];
    if (k === T_EOF) {
      break;
    }
    const a = lo[j];
    const e = hi[j];
    if (j < first.length) {
      first[j] = n;
    }
    // Room for the most print tokens a lexed token makes, one a byte.
    const room = add32(n, e > a ? sub32(e, a) : 1);
    if (room > ks.length || room > kws.length || room > lts.length || room > x.m.length) {
      x.n = n;
      rsGrowToks(x, add32(add32(room, room), 16));
      ks = x.k;
      kws = x.kw;
      lts = x.lt;
    }
    if (k >= T_SEMI && k <= T_PERCENTEQ) {
      let p = a;
      while (p >= 0 && p < e && p < src.length && n >= 0 && n < ks.length && n < lts.length) {
        ks[n] = toI32(src[p]);
        lts[n] = j;
        n++;
        p++;
      }
      if (p !== e) {
        fault();
        return null;
      }
      if (k === T_RPAREN || k === T_RBRACE || k === T_RBRACKET) {
        // A delimiter is a lexed token of its own, which the lexer matched.
        const o = match[j];
        const m = x.m;
        const pc = sub32(n, 1);
        if (o < 0 || o >= j || o >= first.length) {
          return null;
        }
        const po = first[o];
        if (po < 0 || po >= m.length || pc < 0 || pc >= m.length) {
          fault();
          return null;
        }
        m[po] = pc;
        m[pc] = po;
      }
      j++;
      continue;
    }
    const pn = sub32(n, 1);
    const afterDot = pn >= 0 && pn < ks.length && ks[pn] === 46;
    if (k === T_FLOAT && rsTupleIndexFloat(afterDot, src, a, e)) {
      // `x.0.1`: rustc reads the float `0.1` after `.` as `0`, `.`, `1`
      // (break_up_float), and `x.0 .1` is the same code.
      x.n = n;
      let s = a;
      for (let p = a; p <= e; p = add32(p, 1)) {
        if (p === e || (p >= 0 && p < src.length && toI32(src[p]) === 46)) {
          if (s < p) {
            rsTokPush(x, EK_LIT, 0, j);
          }
          if (p < e) {
            rsTokPush(x, 46, 0, j);
          }
          s = add32(p, 1);
        }
      }
      n = x.n;
      ks = x.k;
      kws = x.kw;
      lts = x.lt;
      j++;
      continue;
    }
    let pk = EK_LIT;
    let pkw = 0;
    if (k === T_IDENT) {
      pk = EK_IDENT;
      // `r#name` is not a keyword.
      const raw = e > add32(a, 2) && scByte(src, a) === 114 && scByte(src, add32(a, 1)) === 35;
      pkw = raw ? 0 : tkw[j];
    } else if (k === T_LIFETIME) {
      pk = EK_LIFETIME;
    } else if (k === T_DOC_LINE_OUTER || k === T_DOC_BLOCK_OUTER) {
      pk = EK_DOC_OUTER;
    } else if (k === T_DOC_LINE_INNER || k === T_DOC_BLOCK_INNER) {
      pk = EK_DOC_INNER;
    } else if (k === T_FLOAT && e > a && scByte(src, sub32(e, 1)) === 46) {
      pkw = LIT_DOT_END;
    }
    if (n < 0 || n >= ks.length || n >= kws.length || n >= lts.length) {
      fault();
      return null;
    }
    ks[n] = pk;
    kws[n] = pkw;
    lts[n] = j;
    n++;
    j++;
  }
  x.n = n;
  for (let q = j; q >= 0 && q < first.length; q++) {
    first[q] = n;
  }
  return x;
};

/**
 * Where print token `i` of `x`, of lexed token `j` at `src[a, e)`, starts
 * and ends, into `x.sa` and `x.se`: a part of a split float, or a char of a
 * punctuation token, or the whole token.
 */
const rsTokSpan = (x: RsCodeToks, i: i32, j: i32, a: i32, e: i32): void => {
  x.sa = a;
  x.se = e;
  const first = x.first;
  const j1 = add32(j, 1);
  const f = j >= 0 && j < first.length ? first[j] : -1;
  const f1 = j1 >= 0 && j1 < first.length ? first[j1] : -1;
  const ks = x.k;
  if (f < 0 || f1 < f || i < f || i >= f1 || i >= ks.length) {
    return;
  }
  const t = x.t;
  const kinds = t.kind;
  const lk = j < kinds.length ? kinds[j] : -1;
  if (lk === T_FLOAT && sub32(f1, f) > 1) {
    // The parts as rsCodeToks makes them.
    const src = t.src;
    let q = f;
    let s = a;
    for (let p = a; p <= e; p = add32(p, 1)) {
      if (p === e || (p >= 0 && p < src.length && toI32(src[p]) === 46)) {
        if (s < p) {
          if (q === i) {
            x.sa = s;
            x.se = p;
            return;
          }
          q = add32(q, 1);
        }
        if (p < e) {
          if (q === i) {
            x.sa = p;
            x.se = add32(p, 1);
            return;
          }
          q = add32(q, 1);
        }
        s = add32(p, 1);
      }
    }
    return;
  }
  if (ks[i] < 256) {
    x.sa = add32(a, sub32(i, f));
    x.se = add32(x.sa, 1);
  }
};

/** Where print token `i` of `x` is in its source, for FFDEBUG. */
const rsTokAt = (x: RsCodeToks, i: i32): i32 => {
  const lts = x.lt;
  const t = x.t;
  if (i < 0 || i >= x.n || i >= lts.length) {
    return -1;
  }
  const j = lts[i];
  if (j < 0 || j >= t.lo.length || j >= t.hi.length) {
    return -1;
  }
  rsTokSpan(x, i, j, t.lo[j], t.hi[j]);
  return x.sa;
};

/** The hash of print token `i` of `x`. */
const rsTokHash = (x: RsCodeToks, i: i32): u64 => {
  const ks = x.k;
  const lts = x.lt;
  if (i < 0 || i >= x.n || i >= ks.length || i >= lts.length) {
    fault();
    return 0;
  }
  const k = ks[i];
  if (k < 256) {
    return rsFnvByte(rsFnvByte(rsFnvOffset(), 1), k);
  }
  const t = x.t;
  const j = lts[i];
  const tlo = t.lo;
  const thi = t.hi;
  const tk = t.kind;
  if (j < 0 || j >= tlo.length || j >= thi.length || j >= tk.length) {
    fault();
    return 0;
  }
  const src = t.src;
  const a = tlo[j];
  const e = thi[j];
  const lk = tk[j];
  if (k === EK_IDENT) {
    let from = a;
    // `r#name`: the name, unless it is a reserved word (pprust's is_raw_guess).
    if (e > add32(a, 2) && scByte(src, a) === 114 && scByte(src, add32(a, 1)) === 35) {
      let bare = rsKeywordOf(src, add32(a, 2), e);
      if (bare === KW_GEN) {
        bare = 1; // reserved at edition 2024
      }
      if (!rsIsReserved(bare)) {
        from = add32(a, 2);
      }
    }
    return rsHashBytes(rsFnvByte(rsFnvOffset(), 2), src, from, e, false);
  }
  if (k === EK_LIFETIME) {
    return rsHashBytes(rsFnvByte(rsFnvOffset(), 5), src, a, e, false);
  }
  if (k === EK_DOC_OUTER || k === EK_DOC_INNER) {
    return rsHashBytes(rsFnvByte(rsFnvByte(rsFnvOffset(), 4), lk), src, a, e, true);
  }
  if (lk === T_FLOAT) {
    rsTokSpan(x, i, j, a, e);
    if (x.sa !== a || x.se !== e) {
      // A part of a split float: an integer.
      return rsHashBytes(rsFnvByte(rsFnvByte(rsFnvOffset(), 3), T_INT), src, x.sa, x.se, false);
    }
  }
  if (lk === T_STR || lk === T_BSTR || lk === T_CSTR) {
    return rsHashQuoted(rsFnvByte(rsFnvByte(rsFnvOffset(), 3), lk), src, a, e);
  }
  return rsHashBytes(rsFnvByte(rsFnvByte(rsFnvOffset(), 3), lk), src, a, e, false);
};

/** Whether lexed token `i` of `a` and token `j` of `b` are the same token: their kind and bytes. */
const rsSameTok = (a: RsTokens, i: i32, b: RsTokens, j: i32): boolean => {
  const ak = a.kind;
  const bk = b.kind;
  const alo = a.lo;
  const ahi = a.hi;
  const blo = b.lo;
  const bhi = b.hi;
  if (
    i < 0 ||
    j < 0 ||
    i >= a.nt ||
    j >= b.nt ||
    i >= ak.length ||
    i >= alo.length ||
    i >= ahi.length ||
    j >= bk.length ||
    j >= blo.length ||
    j >= bhi.length ||
    ak[i] !== bk[j]
  ) {
    return false;
  }
  const p = alo[i];
  const pe = ahi[i];
  const q = blo[j];
  const qe = bhi[j];
  if (sub32(pe, p) !== sub32(qe, q)) {
    return false;
  }
  const as = a.src;
  const bs = b.src;
  if (p < 0 || q < 0 || pe > as.length || qe > bs.length) {
    return false;
  }
  let y = q;
  for (let x = p; x < pe && x < as.length && y >= 0 && y < bs.length; x++) {
    if (as[x] !== bs[y]) {
      return false;
    }
    y++;
  }
  return true;
};

// How far apart two token streams may get at one edit and still be aligned
// past it, and how many equal tokens confirm a realignment.
const RS_ALIGN_REACH: i32 = 24;
const RS_ALIGN_CONFIRM: i32 = 3;

/** Whether `a` from `i` and `b` from `j` hold RS_ALIGN_CONFIRM equal tokens, forward or backward. */
const rsAlignsAt = (a: RsTokens, i: i32, b: RsTokens, j: i32, fwd: boolean): boolean => {
  for (let r = 0; r < RS_ALIGN_CONFIRM; r++) {
    const ii = fwd ? add32(i, r) : sub32(i, r);
    const jj = fwd ? add32(j, r) : sub32(j, r);
    if (r > 0 && (ii < 0 || ii >= a.nt) && (jj < 0 || jj >= b.nt)) {
      return true;
    }
    if (!rsSameTok(a, ii, b, jj)) {
      return false;
    }
  }
  return true;
};

/**
 * How many tokens of `a` from `i` are the same as the tokens of `b` from
 * `j` (rsSameTok), each pair put in `amap` (rsAlignToks).
 */
const rsSameRun = (a: RsTokens, i0: i32, b: RsTokens, j0: i32, amap: i32[]): i32 => {
  const ak = a.kind;
  const alo = a.lo;
  const ahi = a.hi;
  const as = a.src;
  const bk = b.kind;
  const blo = b.lo;
  const bhi = b.hi;
  const bs = b.src;
  const na = a.nt;
  const nb = b.nt;
  let i = i0;
  let j = j0;
  while (
    i >= 0 &&
    j >= 0 &&
    i < na &&
    j < nb &&
    i < ak.length &&
    i < alo.length &&
    i < ahi.length &&
    j < bk.length &&
    j < blo.length &&
    j < bhi.length &&
    j < amap.length &&
    ak[i] === bk[j]
  ) {
    const p = alo[i];
    const pe = ahi[i];
    const q0 = blo[j];
    if (p < 0 || q0 < 0 || pe < p || sub32(pe, p) !== sub32(bhi[j], q0)) {
      break;
    }
    let x = p;
    let q = q0;
    while (x < pe && x < as.length && q >= 0 && q < bs.length && as[x] === bs[q]) {
      x++;
      q++;
    }
    if (x !== pe) {
      break;
    }
    amap[j] = i + 1;
    i++;
    j++;
  }
  return sub32(i, i0);
};

/** rsSameRun backward: from `i` down to `fi` in `a` and `j` down to `fj` in `b`. */
const rsSameRunBack = (a: RsTokens, i0: i32, fi: i32, b: RsTokens, j0: i32, fj: i32, amap: i32[]): i32 => {
  const ak = a.kind;
  const alo = a.lo;
  const ahi = a.hi;
  const as = a.src;
  const bk = b.kind;
  const blo = b.lo;
  const bhi = b.hi;
  const bs = b.src;
  let i = i0;
  let j = j0;
  while (
    i >= fi &&
    j >= fj &&
    i >= 0 &&
    j >= 0 &&
    i < a.nt &&
    j < b.nt &&
    i < ak.length &&
    i < alo.length &&
    i < ahi.length &&
    j < bk.length &&
    j < blo.length &&
    j < bhi.length &&
    j < amap.length &&
    ak[i] === bk[j]
  ) {
    const p = alo[i];
    const pe = ahi[i];
    const q0 = blo[j];
    if (p < 0 || q0 < 0 || pe < p || sub32(pe, p) !== sub32(bhi[j], q0)) {
      break;
    }
    let x = p;
    let q = q0;
    while (x < pe && x < as.length && q >= 0 && q < bs.length && as[x] === bs[q]) {
      x++;
      q++;
    }
    if (x !== pe) {
      break;
    }
    amap[j] = i + 1;
    i--;
    j--;
  }
  return sub32(i0, i);
};

/**
 * Pairs the lexed tokens of output `b` with equal tokens of input `a`: for
 * each token of `b`, the index of its pair in `a` plus one, or 0. The
 * pairing is a guess, forward and then backward past small edits; the
 * check reuses it only where the paired tokens are the same.
 */
const rsAlignToks = (a: RsTokens, b: RsTokens): i32[] => {
  const na = a.nt;
  const nb = b.nt;
  const amap = rsZeroI32s(nb);
  let i = 0;
  let j = 0;
  while (i < na && j < nb) {
    const r = rsSameRun(a, i, b, j, amap);
    if (r > 0) {
      i = add32(i, r);
      j = add32(j, r);
      continue;
    }
    let found = false;
    for (let d = 1; d <= RS_ALIGN_REACH && !found; d++) {
      for (let s = 0; s <= d && !found; s++) {
        if (rsAlignsAt(a, add32(i, s), b, add32(j, sub32(d, s)), true)) {
          i = add32(i, s);
          j = add32(j, sub32(d, s));
          found = true;
        }
      }
    }
    if (!found) {
      break;
    }
  }
  const fi = i;
  const fj = j;
  i = sub32(na, 1);
  j = sub32(nb, 1);
  while (i >= fi && j >= fj) {
    const r = rsSameRunBack(a, i, fi, b, j, fj, amap);
    if (r > 0) {
      i = sub32(i, r);
      j = sub32(j, r);
      continue;
    }
    let found = false;
    for (let d = 1; d <= RS_ALIGN_REACH && !found; d++) {
      for (let s = 0; s <= d && !found; s++) {
        const i2 = sub32(i, s);
        const j2 = sub32(j, sub32(d, s));
        if (i2 >= fi && j2 >= fj && rsAlignsAt(a, i2, b, j2, false)) {
          i = i2;
          j = j2;
          found = true;
        }
      }
    }
    if (!found) {
      break;
    }
  }
  return amap;
};

/** Whether `amap` pairs every token of a `nb`-token output with the same token of an `na`-token input. */
const rsAllPaired = (amap: i32[], na: i32, nb: i32): boolean => {
  if (na !== nb || amap.length !== nb) {
    return false;
  }
  for (let j = 0; j < amap.length; j++) {
    if (amap[j] !== j + 1) {
      return false;
    }
  }
  return true;
};

/**
 * For each lexed token of output `b`, the run of paired tokens it is in
 * (each paired with the one after the previous one's pair), or -1. A float
 * starts no run: whether it is split depends on the token before it.
 */
const rsPairRuns = (b: RsTokens, amap: i32[]): i32[] => {
  const nb = b.nt;
  const runs = rsZeroI32s(nb);
  const kind = b.kind;
  let run = -1;
  let prev = -1;
  for (let j = 0; j < nb && j < runs.length && j < amap.length && j < kind.length; j++) {
    const i = sub32(amap[j], 1);
    const next = prev >= 0 && i === add32(prev, 1);
    if (i < 0 || (!next && kind[j] === T_FLOAT)) {
      runs[j] = -1;
      prev = -1;
      continue;
    }
    if (!next) {
      run = add32(run, 1);
    }
    runs[j] = run;
    prev = i;
  }
  return runs;
};

/** The comments in `t.src[from, to)`, a gap between tokens, but whitespace: each `[cs[i], ce[i])`. */
const rsGapComments = (t: RsTokens, from: i32, to: i32, cs: i32[], ce: i32[]): boolean => {
  const src = t.src;
  const n = t.n;
  if (n > src.length) {
    fault();
    return false;
  }
  let i = from;
  while (i >= 0 && i < to && i < n && i < src.length) {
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
      while (e >= 0 && e < to && e < n && e < src.length && toI32(src[e]) !== 10) {
        e++;
      }
    } else if (c === 47 && d === 42) {
      e = skipBlockComment(src, n, i);
      if (e < 0 || e > to) {
        e = to;
      }
    } else {
      // A shebang or a frontmatter: a run of text.
      while (e >= 0 && e < to && e < n && e < src.length && !rsIsWs(toI32(src[e])) && rsUnicodeWsLen(src, n, e) === 0) {
        e++;
      }
    }
    if (e <= i) {
      fault();
      return false;
    }
    cs.push(i);
    ce.push(e);
    i = e;
  }
  return true;
};

/**
 * The comments of lexed source `t`, what lies between its tokens but
 * whitespace: each `[cs[i], ce[i])`. Between two tokens that is the
 * comments the lexer passed over (RsTokens.cs), and before the first a
 * shebang or a frontmatter too, which is scanned for.
 */
const rsCommentRanges = (t: RsTokens, cs: i32[], ce: i32[]): boolean => {
  let from = 0;
  if (t.shebang > 0 || t.front > 0) {
    const lo = t.lo;
    const first = t.nt > 0 && lo.length > 0 ? lo[0] : t.n;
    if (!rsGapComments(t, 0, first, cs, ce)) {
      return false;
    }
    from = first;
  }
  const tcs = t.cs;
  const tce = t.ce;
  for (let i = 0; i < tcs.length && i < tce.length; i++) {
    const s = tcs[i];
    const e = tce[i];
    if (s >= from) {
      cs.push(s);
      ce.push(e);
    }
  }
  return true;
};

/** Adds the comments `[cs[i], ce[i])` of `src` to `p`, by their non-whitespace text. */
const rsAddComments = (src: u8[], cs: i32[], ce: i32[], p: RsCodePrint): void => {
  for (let i = 0; i < cs.length && i < ce.length; i++) {
    p.addComment(rsHashBytes(rsFnvByte(rsFnvOffset(), 6), src, cs[i], ce[i], true));
  }
};

/** The comments of lexed source `t`, into `p`. */
const rsCodeComments = (t: RsTokens, p: RsCodePrint): void => {
  const cs: i32[] = [];
  const ce: i32[] = [];
  rsCommentRanges(t, cs, ce);
  rsAddComments(t.src, cs, ce, p);
};

/** Whether the bytes `a[p, pe)` are `b[q, qe)`. */
const rsSameBytesAt = (a: u8[], p: i32, pe: i32, b: u8[], q: i32, qe: i32): boolean => {
  if (sub32(pe, p) !== sub32(qe, q) || p < 0 || q < 0) {
    return false;
  }
  let y = q;
  for (let x = p; x < pe && x < a.length && y < b.length; x++) {
    if (a[x] !== b[y]) {
      return false;
    }
    y++;
  }
  return true;
};

/** Whether lexed sources `a` and `b` hold the same comments, as multisets of their non-whitespace text. */
const rsSameComments = (a: RsTokens, b: RsTokens): boolean => {
  const as: i32[] = [];
  const ae: i32[] = [];
  const bs: i32[] = [];
  const be: i32[] = [];
  if (!rsCommentRanges(a, as, ae) || !rsCommentRanges(b, bs, be)) {
    return false;
  }
  // The same comments in the same order are the same multiset.
  let same = as.length === bs.length;
  for (let i = 0; same && i < as.length && i < ae.length && i < bs.length && i < be.length; i++) {
    same = rsSameBytesAt(a.src, as[i], ae[i], b.src, bs[i], be[i]);
  }
  if (same) {
    return true;
  }
  const pa = new RsCodePrint();
  const pb = new RsCodePrint();
  rsAddComments(a.src, as, ae, pa);
  rsAddComments(b.src, bs, be, pb);
  return pa.comSum === pb.comSum && pa.comMix === pb.comMix && pa.nCom === pb.nCom;
};

// The walks' modes: every group walked; an output's, which leaves out the
// groups it can pair with the input's (RsCodeWalk.emitGroup); an input's,
// which leaves out the groups the output's left out with the same kind.
// WM_ALL = 0, the field initializer RsCodeWalk.mode writes as a literal.
const WM_OUT: i32 = 1;
const WM_IN: i32 = 2;

/** What the two walks of rsKeptCode share: the pairing, and the groups left out. */
class RsCodeSkip {
  // The output's lexed tokens' pairs plus one (rsAlignToks) and runs (rsPairRuns).
  amap: i32[];
  runs: i32[];
  // The input's print tokens' first print token of each lexed token.
  firstIn: i32[];
  // For each input print token, the kind plus one of the group opened
  // there that the output's walk left out, and the output's token.
  gk: i32[];
  at: i32[];
  constructor(amap: i32[], runs: i32[], firstIn: i32[], nIn: i32) {
    this.amap = amap;
    this.runs = runs;
    this.firstIn = firstIn;
    this.gk = rsZeroI32s(nIn);
    this.at = rsZeroI32s(nIn);
  }
}

/** The token that stands for a group the output's token `o` opens, of kind `gk`, which both walks left out. */
const rsLeftOut = (o: i32, gk: i32): u64 => {
  const h = rsFnvByte(rsFnvByte(rsFnvByte(rsFnvOffset(), 8), gk), o & 255);
  return rsMix(rsFold(h, toU64(o >= 0 ? o : 0)));
};

/** The canonical walk over one source's print tokens (the rules at the top of this file). */
class RsCodeWalk {
  x: RsCodeToks;
  p: RsCodePrint;
  // The hash of the string `"C"`, which force_explicit_abi writes.
  abiC: u64;
  bracketOpen: u64;
  bracketClose: u64;
  // WM_ALL, or what rsKeptCode's walks leave out (emitGroup), with `skip`.
  mode: i32 = 0; // WM_ALL
  skip: RsCodeSkip;
  // For each token, 1 where it is the `}` that ends a statement or a match
  // arm's body (stmtEnd), which a `(` after it does not call.
  ends: i32[];
  // For each token, 1 where it is the `|` that starts a pattern (markVerts);
  // empty until there is one.
  verts: i32[] = [];
  constructor(x: RsCodeToks, p: RsCodePrint, skip: RsCodeSkip) {
    this.x = x;
    this.p = p;
    this.skip = skip;
    this.ends = rsZeroI32s(x.n);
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
    if (i >= 0 && i < this.x.n && i < m.length) {
      return m[i];
    }
    fault();
    return -1;
  }

  hAt(i: i32): u64 {
    return rsTokHash(this.x, i);
  }

  emit(i: i32): void {
    this.p.add(this.hAt(i), this.p.track ? rsTokAt(this.x, i) : -1);
  }

  emitHash(h: u64, i: i32): void {
    this.p.add(h, this.p.track ? rsTokAt(this.x, i) : -1);
  }

  /** The hash of punctuation char `k`, as rsTokHash makes it. */
  punctHash(k: i32): u64 {
    return rsFnvByte(rsFnvByte(rsFnvOffset(), 1), k);
  }

  /**
   * Emits the macro 2.0 definition with one branch from `macro` at `i`
   * (before `b`) in its braced form, `macro m { (args) => { body } }`, and
   * answers where it ends; or answers `i` for any other. rustc reads
   * `macro m(args) { body }` as that braced form (parse_item_decl_macro),
   * and rustfmt writes the braced form with one branch as `macro m(args) {
   * body }` (rewrite_macro_def's multi_branch_style), the body in braces
   * whatever its delimiters (MacroBranch::rewrite). The args are walked
   * alike in both forms.
   */
  macroOneBranch(i: i32, b: i32): i32 {
    const name = add32(i, 1);
    const o = add32(i, 2);
    if (this.kAt(name) !== EK_IDENT || o >= b) {
      return i;
    }
    const ko = this.kAt(o);
    if (ko === 40) {
      // macro m(args) { body }
      const pc = this.mAt(o);
      const bo = add32(pc, 1);
      if (pc <= o || bo >= b || this.kAt(bo) !== 123) {
        return i;
      }
      const bc = this.mAt(bo);
      if (bc <= bo || bc >= b) {
        return i;
      }
      this.emit(i);
      this.emit(name);
      this.emitHash(this.punctHash(123), o);
      this.emitArgs(o, pc);
      this.emitHash(this.punctHash(61), pc);
      this.emitHash(this.punctHash(62), pc);
      this.emitGroup(bo, GK_BLOCK);
      this.emitHash(this.punctHash(125), bc);
      return add32(bc, 1);
    }
    if (ko !== 123) {
      return i;
    }
    // macro m { (args) => { body } }, with nothing after the branch.
    const oc = this.mAt(o);
    const p = add32(o, 1);
    if (oc <= o || oc >= b || this.kAt(p) !== 40) {
      return i;
    }
    const pc = this.mAt(p);
    const ro = add32(pc, 3);
    if (pc <= p || this.kAt(add32(pc, 1)) !== 61 || this.kAt(add32(pc, 2)) !== 62) {
      return i;
    }
    const kr = this.kAt(ro);
    if (kr !== 40 && kr !== 91 && kr !== 123) {
      return i;
    }
    const rc = this.mAt(ro);
    if (rc <= ro || add32(rc, 1) !== oc) {
      return i;
    }
    this.emit(i);
    this.emit(name);
    this.emit(o);
    this.emitArgs(p, pc);
    this.emit(add32(pc, 1));
    this.emit(add32(pc, 2));
    if (kr === 123) {
      this.emitGroup(ro, GK_BLOCK);
    } else {
      this.emitHash(this.punctHash(123), ro);
      this.walk(add32(ro, 1), rc, GK_BLOCK, ro);
      this.emitHash(this.punctHash(125), rc);
    }
    this.emit(oc);
    return add32(oc, 1);
  }

  /** Emits a macro 2.0 branch's args, the group `(..)` from `o` to `c`. */
  emitArgs(o: i32, c: i32): void {
    this.emit(o);
    this.walk(add32(o, 1), c, GK_BRACKET, o);
    this.emit(c);
  }

  /**
   * The hash of literal print token `i` after `extern`: a string ABI is the
   * plain string of its value, as format_extern writes it
   * (`"{symbol_unescaped}"`: `r"C"` and `"\x43"` are `"C"`), where that
   * reads back as the same value (rsAbiPlain); any other literal is itself.
   */
  abiHash(i: i32): u64 {
    const x = this.x;
    const lts = x.lt;
    const t = x.t;
    const j = i >= 0 && i < x.n && i < lts.length ? lts[i] : -1;
    if (j < 0 || j >= t.kind.length || j >= t.lo.length || j >= t.hi.length) {
      return this.hAt(i);
    }
    const lk = t.kind[j];
    const a = t.lo[j];
    const e = t.hi[j];
    if ((lk !== T_STR && lk !== T_RSTR) || a < 0 || a > e || e > t.src.length) {
      return this.hAt(i);
    }
    const v = rsAbiValue(bytesText(t.src, a, e), lk === T_RSTR);
    return rsAbiPlain(v) ? rsLitHashStr(T_STR, `"${v}"`) : this.hAt(i);
  }

  /** The hash of tokens [a, e) folded after `h`. */
  foldRange(h0: u64, a: i32, e: i32): u64 {
    let h = h0;
    for (let i = a; i < e; i++) {
      h = rsFold(h, this.hAt(i));
    }
    return h;
  }

  /**
   * Whether the group `(..)` opened at `o` holds a list rather than a
   * parenthesized expression, type or pattern or a tuple: a call's
   * arguments, a tuple struct's or variant's fields or pattern, a fn's
   * parameters, `Fn(..)` sugar, a macro call's or an attribute's arguments.
   * rustc reads a `(` as a call's where it follows a whole operand, in
   * parse_expr_dot_or_call_with's postfix loop, and as a parenthesized
   * expression or tuple where an operand starts (parse_expr_tuple_parens);
   * in a type or a pattern, a list follows a path, and a tuple starts where
   * a type or pattern does. So the token before `(` decides: an operand's
   * last token (a name, a literal, `)`, `]`, `}`, `?`, a path's generic
   * args) or an operator's or keyword's; and a `}` that ends a statement
   * (stmtEnd) ends no operand.
   */
  callLike(o: i32): boolean {
    const p = sub32(o, 1);
    const kp = this.kAt(p);
    if (kp === 125) {
      // A block's or a struct literal's end, but a statement's (stmtEnd):
      // a block-like expression statement, an item or a braced macro call
      // ends at its `}`, and a match arm's block-like body does.
      return !this.endsAt(p);
    }
    if (kp === 41) {
      // A call's or a group's end, but a visibility's `pub(..)`, which a
      // tuple struct's field type may follow (parse_visibility).
      return this.kwAt(sub32(this.mAt(p), 1)) !== KW_PUB;
    }
    if (kp === 93) {
      // An index's or an array's end, but an attribute's `#[..]` or `#![..]`
      // on the expression, field or param that follows.
      const q = sub32(this.mAt(p), 1);
      const kq = this.kAt(q);
      return kq !== 35 && !(kq === 33 && this.kAt(sub32(q, 1)) === 35);
    }
    if (kp === 63) {
      // The try operator, but a macro repetition's `$(..)?`.
      const pc = sub32(p, 1);
      return this.kAt(pc) !== 41 || this.kAt(sub32(this.mAt(pc), 1)) !== 36;
    }
    if (kp === 33) {
      // A macro call's `!`, after its path; a negation's after an operator
      // or a keyword (`!(b)`, `return !(b)`).
      const q = sub32(p, 1);
      return this.kAt(q) === EK_IDENT && this.operandName(q);
    }
    if (kp === 62) {
      return this.genericsCall(p);
    }
    if (kp === EK_LIT) {
      return true;
    }
    return kp === EK_IDENT && this.operandName(p);
  }

  /**
   * Whether identifier `p` ends a path or an operand: a name, a field or
   * method name after `.` (`x.await` too), `self`, `Self`, `super`,
   * `crate`, `true`, `false`, and `fn` (a fn pointer type's parameters); a
   * keyword that an operand follows does not (`return`, `in`, `do yeet`,
   * `try bikeshed`).
   */
  operandName(p: i32): boolean {
    const w = this.kwAt(p);
    const q = sub32(p, 1);
    if (this.kAt(q) === 46 && this.kAt(sub32(q, 1)) !== 46) {
      return true;
    }
    if (w === KW_YEET) {
      return this.kwAt(q) !== KW_DO;
    }
    if (w === KW_BIKESHED) {
      return this.kwAt(q) !== KW_TRY;
    }
    return (
      w === 0 ||
      w >= 60 ||
      w === KW_SELF_TY ||
      w === KW_SELF ||
      w === KW_SUPER ||
      w === KW_CRATE ||
      w === KW_FN ||
      w === KW_TRUE ||
      w === KW_FALSE
    );
  }

  /**
   * Whether the `>` at `p`, before a `(`, closes the generic args of a path
   * that a list follows: a turbofish `::<..>` (an expression's or a
   * pattern's path, PathStyle::Expr and Pat, which take generic args only
   * after `::`), or the generics of `fn name<..>` or `struct name<..>`.
   * Else it is an operator (`x > (y)`, `x >> (y)`), `->` or `=>`, or closes
   * generics a type follows (`impl<T> (T,)`). The `<` it closes is found
   * back at its level, past the groups; a `;`, `=>` or an opening
   * delimiter there means there is none.
   */
  genericsCall(p: i32): boolean {
    const kq = this.kAt(sub32(p, 1));
    if (kq === 45 || kq === 61) {
      return false;
    }
    const o = this.angleOpen(p, 0);
    const kb = this.kAt(sub32(o, 1));
    if (o < 0) {
      return false;
    }
    if (kb === 58 && this.kAt(sub32(o, 2)) === 58) {
      return true;
    }
    const w = this.nameKw(sub32(o, 1));
    return w === KW_FN || w === KW_STRUCT;
  }

  /** The `<` from `a` that the generics' `>` at `p` closes, past the groups between them, or -1. */
  angleOpen(p: i32, a: i32): i32 {
    let d = 1;
    let i = sub32(p, 1);
    while (i >= a) {
      const k = this.kAt(i);
      if (k === 41 || k === 93 || k === 125) {
        const q = this.mAt(i);
        if (q < 0 || q >= i) {
          return -1;
        }
        i = sub32(q, 1);
        continue;
      }
      if (k === 40 || k === 91 || k === 123 || k === 59 || k === 0) {
        return -1;
      }
      if (k === 62) {
        const kb = this.kAt(sub32(i, 1));
        if (kb === 61) {
          return -1;
        }
        if (kb !== 45 && d < 2147483647) {
          d = add32(d, 1);
        }
      } else if (k === 60) {
        d = sub32(d, 1);
        if (d === 0) {
          return i;
        }
      }
      i = sub32(i, 1);
    }
    return -1;
  }

  /** The keyword before the name at `i` (`fn f`, or `fn $f` in a macro's body), or -1. */
  nameKw(i: i32): i32 {
    if (this.kAt(i) !== EK_IDENT) {
      return -1;
    }
    const q = sub32(i, 1);
    return this.kwAt(this.kAt(q) === 36 ? sub32(q, 1) : q);
  }

  /** The keyword of the item whose name, and generics if any, end before the `:` at `c`: `trait A<T>:`, or -1. */
  headerKw(c: i32, a: i32): i32 {
    let j = sub32(c, 1);
    if (this.angleClose(j)) {
      j = sub32(this.angleOpen(j, a), 1);
    }
    return this.nameKw(j);
  }

  /**
   * Whether the `:` at `c` follows a param's name in the generics of an item,
   * an impl or a `for<..>`, rather than a where predicate's type or the name
   * of an associated type.
   */
  inParams(c: i32, a: i32): boolean {
    const kn = this.kAt(sub32(c, 1));
    if (kn !== EK_IDENT && kn !== EK_LIFETIME) {
      return false;
    }
    // (As from a `>` at `c`.)
    const o = this.angleOpen(c, a);
    if (o < 0) {
      return false;
    }
    const before = sub32(o, 1);
    const w = this.kwAt(before);
    const h = this.nameKw(before);
    return (
      w === KW_IMPL ||
      w === KW_FOR ||
      h === KW_FN ||
      h === KW_STRUCT ||
      h === KW_ENUM ||
      h === KW_UNION ||
      h === KW_TRAIT ||
      h === KW_TYPE
    );
  }

  /**
   * What the bounds that end at `p` follow: the `dyn` or `impl` of a type, or
   * the `:` after a param, a type or a name; or -1 where the tokens back to
   * it are not all bounds' (a macro's `$(..)+` has none).
   */
  boundsOpen(p: i32, a: i32): i32 {
    let i = p;
    while (i >= a) {
      const k = this.kAt(i);
      const kb = this.kAt(sub32(i, 1));
      if (k === 62) {
        // `->` of `Fn(A) -> B`, or generic args.
        const o = kb === 45 ? sub32(i, 1) : this.angleClose(i) ? this.angleOpen(i, a) : -1;
        if (o < 0) {
          return -1;
        }
        i = sub32(o, 1);
        continue;
      }
      if (k === 41 || k === 93) {
        const q = this.mAt(i);
        if (q < a || q >= i || this.kAt(sub32(q, 1)) === 36) {
          return -1;
        }
        i = sub32(q, 1);
        continue;
      }
      if (k === 58) {
        if (kb !== 58) {
          return i;
        }
        i = sub32(i, 2);
        continue;
      }
      if (k === EK_IDENT) {
        const w = this.kwAt(i);
        if (w === KW_DYN || w === KW_IMPL) {
          return i;
        }
      } else if (k !== EK_LIFETIME && k !== 43 && k !== 63 && k !== 126 && k !== 36) {
        return -1;
      }
      i = sub32(i, 1);
    }
    return -1;
  }

  /**
   * Whether the `+` at `i`, in a group's tokens [a, b), ends a list of bounds
   * (rustc's parse_generic_bounds takes one there): no operand follows it,
   * and bounds come before it. Before `{` or `=`, which an expression has
   * after a `+` too (`S { a: b + { c } }`, `a += b`), what the bounds follow
   * decides.
   */
  trailingPlus(i: i32, a: i32, b: i32, inWhere: boolean): boolean {
    const n = add32(i, 1);
    const kn = n < b ? this.kAt(n) : 0;
    if (
      n < b &&
      kn !== 44 &&
      kn !== 62 &&
      kn !== 59 &&
      kn !== 61 &&
      kn !== 123 &&
      !(kn === EK_IDENT && this.kwAt(n) === KW_WHERE)
    ) {
      return false;
    }
    const before = sub32(i, 1);
    const o = this.boundsOpen(before, a);
    if (o < 0 || o === before) {
      return false;
    }
    if (this.kAt(o) !== 58) {
      return kn !== 61;
    }
    if (kn === 61) {
      return this.inParams(o, a) || this.headerKw(o, a) === KW_TYPE;
    }
    return kn !== 123 || inWhere || this.headerKw(o, a) === KW_TRAIT;
  }

  /** Whether the `:` at `i`, in a group's tokens [a, b), starts an empty list of bounds that may go without it. */
  emptyBounds(i: i32, a: i32, b: i32): boolean {
    const n = add32(i, 1);
    if (n >= b) {
      return false;
    }
    const kn = this.kAt(n);
    if (kn === 44 || kn === 62) {
      return this.inParams(i, a);
    }
    if (kn === 61) {
      return this.inParams(i, a) || this.headerKw(i, a) === KW_TYPE;
    }
    if (kn === 59) {
      return this.headerKw(i, a) === KW_TYPE;
    }
    if (kn === 123) {
      return this.headerKw(i, a) === KW_TRAIT;
    }
    if (kn === EK_IDENT && this.kwAt(n) === KW_WHERE) {
      const w = this.headerKw(i, a);
      return w === KW_TRAIT || w === KW_TYPE;
    }
    return false;
  }

  endsAt(p: i32): boolean {
    const ends = this.ends;
    return p >= 0 && p < ends.length && ends[p] !== 0;
  }

  vertAt(i: i32): boolean {
    const v = this.verts;
    return i >= 0 && i < v.length && v[i] !== 0;
  }

  markVert(i: i32): void {
    if (this.verts.length === 0) {
      this.verts = rsZeroI32s(this.x.n);
    }
    const v = this.verts;
    if (i >= 0 && i < v.length) {
      v[i] = 1;
    }
  }

  /**
   * Marks each `|` that starts a pattern (verts) in the pattern or patterns
   * from `a`, which end by `b`, at a `;`, `=`, `in` or `if`. With `top`, one
   * may start the pattern at `a` itself; with `typed`, a `:` at this level
   * starts a type, up to the next `,`. A pattern holds no closure but in a
   * macro call's arguments, a const block or generic args, which are left
   * out, so any other `|` in it is an or-pattern's.
   */
  markVerts(a: i32, b: i32, top: boolean, typed: boolean): void {
    let lead = top;
    let inType = false;
    let i = a;
    while (i < b) {
      const k = this.kAt(i);
      const kb = this.kAt(sub32(i, 1));
      if (k === 40 || k === 91 || k === 123) {
        const q = this.closeAt(i, b);
        if (q < 0) {
          return;
        }
        const w = this.kwAt(sub32(i, 1));
        if (!inType && (k === 123 ? kb === 62 || (kb === EK_IDENT && w !== KW_CONST) : kb !== 33 && kb !== 35)) {
          this.markVerts(add32(i, 1), q, k !== 123, false);
        }
        lead = false;
        i = add32(q, 1);
        continue;
      }
      if (k === 60) {
        const q = this.angleEnd(i, b);
        if (q < 0) {
          return;
        }
        lead = false;
        i = add32(q, 1);
        continue;
      }
      const w = this.kwAt(i);
      if (k === 59 || (k === 61 && kb !== 46) || w === KW_IN || w === KW_IF) {
        return;
      }
      if (k === 124 && lead) {
        this.markVert(i);
      }
      lead = false;
      if (k === 44) {
        if (top && typed) {
          return; // (No `let` pattern has one.)
        }
        inType = false;
        lead = !typed;
      } else if (k === 58 && kb !== 58 && this.kAt(add32(i, 1)) !== 58) {
        inType = typed;
        lead = !typed;
      }
      i++;
    }
  }

  /** Whether the token at `p` ends an operand, so that a `|` after it is an operator (or an or-pattern's). */
  operandEnd(p: i32): boolean {
    const k = this.kAt(p);
    if (k === 125) {
      return !this.endsAt(p);
    }
    return (
      k === 41 ||
      k === 93 ||
      k === 63 ||
      k === EK_LIT ||
      this.angleClose(p) ||
      (k === EK_IDENT && (this.operandName(p) || this.kwAt(p) === KW_UNDERSCORE))
    );
  }

  /**
   * Marks the patterns that token `i` starts, before `b`: a `let`'s, a `for`
   * loop's, a fn's params', or a closure's between its `|`s; or token `i`
   * itself, a `|` where an operand starts that no other closes. Answers a
   * closure's closing `|`, or the second of `||`, else -1.
   */
  markPatterns(i: i32, b: i32, prev: i32): i32 {
    const n = add32(i, 1);
    const w = this.kwAt(i);
    if (w === KW_LET) {
      this.markVerts(n, b, true, true);
    } else if (w === KW_FOR) {
      // (Not `impl T for S`, nor a `for<..>` binder.)
      if (this.kAt(n) !== 60 && (prev < 0 || !this.operandEnd(prev))) {
        const e = this.inAt(n, b);
        if (e >= 0) {
          this.markVerts(n, e, true, false);
        }
      }
    } else if (w === KW_FN) {
      let o = add32(n, this.kAt(n) === 36 ? 2 : 1);
      if (this.kAt(o) === 60) {
        o = add32(this.angleEnd(o, b), 1);
      }
      const c = o > n && this.kAt(o) === 40 ? this.closeAt(o, b) : -1;
      if (c >= 0) {
        this.markVerts(add32(o, 1), c, false, true);
      }
    } else if (this.kAt(i) === 124) {
      if (this.kAt(n) === 124) {
        return n;
      }
      if (prev < 0 || !this.operandEnd(prev)) {
        let j = n;
        while (j < b && this.kAt(j) !== 124) {
          const q = this.closeAt(j, b);
          j = add32(q > j ? q : j, 1);
        }
        if (j < b) {
          this.markVerts(n, j, false, true);
          return j;
        }
        if (n < b) {
          // No `|` closes it: a pattern in a macro call's arguments.
          this.markVert(i);
        }
      }
    }
    return -1;
  }

  /** The token that closes the group opened at `o`, before `b`, or -1. */
  closeAt(o: i32, b: i32): i32 {
    if (o < 0 || o >= b) {
      return -1;
    }
    const q = this.mAt(o);
    return q > o && q < b ? q : -1;
  }

  /** Marks `}` at `e` as the end of a statement (callLike), when it is one. */
  markEnd(e: i32): void {
    const ends = this.ends;
    if (e >= 0 && e < ends.length && this.kAt(e) === 125) {
      ends[e] = 1;
    }
  }

  /** The first token from `i` past outer attributes and doc comments. */
  pastOuterAttrs(i0: i32, b: i32): i32 {
    let i = i0;
    while (i < b) {
      const k = this.kAt(i);
      if (k === EK_DOC_OUTER) {
        i++;
      } else if (k === 35 && this.kAt(add32(i, 1)) === 91) {
        const q = this.closeAt(add32(i, 1), b);
        if (q < 0) {
          return b;
        }
        i = add32(q, 1);
      } else {
        break;
      }
    }
    return i;
  }

  /**
   * The `}` that ends the statement starting at `s` (before `b`), or -1 for
   * a statement that does not end at a `}` of its own. rustc's
   * parse_stmt_without_recovery parses an item, a macro call or an
   * expression statement; an item with a body ends at its `}`, a braced
   * macro call statement too (parse_stmt_mac, unless `.` or `?` follows),
   * and an expression statement under Restrictions::STMT_EXPR ends where a
   * block-like expression does (expr_is_complete in
   * parse_expr_dot_or_call_with: a `(` or `[` after it is not a call or an
   * index). With `arm`, a match arm's body, which parse_arm parses under
   * STMT_EXPR too, and where a braced macro call does not end the body.
   */
  stmtEnd(s0: i32, b: i32, arm: boolean): i32 {
    const s = this.pastOuterAttrs(s0, b);
    if (s >= b) {
      return -1;
    }
    const e = this.blockLikeEnd(s, b);
    if (e >= 0 || arm) {
      return e;
    }
    return this.itemEnd(s, b);
  }

  /**
   * The `}` that ends the block-like expression starting at `s`
   * (classify::expr_is_complete: a block, `unsafe` or `const` block, `try`
   * block, `loop`, `while`, `for`, `if` with its `else` chain, or `match`,
   * labeled or not), or -1 for any other expression. An `async` or `gen`
   * block is not one.
   */
  blockLikeEnd(s0: i32, b: i32): i32 {
    let s = s0;
    if (this.kAt(s) === EK_LIFETIME && this.kAt(add32(s, 1)) === 58 && this.kAt(add32(s, 2)) !== 58) {
      s = add32(s, 2);
    }
    if (s >= b) {
      return -1;
    }
    const k = this.kAt(s);
    if (k === 123) {
      return this.closeAt(s, b);
    }
    const w = this.kwAt(s);
    const n = add32(s, 1);
    if (w === KW_UNSAFE || w === KW_CONST || w === KW_LOOP) {
      return this.kAt(n) === 123 ? this.closeAt(n, b) : -1;
    }
    if (w === KW_TRY) {
      // `try { }`, or `try bikeshed Ty { }`.
      const o = this.kAt(n) === 123 ? n : this.kwAt(n) === KW_BIKESHED ? this.depth0Brace(add32(n, 1), b) : -1;
      return o >= 0 ? this.closeAt(o, b) : -1;
    }
    if (w === KW_WHILE || w === KW_MATCH) {
      const o = this.condBrace(n, b);
      return o >= 0 ? this.closeAt(o, b) : -1;
    }
    if (w === KW_FOR) {
      // (`for<'a> |x| ..` is a closure.)
      if (this.kAt(n) === 60) {
        return -1;
      }
      const j = this.inAt(n, b);
      const o = j >= 0 ? this.condBrace(add32(j, 1), b) : -1;
      return o >= 0 ? this.closeAt(o, b) : -1;
    }
    if (w === KW_IF) {
      let i = s;
      while (i < b) {
        const o = this.condBrace(add32(i, 1), b);
        const c = o >= 0 ? this.closeAt(o, b) : -1;
        if (c < 0) {
          return -1;
        }
        if (this.kwAt(add32(c, 1)) !== KW_ELSE) {
          return c;
        }
        const e = add32(c, 2);
        if (this.kwAt(e) === KW_IF) {
          i = e;
          continue;
        }
        return this.kAt(e) === 123 ? this.closeAt(e, b) : -1;
      }
    }
    return -1;
  }

  /**
   * The `}` that ends the item starting at `s` (past its attributes) whose
   * body is braced, or a braced macro call statement's, or -1: an item
   * that ends in `;`, or no item.
   */
  itemEnd(s: i32, b: i32): i32 {
    let i = s;
    if (this.kwAt(i) === KW_PUB) {
      i = add32(i, 1);
      if (this.kAt(i) === 40) {
        const q = this.closeAt(i, b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
      }
    }
    // The qualifiers, each before another qualifier or an item's keyword.
    while (i < b) {
      const w = this.kwAt(i);
      const n = add32(i, 1);
      const wn = this.kwAt(n);
      const kindNext =
        wn === KW_FN ||
        wn === KW_IMPL ||
        wn === KW_TRAIT ||
        wn === KW_EXTERN ||
        wn === KW_UNSAFE ||
        wn === KW_CONST ||
        wn === KW_ASYNC ||
        wn === KW_SAFE ||
        wn === KW_AUTO ||
        wn === KW_MOD;
      if (w === KW_EXTERN) {
        let j = n;
        if (this.kAt(j) === EK_LIT) {
          j = add32(j, 1);
        }
        if (this.kAt(j) === 123) {
          return this.closeAt(j, b);
        }
        i = j;
        continue;
      }
      if ((w === KW_CONST || w === KW_UNSAFE || w === KW_ASYNC || w === KW_GEN) && kindNext) {
        i = n;
        continue;
      }
      if ((w === KW_DEFAULT || w === KW_SAFE || w === KW_AUTO) && kindNext) {
        i = n;
        continue;
      }
      break;
    }
    if (i >= b) {
      return -1;
    }
    const w = this.kwAt(i);
    const n = add32(i, 1);
    if (
      w === KW_FN ||
      w === KW_STRUCT ||
      w === KW_ENUM ||
      w === KW_IMPL ||
      w === KW_TRAIT ||
      w === KW_MOD ||
      w === KW_MACRO ||
      (w === KW_UNION && this.kAt(n) === EK_IDENT)
    ) {
      const o = this.depth0Brace(n, b);
      return o >= 0 ? this.closeAt(o, b) : -1;
    }
    if (w === KW_MACRO_RULES && this.kAt(n) === 33) {
      const o = add32(i, 3);
      return this.kAt(add32(i, 2)) === EK_IDENT && this.kAt(o) === 123 ? this.closeAt(o, b) : -1;
    }
    // A braced macro call: a path, `!`, `{ }`, and no `.` or `?` after it.
    let j = i;
    if (this.kAt(j) === 58 && this.kAt(add32(j, 1)) === 58) {
      j = add32(j, 2);
    }
    while (j < b && this.kAt(j) === EK_IDENT && this.operandName(j)) {
      const n2 = add32(j, 1);
      if (this.kAt(n2) === 58 && this.kAt(add32(n2, 1)) === 58) {
        j = add32(n2, 2);
        continue;
      }
      if (this.kAt(n2) !== 33 || this.kAt(add32(n2, 1)) !== 123) {
        return -1;
      }
      const c = this.closeAt(add32(n2, 1), b);
      const ka = this.kAt(add32(c, 1));
      return c >= 0 && ka !== 46 && ka !== 63 ? c : -1;
    }
    return -1;
  }

  /** The first `in` at this level from `i` (a for loop's), or -1. */
  inAt(i0: i32, b: i32): i32 {
    let i = i0;
    while (i < b) {
      const k = this.kAt(i);
      if (k === 40 || k === 91 || k === 123) {
        const q = this.closeAt(i, b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
        continue;
      }
      if (k === 59) {
        return -1;
      }
      if (this.kwAt(i) === KW_IN) {
        return i;
      }
      i++;
    }
    return -1;
  }

  /** Whether `>` at `i` closes generics (not `->`, `=>`, `>=`). */
  angleClose(i: i32): boolean {
    const kb = this.kAt(sub32(i, 1));
    return this.kAt(i) === 62 && kb !== 45 && kb !== 61;
  }

  /**
   * The first `{` at this level from `i` outside generics `<..>`: an item's
   * body, past its generics, types and where clause (where a const arg's
   * block is inside `<..>`), or -1 at a `;`.
   */
  depth0Brace(i0: i32, b: i32): i32 {
    let i = i0;
    let d = 0;
    while (i < b) {
      const k = this.kAt(i);
      if (k === 123 && d === 0) {
        return i;
      }
      if (k === 40 || k === 91 || k === 123) {
        const q = this.closeAt(i, b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
        continue;
      }
      if (k === 59) {
        return -1;
      }
      if (k === 60 && d < 2147483647) {
        d = add32(d, 1);
      } else if (d > 0 && this.angleClose(i)) {
        d = sub32(d, 1);
      }
      i++;
    }
    return -1;
  }

  /** The `>` that closes generic args `<..>` opened at `o`, or -1. */
  angleEnd(o: i32, b: i32): i32 {
    let d = 0;
    let i = o;
    while (i < b) {
      const k = this.kAt(i);
      if (k === 40 || k === 91 || k === 123) {
        const q = this.closeAt(i, b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
        continue;
      }
      if (k === 59) {
        return -1;
      }
      if (k === 60 && d < 2147483647) {
        d = add32(d, 1);
      } else if (this.angleClose(i)) {
        d = sub32(d, 1);
        if (d <= 0) {
          return i;
        }
      }
      i++;
    }
    return -1;
  }

  /** The token after the type that starts at `i` (after `as`). */
  typeEnd(i0: i32, b: i32): i32 {
    let i = i0;
    while (i < b) {
      const k = this.kAt(i);
      if (k === EK_IDENT || k === EK_LIFETIME || k === 38 || k === 42) {
        i++;
      } else if (k === 58 && this.kAt(add32(i, 1)) === 58) {
        i = add32(i, 2);
      } else if (k === 40 || k === 91) {
        const q = this.closeAt(i, b);
        if (q < 0) {
          return b;
        }
        i = add32(q, 1);
      } else if (k === 60) {
        const q = this.angleEnd(i, b);
        if (q < 0) {
          return b;
        }
        i = add32(q, 1);
      } else if (k === 45 && this.kAt(add32(i, 1)) === 62) {
        i = add32(i, 2);
      } else {
        break;
      }
    }
    return i;
  }

  /** The `=` at this level from `i` that ends a `let` pattern, or -1. */
  letEq(i0: i32, b: i32): i32 {
    let i = i0;
    while (i < b) {
      const k = this.kAt(i);
      if (k === 40 || k === 91 || k === 123) {
        const q = this.closeAt(i, b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
        continue;
      }
      if (k === 59) {
        return -1;
      }
      if (k === 61) {
        const kb = this.kAt(sub32(i, 1));
        const ka = this.kAt(add32(i, 1));
        if (kb !== 46 && kb !== 61 && kb !== 33 && kb !== 60 && kb !== 62 && ka !== 61 && ka !== 62) {
          return i;
        }
      }
      i++;
    }
    return -1;
  }

  /**
   * The `{` that opens the body after the condition starting at `i` (an
   * `if`'s, `while`'s or `match`'s, or a `for` loop's iterator), or -1.
   * rustc parses a condition under Restrictions::NO_STRUCT_LITERAL, so a
   * `{` after an operand opens the body, and one where an operand starts
   * opens a block of the condition (`if { c } {`, `if unsafe { c } {`), but
   * after a range's `..`, which takes no braced end
   * (is_at_start_of_range_notation_rhs), or `break` (parse_expr_break). A
   * block-like expression in the condition ends at its own `}`, a `let`
   * pattern at its `=`, and a closure's parameters at their `|`.
   */
  condBrace(i0: i32, b: i32): i32 {
    let i = i0;
    let operand = true;
    while (i < b) {
      const k = this.kAt(i);
      const n = add32(i, 1);
      if (k === 123) {
        if (!operand) {
          return i;
        }
        const q = this.closeAt(i, b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
        operand = false;
        continue;
      }
      if (k === 40 || k === 91) {
        const q = this.closeAt(i, b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
        operand = false;
        continue;
      }
      if (k === 59) {
        return -1;
      }
      if (k === 35 && this.kAt(n) === 91) {
        // An attribute on an expression.
        const q = this.closeAt(n, b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
        continue;
      }
      if (k === EK_IDENT) {
        const w = this.kwAt(i);
        if (operand && (w === KW_IF || w === KW_MATCH || w === KW_WHILE || w === KW_FOR || w === KW_LOOP)) {
          const e = this.blockLikeEnd(i, b);
          if (e < 0) {
            return -1;
          }
          i = add32(e, 1);
          operand = false;
          continue;
        }
        if (w === KW_LET) {
          const j = this.letEq(n, b);
          if (j < 0) {
            return -1;
          }
          i = add32(j, 1);
          operand = true;
          continue;
        }
        if (w === KW_BREAK) {
          let j = n;
          if (this.kAt(j) === EK_LIFETIME) {
            j = add32(j, 1);
          }
          if (this.kAt(j) === 123) {
            return j;
          }
          i = j;
          operand = true;
          continue;
        }
        if (w === KW_AS) {
          i = this.typeEnd(n, b);
          operand = false;
          continue;
        }
        operand = !(
          w === 0 ||
          w >= 60 ||
          w === KW_SELF ||
          w === KW_SELF_TY ||
          w === KW_SUPER ||
          w === KW_CRATE ||
          w === KW_TRUE ||
          w === KW_FALSE ||
          w === KW_AWAIT ||
          w === KW_UNDERSCORE ||
          w === KW_CONTINUE
        );
        i = n;
        continue;
      }
      if (k === EK_LIT) {
        operand = false;
        i = n;
        continue;
      }
      if (k === EK_LIFETIME) {
        // A label (`'a: loop {}`), or `continue 'a` / `break 'a`.
        if (this.kAt(n) === 58 && this.kAt(add32(n, 1)) !== 58) {
          i = add32(n, 1);
          operand = true;
        } else {
          i = n;
          operand = false;
        }
        continue;
      }
      if (k === 46 && this.kAt(n) === 46) {
        let j = add32(n, 1);
        if (this.kAt(j) === 61 || this.kAt(j) === 46) {
          j = add32(j, 1);
        }
        if (this.kAt(j) === 123) {
          return j;
        }
        i = j;
        operand = true;
        continue;
      }
      if (k === 63) {
        operand = false;
        i = n;
        continue;
      }
      if (k === 124) {
        if (!operand) {
          // `|` or `||`, an operator.
          i = this.kAt(n) === 124 ? add32(n, 1) : n;
          operand = true;
          continue;
        }
        // A closure: its parameters, then its body.
        let j = n;
        while (j < b && this.kAt(j) !== 124) {
          const kj = this.kAt(j);
          if (kj === 40 || kj === 91 || kj === 123) {
            const q = this.closeAt(j, b);
            if (q < 0) {
              return -1;
            }
            j = add32(q, 1);
            continue;
          }
          j++;
        }
        if (j >= b) {
          return -1;
        }
        i = add32(j, 1);
        if (this.kAt(i) === 45 && this.kAt(add32(i, 1)) === 62) {
          // `-> T { }`: the body is a block.
          const o = this.depth0Brace(add32(i, 2), b);
          const q = o >= 0 ? this.closeAt(o, b) : -1;
          if (q < 0) {
            return -1;
          }
          i = add32(q, 1);
          operand = false;
          continue;
        }
        operand = true;
        continue;
      }
      if (k === 58 && this.kAt(n) === 58 && this.kAt(add32(n, 1)) === 60) {
        // A turbofish.
        const q = this.angleEnd(add32(n, 1), b);
        if (q < 0) {
          return -1;
        }
        i = add32(q, 1);
        operand = false;
        continue;
      }
      if (k === 58 && this.kAt(n) === 58) {
        i = add32(n, 1);
        operand = true;
        continue;
      }
      // Any other punctuation is an operator, or `.` before a field.
      operand = true;
      i = n;
    }
    return -1;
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
      this.p.addUnit(this.foldRange(this.foldWalked(rsFnvOffset(), i, j), j, u));
      return;
    }
    const prefix = rsFold(this.foldWalked(rsFnvByte(rsFnvOffset(), 7), i, j), this.hAt(j));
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

  /**
   * The hash of a unit's attributes and visibility, tokens [a, e), folded
   * after `h`: their print as the walk makes it anywhere else, so that the
   * allowances that read them (a trailing comma, `#[derive]` merging,
   * `pub(in crate)`) hold in a unit too. Every group is walked (no group
   * is left out within a unit, whose place in the order may change), and a
   * unit in a block of theirs counts in the hash.
   */
  foldWalked(h0: u64, a: i32, e: i32): u64 {
    const p = this.p;
    const mode = this.mode;
    const q = new RsCodePrint();
    this.p = q;
    this.mode = 0; // WM_ALL
    this.walk(a, e, GK_BRACKET, -1);
    this.p = p;
    this.mode = mode;
    let h = h0;
    const s = q.seq;
    for (let i = 0; i < s.length; i++) {
      h = rsFold(h, s[i]);
    }
    if (q.nUnit > 0) {
      h = rsFold(rsFold(h, q.unitSum), q.unitMix);
    }
    return h;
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

  /**
   * Emits the delimited group opened at `o` of kind `gk`. What it emits
   * depends on its tokens, `gk`, whether it is a list (callLike, which
   * reads the tokens before it) and the token after it, and nothing else.
   * So rsKeptCode's walks may leave out a group of the output whose tokens
   * from two before to one after are one run of pairs of the input's, if
   * the input's walk leaves out its pair with the same `gk`: each writes
   * one token for it (rsLeftOut), made with whether its own group is a
   * list, and both would write the same tokens and units in its place.
   */
  emitGroup(o: i32, gk: i32): void {
    const mode = this.mode;
    if (mode === WM_OUT) {
      const i = this.pairOf(o);
      const sk = this.skip;
      const sgk = sk.gk;
      const sat = sk.at;
      if (i >= 0 && i < sgk.length && i < sat.length) {
        sgk[i] = add32(gk, 1);
        sat[i] = o;
        this.emitHash(rsLeftOut(o, this.leftKind(o, gk)), o);
        return;
      }
    } else if (mode === WM_IN) {
      const sk = this.skip;
      const sgk = sk.gk;
      const sat = sk.at;
      if (o >= 0 && o < sgk.length && o < sat.length && sgk[o] === add32(gk, 1)) {
        this.emitHash(rsLeftOut(sat[o], this.leftKind(o, gk)), o);
        return;
      }
    }
    this.emitGroupHere(o, gk);
  }

  /**
   * The kind a left-out group's token is made with (rsLeftOut): `gk`, and
   * for `(..)` whether it is a list (callLike), which reads tokens before
   * the two that pairOf pairs (genericsCall's `<`, an attribute's `#`).
   */
  leftKind(o: i32, gk: i32): i32 {
    return gk === GK_PAREN && this.callLike(o) ? add32(gk, 16) : gk;
  }

  /** The input's print token paired with the output's group at `o` and the tokens around it, or -1 (emitGroup). */
  pairOf(o: i32): i32 {
    const x = this.x;
    const lts = x.lt;
    const sk = this.skip;
    const runs = sk.runs;
    const amap = sk.amap;
    const c = this.mAt(o);
    const before = sub32(o, 2);
    const after = add32(c, 1);
    if (
      c <= o ||
      after >= x.n ||
      before < 0 ||
      before >= lts.length ||
      o < 0 ||
      o >= lts.length ||
      after < 0 ||
      after >= lts.length
    ) {
      return -1;
    }
    const jb = lts[before];
    const ja = lts[after];
    const j = lts[o];
    if (jb < 0 || jb >= runs.length || ja < 0 || ja >= runs.length || j < 0 || j >= amap.length) {
      return -1;
    }
    const r = runs[jb];
    if (r < 0 || runs[ja] !== r) {
      return -1;
    }
    // Lexed token `j` is a pair, and so are the print tokens it makes.
    const i = sub32(amap[j], 1);
    const first = x.first;
    const firstIn = sk.firstIn;
    if (i < 0 || i >= firstIn.length || j >= first.length) {
      return -1;
    }
    return add32(firstIn[i], sub32(o, first[j]));
  }

  emitGroupHere(o0: i32, gk: i32): void {
    let o = o0;
    const c0 = this.mAt(o);
    let c = c0;
    const group = gk === GK_PAREN && !this.callLike(o);
    if (group) {
      for (;;) {
        const inner = add32(o, this.vertAt(add32(o, 1)) ? 2 : 1);
        if (this.kAt(inner) !== 40 || this.mAt(inner) !== sub32(c, 1)) {
          break;
        }
        o = inner;
        c = sub32(c, 1);
      }
    }
    if (c <= o) {
      fault();
      return;
    }
    // (What follows the outermost of nested parentheses.)
    const after = this.kAt(add32(c0, 1));
    if (group && ((after === 46 && this.dotReceiver(o, c)) || (after === 43 && this.boundGroup(o, c)))) {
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
        if (k === 44 && commas < 2 && nk !== 62 && (nk !== 124 || this.vertAt(add32(i, 1)))) {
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
    // The `}` the current statement ends at (stmtEnd), or -1.
    let lastEnd = -1;
    let inWhere = false;
    let matchOpen = -1;
    let rulesOpen = -1;
    // The patterns' leading `|`s (markVerts) are read in the full comparison
    // only: rsKeptCode's shortcut leaves a file that has one to it, and costs
    // the others nothing. Before `barEnd` a closure's params go on.
    const full = this.mode === 0; // WM_ALL
    let barEnd = -1;
    let armStart = gk === GK_MATCH;
    let i = a;
    while (i < b) {
      const k = this.kAt(i);
      const kp = prev >= 0 ? this.kAt(prev) : 0;
      if (full) {
        if (gk === GK_MATCH && kp === 125 && k !== 44 && this.endsAt(prev)) {
          armStart = true;
        }
        if (armStart) {
          this.markVerts(this.pastOuterAttrs(i, b), b, true, false);
          armStart = false;
        }
        if (i > barEnd && (k === EK_IDENT || (k === 124 && !this.vertAt(i)))) {
          const e = this.markPatterns(i, b, prev);
          barEnd = e > barEnd ? e : barEnd;
        }
        if (this.vertAt(i)) {
          prev = i;
          i++;
          continue;
        }
      }
      const atStart = prev < 0 || kp === 59 || kp === 125 || kp === EK_DOC_INNER || this.innerAttrEnd(prev);
      if (
        stmts &&
        (prev < 0 || kp === 59 || kp === EK_DOC_INNER || this.innerAttrEnd(prev) || (prev === lastEnd && prev >= 0))
      ) {
        // Where a statement starts, as rustc's parse_block_tail reads them.
        lastEnd = this.stmtEnd(i, b, false);
        this.markEnd(lastEnd);
      } else if (gk === GK_MATCH && kp === 62 && this.kAt(sub32(prev, 1)) === 61) {
        // A match arm's body, after `=>`.
        this.markEnd(this.stmtEnd(i, b, true));
      }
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
          armStart = true;
        }
        if (add32(i, 1) === b) {
          drop = drop || !tupleComma;
        } else {
          const nk = this.kAt(add32(i, 1));
          drop =
            drop ||
            nk === 62 ||
            (nk === 124 && !this.vertAt(add32(i, 1))) ||
            (inWhere && (nk === 123 || nk === 59 || nk === 61));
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
      if (
        (k === 43 && this.trailingPlus(i, a, b, inWhere)) ||
        (k === 58 && kp !== 58 && this.kAt(add32(i, 1)) !== 58 && this.emptyBounds(i, a, b))
      ) {
        prev = i;
        i++;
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
        } else if (w === KW_MACRO) {
          const d = this.macroOneBranch(i, b);
          if (d > i) {
            prev = sub32(d, 1);
            i = d;
            continue;
          }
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
          if (add32(i, 1) < b && nk === EK_LIT) {
            this.emit(i);
            this.emitHash(this.abiHash(add32(i, 1)), add32(i, 1));
            prev = add32(i, 1);
            i = add32(i, 2);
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
        } else if (
          gk === GK_RULES &&
          sub32(i, 2) >= a &&
          this.kAt(sub32(i, 1)) === 62 &&
          this.kAt(sub32(i, 2)) === 61
        ) {
          // A rule's body `( .. )` or `[ .. ]` is `{ .. }`, as rustfmt writes it.
          this.emitHash(this.punctHash(123), i);
          this.walk(add32(i, 1), q, GK_BLOCK, i);
          this.emitHash(this.punctHash(125), q);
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
  const x = rsCodeToks(t);
  if (x === null) {
    p.bad = true;
    return;
  }
  rsCodeComments(t, p);
  const w = new RsCodeWalk(x, p, new RsCodeSkip([], [], [], 0));
  w.walk(0, x.n, GK_FILE, -1);
};

/** Whether print `b`, compared with print `a` as it was made, is of the same code. */
const rsSameCodeSeen = (a: RsCodePrint, b: RsCodePrint): boolean =>
  b.ok && b.pos === toI32(a.seq.length) && a.unitSum === b.unitSum && a.unitMix === b.unitMix && a.nUnit === b.nUnit;

/**
 * Whether lexed input `a` and its output `b` hold the same code: what
 * rsSameCode answers for their prints, made faster. The tokens are paired
 * (rsAlignToks), and the same tokens throughout are the same code. Else
 * the output's walk leaves out the groups it pairs with the input's, and
 * the input's those of them it walks with the same kind (emitGroup): prints
 * that agree so are of the same code. Prints that do not are made again in
 * full and compared, for the answer rsSameCode gives.
 */
export const rsKeptCode = (a: RsTokens, b: RsTokens): boolean => {
  if (a.failed || b.failed || !rsSameComments(a, b)) {
    return false;
  }
  const amap = rsAlignToks(a, b);
  if (rsAllPaired(amap, a.nt, b.nt)) {
    return true;
  }
  const xa = rsCodeToks(a);
  const xb = rsCodeToks(b);
  if (xa === null || xb === null) {
    return false;
  }
  const skip = new RsCodeSkip(amap, rsPairRuns(b, amap), xa.first, xa.n);
  const pb = new RsCodePrint();
  const wb = new RsCodeWalk(xb, pb, skip);
  wb.mode = WM_OUT;
  wb.walk(0, xb.n, GK_FILE, -1);
  const pa = new RsCodePrint();
  pa.cmp = true;
  pa.ref = pb.seq;
  const wa = new RsCodeWalk(xa, pa, skip);
  wa.mode = WM_IN;
  wa.walk(0, xa.n, GK_FILE, -1);
  if (rsSameCodeSeen(pb, pa)) {
    return true;
  }
  // Every group, as rsSameCode compares them.
  const none = new RsCodeSkip([], [], [], 0);
  const fa = new RsCodePrint();
  new RsCodeWalk(xa, fa, none).walk(0, xa.n, GK_FILE, -1);
  const fb = new RsCodePrint();
  fb.cmp = true;
  fb.ref = fa.seq;
  new RsCodeWalk(xb, fb, none).walk(0, xb.n, GK_FILE, -1);
  return rsSameCodeSeen(fa, fb);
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
