// The Kotlin entry point: ktfmt's pipeline over one file.
//
// Ported from ktfmt 0.65's Formatter and KotlinCode (Apache License 2.0,
// Copyright (c) Meta Platforms, Inc. and affiliates).

import { atI32, sliceU8s } from "../core/arr";
import { fault } from "../core/fault";
import { guessSep } from "../core/files";
import { Out } from "../core/out";
import { GEngine } from "../gdoc/engine";
import { GInput } from "../gdoc/input";
import { KBuilder } from "./builder";
import { rewriteKotlinComment } from "./comments";
import { tokenizeKotlin } from "./input";
import { KLexemes } from "./lexer";
import { KMultilineStrings } from "./mlstring";
import { K_MAX_WIDTH } from "./options";
import { KParser } from "./parser";
import { KPasses } from "./passes";
import { KscPrint, kscPrint, kscSame } from "./samecode";
import { ktTypeName } from "./types";
import { KVisitor } from "./visitor";

// FFKPROF: nanoseconds per phase, summed over a worker's files (module
// storage outlives the per-file regions): 1 parse, 2 passes, 3 tokenize,
// 4 visit, 5 layout, 6 the rest; 7 counts parses; 8-10 split parsing into
// lexing, parsing and building the tree; 11 and 13 count reparses after the
// passes and for the multi-line string pass; 12 is unused; 14 and 15
// count markers and nodes.
const KPROF = new BigInt64Array(16);

/** prof[i], or 0 for a slot it does not have. */
const kprofAt = (prof: BigInt64Array, i: i32): i64 => {
  if (i >= 0 && i < prof.length) {
    return prof[i];
  }
  return toI64(0);
};

// The profile sums wrap rather than overflow: they are diagnostics, and no
// run lasts the 292 years an i64 of nanoseconds holds.

/** Adds `d` to prof[i]. */
const kprofAdd = (prof: BigInt64Array, i: i32, d: i64): void => {
  if (i >= 0 && i < prof.length) {
    prof[i] = toI64(toU64(prof[i]) + toU64(d));
  }
};

/** Adds `d` to the engine's per-file slot `xs[i]`. */
const kprofAddT = (xs: i64[], i: i32, d: i64): void => {
  if (i >= 0 && i < xs.length) {
    xs[i] = toI64(toU64(xs[i]) + toU64(d));
  }
};

/** The nanoseconds from `t0` (an earlier monotonicNanos) to `t1`. */
const kNanos = (t0: i64, t1: i64): i64 => toI64(toU64(t1) - toU64(t0));

/** Prints the phase times FFKPROF collected. */
export const kprofPrint = (): void => {
  const m = toI64(1000000);
  console.error(
    `kotlin: parse ${kprofAt(KPROF, 1) / m} (${kprofAt(KPROF, 7)} parses) passes ${kprofAt(KPROF, 2) / m} tokenize ${kprofAt(KPROF, 3) / m} visit ${kprofAt(KPROF, 4) / m} layout ${kprofAt(KPROF, 5) / m} after ${kprofAt(KPROF, 6) / m} ms; lex ${kprofAt(KPROF, 8) / m} parser ${kprofAt(KPROF, 9) / m} build ${kprofAt(KPROF, 10) / m}; reparses: steps ${kprofAt(KPROF, 11)}, reused ${kprofAt(KPROF, 12)}; trim ${kprofAt(KPROF, 13)} markers ${kprofAt(KPROF, 14)} nodes ${kprofAt(KPROF, 15)}`,
  );
};

/** One worker's reusable Kotlin state. */
export class KotlinEngine {
  lx: KLexemes;
  b: KBuilder;
  p: KParser;
  inp: GInput;
  g: GEngine;
  vis: KVisitor;
  passes: KPasses;
  ml: KMultilineStrings;
  buf1: Out;
  buf2: Out;
  // The text the current step works on, and whether `b.tree` is its parse.
  cur: u8[];
  curN: i32 = 0;
  parsed: boolean = false;
  // Whether the text parses as a script (KtScript) rather than a file.
  script: boolean = true;
  debug: boolean = false;
  dump: boolean = false;
  prof: boolean = false;
  profT: i64[];
  // A second lexer, to check that a run kept the code (samecode.ts): the
  // prints of the input and of the output, and scratch for comments.
  chk: KLexemes;
  before: KscPrint = new KscPrint();
  after: KscPrint = new KscPrint();
  scratch: Out;
  lf: Out; // the output with \n line breaks, which the lexer reads
  constructor() {
    this.profT = [toI64(0), toI64(0), toI64(0), toI64(0), toI64(0), toI64(0)];
    this.chk = new KLexemes();
    this.scratch = new Out(256);
    this.lf = new Out(1 << 12);
    this.lx = new KLexemes();
    this.b = new KBuilder(this.lx);
    this.p = new KParser(this.b);
    this.inp = new GInput();
    this.g = new GEngine(this.inp);
    this.g.rewrite = rewriteKotlinComment;
    this.g.maxWidth = K_MAX_WIDTH;
    this.vis = new KVisitor(this.g, this.b.tree);
    this.passes = new KPasses(this.b.tree);
    this.ml = new KMultilineStrings(this.b.tree);
    this.buf1 = new Out(1 << 12);
    this.buf2 = new Out(1 << 12);
    this.cur = new Array<u8>(0);
  }
}

const kParse = (e: KotlinEngine): void => {
  if (e.script) {
    e.p.parseScript();
  } else {
    e.p.parseFile();
  }
};

/** Parses `src[0, n)` into the engine's tree; answers false when it does not parse. */
export const parseKotlin = (e: KotlinEngine, src: u8[], n: i32): boolean => {
  if (!e.prof) {
    e.lx.lex(src, n);
    if (e.lx.failed) {
      return false;
    }
    if (e.b.reuse()) {
      e.b.build();
      return !e.b.failed;
    }
    e.b.reset();
    kParse(e);
    e.b.build();
    return !e.b.failed;
  }
  const t0 = monotonicNanos();
  e.lx.lex(src, n);
  if (e.lx.failed) {
    return false;
  }
  const t1 = monotonicNanos();
  if (e.b.reuse()) {
    kprofAdd(KPROF, 12, toI64(1));
    e.b.build();
    kprofAdd(KPROF, 8, kNanos(t0, t1));
    kprofAdd(KPROF, 10, kNanos(t1, monotonicNanos()));
    return !e.b.failed;
  }
  e.b.reset();
  kParse(e);
  const t2 = monotonicNanos();
  e.b.build();
  const t3 = monotonicNanos();
  kprofAdd(KPROF, 8, kNanos(t0, t1));
  kprofAdd(KPROF, 9, kNanos(t1, t2));
  kprofAdd(KPROF, 10, kNanos(t2, t3));
  return !e.b.failed;
};

/** The PSI dump of the tree (as the reference dumper prints it), offsets in UTF-16 units. */
export const dumpKotlin = (e: KotlinEngine, out: Out): void => {
  const src = e.lx.src;
  const n = e.lx.n;
  if (n < 0 || n > src.length) {
    fault();
    return;
  }
  // UTF-16 offset of every byte offset.
  const u16: i32[] = [];
  let u = 0;
  for (let i = 0; i < n && i < src.length; i++) {
    const c = toI32(src[i]);
    u16.push(u);
    if (c >= 0xf0) {
      if (u > 2147483645) {
        fault();
        return;
      }
      u = u + 2;
    } else if (c < 0x80 || c >= 0xc0) {
      if (u > 2147483646) {
        fault();
        return;
      }
      u = u + 1;
    }
  }
  u16.push(u);
  dumpNode(e, 0, 0, u16, out);
};

const dumpNode = (e: KotlinEngine, node: i32, depth: i32, u16: i32[], out: Out): void => {
  const tr = e.b.tree;
  const src = e.lx.src;
  out.spaces(depth);
  out.str(ktTypeName(tr.ty(node)));
  out.str(` ${atI32(u16, tr.st(node))}-${atI32(u16, tr.en(node))}`);
  if (tr.lf(node) === 1 || tr.fst(node) < 0) {
    out.byte(32);
    const b = tr.en(node);
    for (let i = tr.st(node); i < b; i++) {
      if (i < 0 || i >= src.length) {
        fault();
        return;
      }
      const c = toI32(src[i]);
      if (c === 92) {
        out.str("\\\\");
      } else if (c === 10) {
        out.str("\\n");
      } else if (c === 13) {
        out.str("\\r");
      } else {
        out.byte(c);
      }
    }
  }
  out.byte(10);
  if (depth >= 2147483647) {
    fault();
    return;
  }
  for (let c = tr.fst(node); c >= 0; c = tr.nxt(c)) {
    dumpNode(e, c, depth + 1, u16, out);
  }
};

/** Formats `src0[0, n0)` into `out` as ktfmt does; answers false when the file cannot be formatted. */
export const formatKotlin = (e: KotlinEngine, path: string, src0: u8[], n0: i32, out: Out): boolean => {
  // The caller hands the file in a buffer at least `n0` long.
  if (n0 < 0 || n0 > src0.length) {
    fault();
    return false;
  }
  // KotlinCode(file) reads the text with a leading byte order mark removed,
  // and Main writes the file only when the result differs from that text
  // (`code.toString()`: its lines joined by the guessed separator). So a
  // file already formatted is left as it is, mark and separators included,
  // and a changed one is written without the mark.
  const bom =
    n0 >= 3 && src0.length >= 3 && toI32(src0[0]) === 0xef && toI32(src0[1]) === 0xbb && toI32(src0[2]) === 0xbf;
  const src = bom ? sliceU8s(src0, 3, n0) : src0;
  const n = bom ? n0 - 3 : n0;
  if (!formatKotlinTimed(e, path, src, n, out)) {
    return false;
  }
  if (e.dump) {
    return true;
  }
  if (ktSameAsCode(src, n, out.buf, out.n, guessSep(src, n))) {
    out.n = 0;
    out.range(src0, 0, n0);
    return true;
  }
  // A run that changed the file must have kept its code: one that did not
  // is a nishfmt bug or a change ktfmt makes to the code, and the file is
  // left as it was. (The input's print leaves out its byte order mark.)
  const differs = ktKeptCode(e, out);
  if (differs !== 0) {
    if (e.debug) {
      console.error(`${path}: the output's code is not the input's (${differs})`);
    }
    fault();
    return false;
  }
  return true;
};

/** 0 when `out` keeps the code of the input (printed into `e.before`), else what differs (samecode.ts's kscSame; -1, a text that does not lex). */
const ktKeptCode = (e: KotlinEngine, out: Out): i32 => {
  const chk = e.chk;
  // The input was read with its line breaks as \n (convertLineSeparators).
  const lf = e.lf;
  lf.n = 0;
  const ob = out.buf;
  const on = out.n;
  let a = 0;
  for (let i = 0; i < on && i < ob.length; i++) {
    if (toI32(ob[i]) === 13) {
      lf.range(ob, a, i);
      lf.byte(10);
      const k = i + 1;
      a = k < on && k < ob.length && toI32(ob[k]) === 10 ? k + 1 : k;
    }
  }
  lf.range(ob, a, on);
  chk.lex(lf.buf, lf.n);
  if (chk.failed) {
    return -1;
  }
  kscPrint(chk, e.after, e.scratch);
  return kscSame(e.before, e.after, chk);
};

/**
 * Whether `res[0, rn)` is `src[0, n)` with every line break (`\r\n`, `\r`
 * or `\n`) written as `sep`: KotlinCode's `toString()`, which Main compares
 * the formatted code with.
 */
const ktSameAsCode = (src: u8[], n: i32, res: u8[], rn: i32, sep: string): boolean => {
  if (n > src.length || rn > res.length) {
    fault();
    return false;
  }
  const sn = sep === "\r\n" ? 2 : 1;
  const s0 = sep === "\n" ? 10 : 13;
  let j = 0;
  let lf = false; // whether this byte is the \n of a \r\n
  for (let i = 0; i < n && i < src.length; i++) {
    if (lf) {
      lf = false;
      continue;
    }
    const c = toI32(src[i]);
    if (c === 13 || c === 10) {
      if (j >= rn || j >= res.length || toI32(res[j]) !== s0) {
        return false;
      }
      j++;
      if (sn === 2) {
        if (j >= rn || j >= res.length || toI32(res[j]) !== 10) {
          return false;
        }
        j++;
      }
      const k = i + 1;
      lf = c === 13 && k < n && k < src.length && toI32(src[k]) === 10;
      continue;
    }
    if (j >= rn || j >= res.length || toI32(res[j]) !== c) {
      return false;
    }
    j++;
  }
  return j === rn;
};

const formatKotlinTimed = (e: KotlinEngine, path: string, src0: u8[], n0: i32, out: Out): boolean => {
  if (!e.prof) {
    return formatKotlin0(e, path, src0, n0, out);
  }
  const t0 = monotonicNanos();
  const ok = formatKotlin0(e, path, src0, n0, out);
  // The phases add up their own slots; slot 6 takes what is left.
  let other = kNanos(t0, monotonicNanos());
  const pt = e.profT;
  for (let i = 1; i < 6 && i < pt.length; i++) {
    other = kNanos(pt[i], other);
    kprofAdd(KPROF, i, pt[i]);
    pt[i] = toI64(0);
  }
  kprofAdd(KPROF, 6, other);
  return ok;
};

const formatKotlin0 = (e: KotlinEngine, path: string, src0: u8[], n0: i32, out: Out): boolean => {
  // KotlinCode: a `.kt` file parses as a regular file, anything else (a
  // `.kts` file, standard input) as a script. A shebang is a comment tok.
  e.script = !path.endsWith(".kt");
  const sep = guessSep(src0, n0);
  // Tombstones and comment escapes ktfmt reserves.
  for (let i = 0; i < n0 && i < src0.length; i++) {
    const c = toI32(src0[i]);
    if (c === 3 || c === 4 || c === 5) {
      if (e.debug) {
        console.error(`${path}: contains a reserved control character`);
      }
      return false;
    }
  }
  // convertLineSeparators: every \r\n and \r becomes \n.
  const b1 = e.buf1;
  b1.n = 0;
  let a = 0;
  let lf = false; // whether this byte is the \n of a \r\n
  for (let i = 0; i < n0 && i < src0.length; i++) {
    if (lf) {
      lf = false;
      continue;
    }
    if (toI32(src0[i]) === 13) {
      const k = i + 1;
      b1.range(src0, a, i);
      b1.byte(10);
      a = k;
      if (k < n0 && k < src0.length && toI32(src0[k]) === 10) {
        lf = true;
        a = k + 1;
      }
    }
  }
  b1.range(src0, a, n0);
  e.cur = b1.buf;
  e.curN = b1.n;
  e.parsed = false;
  // No parse of another file's text is reused for this one.
  e.b.snapped = false;
  if (e.dump) {
    if (!ensureParsed(e, path)) {
      return false;
    }
    out.n = 0;
    dumpKotlin(e, out);
    return true;
  }
  // sortedAndDistinctImports, dropRedundantElements, addRedundantElements:
  // at once off the first tree, else one by one.
  if (!ensureParsed(e, path)) {
    return false;
  }
  // The input's code, for the check at the end (ktKeptCode).
  kscPrint(e.lx, e.before, e.scratch);
  e.passes.reset(e.cur, e.curN);
  const tp = e.prof ? monotonicNanos() : toI64(0);
  const all = e.passes.combined(0, e.buf2);
  if (e.prof) {
    kprofAddT(e.profT, 2, kNanos(tp, monotonicNanos()));
  }
  if (e.passes.failed) {
    if (e.debug) {
      console.error(`${path}: ${e.passes.failure}`);
    }
    return false;
  }
  if (all === 1) {
    setCur(e, e.buf2.buf, e.buf2.n);
  }
  for (let step = 0; step < 3 && all === -1; step++) {
    if (e.prof && !e.parsed) {
      kprofAdd(KPROF, 11, toI64(1));
    }
    if (!ensureParsed(e, path)) {
      return false;
    }
    const ps = e.passes;
    ps.reset(e.cur, e.curN);
    const b2 = e.buf2;
    const ts = e.prof ? monotonicNanos() : toI64(0);
    const changed =
      step === 0 ? ps.sortImports(0, b2) : step === 1 ? ps.dropRedundant(0, b2) : ps.addTrailingCommas(0, b2);
    if (e.prof) {
      kprofAddT(e.profT, 2, kNanos(ts, monotonicNanos()));
    }
    if (ps.failed) {
      if (e.debug) {
        console.error(`${path}: ${ps.failure}`);
      }
      return false;
    }
    if (changed) {
      setCur(e, b2.buf, b2.n);
    }
  }
  // prettyPrintAndManageTrailingCommas: pretty print, and again while
  // addRedundantElements adds trailing commas to the result, so a comma
  // added after the layout is laid out too. Adding only ever adds, so it
  // converges.
  for (let round = 0; round <= 16; round++) {
    if (round === 16) {
      if (e.debug) {
        console.error(`${path}: trailing commas do not converge`);
      }
      return false;
    }
    if (!ensureParsed(e, path)) {
      return false;
    }
    if (!prettyPrint(e, e.cur, e.curN)) {
      if (e.debug) {
        console.error(`${path}: ${e.g.failure}`);
      }
      return false;
    }
    // WhitespaceTombstones: back to spaces.
    const po = e.g.out;
    const pob = po.buf;
    const pon = po.n;
    if (pon > pob.length) {
      fault();
      return false;
    }
    for (let i = 0; i < pon && i < pob.length; i++) {
      if (toI32(pob[i]) === 3) {
        pob[i] = toU8(32);
      }
    }
    // addRedundantElements parses the pretty printed code, when it is not
    // the text it was printed from, and Parser.parse throws on any error
    // element: a layout that changes the parse (a break before a call's `(`,
    // an import split over lines) is a ParseError, and the file is skipped.
    if (!sameText(po.buf, po.n, e.cur, e.curN)) {
      // Most layouts change only whitespace the parser does not read: then
      // parseKotlin builds the tree from this parse's markers (KBuilder.reuse).
      if (e.parsed) {
        e.b.snapshot(e.cur, e.curN);
      }
      setCur(e, po.buf, po.n);
      if (!ensureParsed(e, path)) {
        return false;
      }
    }
    if (e.parsed) {
      e.passes.reset(e.cur, e.curN);
      if (e.passes.addTrailingCommas(0, e.buf2)) {
        setCur(e, e.buf2.buf, e.buf2.n);
        continue;
      }
    }
    break;
  }
  if (e.prof && !e.parsed && kHasTrimCall(e.cur, e.curN)) {
    kprofAdd(KPROF, 13, toI64(1));
  }
  if (kHasTrimCall(e.cur, e.curN) && !ensureParsed(e, path)) {
    return false;
  }
  if (e.parsed && e.ml.format(e.cur, e.curN, e.buf2)) {
    setCur(e, e.buf2.buf, e.buf2.n);
  }
  if (e.prof) {
    kprofAdd(KPROF, 14, toI64(e.b.nP));
    kprofAdd(KPROF, 15, toI64(e.b.tree.n));
  }
  const res = e.cur;
  out.n = 0;
  if (sep === "\n") {
    out.range(res, 0, e.curN);
  } else {
    let q = 0;
    const rn = e.curN;
    if (rn > res.length) {
      fault();
      return false;
    }
    for (let i = 0; i < rn && i < res.length; i++) {
      if (toI32(res[i]) === 10) {
        out.range(res, q, i);
        out.str(sep);
        q = i + 1;
      }
    }
    out.range(res, q, e.curN);
  }
  return true;
};

const sameText = (a: u8[], an: i32, b: u8[], bn: i32): boolean => {
  if (an !== bn) {
    return false;
  }
  for (let i = 0; i < an; i++) {
    if (i >= a.length || i >= b.length) {
      fault();
      return false;
    }
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
};

/** Whether `.trimIndent()` or `.trimMargin()` occurs, so the multi-line string pass has work. */
const kHasTrimCall = (src: u8[], n: i32): boolean => {
  if (n < 0) {
    return false;
  }
  if (n > src.length) {
    // `src` holds the `n` bytes of the current text.
    fault();
    return false;
  }
  // i + 12 <= n, and n is at most the length.
  for (let i = 0; i < n - 11 && i < src.length - 11; i++) {
    if (toI32(src[i]) === 116 && toI32(src[i + 1]) === 114 && toI32(src[i + 2]) === 105 && toI32(src[i + 3]) === 109) {
      const c = toI32(src[i + 4]);
      if ((c === 73 || c === 77) && toI32(src[i + 10]) === 40 && toI32(src[i + 11]) === 41) {
        return true;
      }
    }
  }
  return false;
};

/** Makes `buf[0, n)` the current text, unless it already is. */
const setCur = (e: KotlinEngine, buf: u8[], n: i32): void => {
  if (n === e.curN) {
    const cur = e.cur;
    let same = true;
    for (let i = 0; i < n; i++) {
      if (i >= buf.length || i >= cur.length) {
        fault();
        return;
      }
      if (buf[i] !== cur[i]) {
        same = false;
        break;
      }
    }
    if (same) {
      return;
    }
  }
  // The current text lives in buf1, which only the first step writes.
  e.buf1.n = 0;
  e.buf1.range(buf, 0, n);
  e.cur = e.buf1.buf;
  e.curN = n;
  e.parsed = false;
};

/** FormatterContext's lazy parse of the current text. */
const ensureParsed = (e: KotlinEngine, path: string): boolean => {
  if (e.parsed) {
    return true;
  }
  const t0 = e.prof ? monotonicNanos() : toI64(0);
  const okp = parseKotlin(e, e.cur, e.curN);
  if (e.prof) {
    kprofAddT(e.profT, 1, kNanos(t0, monotonicNanos()));
    kprofAdd(KPROF, 7, toI64(1));
  }
  if (!okp) {
    if (e.debug) {
      console.error(`${path}: does not parse`);
    }
    return false;
  }
  e.parsed = true;
  return true;
};

/** Formatter.prettyPrint over the parsed tree: the result is left in `e.g.out`. */
const prettyPrint = (e: KotlinEngine, src: u8[], n: i32): boolean => {
  const t0 = e.prof ? monotonicNanos() : toI64(0);
  if (!tokenizeKotlin(e.inp, e.b.tree, 0, src, n)) {
    e.g.failure = "unclosed comment";
    return false;
  }
  const t1 = e.prof ? monotonicNanos() : toI64(0);
  const g = e.g;
  g.reset();
  // JavaOutput.getFormatReplacements: a text with no token and no comment
  // (kN = 0, the unused imports of a file all removed) gives the empty token
  // range, "the range contains only whitespace", so no replacement is made
  // and the text comes back as it was. An empty text is widened to one
  // character, which holds the EOF tok, and is laid out.
  if (n > 0 && e.inp.kN === 0) {
    g.out.range(src, 0, n);
    return true;
  }
  e.vis.reset(src);
  e.vis.visit(0);
  g.sync(n);
  const t2 = e.prof ? monotonicNanos() : toI64(0);
  g.drain();
  const ok = g.layout();
  if (e.prof) {
    kprofAddT(e.profT, 3, kNanos(t0, t1));
    kprofAddT(e.profT, 4, kNanos(t1, t2));
    kprofAddT(e.profT, 5, kNanos(t2, monotonicNanos()));
  }
  return ok;
};

export const isKotlinName = (name: string): boolean => name.endsWith(".kt") || name.endsWith(".kts");
