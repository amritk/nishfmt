// Layout/EndOfLine (detection only; EnforcedStyle: native). On Windows, where
// that is crlf, the first line up to the last token's that does not end in
// CRLF in the raw source; elsewhere, where it is lf, one that ends in a
// carriage return, which this never sees: formatRuby leaves such a file alone.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32, atI32, sub32 } from "../../core/arr";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { RbLayLines } from "./layout_empty_help";

export class CopLayoutEndOfLine {
  c: RbCop;

  constructor() {
    this.c = new RbCop("Layout/EndOfLine");
  }
  // nishfmt: detect-only

  run(src: RbSource): void {
    this.c.begin(src);
    if (process.platform !== "win32") {
      return;
    }
    const tokS = src.tokS;
    const nt = toI32(tokS.length);
    const lastLine = nt > 0 ? src.line(atI32(tokS, sub32(nt, 1))) : new RbLayLines(src).n;
    // The first line feed with no carriage return before it, else the end of
    // a last line that has neither.
    const n = src.n;
    let e = src.eol.bare;
    if (e < 0) {
      if (n === 0 || src.at(sub32(n, 1)) === 10) {
        return;
      }
      e = n;
    } else {
      e = add32(e, 1);
    }
    const line = src.line(sub32(e, 1));
    if (line <= lastLine) {
      this.c.offense(atI32(src.lineStarts, sub32(line, 1)), e);
    }
  }
}
