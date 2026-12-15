// Naming/ClassAndModuleCamelCase (detection only; AllowedNames from the
// configuration).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32 } from "../../core/arr";
import { F_NAME, NT_CLASS, NT_MODULE } from "../ast";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { ssxFE, ssxFS } from "./style_syntax_help";

/**
 * Whether AllowedNames entry `s` is a literal in a Regexp: none of Ruby's
 * metacharacters, so `/#{names.join('|')}/` is an alternation of literals.
 */
const nccLiteral = (s: string): boolean => {
  for (let i = 0; i < toI32(s.length); i++) {
    const c = s.charCodeAt(i);
    // \ ^ $ . | ? * + ( ) [ ] { }
    if (
      c === 92 ||
      c === 94 ||
      c === 36 ||
      c === 46 ||
      c === 124 ||
      c === 63 ||
      c === 42 ||
      c === 43 ||
      c === 40 ||
      c === 41 ||
      c === 91 ||
      c === 93 ||
      c === 123 ||
      c === 125
    ) {
      return false;
    }
  }
  return true;
};

/**
 * `name.gsub(/#{names.join('|')}/, '')` for literal names: at each position
 * the first name that matches there is removed; an empty one matches first
 * and removes nothing.
 */
const nccRemoveAllowed = (names: string[], s: string): string => {
  const out: string[] = [];
  let i = 0;
  const n = toI32(s.length);
  while (i < n) {
    let len = -1;
    for (const w of names) {
      const wl = toI32(w.length);
      if (s.substring(i, add32(i, wl)) === w) {
        len = wl;
        break;
      }
    }
    if (len > 0) {
      i = add32(i, len);
    } else {
      out.push(s.substring(i, add32(i, 1)));
      i = add32(i, 1);
    }
  }
  return out.join("");
};

export class CopNamingClassAndModuleCamelCase {
  c: RbCop;
  allowed: string[];

  constructor() {
    this.c = new RbCop("Naming/ClassAndModuleCamelCase");
    this.allowed = ["module_parent"];
  }
  // nishfmt: detect-only

  configure(): void {
    this.allowed = this.c.pats("AllowedNames", ["module_parent"]);
    for (const w of this.allowed) {
      if (!nccLiteral(w) && this.c.bad.length === 0) {
        this.c.bad = "AllowedNames";
      }
    }
  }

  run(src: RbSource): void {
    this.c.begin(src);
    for (const n of src.pre) {
      const t = src.a.type(n);
      if (t !== NT_CLASS && t !== NT_MODULE) {
        continue;
      }
      const s = ssxFS(src, n, F_NAME);
      const e = ssxFE(src, n, F_NAME);
      const name = src.src(s, e);
      if (name.indexOf("_") < 0 || nccRemoveAllowed(this.allowed, name).indexOf("_") < 0) {
        continue;
      }
      this.c.offense(s, e);
    }
  }
}
