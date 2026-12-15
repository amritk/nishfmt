// Metrics/BlockLength (detection only; CountComments, Max, CountAsOne,
// AllowedMethods and AllowedPatterns from the configuration; Exclude:
// **/*.gemspec by default).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32 } from "../../core/arr";
import { NT_BLOCK, NT_NUMBLOCK, V_NIL } from "../ast";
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
import { MtxLength, mtxAllowedPatterns, mtxCheckCodeLength, mtxLengthConfig } from "./metrics_help";
import { sbhBlockMethod } from "./style_body_help";
import { rbNodeReceiver } from "./style_float_division";
import { ssxClassConstructor, ssxIsSpace } from "./style_syntax_help";

/**
 * `node.receiver&.source&.gsub(/\s+/, '')` of a block (Node#receiver), or
 * null when it has none.
 */
const mblReceiver = (src: RbSource, n: i32): string | null => {
  const r = rbNodeReceiver(src, n);
  if (r === V_NIL || !src.a.isNode(r)) {
    return null;
  }
  const t = src.src(src.a.exS(r), src.a.exE(r));
  let out = "";
  let from = 0;
  for (let i = 0; i < t.length; i++) {
    if (ssxIsSpace(t.charCodeAt(i))) {
      out = out + t.substring(from, i);
      from = add32(i, 1);
    }
  }
  return out + t.substring(from, t.length);
};

/**
 * `receiver, method = config.split('.')` of an AllowedMethods entry, String#split
 * dropping trailing empty fields: [receiver, method] for an entry with a
 * second field; [method] for one whose only field is followed by dots
 * (`Foo.`), which then matches any receiver; null for the rest, which name
 * no method or (no dot at all) only what allowed_method? already answered.
 */
const mblReceiverEntry = (config: string): string[] | null => {
  let end = config.length;
  while (end > 0 && config.charCodeAt(end - 1) === 46) {
    end--;
  }
  const t = config.substring(0, end);
  const dot = t.indexOf(".");
  if (dot < 0) {
    return end > 0 && end < config.length ? [t] : null;
  }
  const rest = t.substring(add32(dot, 1), t.length);
  const dot2 = rest.indexOf(".");
  return [t.substring(0, dot), dot2 < 0 ? rest : rest.substring(0, dot2)];
};

export class CopMetricsBlockLength {
  c: RbCop;
  len: MtxLength;
  // allowed_methods and allowed_pattern_regexps.
  allowed: string[];
  patterns: RbxRegexp[];
  // The receiver and method of each `Receiver.method` entry of
  // allowed_methods, and the method of each `method.` entry (any receiver).
  recvs: string[];
  meths: string[];
  anyRecv: string[];

  constructor() {
    this.c = new RbCop("Metrics/BlockLength");
    this.len = new MtxLength(25, false);
    this.allowed = rbAllowedMethodNames(["refine"], [], []);
    this.patterns = [];
    this.recvs = [];
    this.meths = [];
    this.anyRecv = [];
  }
  // nishfmt: detect-only

  configure(): void {
    const max = this.c.int("Max", 25);
    this.len = mtxLengthConfig(this.c, max, this.c.bool("CountComments", false), this.c.strs("CountAsOne", []));
    this.allowed = rbAllowedMethodNames(this.c.strs("AllowedMethods", ["refine"]), [], []);
    this.recvs = [];
    this.meths = [];
    this.anyRecv = [];
    for (const config of this.allowed) {
      const rm = mblReceiverEntry(config);
      if (rm === null) {
        continue;
      }
      const f: string[] = rm;
      if (1 < f.length) {
        const recv = f[0];
        const meth = f[1];
        this.recvs.push(recv);
        this.meths.push(meth);
      } else if (0 < f.length) {
        this.anyRecv.push(f[0]);
      }
    }
    this.patterns = mtxAllowedPatterns(this.c, rbAllowedPatternRegexps(this.c.pats("AllowedPatterns", []), []));
  }

  /** method_receiver_excluded?: a `Receiver.method` entry names the block's call. */
  private receiverExcluded(src: RbSource, n: i32, name: string): boolean {
    if (rbIsAllowedMethod(this.anyRecv, name)) {
      return true;
    }
    let recv: string | null = null;
    let read = false;
    const meths = this.meths;
    const recvs = this.recvs;
    for (let i = 0; i < meths.length && i < recvs.length; i++) {
      if (meths[i] !== name) {
        continue;
      }
      if (!read) {
        recv = mblReceiver(src, n);
        read = true;
      }
      if (recv !== null && recv === recvs[i]) {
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
