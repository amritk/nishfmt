// Metrics/MethodLength (detection only; CountComments, Max, CountAsOne,
// AllowedMethods and AllowedPatterns from the configuration).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { fault } from "../../core/fault";
import {
  NT_BLOCK,
  NT_CSEND,
  NT_DEF,
  NT_DEFS,
  NT_FALSE,
  NT_FLOAT,
  NT_INT,
  NT_NIL,
  NT_NUMBLOCK,
  NT_SEND,
  NT_STR,
  NT_SYM,
  NT_TRUE,
} from "../ast";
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

/** BlockNode#method?(:define_method), whatever the receiver. */
const mmlDefineMethod = (src: RbSource, n: i32): boolean => {
  const s = src.a.kid(n, 0);
  if (!src.a.isNode(s)) {
    return false;
  }
  const t = src.a.type(s);
  return (t === NT_SEND || t === NT_CSEND) && src.a.text(src.a.kid(s, 1)) === "define_method";
};

export class CopMetricsMethodLength {
  c: RbCop;
  len: MtxLength;
  // allowed_methods and allowed_pattern_regexps.
  allowed: string[];
  patterns: RbxRegexp[];

  constructor() {
    this.c = new RbCop("Metrics/MethodLength");
    this.len = new MtxLength(10, false);
    this.allowed = [];
    this.patterns = [];
  }
  // nishfmt: detect-only

  configure(): void {
    const max = this.c.int("Max", 10);
    const comments = this.c.bool("CountComments", false);
    this.len = mtxLengthConfig(this.c, max, comments, this.c.strs("CountAsOne", []));
    this.allowed = rbAllowedMethodNames(this.c.strs("AllowedMethods", []), [], []);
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

  /** allowed?: allowed_method? or matches_allowed_pattern? of the name. */
  private allowedName(name: string): boolean {
    return rbIsAllowedMethod(this.allowed, name) || rbMatchesAllowedPattern(this.patterns, name);
  }

  /**
   * on_block's `method_name&.basic_literal? && allowed?(method_name.value)`
   * for define_method's first argument. A true, false or nil argument has no
   * `value` (NoMethodError), and a number is matched as an Integer or Float
   * (`to_s` in allowed_method?, a TypeError in match?): faults when RuboCop
   * would raise or compare a number, rather than guess.
   */
  private allowedDefineMethod(src: RbSource, n: i32): boolean {
    const a = src.a;
    const s = a.kid(n, 0);
    if (a.nKid(s) < 3) {
      return false;
    }
    const arg = a.kid(s, 2);
    if (!a.isNode(arg)) {
      return false;
    }
    const t = a.type(arg);
    if (t === NT_STR || t === NT_SYM) {
      return this.allowedName(a.text(a.kid(arg, 0)));
    }
    if (t === NT_TRUE || t === NT_FALSE || t === NT_NIL) {
      fault();
      return false;
    }
    if ((t === NT_INT || t === NT_FLOAT) && (this.allowed.length !== 0 || this.patterns.length !== 0)) {
      fault();
    }
    return false;
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const L = new RbLayLines(src);
    for (const n of src.pre) {
      const t = src.a.type(n);
      if (t === NT_DEF || t === NT_DEFS) {
        const name = src.a.text(src.a.kid(n, t === NT_DEF ? 0 : 1));
        if (this.allowedName(name)) {
          continue;
        }
        mtxCheckCodeLength(this.c, src, L, n, this.len);
      } else if ((t === NT_BLOCK || t === NT_NUMBLOCK) && mmlDefineMethod(src, n)) {
        if (this.allowedDefineMethod(src, n)) {
          continue;
        }
        mtxCheckCodeLength(this.c, src, L, n, this.len);
      }
    }
  }
}
