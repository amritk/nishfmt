// Layout/ClosingHeredocIndentation.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { rbAtOff } from "../help";
import { add32, sub32 } from "../../core/arr";
import { F_HEREDOC_END, NT_SEND, V_NIL } from "../ast";
import { RbCop } from "../cop";
import { rnE, rnS } from "../node";
import { RbSource } from "../source";
import { rmlIsArgument, rmlIsChained, rmlIsHeredoc, rmlSpaces } from "./layout_multiline_help";

/** The leading spaces of the line holding `pos` (the length of source_line[/\A +/], or 0). */
const rmlChiIndent = (src: RbSource, pos: i32): i32 => {
  const s = src.lineStart(src.line(pos));
  const e = src.lineEnd(src.line(pos));
  let i = s;
  while (i < e && src.at(i) === 32) {
    i++;
  }
  return sub32(i, s);
};

/** A quote OPENING_DELIMITER allows around the identifier. */
const rmlChiQuote = (c: i32): boolean => c === 34 || c === 39 || c === 96;

/** Whether [s, e) has a character other than a quote at s + k. */
const rmlChiNonQuoteAt = (src: RbSource, s: i32, e: i32, k: i32): boolean =>
  toI64(s) + toI64(k) < toI64(e) && !rmlChiQuote(rbAtOff(src, s, k));

/**
 * Whether Heredoc#heredoc_type is SIMPLE_HEREDOC (`<<`): the first capture of
 * /(<<[~-]?)['"`]?([^'"`]+)['"`]?/ in the opening `<<...` at [s, e). With an
 * empty quoted identifier the `~` or `-` itself is the identifier (`<<~""`
 * is simple), and `<<""` does not match at all (type '', not simple).
 */
const rmlChiSimple = (src: RbSource, s: i32, e: i32): boolean => {
  const ty = rbAtOff(src, s, 2);
  if (ty === 126 || ty === 45) {
    if (rmlChiQuote(rbAtOff(src, s, 3))) {
      return !rmlChiNonQuoteAt(src, s, e, 4);
    }
    return !rmlChiNonQuoteAt(src, s, e, 3);
  }
  if (rmlChiQuote(ty)) {
    return rmlChiNonQuoteAt(src, s, e, 3);
  }
  return true;
};

export class CopLayoutClosingHeredocIndentation {
  c: RbCop;

  constructor() {
    this.c = new RbCop("Layout/ClosingHeredocIndentation");
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const a = src.a;
    for (const n of src.pre) {
      if (!rmlIsHeredoc(src, n)) {
        continue;
      }
      const ns = a.exS(n);
      if (rmlChiSimple(src, ns, a.exE(n))) {
        continue;
      }
      const es = rnS(src, n, F_HEREDOC_END);
      const ee = rnE(src, n, F_HEREDOC_END);
      const opening = rmlChiIndent(src, ns);
      const closing = rmlChiIndent(src, es);
      if (opening === closing) {
        continue;
      }
      if (rmlIsArgument(src, n) || rmlIsChained(src, n)) {
        // find_node_used_heredoc_argument(node.parent)
        let u = src.parent(n);
        while (true) {
          const p = src.parent(u);
          if (p === V_NIL || a.type(p) !== NT_SEND) {
            break;
          }
          u = p;
        }
        if (rmlChiIndent(src, a.exS(u)) === closing) {
          continue;
        }
      }
      const k = this.c.offense(es, ee);
      if (k === null) {
        continue;
      }
      const l = src.line(es);
      const ls = src.lineStart(l);
      k.replace(es, ee, `${rmlSpaces(opening)}${src.src(add32(ls, closing), src.lineEnd(l))}`);
      this.c.commit(k);
    }
  }
}
