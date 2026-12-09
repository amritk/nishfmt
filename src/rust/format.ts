// Formatting a whole source (a file, or a snippet such as a macro body) and
// the snippet helpers built on it: format_snippet and format_code_block.
//
// Ported from rustfmt 1.10.0 (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): formatting.rs, lib.rs.

import { RsAst } from "./ast";
import { rsAttrsContainSkip, rsSkipContextUpdate } from "./attr";
import { rsCharClasses, rsIndentNextLine, rsKindIsComment, rsKindIsString, rsLineClasses, rsSliceStr } from "./comment";
import { RsCtx, RsFile, RsMacFinder, RsMacRewrites, RsRanges, rsMacTextIn } from "./context";
import { RsTokens, rsLex, rsZeroU8s } from "./lexer";
import { RsParser } from "./parser";
import { RsConfig, rsIndentStr } from "./shape";
import { rsWsLenAt } from "./str";
import { RsVisitor } from "./visitor";
import { add32, atI32, sub32 } from "../core/arr";
import { fault } from "../core/fault";

/** What formatting one source gave. */
export class RsFormatted {
  text: string = "";
  parseFailed: boolean = false;
  failAt: i32 = -1; // the byte offset of the token the parser failed at
  unsupported: boolean = false;
  broken: boolean = false;
  why: string = "";
  macroFailure: boolean = false;
  lostComment: boolean = false;
  // `#![rustfmt::skip]` on the crate: the source echoed back (echo_back_stdin),
  // which no FormatLines pass checks.
  echoed: boolean = false;
  skipped: RsRanges;
  // The source's tokens, for the code check (run.ts): the parser reads them
  // and changes none.
  tokens: RsTokens | null = null;
  // The run's macro rewrites and fallbacks (RsFile's fields of those names).
  macNodes: i32[] = [];
  macTexts: string[] = [];
  useNodes: i32[] = [];
  useTexts: string[] = [];
  useWritten: string[] = [];
  useLo: i32[] = [];
  macUnknown: boolean = false;
  constructor() {
    this.skipped = new RsRanges();
  }
}

/**
 * Lexes, parses and formats `src[0, n)` (already normalized: LF, no BOM), whose text is `text`:
 * the whole file (`isFile`, see RsParser.lenient) or a snippet.
 */
export const rsFormatSource = (
  src: u8[],
  n: i32,
  text: string,
  cfg: RsConfig,
  isMacroDef: boolean,
  isFile: boolean,
): RsFormatted => {
  const r = new RsFormatted();
  const t = new RsTokens(src, n, cfg.edition);
  rsLex(t);
  if (t.failed) {
    r.parseFailed = true;
    r.why = "lexing failed";
    return r;
  }
  r.tokens = t;
  const ast = new RsAst(t.nt);
  const p = new RsParser(t, ast);
  p.lenient = isFile;
  const root = p.parseCrate();
  if (p.failed || root < 0) {
    r.parseFailed = true;
    r.failAt = p.p < t.nt ? atI32(t.lo, p.p) : n;
    r.why = "parse failed";
    return r;
  }
  p.finishInnerAttrs();
  const srcFinder = new RsMacFinder(text);
  const first = rsFormatParsed(r, src, n, text, t, ast, root, cfg, isMacroDef, isFile, null, srcFinder);
  if (!isFile) {
    return first;
  }
  // rustfmt's fixed point, in this run. Where a macro call in expression
  // position cannot be rewritten in a shape, format_expr falls back to the
  // call's text as written (wrap_str in expr.rs). rustfmt's next run reads
  // the call as this run wrote it: a call written on one long line fails
  // the fallback, the layout goes on to another shape, and the next run's
  // fallback takes the lines this run wrapped it on, which can fit the
  // shape this one gave up, so `cargo fmt --check` fails right after
  // `cargo fmt`. So where a fallback read a text other than the call's text
  // in the output, the layout is decided again from the same parse, each
  // fallback reading the call's text in the output before, until no
  // fallback would read anything new: what rustfmt settles on. A file with
  // no such fallback takes the one decision. One whose calls' texts cannot
  // be told keeps rustfmt's one run. Only those fallbacks read the output
  // before: every other read of the source (comments, a statement written
  // as it is, a macro_rules body) reads the file as found, which rustfmt's
  // next run reads as this one wrote it. The decisions share the parse, and
  // so their node ids: a macro call's arguments are parsed into the AST once
  // and cached on the call (parseMacroArgs), which the records rely on.
  let cur = first;
  let decisions = 1;
  for (;;) {
    const st = rsMacState(cur, srcFinder, decisions === 1);
    if (st === RS_MAC_SETTLED) {
      return cur;
    }
    if (st === RS_MAC_UNKNOWN) {
      return first;
    }
    if (decisions >= RS_MAX_DECISIONS) {
      // Still changing: rustfmt never settles on this file either.
      const r2 = new RsFormatted();
      r2.unsupported = true;
      r2.why = "does not settle";
      return r2;
    }
    const next = rsFormatParsed(new RsFormatted(), src, n, text, t, ast, root, cfg, isMacroDef, isFile, cur, srcFinder);
    next.tokens = t;
    if (next.macUnknown || next.unsupported || next.broken || next.echoed) {
      return first;
    }
    if (next.text === cur.text) {
      return cur;
    }
    cur = next;
    decisions = add32(decisions, 1);
  }
};

const RS_MAC_SETTLED: i32 = 0;
const RS_MAC_AGAIN: i32 = 1;
const RS_MAC_UNKNOWN: i32 = 2;

/**
 * Whether rustfmt run on `r`'s output (of the source `text`) would read every
 * macro fallback's text as `r`'s run did (RS_MAC_SETTLED), would read another
 * (RS_MAC_AGAIN), or cannot be told (RS_MAC_UNKNOWN). `first` says that `r` is
 * the first decision, which "cannot be told" keeps as "settled" does.
 */
const rsMacState = (r: RsFormatted, src: RsMacFinder, first: boolean): i32 => {
  const uses = r.useNodes;
  const used = r.useTexts;
  const written = r.useWritten;
  const los = r.useLo;
  const rws = new RsMacRewrites(r.macNodes, r.macTexts);
  // The output's macro names, found when a call is first looked for.
  let out: RsMacFinder | null = null;
  // A call's fallback reads one text in a run, however many shapes try it.
  const seen = new Set<i32>();
  for (let i = 0; i < uses.length && i < used.length && i < written.length && i < los.length; i++) {
    const e = uses[i];
    const u = used[i];
    const w = written[i];
    const lo = los[i];
    if (seen.has(e)) {
      continue;
    }
    seen.add(e);
    // The call's text in the output is its text as written or one of its
    // rewrites: when each of those is the text its fallback read, the next
    // run reads that text again. (On the first decision a call whose text
    // cannot be told keeps it too, so it need not be looked for.)
    if (first && w === u && rsAllTextsAre(rws.of(e), u)) {
      continue;
    }
    const o = out !== null ? out : new RsMacFinder(r.text);
    out = o;
    const m = rsMacTextIn(o, rws, e, w, src, lo);
    if (m === null) {
      return RS_MAC_UNKNOWN;
    }
    if (m !== u) {
      return RS_MAC_AGAIN;
    }
  }
  return RS_MAC_SETTLED;
};

/** Whether every text in `texts` is `u`. */
const rsAllTextsAre = (texts: string[], u: string): boolean => {
  for (const s of texts) {
    if (s !== u) {
      return false;
    }
  }
  return true;
};

/** The most times a file's layout is decided before it is left as one rustfmt run never settles. */
const RS_MAX_DECISIONS: i32 = 8;

/**
 * Formats the parsed source into `r`: one rustfmt run over it. `prev`, when
 * given, is the run before, whose output a failed macro rewrite falls back
 * to (rsFormatSource).
 */
const rsFormatParsed = (
  r: RsFormatted,
  src: u8[],
  n: i32,
  text: string,
  t: RsTokens,
  ast: RsAst,
  root: i32,
  cfg: RsConfig,
  isMacroDef: boolean,
  isFile: boolean,
  prev: RsFormatted | null,
  srcFinder: RsMacFinder,
): RsFormatted => {
  const f = new RsFile(src, n, text, t, ast, cfg);
  f.srcFinder = srcFinder;
  if (prev !== null) {
    f.hasPrev = true;
    f.prevOut = new RsMacFinder(prev.text);
    f.prevRewrites = new RsMacRewrites(prev.macNodes, prev.macTexts);
  }
  // #![rustfmt::skip] on the crate: the source is echoed back.
  if (rsAttrsContainSkip(new RsCtx(f), root)) {
    r.text = text;
    r.echoed = true;
    return r;
  }
  rsSkipContextUpdate(new RsCtx(f), root, -1);
  const v = new RsVisitor(f);
  v.isMacroDef = isMacroDef;
  v.lastPos = 0;
  v.skipEmptyLines(n);
  // A frontmatter (a Cargo manifest) is not Rust: rustfmt 1.10 formats it as
  // missed spans, which reads `https://x` as code and a comment and writes
  // `https: //x`. nishfmt writes it as it is.
  if (isFile && t.front > v.lastPos) {
    v.out.add(new RsCtx(f).snippet(v.lastPos, t.front));
    v.lastPos = t.front;
  }
  v.formatCrate(root);
  if (f.unsupported || f.broken) {
    r.unsupported = f.unsupported;
    r.broken = f.broken;
    r.why = f.why;
    return r;
  }
  // append_newline; format_lines then makes a run of trailing newlines one.
  v.out.add("\n");
  const s = v.text();
  let m = toI32(s.length);
  while (m >= 2 && m <= s.length && s.charCodeAt(m - 2) === 10) {
    m--;
  }
  r.text = m < toI32(s.length) ? s.substring(0, m) : s;
  r.macroFailure = v.macroRewriteFailure;
  r.lostComment = f.lostComment;
  r.skipped = v.skipped;
  r.macNodes = f.macNodes;
  r.macTexts = f.macTexts;
  r.useNodes = f.useNodes;
  r.useTexts = f.useTexts;
  r.useWritten = f.useWritten;
  r.useLo = f.useLo;
  r.macUnknown = f.macUnknown;
  return r;
};

/** A formatted snippet and its non-formatted line ranges. */
export class RsSnippet {
  text: string;
  skipped: RsRanges;
  constructor(text: string, skipped: RsRanges) {
    this.text = text;
    this.skipped = skipped;
  }
}

const strBytes = (s: string): u8[] => {
  const n = toI32(s.length);
  const b = rsZeroU8s(add32(n, 1));
  for (let i = 0; i < n && i < b.length; i++) {
    b[i] = toU8(s.charCodeAt(i));
  }
  return b;
};

/** Whether a line of `s` ends in a whitespace char (the error's precondition, without classifying chars). */
const anyLineEndsInWhitespace = (s: string): boolean => {
  const n = toI32(s.length);
  let lineStart = 0;
  for (let i = 0; i < n; i++) {
    if (s.charCodeAt(i) !== 10) {
      continue;
    }
    // The last char of the line, a carriage return aside.
    let j = i - 1;
    while (j >= lineStart && j >= 0 && s.charCodeAt(j) === 13) {
      j--;
    }
    while (j > lineStart && j >= 0 && (s.charCodeAt(j) & 0xc0) === 0x80) {
      j--;
    }
    if (j >= lineStart && j >= 0 && rsWsLenAt(s, j) > 0) {
      return true;
    }
    lineStart = i + 1;
  }
  return false;
};

/**
 * FormatLines' TrailingWhitespace error over formatted text: a line outside
 * the skipped lines whose last char is whitespace. With
 * `errorOnUnformatted` off (a file) a line whose newline is in a comment or
 * that holds a string literal does not count; format_snippet turns it on for
 * a macro_rules! body. A file with the error makes rustfmt exit with an
 * error; a macro body with it keeps the definition as written.
 */
export const rsHasTrailingWhitespaceError = (r: RsFormatted, errorOnUnformatted: boolean): boolean => {
  const s = r.text;
  if (r.echoed || !anyLineEndsInWhitespace(s)) {
    return false;
  }
  const skipped = r.skipped;
  const cc = rsCharClasses(s);
  let line = 1;
  let lastWasSpace = false;
  let hasString = false;
  for (let ci = 0; ci < cc.nc; ci++) {
    const a = atI32(cc.starts, ci);
    const kind = atI32(cc.kinds, a);
    // A char start is in `s`.
    if (a < 0 || a >= toI32(s.length)) {
      fault();
      return false;
    }
    const b = s.charCodeAt(a);
    if (b === 13) {
      continue;
    }
    if (b === 10) {
      const allowed = errorOnUnformatted || (!rsKindIsComment(kind) && !hasString);
      if (lastWasSpace && allowed && !skipped.contains(line)) {
        return true;
      }
      line = add32(line, 1);
      lastWasSpace = false;
      hasString = false;
      continue;
    }
    lastWasSpace = rsWsLenAt(s, a) > 0;
    if (rsKindIsString(kind)) {
      hasString = true;
    }
  }
  return false;
};

/** format_snippet: null when the snippet does not parse or formats with errors. */
export const rsFormatSnippet = (parent: RsCtx, code: string, cfg: RsConfig, isMacroDef: boolean): RsSnippet | null => {
  const n = toI32(code.length);
  const r = rsFormatSource(strBytes(code), n, code, cfg, isMacroDef, false);
  if (r.unsupported) {
    parent.unsupported(r.why);
    return null;
  }
  if (r.echoed) {
    // format_snippet's session takes the snippet as stdin, and
    // echo_back_stdin writes it to rustfmt's own stdout.
    parent.unsupported("#![rustfmt::skip] at the start of a macro body");
    return null;
  }
  if (r.parseFailed || r.broken) {
    return null;
  }
  if (r.macroFailure || (r.text.length === 0 && n !== 0)) {
    return null;
  }
  if (isMacroDef && (r.lostComment || rsHasTrailingWhitespaceError(r, true))) {
    return null;
  }
  return new RsSnippet(r.text, r.skipped);
};

const FN_MAIN_PREFIX: string = "fn main() {\n";

/** format_code_block: the code wrapped in `fn main() {}`, formatted, then unwrapped. */
export const rsFormatCodeBlock = (
  parent: RsCtx,
  code: string,
  cfg: RsConfig,
  isMacroDef: boolean,
): RsSnippet | null => {
  const indent = rsIndentStr(cfg, cfg.tabSpaces, 0);
  let wrapped = FN_MAIN_PREFIX;
  let needIndent = true;
  const lc = rsLineClasses(code);
  const lines = lc.lines;
  for (let i = 0; i < lc.n; i++) {
    // `n` counts the lines.
    if (i < 0 || i >= lines.length) {
      fault();
      return null;
    }
    if (needIndent) {
      wrapped = wrapped + indent;
    }
    wrapped = wrapped + lines[i] + "\n";
    needIndent = rsIndentNextLine(atI32(lc.kinds, i), cfg);
  }
  wrapped = wrapped + "}";
  const fm = rsFormatSnippet(parent, wrapped, cfg, isMacroDef);
  if (fm === null) {
    return null;
  }
  // unwrap_code_block: the ranges move up a line.
  const los = fm.skipped.lo;
  const his = fm.skipped.hi;
  for (let i = 0; i < los.length; i++) {
    // `lo` and `hi` grow together.
    if (i >= his.length) {
      fault();
      return null;
    }
    los[i] = sub32(los[i], 1);
    his[i] = sub32(his[i], 1);
  }
  const s = fm.text;
  let blockLen = toI32(s.length);
  for (let i = toI32(s.length) - 1; i >= 0; i--) {
    if (s.charCodeAt(i) === 125) {
      blockLen = i;
      if (i > 0) {
        const c = s.charCodeAt(i - 1);
        if (c === 32 || c === 9 || c === 10 || c === 13 || c === 11 || c === 12) {
          blockLen = i - 1;
        }
      }
      break;
    }
  }
  const pl = toI32(FN_MAIN_PREFIX.length);
  const blockStart = pl < blockLen ? pl : blockLen;
  let result = "";
  let isFirst = true;
  let isIndented = true;
  const inner = rsLineClasses(rsSliceStr(s, blockStart, blockLen));
  const innerLines = inner.lines;
  for (let i = 0; i < inner.n; i++) {
    if (!isFirst) {
      result = result + "\n";
    } else {
      isFirst = false;
    }
    // `n` counts the lines.
    if (i < 0 || i >= innerLines.length) {
      fault();
      return null;
    }
    const line = innerLines[i];
    let trimmed = line;
    if (isIndented) {
      if (toI32(line.length) > cfg.maxWidth) {
        return null;
      }
      if (toI32(line.length) > toI32(indent.length) && line.startsWith(indent)) {
        trimmed = rsSliceStr(line, cfg.hardTabs ? 1 : cfg.tabSpaces, toI32(line.length));
      }
    }
    result = result + trimmed;
    isIndented = rsIndentNextLine(atI32(inner.kinds, i), cfg);
  }
  return new RsSnippet(result, fm.skipped);
};
