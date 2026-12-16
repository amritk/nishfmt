// Style/AccessModifierDeclarations (EnforcedStyle, AllowModifiersOnSymbols,
// AllowModifiersOnAttrs and AllowModifiersOnAliasMethod from the
// configuration; its correction is unsafe: detection only).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { rbNKid } from "../node";
import {
  F_BEGIN,
  F_OPERATOR,
  F_SELECTOR,
  NT_ARRAY,
  NT_BLOCK,
  NT_CONST,
  NT_CSEND,
  NT_DEF,
  NT_IF,
  NT_NUMBLOCK,
  NT_PAIR,
  NT_RESCUE,
  NT_RETURN,
  NT_BEGIN,
  NT_SEND,
  NT_SPLAT,
  NT_SUPER,
  NT_SYM,
  NT_YIELD,
  V_NIL,
} from "../ast";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { rbEnforcedStyle } from "./style_and_or";
import { sbhCallArgs, sbhLambdaLiteral, sbhOperatorMethod } from "./style_body_help";
import {
  ssxAccessModifier,
  ssxDefBody,
  ssxDefName,
  ssxDescendants,
  ssxEndless,
  ssxFE,
  ssxFS,
  ssxHas,
  ssxIs,
  ssxIsAnyBlock,
  ssxIsCall,
  ssxLocIs,
  ssxMeth,
  ssxParenthesized,
} from "./style_syntax_help";
import { stpPrefixNot } from "./style_ternary_parentheses";

/** access_modifier_with_symbol?: only symbol arguments, or one splat of a %i[] array, a const or a send. */
const rbAmdWithSymbol = (src: RbSource, n: i32): boolean => {
  const a = src.a;
  const k = a.nKid(n);
  if (k < 3) {
    return false;
  }
  let allSym = true;
  for (let i = 2; i < k; i++) {
    if (!ssxIs(src, a.kid(n, i), NT_SYM)) {
      allSym = false;
    }
  }
  if (allSym) {
    return true;
  }
  if (k !== 3 || !ssxIs(src, a.kid(n, 2), NT_SPLAT)) {
    return false;
  }
  const x = a.kid(a.kid(n, 2), 0);
  if (ssxIs(src, x, NT_CONST) || ssxIs(src, x, NT_SEND)) {
    return true;
  }
  // percent_symbol_array?: an array whose opening starts with %i or %I
  if (!ssxIs(src, x, NT_ARRAY) || !ssxHas(src, x, F_BEGIN)) {
    return false;
  }
  const b = src.src(ssxFS(src, x, F_BEGIN), ssxFE(src, x, F_BEGIN));
  return b.startsWith("%i") || b.startsWith("%I");
};

/** (send nil? <names> <args>): one argument that is a receiverless send named in `names` with `argc` arguments (-1: any, at least one). */
const rbAmdWrapped = (src: RbSource, n: i32, names: string, argc: i32): boolean => {
  const a = src.a;
  if (a.nKid(n) !== 3) {
    return false;
  }
  const x = a.kid(n, 2);
  if (!ssxIs(src, x, NT_SEND) || a.kid(x, 0) !== V_NIL || names.indexOf(` ${ssxMeth(src, x)} `) < 0) {
    return false;
  }
  const k = rbNKid(src, x) - 2;
  return argc < 0 ? k >= 1 : k === argc;
};

/** allowed?, under the AllowModifiersOn* parameters (`syms`, `attrs`, `aliases`). */
const rbAmdAllowed = (src: RbSource, n: i32, syms: boolean, attrs: boolean, aliases: boolean): boolean => {
  const a = src.a;
  if (!ssxAccessModifier(src, n)) {
    return true;
  }
  const p = src.parent(n);
  if (ssxIs(src, p, NT_PAIR) || ssxIs(src, p, NT_BLOCK) || ssxIs(src, p, NT_NUMBLOCK)) {
    return true;
  }
  const sym = rbAmdWithSymbol(src, n);
  // dynamic_method_list?
  for (let i = 2; i < a.nKid(n); i++) {
    if (ssxIs(src, a.kid(n, i), NT_SPLAT) && !sym) {
      return true;
    }
  }
  return (
    (syms && sym) ||
    (attrs && rbAmdWrapped(src, n, " attr attr_reader attr_writer attr_accessor ", -1)) ||
    (aliases && rbAmdWrapped(src, n, " alias_method ", 2))
  );
};

/** find_corresponding_def_nodes(n).any?, for a modifier with arguments. */
const rbAmdDefNodesAny = (src: RbSource, n: i32): boolean => {
  const a = src.a;
  if (!rbAmdWithSymbol(src, n)) {
    // [node.first_argument]
    return a.nKid(n) >= 3 && a.kid(n, 2) !== V_NIL;
  }
  // The symbol arguments' names; the parent's def children named by them,
  // which must be as many as the names.
  const names: string[] = [];
  for (let i = 2; i < a.nKid(n); i++) {
    const x = a.kid(n, i);
    if (ssxIs(src, x, NT_SYM)) {
      names.push(src.a.text(a.kid(x, 0)));
    }
  }
  const p = src.parent(n);
  const defs: i32[] = [];
  if (p !== V_NIL) {
    for (let i = 0; i < a.nKid(p); i++) {
      const d = a.kid(p, i);
      if (!ssxIs(src, d, NT_DEF)) {
        continue;
      }
      const dn = ssxDefName(src, d);
      for (const nm of names) {
        if (nm === dn) {
          defs.push(d);
          break;
        }
      }
    }
  }
  return defs.length > 0 && defs.length === names.length;
};

/** EndlessMethodBodyHelp#command_call?. */
const rbAmdCommandCall = (src: RbSource, n0: i32): boolean => {
  let n = n0;
  if (ssxIsAnyBlock(src, n)) {
    n = src.a.kid(n, 0);
  }
  if (!src.a.isNode(n)) {
    return false;
  }
  const t = src.a.type(n);
  // `return foo` is a command too, even as `return(foo)`.
  if (t === NT_RETURN) {
    // WrappedArguments#arguments: `return(foo)` holds its arguments in a begin.
    const f = src.a.kid(n, 0);
    if (src.a.nKid(n) === 1 && src.a.isNode(f) && src.a.type(f) === NT_BEGIN) {
      return src.a.nKid(f) > 0;
    }
    return src.a.nKid(n) > 0;
  }
  if (t !== NT_SEND && t !== NT_CSEND && t !== NT_SUPER && t !== NT_YIELD) {
    return false;
  }
  if (sbhCallArgs(src, n).length === 0 || ssxParenthesized(src, n) || sbhOperatorMethod(src, n)) {
    return false;
  }
  return !(ssxIsCall(src, n) && ssxHas(src, n, F_OPERATOR));
};

/** body_unsafe_to_inline? (TargetRubyVersion 3.3: below 4.0). */
const rbAmdBodyUnsafe = (src: RbSource, body0: i32): boolean => {
  const a = src.a;
  // each_node(:any_block).any? { |block| do_end_block?(block) }
  const all: i32[] = [body0];
  for (const d of ssxDescendants(src, body0)) {
    all.push(d);
  }
  for (const b of all) {
    if (ssxIsAnyBlock(src, b) && ssxLocIs(src, b, F_BEGIN, "do") && !sbhLambdaLiteral(src, a.kid(b, 0))) {
      return true;
    }
  }
  // command_body?
  let body = body0;
  while (ssxIs(src, body, NT_RESCUE)) {
    body = a.kid(body, 0);
  }
  if (ssxIs(src, body, NT_SEND) && stpPrefixNot(src, body) && !ssxParenthesized(src, body)) {
    return true;
  }
  return rbAmdCommandCall(src, body);
};

/**
 * The inline style's offense for a modifier with no arguments: the def
 * nodes grouped under it (select_grouped_def_nodes) are some, and none is
 * endless with a body unsafe to inline (inlinable?). A right sibling that
 * is no node raises in RuboCop: no offense.
 */
const rbAmdInlinable = (src: RbSource, n: i32): boolean => {
  const a = src.a;
  const p = src.parent(n);
  if (p === V_NIL) {
    return false;
  }
  let after = false;
  let some = false;
  for (let i = 0; i < a.nKid(p); i++) {
    const s = a.kid(p, i);
    if (!after) {
      after = s === n;
      continue;
    }
    if (s === V_NIL) {
      continue;
    }
    if (!a.isNode(s)) {
      return false;
    }
    // take_while: up to a bare access modifier declaration.
    if (ssxIs(src, s, NT_SEND) && a.kid(s, 0) === V_NIL && a.nKid(s) === 2) {
      const m = ssxMeth(src, s);
      if (m === "public" || m === "protected" || m === "private" || m === "module_function") {
        break;
      }
    }
    if (!ssxIs(src, s, NT_DEF)) {
      continue;
    }
    some = true;
    const body = ssxDefBody(src, s);
    if (ssxEndless(src, s) && a.isNode(body) && rbAmdBodyUnsafe(src, body)) {
      return false;
    }
  }
  return some;
};

export class CopStyleAccessModifierDeclarations {
  c: RbCop;
  // EnforcedStyle: `inline` (true) or `group`.
  inline: boolean = false;
  syms: boolean = true;
  attrs: boolean = true;
  aliases: boolean = true;

  constructor() {
    this.c = new RbCop("Style/AccessModifierDeclarations");
  }

  // nishfmt: detect-only

  configure(): void {
    this.inline = rbEnforcedStyle(this.c, this.c.str("EnforcedStyle", "group"), ["inline", "group"]) === "inline";
    this.syms = this.c.bool("AllowModifiersOnSymbols", true);
    this.attrs = this.c.bool("AllowModifiersOnAttrs", true);
    this.aliases = this.c.bool("AllowModifiersOnAliasMethod", true);
  }

  run(src: RbSource): void {
    this.c.begin(src);
    for (const n of src.pre) {
      if (!ssxIs(src, n, NT_SEND) || this.allowed(src, n)) {
        continue;
      }
      if (this.inline ? src.a.nKid(n) === 2 && rbAmdInlinable(src, n) : this.groupOffense(src, n)) {
        this.c.offense(ssxFS(src, n, F_SELECTOR), ssxFE(src, n, F_SELECTOR));
      }
    }
  }

  private allowed(src: RbSource, n: i32): boolean {
    return rbAmdAllowed(src, n, this.syms, this.attrs, this.aliases);
  }

  /** offense? under the group style. */
  private groupOffense(src: RbSource, n: i32): boolean {
    const a = src.a;
    const p = src.parent(n);
    if (p !== V_NIL ? ssxIs(src, p, NT_IF) : rbAmdWithSymbol(src, n)) {
      return false;
    }
    // access_modifier_is_inlined?
    if (a.nKid(n) < 3) {
      return false;
    }
    if (p === V_NIL) {
      return true;
    }
    // right_siblings_same_inline_method? (a right sibling that is no node raises: no offense)
    let after = false;
    for (let i = 0; i < a.nKid(p); i++) {
      const s = a.kid(p, i);
      if (!after) {
        after = s === n;
        continue;
      }
      if (!a.isNode(s)) {
        return false;
      }
      if (
        ssxIs(src, s, NT_SEND) &&
        !this.allowed(src, s) &&
        a.nKid(s) >= 3 &&
        a.kid(s, 2) !== V_NIL &&
        ssxMeth(src, s) === ssxMeth(src, n) &&
        rbAmdDefNodesAny(src, s)
      ) {
        return false;
      }
    }
    return true;
  }
}
