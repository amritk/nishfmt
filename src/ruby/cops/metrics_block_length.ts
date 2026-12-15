// Metrics/BlockLength (detection only; CountComments: false, Max: 25,
// CountAsOne: [], AllowedMethods: [refine], AllowedPatterns: [], Exclude:
// **/*.gemspec).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { fault } from "../../core/fault";
import { NT_BLOCK, NT_CSEND, NT_NUMBLOCK, NT_SEND } from "../ast";
import { RbCop } from "../cop";
import { RbxRegexp } from "../cfgregexp";
import { RbSource } from "../source";
import {
  rbAllowedMethodNames,
  rbAllowedPatternRegexps,
  rbIsAllowedMethod,
  rbMatchesAllowedPattern,
} from "./allowed_help";
import { RbLayLines } from "./layout_empty_help";
import { mtxCheckCodeLength } from "./metrics_help";
import { ssxClassConstructor } from "./style_syntax_help";

export class CopMetricsBlockLength {
  c: RbCop;
  // allowed_methods and allowed_pattern_regexps, from the defaults.
  allowed: string[];
  patterns: RbxRegexp[];

  constructor() {
    this.c = new RbCop("Metrics/BlockLength");
    this.allowed = rbAllowedMethodNames(["refine"], [], []);
    const re = rbAllowedPatternRegexps([], []);
    if (re === null) {
      // An empty list compiles nothing, so it cannot be refused.
      fault();
      this.patterns = [];
    } else {
      this.patterns = re;
    }
  }
  // nishfmt: detect-only

  run(src: RbSource): void {
    this.c.begin(src);
    const L = new RbLayLines(src);
    for (const n of src.pre) {
      const t = src.a.type(n);
      if (t !== NT_BLOCK && t !== NT_NUMBLOCK) {
        continue;
      }
      // allowed_method? and matches_allowed_pattern? of the method name;
      // method_receiver_excluded? adds nothing while no allowed method names
      // a receiver. A block on `super` or a lambda is neither `refine` nor
      // matched by the empty pattern list.
      const s = src.a.kid(n, 0);
      const st = src.a.type(s);
      if (st === NT_SEND || st === NT_CSEND) {
        const name = src.a.text(src.a.kid(s, 1));
        if (rbIsAllowedMethod(this.allowed, name) || rbMatchesAllowedPattern(this.patterns, name)) {
          continue;
        }
      }
      if (ssxClassConstructor(src, n)) {
        continue;
      }
      mtxCheckCodeLength(this.c, src, L, n, 25);
    }
  }
}
