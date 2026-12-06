// RuboCop::Cop::RangeHelp over code point offsets.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { fault } from "../core/fault";
import { NT_ARRAY, NT_DSTR, NT_DSYM, NT_REGEXP, NT_STR, NT_SYM, NT_XSTR } from "./ast";
import { RbRewriter } from "./rewriter";
import { RbSource } from "./source";

const rbIsBlank = (c: i32): boolean => c === 32 || c === 9;
const rbIsWs = (c: i32): boolean => c === 32 || c === 9 || c === 10 || c === 11 || c === 12 || c === 13;

/** RangeHelp#final_pos moving left (step -1) or right (step 1) from `pos`. */
export const rbFinalPos = (
  src: RbSource,
  pos0: i32,
  step: i32,
  continuations: boolean,
  newlines: boolean,
  whitespace: boolean,
): i32 => {
  const n = src.n;
  let pos = pos0;
  // src.at answers -1 outside [0, n), which no test below matches: from
  // outside [0, n] nothing moves, and inside it every step stays in [0, n].
  if (pos < 0 || pos > n) {
    return pos < 0 ? 0 : pos;
  }
  // Sources stay below 2^30 code points (node.ts, "Bounded values").
  if (n > 1073741823) {
    fault();
    return pos;
  }
  if (step === -1) {
    while (pos > 0 && pos <= n && rbIsBlank(src.at(pos - 1))) {
      pos--;
    }
    if (continuations) {
      while (pos > 1 && pos <= n && src.at(pos - 2) === 92 && src.at(pos - 1) === 10) {
        pos -= 2;
      }
    }
    if (newlines) {
      while (pos > 0 && pos <= n && src.at(pos - 1) === 10) {
        pos--;
      }
    }
    if (whitespace) {
      while (pos > 0 && pos <= n && rbIsWs(src.at(pos - 1))) {
        pos--;
      }
    }
    return pos;
  }
  while (pos >= 0 && pos < n && rbIsBlank(src.at(pos))) {
    pos++;
  }
  if (continuations) {
    while (pos >= 0 && pos < n && src.at(pos) === 92 && pos + 1 < n && src.at(pos + 1) === 10) {
      pos += 2;
    }
  }
  if (newlines) {
    while (pos >= 0 && pos < n && src.at(pos) === 10) {
      pos++;
    }
  }
  if (whitespace) {
    while (pos >= 0 && pos < n && rbIsWs(src.at(pos))) {
      pos++;
    }
  }
  return pos;
};

/** range_with_surrounding_space: the new begin (side 0 both, 1 left, 2 right). */
export const rbSpaceBegin = (
  src: RbSource,
  s: i32,
  side: i32,
  newlines: boolean,
  whitespace: boolean,
  continuations: boolean,
): i32 => (side === 2 ? s : rbFinalPos(src, s, -1, continuations, newlines, whitespace));

/** range_with_surrounding_space: the new end. */
export const rbSpaceEnd = (
  src: RbSource,
  e: i32,
  side: i32,
  newlines: boolean,
  whitespace: boolean,
  continuations: boolean,
): i32 => (side === 1 ? e : rbFinalPos(src, e, 1, continuations, newlines, whitespace));

/** src.at(x + k), without the sum overflowing: -1 outside the source. */
export const rbAtOff = (src: RbSource, x: i32, k: i32): i32 => {
  const i = toI64(x) + toI64(k);
  if (i >= toI64(0) && i < toI64(src.n)) {
    return src.at(toI32(i));
  }
  return -1;
};

/**
 * The comments in [s, e) but those in [ks, ke), each on a line of its own
 * at the indentation of the line `s` is on: what a correction that replaces
 * [s, e) with [ks, ke) would drop (RuboCop's do), for nishfmt's to write
 * above the line.
 */
export const rbCommentsOutside = (src: RbSource, s: i32, e: i32, ks: i32, ke: i32): string =>
  rbCommentsBesides(src, s, e, [ks, ke], src.lineStart(src.line(s)));

/**
 * Writes, with `k`, the comments in [s, e) but those in the ranges of
 * `keeps` (pairs of offsets) above the line `s` is on, each on a line of its
 * own at that line's indentation: what a correction that replaces [s, e)
 * with the code of `keeps` drops, where RuboCop, run again, leaves it. A
 * line that is not where a comment line can go (rbCommentLine) takes them
 * above the nearest line before it that is.
 */
export const rbKeepComments = (src: RbSource, k: RbRewriter, s: i32, e: i32, keeps: i32[]): void =>
  rbKeepCommentsAt(src, k, s, s, e, keeps);

/** rbKeepComments, above the line `at` is on rather than the line `s` is on. */
export const rbKeepCommentsAt = (src: RbSource, k: RbRewriter, at: i32, s: i32, e: i32, keeps: i32[]): void => {
  const ls = rbCommentLine(src, at);
  const kept = rbCommentsBesides(src, s, e, keeps, ls);
  if (kept.length > 0) {
    k.insertAfter(ls, ls, kept);
  }
};

/**
 * The start of the line that `s` is on or, where a comment line before it
 * would change the code, of the nearest line before it where one would
 * not: a line that a `\` at the end of the one before continues, or that
 * starts inside a string, symbol, regexp or %-array, moves up.
 */
export const rbCommentLine = (src: RbSource, s: i32): i32 => {
  const a = src.a;
  let l = src.line(s);
  for (let guard = 0; guard < 1000000 && l > 1; guard++) {
    const ls = src.lineStart(l);
    if (ls >= 2 && src.at(ls - 2) === 92) {
      l--;
      continue;
    }
    let to = l;
    for (const n of src.pre) {
      const t = a.type(n);
      const lit =
        t === NT_STR ||
        t === NT_DSTR ||
        t === NT_XSTR ||
        t === NT_DSYM ||
        t === NT_SYM ||
        t === NT_REGEXP ||
        (t === NT_ARRAY && src.at(a.exS(n)) === 37);
      if (lit && a.exS(n) < ls && ls < a.exE(n)) {
        const nl = src.line(a.exS(n));
        if (nl < to) {
          to = nl;
        }
      }
    }
    if (to === l) {
      break;
    }
    l = to;
  }
  return src.lineStart(l);
};

/** No ranges, for rbKeepComments: a correction that keeps no code there. */
export const rbNoRanges = (): i32[] => {
  const r: i32[] = [];
  return r;
};

/**
 * rbCommentsOutside, keeping the comments in any range of `keeps` (pairs of
 * offsets), at the indentation of the line that starts at `ls`.
 */
export const rbCommentsBesides = (src: RbSource, s: i32, e: i32, keeps: i32[], ls: i32): string => {
  let ind = ls;
  while (ind < src.n && (src.at(ind) === 32 || src.at(ind) === 9)) {
    ind++;
  }
  const indent = src.src(ls, ind);
  let out = "";
  const commS = src.commS;
  const commE = src.commE;
  for (let i = 0; i < commS.length && i < commE.length; i++) {
    const cs = commS[i];
    const ce = commE[i] > src.n ? src.n : commE[i];
    if (cs < s || cs >= e) {
      continue;
    }
    let kept = false;
    for (let j = 1; j < keeps.length && j < 2147483640; j += 2) {
      if (cs >= keeps[j - 1] && cs < keeps[j]) {
        kept = true;
      }
    }
    if (kept) {
      continue;
    }
    const t = src.src(cs, ce);
    if (t.startsWith("=begin")) {
      // (An `=begin` comment starts its line, and ends with one.)
      out = t.endsWith("\n") ? `${out}${t}` : `${out}${t}\n`;
    } else {
      out = `${out}${indent}${t}\n`;
    }
  }
  return out;
};
