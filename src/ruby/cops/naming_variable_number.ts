// Naming/VariableNumber (detection only; EnforcedStyle, CheckMethodNames,
// CheckSymbols, AllowedIdentifiers and AllowedPatterns from the
// configuration).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { atI32, sub32 } from "../../core/arr";
import { F_NAME, NT_ARG, NT_CVASGN, NT_DEF, NT_DEFS, NT_GVASGN, NT_IVASGN, NT_LVASGN, NT_SYM, V_NIL } from "../ast";
import { RbxRegexp } from "../cfgregexp";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { rbAllowedPatternRegexps, rbIsAllowedMethod, rbMatchesAllowedPattern } from "./allowed_help";
import { nmhAsciiDigit, nmhClassEmitter, nmhCps } from "./naming_help";
import { ssxDefName, ssxFE, ssxFS } from "./style_syntax_help";

// ConfigurableNumbering::FORMATS, by EnforcedStyle.
const NVN_SNAKE: i32 = 0;
const NVN_NORMAL: i32 = 1;
const NVN_NON_INTEGER: i32 = 2;

const nvnIdentifiers = (): string[] => [
  "TLS1_1",
  "TLS1_2",
  "capture3",
  "iso8601",
  "rfc1123_date",
  "rfc822",
  "rfc2822",
  "rfc3339",
  "x86_64",
];

/** AllowedIdentifiers#allowed_identifier?: `name` without its `@` and `$`, one of `ids`. */
const nvnAllowed = (ids: string[], name: string): boolean => {
  const out: string[] = [];
  for (let i = 0; i < toI32(name.length); i++) {
    const c = name.charCodeAt(i);
    if (c !== 64 && c !== 36) {
      out.push(name.substring(i, i + 1));
    }
  }
  return rbIsAllowedMethod(ids, out.join(""));
};

/**
 * Whether `name` matches the FORMATS entry of `style`, which all read the
 * name's last run of `\d`, at [k, n):
 * - snake_case `/(?:\D|_\d+|\A\d+)\z/`: no run, or it follows `_`, or starts the name;
 * - normalcase `/(?:\D|[^_\d]\d+|\A\d+)\z|\A_\d+\z/`: no run, or it does not follow `_`, or the name is `_` and the run;
 * - non_integer `/(\D|\A\d+)\z|\A_\d+\z/`: no run, or it starts the name, or the name is `_` and the run.
 */
const nvnFormat = (style: i32, name: string): boolean => {
  const cs = nmhCps(name);
  const n = cs.length;
  if (n === 0) {
    return false;
  }
  if (!nmhAsciiDigit(cs[n - 1])) {
    return true;
  }
  let k = n - 1;
  while (k > 0 && nmhAsciiDigit(atI32(cs, k - 1))) {
    k--;
  }
  if (k === 0) {
    return true;
  }
  const under = atI32(cs, sub32(k, 1)) === 95;
  if (style === NVN_SNAKE) {
    return under;
  }
  if (style === NVN_NORMAL && !under) {
    return true;
  }
  return under && k === 1;
};

export class CopNamingVariableNumber {
  c: RbCop;
  style: i32 = 1;
  checkMethodNames: boolean = true;
  checkSymbols: boolean = true;
  ids: string[];
  patterns: RbxRegexp[];

  constructor() {
    this.c = new RbCop("Naming/VariableNumber");
    this.ids = nvnIdentifiers();
    this.patterns = [];
  }
  // nishfmt: detect-only

  configure(): void {
    // ConfigurableEnforcedStyle#style: a style outside SupportedStyles raises.
    const style = this.c.str("EnforcedStyle", "normalcase");
    if (style === "snake_case") {
      this.style = NVN_SNAKE;
    } else if (style === "normalcase") {
      this.style = NVN_NORMAL;
    } else if (style === "non_integer") {
      this.style = NVN_NON_INTEGER;
    } else if (this.c.bad.length === 0) {
      this.c.bad = "EnforcedStyle";
    }
    this.checkMethodNames = this.c.bool("CheckMethodNames", true);
    this.checkSymbols = this.c.bool("CheckSymbols", true);
    this.ids = this.c.strs("AllowedIdentifiers", nvnIdentifiers());
    const re = rbAllowedPatternRegexps(this.c.pats("AllowedPatterns", []), []);
    if (re === null) {
      this.patterns = [];
      if (this.c.bad.length === 0) {
        this.c.bad = "AllowedPatterns";
      }
    } else {
      this.patterns = re;
    }
  }

  /** valid_name?: the style's format, a class emitter method, or one of AllowedPatterns. */
  private valid(src: RbSource, n: i32, name: string): boolean {
    return nvnFormat(this.style, name) || nmhClassEmitter(src, n, name) || rbMatchesAllowedPattern(this.patterns, name);
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const a = src.a;
    for (const n of src.pre) {
      const t = a.type(n);
      if (t === NT_ARG || t === NT_LVASGN || t === NT_IVASGN || t === NT_CVASGN || t === NT_GVASGN) {
        const name = a.text(a.kid(n, 0));
        if (!nvnAllowed(this.ids, name) && !this.valid(src, n, name)) {
          this.c.offense(ssxFS(src, n, F_NAME), ssxFE(src, n, F_NAME));
        }
      } else if (t === NT_DEF || t === NT_DEFS) {
        const name = ssxDefName(src, n);
        if (this.checkMethodNames && !nvnAllowed(this.ids, name) && !this.valid(src, n, name)) {
          this.c.offense(ssxFS(src, n, F_NAME), ssxFE(src, n, F_NAME));
        }
      } else if (t === NT_SYM) {
        const h = a.kid(n, 0);
        const name = h === V_NIL ? "" : a.text(h);
        if (this.checkSymbols && name.length > 0 && !nvnAllowed(this.ids, name) && !this.valid(src, n, name)) {
          this.c.offense(a.exS(n), a.exE(n));
        }
      }
    }
  }
}
