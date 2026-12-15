// Metrics/ParameterLists (detection only; Max, CountKeywordArgs and
// MaxOptionalParameters from the configuration).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32 } from "../../core/arr";
import {
  NT_ARGS,
  NT_BLOCK,
  NT_BLOCKARG,
  NT_CSEND,
  NT_DEF,
  NT_DEFS,
  NT_KWARG,
  NT_KWOPTARG,
  NT_NUMBLOCK,
  NT_OPTARG,
  NT_SEND,
  V_NIL,
} from "../ast";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { ssxGlobalConst } from "./style_syntax_help";

/** MethodIdentifierPredicates#method?(:initialize) of a def, defs or block. */
const mplInitialize = (src: RbSource, n: i32): boolean => {
  const a = src.a;
  const t = a.type(n);
  if (t === NT_DEF) {
    return a.text(a.kid(n, 0)) === "initialize";
  }
  if (t === NT_DEFS) {
    return a.text(a.kid(n, 1)) === "initialize";
  }
  if (t === NT_BLOCK || t === NT_NUMBLOCK) {
    const s = a.kid(n, 0);
    return a.isNode(s) && (a.type(s) === NT_SEND || a.type(s) === NT_CSEND) && a.text(a.kid(s, 1)) === "initialize";
  }
  return false;
};

/** struct_new_or_data_define_block?: `(block {Struct.new(...) Data.define(...)} (args) ...)`. */
const mplStructBlock = (src: RbSource, n: i32): boolean => {
  const a = src.a;
  if (n === V_NIL || a.type(n) !== NT_BLOCK) {
    return false;
  }
  const s = a.kid(n, 0);
  const args = a.kid(n, 1);
  if (!a.isNode(s) || a.type(s) !== NT_SEND || !a.isNode(args) || a.type(args) !== NT_ARGS || a.nKid(args) !== 0) {
    return false;
  }
  const m = a.text(a.kid(s, 1));
  const r = a.kid(s, 0);
  return (m === "new" && ssxGlobalConst(src, r, "Struct")) || (m === "define" && ssxGlobalConst(src, r, "Data"));
};

/** lambda_or_proc?: `lambda { }`, `proc { }`, `Proc.new { }` (not a stabby lambda). */
const mplLambdaOrProc = (src: RbSource, n: i32): boolean => {
  const a = src.a;
  const t = a.type(n);
  if (t !== NT_BLOCK && t !== NT_NUMBLOCK) {
    return false;
  }
  const s = a.kid(n, 0);
  if (!a.isNode(s) || a.type(s) !== NT_SEND) {
    return false;
  }
  const r = a.kid(s, 0);
  const m = a.text(a.kid(s, 1));
  if (r === V_NIL && m === "lambda" && a.nKid(s) === 2) {
    return true;
  }
  if (t !== NT_BLOCK) {
    return false;
  }
  return (
    (r === V_NIL && m === "proc" && a.nKid(s) === 2) ||
    (m === "new" && a.nKid(s) === 2 && ssxGlobalConst(src, r, "Proc"))
  );
};

export class CopMetricsParameterLists {
  c: RbCop;
  max: i32 = 5;
  countKeywordArgs: boolean = true;
  maxOptional: i32 = 3;

  constructor() {
    this.c = new RbCop("Metrics/ParameterLists");
  }
  // nishfmt: detect-only

  configure(): void {
    this.max = this.c.int("Max", 5);
    this.countKeywordArgs = this.c.bool("CountKeywordArgs", true);
    this.maxOptional = this.c.int("MaxOptionalParameters", 3);
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const a = src.a;
    for (const n of src.pre) {
      const t = a.type(n);
      if (t === NT_DEF || t === NT_DEFS) {
        const args = a.kid(n, t === NT_DEF ? 1 : 2);
        let opt = 0;
        for (let i = 0; i < a.nKid(args); i++) {
          if (a.type(a.kid(args, i)) === NT_OPTARG) {
            opt = add32(opt, 1);
          }
        }
        if (opt > this.maxOptional) {
          this.c.offense(a.exS(n), a.exE(n));
        }
      } else if (t === NT_ARGS) {
        const parent = src.parent(n);
        if (parent !== V_NIL && mplInitialize(src, parent) && mplStructBlock(src, src.parent(parent))) {
          continue;
        }
        // args_count: without the block argument, and without the named
        // keywords unless CountKeywordArgs.
        let count = 0;
        for (let i = 0; i < a.nKid(n); i++) {
          const k = a.type(a.kid(n, i));
          if (k !== NT_BLOCKARG && (this.countKeywordArgs || (k !== NT_KWARG && k !== NT_KWOPTARG))) {
            count = add32(count, 1);
          }
        }
        if (count <= this.max || (parent !== V_NIL && mplLambdaOrProc(src, parent))) {
          continue;
        }
        this.c.offense(a.exS(n), a.exE(n));
      }
    }
  }
}
