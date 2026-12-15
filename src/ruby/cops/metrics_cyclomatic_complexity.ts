// Metrics/CyclomaticComplexity (detection only; Max, AllowedMethods and
// AllowedPatterns from the configuration).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { RbCop } from "../cop";
import { RbSource } from "../source";
import { McxAllowed, mcxBody, mcxComplexity, mcxTargets } from "./metrics_complexity_help";

export class CopMetricsCyclomaticComplexity {
  c: RbCop;
  max: i32 = 7;
  allowed: McxAllowed;

  constructor() {
    this.c = new RbCop("Metrics/CyclomaticComplexity");
    this.allowed = new McxAllowed();
  }
  // nishfmt: detect-only

  configure(): void {
    this.max = this.c.int("Max", 7);
    this.allowed.set(this.c, this.c.strs("AllowedMethods", []), this.c.pats("AllowedPatterns", []));
  }

  run(src: RbSource): void {
    this.c.begin(src);
    for (const n of mcxTargets(src, this.allowed)) {
      const body = mcxBody(src, n);
      if (!src.a.isNode(body)) {
        continue;
      }
      if (mcxComplexity(src, body, false) > this.max) {
        this.c.offense(src.a.exS(n), src.a.exE(n));
      }
    }
  }
}
