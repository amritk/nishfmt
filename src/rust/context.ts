// RewriteContext and the snippet/span helpers rustfmt gets from its
// SnippetProvider and SpanUtils.
//
// Ported from rustfmt 1.10.0 (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): rewrite.rs, source_map.rs, visitor.rs (SnippetProvider).

import { RsAst } from "./ast";
import { rsFindUncommented, rsFindUncommentedIn, rsSliceStr } from "./comment";
import { RsTokens } from "./lexer";
import { RsConfig } from "./shape";
import { add32, atI32, sub32 } from "../core/arr";
import { fault } from "../core/fault";

/** What one formatting run over a source shares: the source, its tokens and AST, and failure flags. */
export class RsFile {
  src: u8[];
  n: i32;
  t: RsTokens;
  ast: RsAst;
  cfg: RsConfig;
  // Set when the port meets something it does not handle: the file is skipped.
  unsupported: boolean = false;
  why: string = "";
  // Set when a span helper did not find its needle (rustfmt would panic).
  broken: boolean = false;
  // recover_comment_removed kept a snippet (ErrorKind::LostComment).
  lostComment: boolean = false;
  // The visitor's SkipContext: the macro and attribute names that
  // `#[rustfmt::skip::macros(..)]` and `#[rustfmt::skip::attributes(..)]`
  // on the items around the current one name.
  skipMacros: string[] = [];
  skipAttrs: string[] = [];
  // The byte offset of each line's start, built on first use.
  lineStarts: i32[];
  nLines: i32 = -1;
  // The source `src[0, n)` as text: a snippet is a substring of it.
  text: string;
  // Each rewrite of a macro call in expression position that gave text, the
  // call's node beside it; and each time such a call fell back to its text
  // (format.ts settles the layout with them).
  macNodes: i32[] = [];
  macTexts: string[] = [];
  useNodes: i32[] = [];
  useTexts: string[] = [];
  useWritten: string[] = [];
  useLo: i32[] = [];
  // When rustfmt's next run is being followed (format.ts): the output of the
  // one before it and its macro rewrites, from which a fallback reads the
  // call's text; `macUnknown` is set when that text cannot be told.
  hasPrev: boolean = false;
  prevOut: RsMacFinder | null = null;
  prevRewrites: RsMacRewrites | null = null;
  // The macro names of the source, shared by the runs over it.
  srcFinder: RsMacFinder | null = null;
  macUnknown: boolean = false;
  constructor(src: u8[], n: i32, text: string, t: RsTokens, ast: RsAst, cfg: RsConfig) {
    this.src = src;
    this.n = n;
    this.text = text;
    this.t = t;
    this.ast = ast;
    this.cfg = cfg;
    this.lineStarts = [];
  }

  /** line_of_byte_pos: the 1-based line holding byte `pos`. */
  lineOf(pos: i32): i32 {
    const starts = this.lineStarts;
    if (this.nLines < 0) {
      const src = this.src;
      const n = this.n;
      starts.push(0);
      for (let i = 0; i < n && i < src.length; i++) {
        if (toI32(src[i]) === 10) {
          starts.push(i + 1);
        }
      }
      this.nLines = toI32(starts.length);
    }
    // `nLines` is the length of `lineStarts`, which holds line 1's start.
    const nl = this.nLines;
    if (nl < 1 || nl > starts.length) {
      fault();
      return 1;
    }
    let lo = 0;
    let hi = nl - 1;
    while (lo >= 0 && lo < hi && hi < starts.length) {
      // Both ends are below the table's length, so the sum is exact in u32.
      const mid = toI32((toU32(lo) + toU32(hi) + 1) >> 1);
      if (mid < 0 || mid >= starts.length) {
        fault();
        return 1;
      }
      if (starts[mid] <= pos) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    if (lo < 0 || lo >= starts.length) {
      fault();
      return 1;
    }
    return lo + 1;
  }
}

/**
 * Where the calls of each macro name sit in one text: for a name's last
 * segment (`vec`), the offsets where it is followed by blanks and a `!`, in
 * order. Found once a name, so a file's fallbacks read each text once.
 */
export class RsMacFinder {
  text: string;
  stems: Map<string, i32[]>;
  constructor(text: string) {
    this.text = text;
    this.stems = new Map<string, i32[]>();
  }
  at(stem: string): i32[] {
    const got = this.stems.get(stem);
    if (got !== undefined) {
      return got;
    }
    const xs: i32[] = [];
    let at = rsMacNameAt(this.text, stem, 0);
    while (at >= 0) {
      xs.push(at);
      at = rsMacNameAt(this.text, stem, add32(at, 1));
    }
    this.stems.set(stem, xs);
    return xs;
  }
}

/** A run's rewrites of macro calls, each call's texts together. */
export class RsMacRewrites {
  byNode: Map<i32, string[]>;
  constructor(nodes: i32[], texts: string[]) {
    this.byNode = new Map<i32, string[]>();
    for (let i = 0; i < nodes.length && i < texts.length; i++) {
      const e = nodes[i];
      const t = texts[i];
      const got = this.byNode.get(e);
      if (got !== undefined) {
        got.push(t);
      } else {
        this.byNode.set(e, [t]);
      }
    }
  }
  of(e: i32): string[] {
    const got = this.byNode.get(e);
    return got !== undefined ? got : [];
  }
}

/** How many of the ascending `xs` are below `v`. */
const rsCountBelow = (xs: i32[], v: i32): i32 => {
  let lo = 0;
  let hi = toI32(xs.length);
  while (lo < hi) {
    const mid = add32(lo, sub32(hi, lo) >> 1);
    if (atI32(xs, mid) < v) {
      lo = add32(mid, 1);
    } else {
      hi = mid;
    }
  }
  return lo;
};

/**
 * The text macro call `e`, written `asWritten` at `lo` in the source `src`,
 * has in `out`, the output of a run whose rewrites of macro calls are
 * `rws`: the rewrite of `e`, or `asWritten` itself (a statement no rewrite
 * fit goes out as it is), that sits where the call does in `out`. rustfmt
 * keeps the code in its order and adds and drops no macro call, so the call
 * is the occurrence of its name's last segment and `!` (whitespace between
 * them allowed, which rustfmt drops: `vec !` is `vec!`) that it is in the
 * source. Null when that cannot be told: the name occurs another number of
 * times in `out`, or no text of the call sits there.
 */
export const rsMacTextIn = (
  out: RsMacFinder,
  rws: RsMacRewrites,
  e: i32,
  asWritten: string,
  src: RsMacFinder,
  lo: i32,
): string | null => {
  const stem = rsMacStem(asWritten);
  const off = rsMacNameAt(asWritten, stem, 0);
  if (toI32(stem.length) === 0 || off < 0) {
    return null;
  }
  // The call's occurrence of its name in the source, and the same one in `out`.
  const inSrc = src.at(stem);
  const inOut = out.at(stem);
  const j = rsCountBelow(inSrc, add32(lo, off));
  if (inOut.length !== inSrc.length || j >= inOut.length) {
    return null;
  }
  const p = atI32(inOut, j);
  const s0 = out.text;
  let found: string | null = rsMacSitsAt(s0, p, asWritten, stem) ? asWritten : null;
  for (const s of rws.of(e)) {
    if (found !== null && found === s) {
      continue;
    }
    if (!rsMacSitsAt(s0, p, s, stem)) {
      continue;
    }
    if (found !== null) {
      return null;
    }
    found = s;
  }
  return found;
};

/** The last segment of the name of the macro call `call` (`vec` in `std::vec![..]`); "" when there is none. */
const rsMacStem = (call: string): string => {
  const bang = toI32(call.indexOf("!"));
  let end = bang;
  while (end > 0 && end <= call.length && rsIsMacBlank(call.charCodeAt(end - 1))) {
    end--;
  }
  let from = end;
  while (from > 0 && from <= call.length && rsIsIdentByte(call.charCodeAt(from - 1))) {
    from--;
  }
  return from < end ? call.substring(from, end) : "";
};

/** The first offset from `from` where `s` holds `stem`, blanks and a `!`: -1 when there is none. */
const rsMacNameAt = (s: string, stem: string, from: i32): i32 => {
  const n = toI32(s.length);
  const sn = toI32(stem.length);
  let at = toI32(s.indexOf(stem, from));
  while (at >= 0 && at <= sub32(n, sn)) {
    let i = add32(at, sn);
    while (i >= 0 && i < s.length && rsIsMacBlank(s.charCodeAt(i))) {
      i++;
    }
    if (i >= 0 && i < s.length && s.charCodeAt(i) === 33) {
      return at;
    }
    at = toI32(s.indexOf(stem, add32(at, 1)));
  }
  return -1;
};

/** Whether call text `t`, whose name ends in `stem`, sits in `s` with that name at `p`. */
const rsMacSitsAt = (s: string, p: i32, t: string, stem: string): boolean => {
  const o = rsMacNameAt(t, stem, 0);
  return o >= 0 && o <= p && rsStartsAt(s, sub32(p, o), t);
};

const rsIsMacBlank = (c: i32): boolean => c === 32 || c === 9 || c === 10 || c === 13;

const rsIsIdentByte = (c: i32): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c >= 128;

/** Whether `s` holds `t` from `p`. */
const rsStartsAt = (s: string, p: i32, t: string): boolean => {
  const n = toI32(t.length);
  if (p < 0 || n > sub32(toI32(s.length), p)) {
    return false;
  }
  return s.substring(p, add32(p, n)) === t;
};

/** The text macro call `e`, written `asWritten` at `lo`, has in the previous run's output; null, with `macUnknown` set, when it cannot be told. */
export const rsPrevMacText = (f: RsFile, e: i32, asWritten: string, lo: i32): string | null => {
  const out = f.prevOut;
  const rws = f.prevRewrites;
  const src = f.srcFinder;
  let s: string | null = null;
  if (out !== null && rws !== null && src !== null) {
    s = rsMacTextIn(out, rws, e, asWritten, src, lo);
  }
  if (s === null) {
    f.macUnknown = true;
  }
  return s;
};

/** A visitor's skipped_range: inclusive 1-based line pairs. */
export class RsRanges {
  lo: i32[];
  hi: i32[];
  constructor() {
    this.lo = [];
    this.hi = [];
  }

  push(lo: i32, hi: i32): void {
    this.lo.push(lo);
    this.hi.push(hi);
  }

  append(o: RsRanges): void {
    const los = o.lo;
    const his = o.hi;
    for (let i = 0; i < los.length; i++) {
      // `lo` and `hi` grow together.
      if (i >= his.length) {
        fault();
        return;
      }
      const l = los[i];
      const h = his[i];
      this.lo.push(l);
      this.hi.push(h);
    }
    o.lo = [];
    o.hi = [];
  }

  contains(line: i32): boolean {
    const los = this.lo;
    const his = this.hi;
    for (let i = 0; i < los.length; i++) {
      // `lo` and `hi` grow together.
      if (i >= his.length) {
        fault();
        return false;
      }
      if (los[i] <= line && line <= his[i]) {
        return true;
      }
    }
    return false;
  }
}

export class RsCtx {
  f: RsFile;
  ast: RsAst;
  cfg: RsConfig;
  insideMacro: boolean = false;
  useBlock: boolean = false;
  isIfElseBlock: boolean = false;
  isLoopBlock: boolean = false;
  forceOneLineChain: boolean = false;
  isMacroDef: boolean = false;
  macroRewriteFailure: boolean = false;
  // The skipped_range of the visitor this context came from.
  skipped: RsRanges;
  constructor(f: RsFile) {
    this.f = f;
    this.ast = f.ast;
    this.cfg = f.cfg;
    this.skipped = new RsRanges();
  }

  snippet(lo: i32, hi: i32): string {
    if (lo >= hi) {
      return "";
    }
    const s = this.f.text;
    // A span of the source, whose text the caller gave.
    if (lo < 0 || hi > toI32(s.length) || toI32(s.length) !== this.f.n) {
      fault();
      return "";
    }
    return s.substring(lo, hi);
  }

  /** The snippet of node `n`'s span. */
  snip(n: i32): string {
    return this.snippet(atI32(this.ast.lo, n), atI32(this.ast.hi, n));
  }

  /** The text of token `i`. */
  tokStr(i: i32): string {
    return this.snippet(atI32(this.f.t.lo, i), atI32(this.f.t.hi, i));
  }

  budget(used: i32): i32 {
    const b = sub32(this.cfg.maxWidth, used);
    return b < 0 ? 0 : b;
  }

  unsupported(why: string): void {
    if (!this.f.unsupported) {
      this.f.unsupported = true;
      this.f.why = why;
    }
  }

  // ---- SpanUtils

  optSpanBefore(lo: i32, hi: i32, needle: string): i32 {
    if (lo >= hi) {
      return -1;
    }
    const k = rsFindUncommentedIn(this.f.src, lo, hi, needle);
    return k < 0 ? -1 : add32(lo, k);
  }

  optSpanAfter(lo: i32, hi: i32, needle: string): i32 {
    const k = this.optSpanBefore(lo, hi, needle);
    return k < 0 ? -1 : add32(k, toI32(needle.length));
  }

  spanBefore(lo: i32, hi: i32, needle: string): i32 {
    const k = this.optSpanBefore(lo, hi, needle);
    if (k < 0) {
      this.markBroken(lo, hi, needle);
      return lo;
    }
    return k;
  }

  markBroken(lo: i32, hi: i32, needle: string): void {
    if (!this.f.broken) {
      this.f.broken = true;
      this.f.why = `'${needle}' not in [${lo}, ${hi}): ${this.snippet(lo, hi < add32(lo, 60) ? hi : add32(lo, 60))}`;
    }
  }

  spanAfter(lo: i32, hi: i32, needle: string): i32 {
    const k = this.optSpanAfter(lo, hi, needle);
    if (k < 0) {
      this.markBroken(lo, hi, needle);
      return lo;
    }
    return k;
  }

  spanAfterLast(lo: i32, hi: i32, needle: string): i32 {
    const s = this.snippet(lo, hi);
    let off = 0;
    const m = toI32(needle.length);
    for (;;) {
      const k = rsFindUncommented(rsSliceStr(s, off, toI32(s.length)), needle);
      if (k < 0) {
        break;
      }
      // Offsets into a snippet, below 2^29.
      if (off < 0 || off > 536870911 || k > 536870911 || m < 0 || m > 536870911) {
        fault();
        break;
      }
      off += k + m;
    }
    return add32(lo, off);
  }

  spanBeforeLast(lo: i32, hi: i32, needle: string): i32 {
    return sub32(this.spanAfterLast(lo, hi, needle), 1);
  }

  /** A copy of this context with the same flags (RewriteContext is cloned in places). */
  clone(): RsCtx {
    const c = new RsCtx(this.f);
    c.insideMacro = this.insideMacro;
    c.useBlock = this.useBlock;
    c.isIfElseBlock = this.isIfElseBlock;
    c.isLoopBlock = this.isLoopBlock;
    c.forceOneLineChain = this.forceOneLineChain;
    c.isMacroDef = this.isMacroDef;
    c.skipped = this.skipped;
    return c;
  }
}
