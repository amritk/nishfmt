// Metrics/AbcSize (detection only; Max, CountRepeatedAttributes,
// AllowedMethods and AllowedPatterns from the configuration).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32, mul32 } from "../../core/arr";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { McxAbc, McxAllowed, mcxBody, mcxTargets } from "./metrics_complexity_help";

/**
 * Math.sqrt(sum).round(2) > max, for an Integer max: for max >= 0 the
 * rounded root exceeds max exactly when the root reaches max + 0.005, that is
 * when sum >= max² + max / 100 + 0.000025, which for an Integer sum is
 * sum > max² + floor(max / 100). The root of an i32 sum is below 46341,
 * so no sum exceeds a larger max, and below it no root comes within 2.7e-10
 * of the bound, far above a Float's spacing there, so the Float rounds as
 * the integers do.
 */
const mabOver = (sum: i32, max: i32): boolean => {
  if (max < 0) {
    return true;
  }
  if (max >= 46341) {
    return false;
  }
  return sum > add32(mul32(max, max), max / 100);
};

export class CopMetricsAbcSize {
  c: RbCop;
  max: i32 = 17;
  discount: boolean = false;
  allowed: McxAllowed;

  constructor() {
    this.c = new RbCop("Metrics/AbcSize");
    this.allowed = new McxAllowed();
  }
  // nishfmt: detect-only

  configure(): void {
    this.max = this.c.int("Max", 17);
    this.discount = !this.c.bool("CountRepeatedAttributes", true);
    this.allowed.set(this.c, this.c.strs("AllowedMethods", []), this.c.pats("AllowedPatterns", []));
  }

  run(src: RbSource): void {
    this.c.begin(src);
    for (const n of mcxTargets(src, this.allowed)) {
      const body = mcxBody(src, n);
      if (!src.a.isNode(body)) {
        continue;
      }
      if (mabOver(new McxAbc(this.discount).run(src, body), this.max)) {
        this.c.offense(src.a.exS(n), src.a.exE(n));
      }
    }
  }
}
