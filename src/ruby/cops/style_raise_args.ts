// Style/RaiseArgs (EnforcedStyle and AllowedCompactTypes from the
// configuration; unsafe: detection only).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { rbNKid } from "../node";
import {
  NT_FORWARDED_ARGS,
  NT_FORWARDED_KWRESTARG,
  NT_FORWARDED_RESTARG,
  NT_CONST,
  NT_HASH,
  NT_SEND,
  NT_SPLAT,
  V_NIL,
} from "../ast";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { rbIsAllowedMethod } from "./allowed_help";
import { ldhConstName } from "./lint_detect_help";
import { rbEnforcedStyle } from "./style_and_or";
import { ssxIs, ssxMeth } from "./style_syntax_help";

export class CopStyleRaiseArgs {
  c: RbCop;
  // EnforcedStyle: `compact` (true) or `exploded`.
  compact: boolean = false;
  allowedCompact: string[] = [];

  constructor() {
    this.c = new RbCop("Style/RaiseArgs");
  }

  // nishfmt: detect-only

  configure(): void {
    this.compact =
      rbEnforcedStyle(this.c, this.c.str("EnforcedStyle", "exploded"), ["compact", "exploded"]) === "compact";
    this.allowedCompact = this.c.strs("AllowedCompactTypes", []);
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const a = src.a;
    for (const n of src.pre) {
      // command?(:raise) || command?(:fail)
      if (!ssxIs(src, n, NT_SEND) || a.kid(n, 0) !== V_NIL) {
        continue;
      }
      const m = ssxMeth(src, n);
      if (m !== "raise" && m !== "fail") {
        continue;
      }
      if (this.compact ? this.compactOffense(src, n) : this.explodedOffense(src, n)) {
        this.c.offense(a.exS(n), a.exE(n));
      }
    }
  }

  /** check_compact. */
  private compactOffense(src: RbSource, n: i32): boolean {
    const a = src.a;
    if (rbNKid(src, n) - 2 <= 1) {
      return false;
    }
    const x = a.kid(n, 2);
    // exception.send_type? && exception.first_argument&.hash_type?
    if (ssxIs(src, x, NT_SEND) && a.nKid(x) > 2 && ssxIs(src, a.kid(x, 2), NT_HASH)) {
      return false;
    }
    // use_new_method?(exception) && exception.arguments?
    return !(this.useNew(src, x) && a.nKid(x) > 2);
  }

  /** check_exploded. */
  private explodedOffense(src: RbSource, n: i32): boolean {
    const a = src.a;
    if (a.nKid(n) !== 3) {
      return false;
    }
    const x = a.kid(n, 2);
    if (!this.useNew(src, x)) {
      return false;
    }
    // acceptable_exploded_args?
    const k = rbNKid(src, x) - 2;
    if (k > 1) {
      return false;
    }
    if (k === 1) {
      const t = a.type(a.kid(x, 2));
      if (
        t === NT_HASH ||
        t === NT_FORWARDED_RESTARG ||
        t === NT_SPLAT ||
        t === NT_FORWARDED_KWRESTARG ||
        t === NT_FORWARDED_ARGS
      ) {
        return false;
      }
    }
    // allowed_non_exploded_type?: the receiver's const_name (nil unless a const).
    const r = a.kid(x, 0);
    return !(ssxIs(src, r, NT_CONST) && rbIsAllowedMethod(this.allowedCompact, ldhConstName(src, r)));
  }

  /** use_new_method?. */
  private useNew(src: RbSource, x: i32): boolean {
    return ssxIs(src, x, NT_SEND) && src.a.kid(x, 0) !== V_NIL && ssxMeth(src, x) === "new";
  }
}
