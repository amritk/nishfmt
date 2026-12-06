// Whether a `rubocop -a` run kept the file's comments. RuboCop's safe
// corrections rewrite code by design (Style/SelfAssignment writes `x += 1`
// for `x = x + 1`, Style/IfUnlessModifier turns a block into a modifier), so
// the code before and after cannot be compared token by token as C++'s
// is (src/cpp/samecode.ts): telling a safe rewrite from a changed meaning
// is each cop's whole job. What no correction may do is lose the author's
// words, which some of RuboCop's do: Style/SelfAssignment drops a comment
// inside the expression it rewrites, and Style/BlockComments the text after
// an `=end` (with the line after it, which it comments out). nishfmt's ports
// of those keep the words (each cop says where it writes them), and
// formatRuby prints the comments of the file and of its output with
// rbCommentPrint: a run whose prints differ is a nishfmt bug, a fault, and
// the file is left as it is. (That the output parses, the other half of a
// correction RuboCop's own loop would not notice, formatRuby checks too.)
//
// The one loss allowed is of the comments of code a correction removes by
// design, as redundant or dead, which go with it: Lint/RedundantRequireStatement's
// `require` line (range_for_statement_removal), Lint/LiteralAsCondition's
// dead branch, condition and keywords (correct_if_node, a `while false`), and
// Lint/EmptyInterpolation's and LiteralInInterpolation's interpolation that
// prints nothing. Each such cop names the comments with RbCop.commitDropping;
// formatRuby adds those of each pass's merged corrections to a third print
// (rbCommentPrintAdd), and the file's comments must be its output's and
// those together (rbSameCommentsWith).
//
// A print is a multiset of comment pieces, compared by their non-whitespace
// text, so a correction may move a comment, or join two (Style/AccessorGrouping
// writes `# a # b`). What else the reference may change, all of it allowed here
// and nowhere else:
// - a piece is the text between `#`s and line ends, so `# a # b` holds two,
//   and an `=begin` comment is its lines without `=begin` and `=end`
//   (Style/BlockComments writes each line as a `#` comment);
// - an empty piece does not count (Layout/EmptyComment removes `#`);
// - an annotation keyword is read as Style/CommentAnnotation writes it,
//   upper case and without the colon after it (`# todo: x`, `# TODO x`);
// - a rubocop directive, its `# rubocop:`, mode and cops, and the `--`
//   comment after them that explains it, does not count
//   (Lint/RedundantCopDisableDirective and RedundantCopEnableDirective remove
//   a redundant one, which leaves other text after its cops, `some text` of
//   `# rubocop:enable A/B some text`, as a comment);
// - magic comments do not count (Style/Encoding removes `# encoding: utf-8`).

import { add32 } from "../core/arr";
import { RbMagicComment } from "./cops/lit_magic";
import { RbSource, rbDirectiveRange } from "./source";

/** FNV-1a's 64-bit offset basis, 0xcbf29ce484222325. */
const rbScOffset = (): u64 => {
  const hi: u64 = 3421674724;
  const lo: u64 = 2216829733;
  return (hi << toU64(32)) | lo;
};

/** FNV-1a's 64-bit prime. */
const rbScPrime = (): u64 => 1099511628211;

/** splitmix64's first multiplier, 0xbf58476d1ce4e5b9: a second hash of a piece. */
const rbScMix = (h: u64): u64 => {
  const hi: u64 = 3210233709;
  const lo: u64 = 484763065;
  let x = h ^ (h >> toU64(29));
  x = x * ((hi << toU64(32)) | lo);
  return x ^ (x >> toU64(32));
};

/** The comments of a source: a multiset of pieces, as two sums and a count. */
export class RbCommentPrint {
  sum: u64 = 0;
  mix: u64 = 0;
  n: i32 = 0;
}

/** Whether two prints hold the same comments. */
export const rbSameComments = (a: RbCommentPrint, b: RbCommentPrint): boolean =>
  a.sum === b.sum && a.mix === b.mix && a.n === b.n;

/** The byte at `i` of `t`, or -1 outside it. */
const rbScAt = (t: string, i: i32): i32 => (i >= 0 && i < t.length ? toI32(t.charCodeAt(i)) : -1);

const rbScBlank = (c: i32): boolean => c === 32 || (c >= 9 && c <= 13);

const rbScWord = (c: i32): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c >= 128;

/** Whether `t` holds `w` at `i`, ASCII case ignored (`w` upper case). */
const rbScWordAt = (t: string, i: i32, w: string): boolean => {
  const n = toI32(w.length);
  if (i < 0 || toI64(i) + toI64(n) > toI64(t.length)) {
    return false;
  }
  for (let k = 0; k < n; k++) {
    let c = rbScAt(t, add32(i, k));
    if (c >= 97 && c <= 122) {
      c = c - 32;
    }
    if (c !== toI32(w.charCodeAt(k))) {
      return false;
    }
  }
  return true;
};

/** The Style/CommentAnnotation keyword at `i` of `t` (upper case), or "". */
const rbScKeyword = (t: string, i: i32): string => {
  for (const kw of ["OPTIMIZE", "REVIEW", "FIXME", "TODO", "HACK", "NOTE"]) {
    if (rbScWordAt(t, i, kw) && !rbScWord(rbScAt(t, add32(i, toI32(kw.length))))) {
      return kw;
    }
  }
  return "";
};

/** Adds piece `h` to `p`. */
const rbScAdd = (p: RbCommentPrint, h: u64): void => {
  p.sum = p.sum + h;
  p.mix = p.mix + rbScMix(h);
  const n = p.n;
  if (n < 2147483647) {
    p.n = n + 1;
  }
};

/**
 * Adds the pieces of comment text `t[from, to)` to `p`; `doc` is whether it
 * is an `=begin` comment, whose `=begin` and `=end` markers are left out.
 */
const rbScPieces = (p: RbCommentPrint, t: string, from: i32, to: i32, doc: boolean): void => {
  let i = from;
  let lineStart = from === 0;
  while (i >= 0 && i < to && i < t.length) {
    if (doc && lineStart) {
      if (i === 0 && rbScWordAt(t, i, "=BEGIN")) {
        i = add32(i, 6);
      } else if (rbScWordAt(t, i, "=END")) {
        i = add32(i, 4);
      }
    }
    lineStart = false;
    while (i < to && rbScBlank(rbScAt(t, i)) && rbScAt(t, i) !== 10) {
      i++;
    }
    let h = rbScOffset();
    let any = false;
    const kw = rbScKeyword(t, i);
    if (kw.length > 0) {
      for (let k = 0; k < toI32(kw.length); k++) {
        h = (h ^ toU64(kw.charCodeAt(k))) * rbScPrime();
      }
      any = true;
      i = add32(i, toI32(kw.length));
      while (i < to && rbScBlank(rbScAt(t, i)) && rbScAt(t, i) !== 10) {
        i++;
      }
      if (i < to && rbScAt(t, i) === 58) {
        i++;
      }
    }
    while (i >= 0 && i < to && i < t.length) {
      const c = toI32(t.charCodeAt(i));
      if (c === 35 || c === 10) {
        break;
      }
      if (!rbScBlank(c)) {
        h = (h ^ toU64(c)) * rbScPrime();
        any = true;
      }
      i++;
    }
    if (any) {
      rbScAdd(p, h);
    }
    if (i < to && rbScAt(t, i) === 10) {
      lineStart = true;
    }
    i = add32(i, 1);
  }
};

/** Adds comment `ci` of `rs`, which parsed, to `p`. */
const rbScComment = (rs: RbSource, ci: i32, p: RbCommentPrint): void => {
  const commS = rs.commS;
  const commE = rs.commE;
  if (ci < 0 || ci >= commS.length || ci >= commE.length) {
    return;
  }
  const cs = commS[ci];
  // (An `=begin` comment that ends the file without a newline runs past it.)
  const ce = commE[ci] > rs.n ? rs.n : commE[ci];
  const t = rs.src(cs, ce);
  // A magic comment, read as Style/Encoding reads one (which may remove
  // it, or move it up when it removes the code before it).
  if (!t.startsWith("#!") && new RbMagicComment(t).valid()) {
    return;
  }
  const n = toI32(t.length);
  const none: i32[] = [];
  const r = t.indexOf("rubocop") >= 0 ? rbDirectiveRange(t) : none;
  if (r.length === 2) {
    // The directive's text left out; and after it, an explanation.
    let rest = r[1];
    let q = rest;
    while (q >= 0 && q < n && rbScBlank(rbScAt(t, q))) {
      q++;
    }
    if (rbScAt(t, q) === 45 && rbScAt(t, add32(q, 1)) === 45) {
      rest = n;
    }
    rbScPieces(p, t, 0, r[0], false);
    rbScPieces(p, t, rest, n, false);
  } else {
    rbScPieces(p, t, 0, n, t.startsWith("=begin"));
  }
};

/** Prints the comments of `rs`, which parsed, into `p`. */
export const rbCommentPrint = (rs: RbSource, p: RbCommentPrint): void => {
  p.sum = 0;
  p.mix = 0;
  p.n = 0;
  for (let ci = 0; ci < rs.commS.length; ci++) {
    rbScComment(rs, ci, p);
  }
};

/**
 * Adds to `p` the comments of `rs` (a pass's source) at the indices `cis`
 * holds: those the pass's corrections removed by design (RbCop.dropComments).
 */
export const rbCommentPrintAdd = (rs: RbSource, cis: i32[], p: RbCommentPrint): void => {
  for (const ci of cis) {
    rbScComment(rs, ci, p);
  }
};

/** Whether `a` holds the comments of `b` and of `c` together. */
export const rbSameCommentsWith = (a: RbCommentPrint, b: RbCommentPrint, c: RbCommentPrint): boolean =>
  a.sum === b.sum + c.sum && a.mix === b.mix + c.mix && toI64(a.n) === toI64(b.n) + toI64(c.n);
