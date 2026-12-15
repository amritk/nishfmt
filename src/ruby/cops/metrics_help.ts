// What the Metrics cops share: Metrics::Utils::IteratingBlock,
// RepeatedCsendDiscount, CodeLengthCalculator (its CountComments and
// CountAsOne folding) with the CodeLength mixin, and the MethodComplexity
// mixin's matchers. RepeatedAttributeDiscount is off under the default
// CountRepeatedAttributes: true (AbcSize).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { fault } from "../../core/fault";
import { add32, sub32 } from "../../core/arr";
import {
  F_BEGIN,
  F_END,
  F_HEREDOC_BODY,
  F_HEREDOC_END,
  F_NAME,
  NT_ARRAY,
  NT_BLOCK,
  NT_BLOCK_PASS,
  NT_CASGN,
  NT_CLASS,
  NT_CSEND,
  NT_DEF,
  NT_DEFS,
  NT_DSTR,
  NT_HASH,
  NT_LVAR,
  NT_MODULE,
  NT_NUMBLOCK,
  NT_SCLASS,
  NT_SEND,
  NT_STR,
  NT_SYM,
  V_NIL,
} from "../ast";
import { RbxRegexp } from "../cfgregexp";
import { RbCop } from "../cop";
import { rbLine, rnHeredoc } from "../node";
import { RbSource } from "../source";
import { RbLayLines, rbLayRxSpace, rbLayStripWs } from "./layout_empty_help";
import { ssxArgc, ssxFE, ssxFS, ssxInList, ssxIsCall, ssxLocIs, ssxParenthesized } from "./style_syntax_help";

// IteratingBlock::KNOWN_ITERATING_METHODS (enumerable, enumerator, array, hash).
const MTX_ITERATING: string =
  " all? any? chain chunk chunk_while collect collect_concat count cycle detect drop drop_while each each_cons each_entry each_slice each_with_index each_with_object entries filter filter_map find find_all find_index flat_map grep grep_v group_by inject lazy map max max_by min min_by minmax minmax_by none? one? partition reduce reject reverse_each select slice_after slice_before slice_when sort sort_by sum take take_while tally to_h uniq zip" +
  " with_index with_object" +
  " bsearch bsearch_index collect! combination d_permutation delete_if each_index keep_if map! permutation product reject! repeat repeated_combination select! sort! " +
  " each_key each_pair each_value fetch fetch_values has_key? merge merge! transform_keys transform_keys! transform_values transform_values! ";

/** MethodDispatchNode#method_name of a call-like node ("" when it has none in the list's sense). */
const mtxDispatchName = (src: RbSource, n: i32): string => {
  if (!src.a.isNode(n)) {
    return "";
  }
  const t = src.a.type(n);
  if (t === NT_SEND || t === NT_CSEND) {
    return src.a.text(src.a.kid(n, 1));
  }
  // super, zsuper, yield, lambda, defined?: never an iterating name.
  return "";
};

/**
 * IteratingBlock#iterating_block?: -1 (nil) when n is neither a block nor a
 * block-pass node, else 1 when its method is a known iterating method, 0 when not.
 * (A numblock is not a `:block`: nil.)
 */
export const mtxIterating = (src: RbSource, n: i32): i32 => {
  const t = src.a.type(n);
  let name = "";
  if (t === NT_BLOCK) {
    name = mtxDispatchName(src, src.a.kid(n, 0));
  } else if (t === NT_BLOCK_PASS) {
    name = mtxDispatchName(src, src.parent(n));
  } else {
    return -1;
  }
  return ssxInList(MTX_ITERATING, name) ? 1 : 0;
};

/** Utils::RepeatedCsendDiscount: `&.` on a local variable already seen counts once. */
export class MtxCsend {
  seen: Map<string, i32>;

  constructor() {
    this.seen = new Map<string, i32>();
  }

  /** reset_repeated_csend. */
  reset(): void {
    this.seen = new Map<string, i32>();
  }

  /** discount_for_repeated_csend? */
  discount(src: RbSource, csend: i32): boolean {
    const r = src.a.kid(csend, 0);
    if (!src.a.isNode(r) || src.a.type(r) !== NT_LVAR) {
      return false;
    }
    const name = src.a.text(src.a.kid(r, 0));
    const v = this.seen.get(name);
    if (v === undefined) {
      this.seen.set(name, csend);
      return false;
    }
    return v !== csend;
  }

  /** reset_on_lvasgn. */
  resetOn(src: RbSource, lvasgn: i32): void {
    const name = src.a.text(src.a.kid(lvasgn, 0));
    this.seen.delete(name);
  }
}

/**
 * MethodComplexity#define_method?: `(any_block (send nil? :define_method
 * ({sym str} $_)) _ _)`; the method name, or null.
 */
export const mtxDefineMethodName = (src: RbSource, n: i32): string | null => {
  const a = src.a;
  const t = a.type(n);
  if (t !== NT_BLOCK && t !== NT_NUMBLOCK) {
    return null;
  }
  const s = a.kid(n, 0);
  if (
    !a.isNode(s) ||
    a.type(s) !== NT_SEND ||
    a.kid(s, 0) !== V_NIL ||
    a.text(a.kid(s, 1)) !== "define_method" ||
    a.nKid(s) !== 3
  ) {
    return null;
  }
  const arg = a.kid(s, 2);
  if (!a.isNode(arg) || (a.type(arg) !== NT_SYM && a.type(arg) !== NT_STR)) {
    return null;
  }
  return a.text(a.kid(arg, 0));
};

/** The body of a def, defs, block or numblock (V_NIL when empty). */
export const mtxBody = (src: RbSource, n: i32): i32 => {
  const t = src.a.type(n);
  if (t === NT_DEF) {
    return src.a.kid(n, 2);
  }
  if (t === NT_DEFS) {
    return src.a.kid(n, 3);
  }
  return src.a.kid(n, 2);
};

/** Node#line_count. */
export const mtxLineCount = (src: RbSource, n: i32): i32 => {
  if (src.a.exS(n) < 0) {
    return 0;
  }
  return rbLine(src, src.a.exE(n)) - rbLine(src, src.a.exS(n)) + 1;
};

// ---- CodeLengthCalculator ---------------------------------------------------------

/**
 * What CodeLength reads from a cop's configuration: Max, CountComments, and
 * CountAsOne as build_foldable_checks and normalize_foldable_types take it
 * (heredoc folds str and dstr nodes, method_call send and csend).
 */
export class MtxLength {
  max: i32;
  comments: boolean;
  array: boolean = false;
  hash: boolean = false;
  heredoc: boolean = false;
  call: boolean = false;

  constructor(max: i32, comments: boolean) {
    this.max = max;
    this.comments = comments;
  }

  /** Whether CountAsOne names no foldable type (`@foldable_types.empty?`). */
  none(): boolean {
    return !this.array && !this.hash && !this.heredoc && !this.call;
  }
}

/**
 * CodeLength's settings from the cop's Max, CountComments and CountAsOne
 * values. A CountAsOne entry that is not a foldable type, where RuboCop
 * raises `Unknown foldable type`, notes the key in the cop's `bad`, which
 * skips the file.
 */
export const mtxLengthConfig = (c: RbCop, max: i32, comments: boolean, countAsOne: string[]): MtxLength => {
  const cfg = new MtxLength(max, comments);
  for (const t of countAsOne) {
    if (t === "array") {
      cfg.array = true;
    } else if (t === "hash") {
      cfg.hash = true;
    } else if (t === "heredoc") {
      cfg.heredoc = true;
    } else if (t === "method_call") {
      cfg.call = true;
    } else if (c.bad.length === 0) {
      c.bad = "CountAsOne";
    }
  }
  return cfg;
};

/**
 * allowed_pattern_regexps from rbAllowedPatternRegexps' answer: a pattern
 * outside cfgregexp.ts's subset (null) notes AllowedPatterns in the cop's
 * `bad`, which skips the file.
 */
export const mtxAllowedPatterns = (c: RbCop, re: RbxRegexp[] | null): RbxRegexp[] => {
  if (re !== null) {
    return re;
  }
  if (c.bad.length === 0) {
    c.bad = "AllowedPatterns";
  }
  return [];
};

/**
 * `source.lines.count { |line| !irrelevant_line?(line) }` over the text
 * [s, e): a line counts unless it is blank or, without CountComments, a
 * comment line (/^\s*#/).
 */
const mtxCountRange = (src: RbSource, s: i32, e: i32, comments: boolean): i32 => {
  let cnt = 0;
  const pts = src.pts;
  // Every offset in [s, e) is read.
  if (s < e && (s < 0 || e > pts.length)) {
    fault();
    return 0;
  }
  let p = s;
  while (p >= 0 && p < e) {
    let blank = true;
    let lead = true;
    let comment = false;
    let i = p;
    while (i < e && i < pts.length && pts[i] !== 10) {
      const c = pts[i];
      if (lead && !rbLayRxSpace(c)) {
        lead = false;
        comment = c === 35;
      }
      if (!rbLayStripWs(c)) {
        blank = false;
      }
      i++;
    }
    if (!blank && (comments || !comment)) {
      cnt = add32(cnt, 1);
    }
    if (i >= e) {
      break;
    }
    p = i + 1;
  }
  return cnt;
};

/** irrelevant_line? of processed_source[i] (a 0-based index). */
const mtxIrrelevantLine = (L: RbLayLines, i: i32, comments: boolean): boolean =>
  L.blank(i) || (!comments && L.commentLine(i));

/** CodeLengthCalculator#heredoc_node?: a str/dstr/xstr heredoc. */
const mtxHeredocNode = (src: RbSource, n: i32): boolean => rnHeredoc(src, n);

/** Node#each_descendant into out (pre-order). */
const mtxDescend = (src: RbSource, n: i32, out: i32[]): void => {
  for (let i = 0; i < src.a.nKid(n); i++) {
    const k = src.a.kid(n, i);
    if (src.a.isNode(k)) {
      out.push(k);
      mtxDescend(src, k, out);
    }
  }
};

/** node_with_heredoc?: a str or dstr heredoc among the descendants. */
const mtxNodeWithHeredoc = (src: RbSource, ds: i32[]): boolean => {
  for (const d of ds) {
    const t = src.a.type(d);
    if ((t === NT_STR || t === NT_DSTR) && mtxHeredocNode(src, d)) {
      return true;
    }
  }
  return false;
};

/** Whether n is a class or module (CLASSLIKE_TYPES). */
const mtxClasslike = (src: RbSource, n: i32): boolean =>
  src.a.isNode(n) && (src.a.type(n) === NT_CLASS || src.a.type(n) === NT_MODULE);

/** extract_body. */
const mtxExtractBody = (src: RbSource, n: i32): i32 => {
  const t = src.a.type(n);
  if (t === NT_CLASS) {
    return src.a.kid(n, 2);
  }
  if (t === NT_MODULE || t === NT_SCLASS) {
    return src.a.kid(n, 1);
  }
  if (t === NT_BLOCK || t === NT_NUMBLOCK || t === NT_DEF || t === NT_DEFS) {
    return mtxBody(src, n);
  }
  if (t === NT_CASGN) {
    const x = src.a.kid(n, 2);
    return src.a.isNode(x) ? mtxExtractBody(src, x) : V_NIL;
  }
  return n;
};

/** classlike_code_length (processed_source[line_number] reads the line after, as RuboCop does). */
const mtxClasslikeLength = (src: RbSource, L: RbLayLines, n: i32, comments: boolean): i32 => {
  // namespace_module?
  if (mtxClasslike(src, mtxExtractBody(src, n))) {
    return 0;
  }
  const first = src.line(src.a.exS(n));
  const last = src.line(src.a.exE(n));
  const inner = new Set<i32>();
  const ds: i32[] = [];
  mtxDescend(src, n, ds);
  for (const d of ds) {
    if (mtxClasslike(src, d)) {
      const l2 = src.line(src.a.exE(d));
      for (let l = src.line(src.a.exS(d)); l <= l2 && l < 2147483647; l++) {
        inner.add(l);
      }
    }
  }
  let len = 0;
  for (let l = add32(first, 1); l < last; l++) {
    if (inner.has(l) || mtxIrrelevantLine(L, l, comments)) {
      continue;
    }
    len = add32(len, 1);
  }
  return len;
};

/** CodeLengthCalculator#code_length. */
const mtxNodeLength = (src: RbSource, L: RbLayLines, n: i32, comments: boolean): i32 => {
  if (mtxClasslike(src, n)) {
    return mtxClasslikeLength(src, L, n, comments);
  }
  if (mtxHeredocNode(src, n)) {
    const m = src.a.map(n);
    return add32(mtxCountRange(src, src.a.fS(m, F_HEREDOC_BODY), src.a.fE(m, F_HEREDOC_BODY), comments), 2);
  }
  const body = mtxExtractBody(src, n);
  if (body === V_NIL || !src.a.isNode(body)) {
    return 0;
  }
  const ds: i32[] = [];
  mtxDescend(src, body, ds);
  if (!mtxNodeWithHeredoc(src, ds)) {
    return mtxCountRange(src, src.a.exS(body), src.a.exE(body), comments);
  }
  // source_from_node_with_heredoc: whole lines from the body's first line to
  // the last line any descendant (or heredoc end) reaches.
  let lastLine = -1;
  for (const d of ds) {
    if (src.a.exS(d) < 0) {
      continue;
    }
    const dl = mtxHeredocNode(src, d) ? src.line(src.a.fS(src.a.map(d), F_HEREDOC_END)) : src.line(src.a.exE(d));
    if (dl > lastLine) {
      lastLine = dl;
    }
  }
  let len = 0;
  const from = rbLine(src, src.a.exS(body)) - 1;
  for (let i = from; i < lastLine && i < L.n; i++) {
    if (!mtxIrrelevantLine(L, i, comments)) {
      len = add32(len, 1);
    }
  }
  return len;
};

/** Whether `types.include?(n.type)`, over the normalized foldable types. */
const mtxFoldType = (src: RbSource, cfg: MtxLength, n: i32): boolean => {
  const t = src.a.type(n);
  return (
    (cfg.array && t === NT_ARRAY) ||
    (cfg.hash && t === NT_HASH) ||
    (cfg.heredoc && (t === NT_STR || t === NT_DSTR)) ||
    (cfg.call && (t === NT_SEND || t === NT_CSEND))
  );
};

/**
 * omit_length: the lines of the parentheses around a brace-less hash that is
 * a parenthesized call's only argument.
 */
const mtxOmitLength = (src: RbSource, h: i32): i32 => {
  const p = src.parent(h);
  if (p === V_NIL) {
    return 0;
  }
  // another_args?
  if (ssxIsCall(src, p) && ssxArgc(src, p) > 1) {
    return 0;
  }
  if (!ssxIsCall(src, p) || !ssxParenthesized(src, p)) {
    return 0;
  }
  const before = ssxFE(src, p, F_BEGIN) !== src.a.exS(h) ? 1 : 0;
  const after = ssxFS(src, p, F_END) !== src.a.exE(h) ? 1 : 0;
  return add32(before, after);
};

/**
 * The folding loop of calculate over each_top_level_descendant: each foldable
 * node of the types, outside nested classes and modules and not inside
 * another node of the types, counts as one line.
 */
const mtxFold = (src: RbSource, L: RbLayLines, cfg: MtxLength, n: i32, length0: i32): i32 => {
  let length = length0;
  for (let i = 0; i < src.a.nKid(n); i++) {
    const k = src.a.kid(n, i);
    if (!src.a.isNode(k) || mtxClasslike(src, k)) {
      continue;
    }
    if (!mtxFoldType(src, cfg, k)) {
      length = mtxFold(src, L, cfg, k, length);
      continue;
    }
    // foldable_node?: of the types, only a str or dstr may fail its check (heredoc?).
    const t = src.a.type(k);
    if ((t === NT_STR || t === NT_DSTR) && !mtxHeredocNode(src, k)) {
      continue;
    }
    length = add32(sub32(length, mtxNodeLength(src, L, k, cfg.comments)), 1);
    if (t === NT_HASH && !ssxLocIs(src, k, F_END, "}")) {
      length = sub32(length, mtxOmitLength(src, k));
    }
  }
  return length;
};

/** CodeLengthCalculator#calculate: the node's code length. */
export const mtxCodeLength = (src: RbSource, L: RbLayLines, n: i32, cfg: MtxLength): i32 => {
  const length = mtxNodeLength(src, L, n, cfg.comments);
  if (cfg.none()) {
    return length;
  }
  return mtxFold(src, L, cfg, n, length);
};

/**
 * CodeLength#check_code_length: an offense at the node (a casgn's name) when
 * its code length exceeds Max.
 */
export const mtxCheckCodeLength = (c: RbCop, src: RbSource, L: RbLayLines, n: i32, cfg: MtxLength): void => {
  if (mtxLineCount(src, n) <= cfg.max) {
    return;
  }
  if (mtxCodeLength(src, L, n, cfg) <= cfg.max) {
    return;
  }
  if (src.a.type(n) === NT_CASGN) {
    c.offense(src.a.fS(src.a.map(n), F_NAME), src.a.fE(src.a.map(n), F_NAME));
    return;
  }
  c.offense(src.a.exS(n), src.a.exE(n));
};
