// Metrics/BlockLength (detection only; CountComments, Max, CountAsOne,
// AllowedMethods and AllowedPatterns from the configuration; Exclude:
// **/*.gemspec by default).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32 } from "../../core/arr";
import { NT_BLOCK, NT_CSEND, NT_NUMBLOCK, NT_SEND, V_NIL } from "../ast";
import { RbxRegexp } from "../cfgregexp";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import {
  rbAllowedMethodNames,
  rbAllowedPatternRegexps,
  rbIsAllowedMethod,
  rbMatchesAllowedPattern,
} from "./allowed_help";
import { RbLayLines } from "./layout_empty_help";
import { MtxLength, mtxCheckCodeLength, mtxLengthConfig } from "./metrics_help";
import { sbhBlockMethod } from "./style_body_help";
import { ssxClassConstructor } from "./style_syntax_help";

/**
 * `node.receiver&.source&.gsub(/\s+/, '')` of a block (Node#receiver:
 * `(any_block (call $_ ...) ...)`), or null when it has none.
 */
const mblReceiver = (src: RbSource, n: i32): string | null => {
  const s = src.a.kid(n, 0);
  if (!src.a.isNode(s) || (src.a.type(s) !== NT_SEND && src.a.type(s) !== NT_CSEND)) {
    return null;
  }
  const r = src.a.kid(s, 0);
  if (r === V_NIL || !src.a.isNode(r)) {
    return null;
  }
  const t = src.src(src.a.exS(r), src.a.exE(r));
  let out = "";
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    // \s: space, \t, \n, \v, \f, \r.
    if (c !== 32 && (c < 9 || c > 13)) {
      out = out + t.substring(i, i + 1);
    }
  }
  return out;
};

/**
 * `receiver, method = config.split('.')`: the first two fields of `config`
 * split at each `.`, trailing empty fields dropped as String#split drops
 * them; null for a field that is missing.
 */
const mblSplitField = (config: string, which: i32): string | null => {
  // String#split drops trailing empty fields.
  let end = config.length;
  while (end > 0 && config.charCodeAt(end - 1) === 46) {
    end--;
  }
  if (end === 0) {
    return null;
  }
  const t = config.substring(0, end);
  const dot = t.indexOf(".");
  if (which === 0) {
    return dot < 0 ? t : t.substring(0, dot);
  }
  if (dot < 0) {
    return null;
  }
  const rest = t.substring(add32(dot, 1), t.length);
  const dot2 = rest.indexOf(".");
  return dot2 < 0 ? rest : rest.substring(0, dot2);
};

export class CopMetricsBlockLength {
  c: RbCop;
  len: MtxLength;
  // allowed_methods and allowed_pattern_regexps.
  allowed: string[];
  patterns: RbxRegexp[];

  constructor() {
    this.c = new RbCop("Metrics/BlockLength");
    this.len = new MtxLength(25, false);
    this.allowed = rbAllowedMethodNames(["refine"], [], []);
    this.patterns = [];
  }
  // nishfmt: detect-only

  configure(): void {
    const max = this.c.int("Max", 25);
    const comments = this.c.bool("CountComments", false);
    this.len = mtxLengthConfig(this.c, max, comments, this.c.strs("CountAsOne", []));
    this.allowed = rbAllowedMethodNames(this.c.strs("AllowedMethods", ["refine"]), [], []);
    const re = rbAllowedPatternRegexps(this.c.pats("AllowedPatterns", []), []);
    if (re === null) {
      // A pattern outside cfgregexp.ts's subset skips the file.
      if (this.c.bad.length === 0) {
        this.c.bad = "AllowedPatterns";
      }
      this.patterns = [];
    } else {
      this.patterns = re;
    }
  }

  /** method_receiver_excluded?: an AllowedMethods entry `Receiver.method` names the block's call. */
  private receiverExcluded(src: RbSource, n: i32, name: string): boolean {
    const recv = mblReceiver(src, n);
    for (const config of this.allowed) {
      let receiver = mblSplitField(config, 0);
      let method = mblSplitField(config, 1);
      if (method === null) {
        method = receiver;
        receiver = recv;
      }
      if (method === null || method !== name) {
        continue;
      }
      // receiver == node_receiver, nil equal to nil.
      if (receiver === null ? recv === null : recv !== null && receiver === recv) {
        return true;
      }
    }
    return false;
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const L = new RbLayLines(src);
    for (const n of src.pre) {
      const t = src.a.type(n);
      if (t !== NT_BLOCK && t !== NT_NUMBLOCK) {
        continue;
      }
      // allowed_method? and matches_allowed_pattern? of the method name.
      const name = sbhBlockMethod(src, n);
      if (rbIsAllowedMethod(this.allowed, name) || rbMatchesAllowedPattern(this.patterns, name)) {
        continue;
      }
      if (this.receiverExcluded(src, n, name)) {
        continue;
      }
      if (ssxClassConstructor(src, n)) {
        continue;
      }
      mtxCheckCodeLength(this.c, src, L, n, this.len);
    }
  }
}
