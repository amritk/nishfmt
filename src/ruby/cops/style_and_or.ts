// Style/AndOr (EnforcedStyle from the configuration; its correction is
// unsafe: detection only).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { F_OPERATOR, NT_AND, NT_IF, NT_OR, NT_UNTIL, NT_UNTIL_POST, NT_WHILE, NT_WHILE_POST } from "../ast";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { rbIsAllowedMethod } from "./allowed_help";
import { ssxDescendants, ssxFE, ssxFS, ssxLocIs } from "./style_syntax_help";

/**
 * ConfigurableEnforcedStyle#style: `s`, the cop's EnforcedStyle, when it is
 * one of its `styles`, else "" with the key noted in `c.bad`. (Under the
 * default SupportedStyles, RuboCop's configuration check ends its run, exit
 * 2, on any other value. SupportedStyles is ignored, RBC_NEUTRAL_KEYS: one
 * a project overrides to leave the style out passes that check, and the
 * cop raises at run time on the nodes that read its style.)
 */
export const rbEnforcedStyle = (c: RbCop, s: string, styles: string[]): string => {
  if (rbIsAllowedMethod(styles, s)) {
    return s;
  }
  if (c.bad.length === 0) {
    c.bad = "EnforcedStyle";
  }
  return "";
};

export class CopStyleAndOr {
  c: RbCop;
  // EnforcedStyle: `always` (true) or `conditionals`.
  always: boolean = false;

  constructor() {
    this.c = new RbCop("Style/AndOr");
  }

  // nishfmt: detect-only

  configure(): void {
    this.always =
      rbEnforcedStyle(this.c, this.c.str("EnforcedStyle", "conditionals"), ["always", "conditionals"]) === "always";
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const a = src.a;
    for (const n of src.pre) {
      if (!a.isNode(n)) {
        continue;
      }
      const t = a.type(n);
      // on_and / on_or under `always`.
      if (this.always) {
        if (t === NT_AND || t === NT_OR) {
          this.process(src, n);
        }
        continue;
      }
      if (t !== NT_IF && t !== NT_WHILE && t !== NT_WHILE_POST && t !== NT_UNTIL && t !== NT_UNTIL_POST) {
        continue;
      }
      const cond = a.kid(n, 0);
      if (!a.isNode(cond)) {
        continue;
      }
      const all: i32[] = [cond];
      for (const d of ssxDescendants(src, cond)) {
        all.push(d);
      }
      for (const op of all) {
        const ot = a.type(op);
        if (ot === NT_AND || ot === NT_OR) {
          this.process(src, op);
        }
      }
    }
  }

  /** process_logical_operator. */
  private process(src: RbSource, op: i32): void {
    // logical_operator?: `&&` / `||`.
    if (ssxLocIs(src, op, F_OPERATOR, "&&") || ssxLocIs(src, op, F_OPERATOR, "||")) {
      return;
    }
    this.c.offense(ssxFS(src, op, F_OPERATOR), ssxFE(src, op, F_OPERATOR));
  }
}
