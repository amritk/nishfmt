// Style/StringLiteralsInInterpolation (either EnforcedStyle).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { F_BEGIN, NT_STR } from "../ast";
import { RbCop } from "../cop";
import { rnHas } from "../node";
import { RbSource } from "../source";
import { rbWrongQuotes } from "../util";
import { rbCorrectStringLiteral, rbInsideInterpolation } from "./style_strings";

export class CopStyleStringLiteralsInInterpolation {
  c: RbCop;
  /** EnforcedStyle: double_quotes. */
  double: boolean = false;

  constructor() {
    this.c = new RbCop("Style/StringLiteralsInInterpolation");
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const a = src.a;
    for (const n of src.pre) {
      // StringHelp#on_str (this cop ignores no regexp).
      if (a.type(n) !== NT_STR || !rnHas(src, n, F_BEGIN)) {
        continue;
      }
      if (!rbInsideInterpolation(src, n)) {
        continue;
      }
      if (!rbWrongQuotes(src.nodeSrc(n), this.double)) {
        continue;
      }
      const s = a.exS(n);
      const e = a.exE(n);
      const k = this.c.offense(s, e);
      if (k !== null) {
        k.replace(s, e, rbCorrectStringLiteral(a.text(a.kid(n, 0)), this.double));
        this.c.commit(k);
      }
    }
  }
}
