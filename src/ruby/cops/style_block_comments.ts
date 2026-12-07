// Style/BlockComments.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { rbAtOff } from "../help";
import { add32, sub32 } from "../../core/arr";
import { RbCop } from "../cop";
import { rbText } from "../lexer";
import { RbSource } from "../source";

/** Style/BlockComments. */
export class CopStyleBlockComments {
  c: RbCop;

  constructor() {
    this.c = new RbCop("Style/BlockComments");
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const commS = src.commS;
    const commE = src.commE;
    for (let i = 0; i < commS.length && i < commE.length; i++) {
      const cs = commS[i];
      // An =begin comment that ends the file without a newline: the lexer's range runs
      // past the buffer (as the parser gem's does); RuboCop's ends at the buffer end.
      const ce = commE[i] > src.n ? src.n : commE[i];
      // Comment#document?: an =begin/=end comment.
      if (toI64(ce) - toI64(cs) < toI64(6) || src.src(cs, add32(cs, 6)) !== "=begin") {
        continue;
      }
      const k = this.c.offense(cs, ce);
      if (k === null) {
        continue;
      }
      // parts
      const bE = add32(cs, 7);
      let eS = sub32(ce, 5);
      let eE = ce;
      if (rbAtOff(src, ce, -1) !== 10) {
        eS = sub32(ce, 6);
        eE = sub32(ce, 2);
      }
      // RuboCop takes the comment to end in `=end` and its newline, and cuts
      // that many bytes off it: from an `=end` line with more on it, words or
      // blanks, it cuts the line's end and leaves the rest of `=end` to
      // comment out the line below. nishfmt cuts the `=end` line whole, and
      // writes the words after `=end` as a comment line of their own.
      const nlEnd = rbAtOff(src, ce, -1) === 10;
      const lineE = nlEnd ? sub32(ce, 1) : ce;
      let endLine = lineE;
      while (endLine > bE && rbAtOff(src, endLine, -1) !== 10) {
        endLine = sub32(endLine, 1);
      }
      const len = toI64(lineE) - toI64(endLine);
      const exact = len === toI64(4) || (len === toI64(5) && rbAtOff(src, lineE, -1) === 13);
      if (!exact && endLine >= bE && src.src(endLine, add32(endLine, 4)) === "=end") {
        const after = this.endText(src, add32(endLine, 4), lineE);
        const body = endLine > bE ? this.commented(src, bE, endLine) : "";
        k.remove(cs, bE);
        k.replace(bE, ce, after.length > 0 ? `${body}# ${after}${nlEnd ? "\n" : ""}` : body);
        this.c.commit(k);
        continue;
      }
      k.remove(cs, bE);
      if (eS > bE) {
        k.replace(bE, eS, this.commented(src, bE, eS));
      }
      k.remove(eS, eE);
      this.c.commit(k);
    }
  }

  /** The text of [s, e) without the blanks around it. */
  private endText(src: RbSource, s0: i32, e0: i32): string {
    let s = s0;
    let e = e0;
    while (s < e && (src.at(s) === 32 || src.at(s) === 9 || src.at(s) === 13)) {
      s = add32(s, 1);
    }
    while (e > s && (rbAtOff(src, e, -1) === 32 || rbAtOff(src, e, -1) === 9 || rbAtOff(src, e, -1) === 13)) {
      e = sub32(e, 1);
    }
    return s < e ? src.src(s, e) : "";
  }

  /** contents.gsub(/\A/, '# ').gsub("\n\n", "\n#\n").gsub(/\n(?=[^#])/, "\n# ") */
  private commented(src: RbSource, s: i32, e: i32): string {
    const t1: i32[] = [35, 32];
    for (let p = s; p < e; p++) {
      t1.push(src.at(p));
    }
    const t2: i32[] = [];
    let i = 0;
    while (i >= 0 && i < t1.length) {
      const i1 = i + 1;
      if (t1[i] === 10 && i1 < t1.length && t1[i1] === 10) {
        t2.push(10);
        t2.push(35);
        t2.push(10);
        i = i1 + 1;
        continue;
      }
      t2.push(t1[i]);
      i++;
    }
    const out: i32[] = [];
    for (let j = 0; j < t2.length; j++) {
      const tj = t2[j];
      const j1 = j + 1;
      const next = j1 < t2.length ? t2[j1] : -1;
      out.push(tj);
      if (tj === 10 && j1 < t2.length && next !== 35) {
        out.push(35);
        out.push(32);
      }
    }
    return rbText(out, 0, toI32(out.length));
  }
}
