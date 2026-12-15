// Naming/MethodParameterName (detection only; MinNameLength,
// AllowNamesEndingInNumbers, AllowedNames and ForbiddenNames from the
// configuration).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { NT_DEF, NT_DEFS } from "../ast";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { nmhUncommunicativeWith } from "./naming_help";
import { ssxDefArgs } from "./style_syntax_help";

const nmpAllowed = (): string[] => [
  "as",
  "at",
  "by",
  "cc",
  "db",
  "id",
  "if",
  "in",
  "io",
  "ip",
  "of",
  "on",
  "os",
  "pp",
  "to",
];

export class CopNamingMethodParameterName {
  c: RbCop;
  minLen: i32 = 3;
  allowNums: boolean = true;
  allowed: string[];
  forbidden: string[];

  constructor() {
    this.c = new RbCop("Naming/MethodParameterName");
    this.allowed = nmpAllowed();
    this.forbidden = [];
  }
  // nishfmt: detect-only

  configure(): void {
    this.minLen = this.c.int("MinNameLength", 3);
    this.allowNums = this.c.bool("AllowNamesEndingInNumbers", true);
    this.allowed = this.c.strs("AllowedNames", nmpAllowed());
    this.forbidden = this.c.strs("ForbiddenNames", []);
  }

  run(src: RbSource): void {
    this.c.begin(src);
    for (const n of src.pre) {
      const t = src.a.type(n);
      if (t !== NT_DEF && t !== NT_DEFS) {
        continue;
      }
      const args = ssxDefArgs(src, n);
      if (src.a.nKid(args) > 0) {
        nmhUncommunicativeWith(this.c, src, args, this.minLen, this.allowNums, this.allowed, this.forbidden);
      }
    }
  }
}
