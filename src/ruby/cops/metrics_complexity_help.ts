// The MethodComplexity mixin (on_def/on_block with define_method, skipping the
// methods AllowedMethods and AllowedPatterns name) and the three scores it
// feeds: CyclomaticComplexity's and PerceivedComplexity's complexity_score_for
// and Utils::AbcSizeCalculator, with Utils::RepeatedAttributeDiscount.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import {
  F_ELSE,
  F_OPERATOR,
  NT_AND,
  NT_AND_ASGN,
  NT_ARG,
  NT_ARRAY,
  NT_BLOCK,
  NT_BLOCK_PASS,
  NT_BLOCKARG,
  NT_CASE,
  NT_CASE_MATCH,
  NT_CASGN,
  NT_COMPLEX,
  NT_CONST,
  NT_CSEND,
  NT_CVAR,
  NT_CVASGN,
  NT_DEF,
  NT_DEFINED_P,
  NT_DEFS,
  NT_DSTR,
  NT_DSYM,
  NT_ERANGE,
  NT_FALSE,
  NT_FLOAT,
  NT_FOR,
  NT_FORWARD_ARG,
  NT_GVAR,
  NT_GVASGN,
  NT_HASH,
  NT_IF,
  NT_IN_PATTERN,
  NT_INT,
  NT_IRANGE,
  NT_IVAR,
  NT_IVASGN,
  NT_KWARG,
  NT_KWOPTARG,
  NT_KWRESTARG,
  NT_LAMBDA,
  NT_LVAR,
  NT_LVASGN,
  NT_MASGN,
  NT_MLHS,
  NT_NIL,
  NT_NUMBLOCK,
  NT_OP_ASGN,
  NT_OPTARG,
  NT_OR,
  NT_OR_ASGN,
  NT_RATIONAL,
  NT_REGEXP,
  NT_REGOPT,
  NT_RESCUE,
  NT_RESTARG,
  NT_SELF,
  NT_SEND,
  NT_SHADOWARG,
  NT_SPLAT,
  NT_STR,
  NT_SUPER,
  NT_SYM,
  NT_TRUE,
  NT_UNTIL,
  NT_WHEN,
  NT_WHILE,
  NT_XSTR,
  NT_YIELD,
  NT_ZSUPER,
  V_NIL,
} from "../ast";
import { add32, mul32, sub32 } from "../../core/arr";
import { fault } from "../../core/fault";
import { RbxRegexp } from "../cfgregexp";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import {
  rbAllowedMethodNames,
  rbAllowedPatternRegexps,
  rbIsAllowedMethod,
  rbMatchesAllowedPattern,
} from "./allowed_help";
import { lbhSexp } from "./lint_batch_help";
import { MtxCsend, mtxBody, mtxDefineMethodName, mtxIterating } from "./metrics_help";
import { scnElsif } from "./style_cond_help";
import { ssxDefName } from "./style_syntax_help";

/** MethodComplexity's AllowedMethods and AllowedPattern, from one cop's parameters. */
export class McxAllowed {
  names: string[] = [];
  patterns: RbxRegexp[] = [];

  /**
   * Takes AllowedMethods and AllowedPatterns as `c`'s configure() read them;
   * a pattern outside the subset cfgregexp.ts matches is noted in `c.bad`,
   * which skips the file.
   */
  set(c: RbCop, methods: string[], patterns: string[]): void {
    this.names = rbAllowedMethodNames(methods, [], []);
    const re = rbAllowedPatternRegexps(patterns, []);
    if (re === null) {
      if (c.bad.length === 0) {
        c.bad = "AllowedPatterns";
      }
      this.patterns = [];
    } else {
      this.patterns = re;
    }
  }

  /** allowed_method?(name) || matches_allowed_pattern?(name). */
  allows(name: string): boolean {
    return rbIsAllowedMethod(this.names, name) || rbMatchesAllowedPattern(this.patterns, name);
  }
}

/**
 * The nodes MethodComplexity checks, in walk order: every def/defs and every
 * block on `define_method(:name)` whose name `allowed` does not allow.
 */
export const mcxTargets = (src: RbSource, allowed: McxAllowed): i32[] => {
  const a = src.a;
  const out: i32[] = [];
  for (const n of src.pre) {
    const t = a.type(n);
    if (t === NT_DEF || t === NT_DEFS) {
      if (!allowed.allows(ssxDefName(src, n))) {
        out.push(n);
      }
    } else if (t === NT_BLOCK || t === NT_NUMBLOCK) {
      const name = mtxDefineMethodName(src, n);
      if (name !== null && !allowed.allows(name)) {
        out.push(n);
      }
    }
  }
  return out;
};

/** The target's body (check_complexity returns without one). */
export const mcxBody = (src: RbSource, n: i32): i32 => mtxBody(src, n);

/** CyclomaticComplexity::COUNTED_NODES (also AbcSizeCalculator's CONDITION_NODES). */
const mcxCycloCounted = (t: i32): boolean =>
  t === NT_IF ||
  t === NT_WHILE ||
  t === NT_UNTIL ||
  t === NT_FOR ||
  t === NT_CSEND ||
  t === NT_BLOCK ||
  t === NT_BLOCK_PASS ||
  t === NT_RESCUE ||
  t === NT_WHEN ||
  t === NT_IN_PATTERN ||
  t === NT_AND ||
  t === NT_OR ||
  t === NT_OR_ASGN ||
  t === NT_AND_ASGN;

/** PerceivedComplexity::COUNTED_NODES: without when/in_pattern, with case/case_match. */
const mcxPerceivedCounted = (t: i32): boolean =>
  (mcxCycloCounted(t) && t !== NT_WHEN && t !== NT_IN_PATTERN) || t === NT_CASE || t === NT_CASE_MATCH;

/** Node#literal? */
export const mcxLiteral = (t: i32): boolean =>
  t === NT_STR ||
  t === NT_DSTR ||
  t === NT_XSTR ||
  t === NT_INT ||
  t === NT_FLOAT ||
  t === NT_SYM ||
  t === NT_DSYM ||
  t === NT_ARRAY ||
  t === NT_HASH ||
  t === NT_REGEXP ||
  t === NT_TRUE ||
  t === NT_IRANGE ||
  t === NT_ERANGE ||
  t === NT_COMPLEX ||
  t === NT_RATIONAL ||
  t === NT_REGOPT ||
  t === NT_FALSE ||
  t === NT_NIL;

/** CyclomaticComplexity#complexity_score_for. */
const mcxCycloScore = (src: RbSource, cs: MtxCsend, n: i32): i32 => {
  if (mtxIterating(src, n) === 0) {
    return 0;
  }
  if (src.a.type(n) === NT_CSEND && cs.discount(src, n)) {
    return 0;
  }
  return 1;
};

/** PerceivedComplexity#complexity_score_for. */
const mcxPerceivedScore = (src: RbSource, cs: MtxCsend, n: i32): i32 => {
  const a = src.a;
  const t = a.type(n);
  if (t === NT_CASE) {
    const k = a.nKid(n);
    const nb = add32(sub32(k, 2), a.kid(n, sub32(k, 1)) !== V_NIL ? 1 : 0);
    if (a.kid(n, 0) === V_NIL) {
      return nb;
    }
    // ((nb * 0.2) + 0.8).round, in tenths (never a half).
    return add32(mul32(2, nb), 13) / 10;
  }
  if (t === NT_CASE_MATCH) {
    const k = a.nKid(n);
    let tenths = 0;
    for (let i = 1; i < k && i + 1 < k; i++) {
      const br = a.kid(n, i);
      const pat = a.kid(br, 0);
      const simple = a.kid(br, 1) === V_NIL && a.isNode(pat) && (mcxLiteral(a.type(pat)) || a.type(pat) === NT_CONST);
      tenths = add32(tenths, simple ? 2 : 10);
    }
    if (a.kid(n, sub32(k, 1)) !== V_NIL) {
      tenths = add32(tenths, 2);
    }
    return add32(tenths, 5) / 10;
  }
  if (t === NT_IF) {
    return a.has(a.map(n), F_ELSE) && !scnElsif(src, n) ? 2 : 1;
  }
  return mcxCycloScore(src, cs, n);
};

/** MethodComplexity#complexity for Cyclomatic (perceived false) or Perceived (true). */
export const mcxComplexity = (src: RbSource, body: i32, perceived: boolean): i32 => {
  const cs = new MtxCsend();
  let score = 1;
  const stack: i32[] = [body];
  while (stack.length > 0) {
    const sn = toI32(stack.length);
    if (sn <= 0) {
      break;
    }
    const n = stack[sn - 1];
    if (stack.length > 0) {
      stack.pop();
    }
    const t = src.a.type(n);
    if (t === NT_LVASGN) {
      cs.resetOn(src, n);
    } else if (perceived ? mcxPerceivedCounted(t) : mcxCycloCounted(t)) {
      score = add32(score, perceived ? mcxPerceivedScore(src, cs, n) : mcxCycloScore(src, cs, n));
    }
    for (let i = sub32(src.a.nKid(n), 1); i >= 0; i--) {
      const k = src.a.kid(n, i);
      if (src.a.isNode(k)) {
        stack.push(k);
      }
    }
  }
  return score;
};

// ---- AbcSizeCalculator --------------------------------------------------------------

/** Whether a node responds to setter_method? (includes MethodDispatchNode). */
const mcxDispatch = (t: i32): boolean =>
  t === NT_SEND ||
  t === NT_CSEND ||
  t === NT_SUPER ||
  t === NT_ZSUPER ||
  t === NT_YIELD ||
  t === NT_DEFINED_P ||
  t === NT_LAMBDA;

/** Node#argument_type? */
const mcxArgType = (t: i32): boolean =>
  t === NT_ARG ||
  t === NT_OPTARG ||
  t === NT_RESTARG ||
  t === NT_KWARG ||
  t === NT_KWOPTARG ||
  t === NT_KWRESTARG ||
  t === NT_BLOCKARG ||
  t === NT_FORWARD_ARG ||
  t === NT_SHADOWARG;

/** capturing_variable?: a name not starting with `_` (false for none). */
const mcxCapturing = (src: RbSource, n: i32): boolean => {
  if (src.a.nKid(n) === 0) {
    return false;
  }
  const h = src.a.kid(n, 0);
  if (h === V_NIL) {
    return false;
  }
  const name = src.a.text(h);
  return !(name.length > 0 && name.charCodeAt(0) === 95);
};

/** MlhsNode#assignments into out. */
const mcxMlhsAssignments = (src: RbSource, mlhs: i32, out: i32[]): void => {
  for (let i = 0; i < src.a.nKid(mlhs); i++) {
    const k = src.a.kid(mlhs, i);
    if (!src.a.isNode(k)) {
      continue;
    }
    const t = src.a.type(k);
    if (t === NT_SPLAT) {
      const first = src.a.kid(k, 0);
      out.push(src.a.isNode(first) ? first : k);
    } else if (t === NT_MLHS) {
      mcxMlhsAssignments(src, k, out);
    } else {
      out.push(k);
    }
  }
};

/**
 * RepeatedAttributeDiscount's @known_attributes: a tree of hashes, each a map
 * from its key to the index of the hash it holds. Hash 0 is the root, keyed
 * by the receiver at the root of a chain (the sexp of `self`, an lvar, ivar,
 * cvar, gvar or const node, or `nil` for none: `nil` and `(self)` share one
 * hash); the hashes below it are keyed by method name.
 */
class McxAttrs {
  maps: Map<string, i32>[] = [];
  // Whether the last find() met a key the tree did not hold.
  missed: boolean = false;

  constructor() {
    const top = new Map<string, i32>();
    top.set("nil", 1);
    top.set(mcxLeafKey(NT_SELF, ""), 1);
    this.maps.push(top);
    this.maps.push(new Map<string, i32>());
  }

  /** The hash at index `i` (an index the tree handed out). */
  at(i: i32): Map<string, i32> {
    const maps = this.maps;
    if (i >= 0 && i < maps.length) {
      return maps[i];
    }
    fault();
    return new Map<string, i32>();
  }

  /**
   * The hash `path` leads to from the root (find_attributes). A key the tree
   * does not hold sets `missed`, and is added as a new hash when `create`
   * (`hash[lookup] = {}`), or ends the walk at -1.
   */
  find(path: string[], create: boolean): i32 {
    this.missed = false;
    let h = 0;
    for (const key of path) {
      const g = this.at(h).get(key);
      if (g !== undefined) {
        h = g;
        continue;
      }
      this.missed = true;
      if (!create) {
        return -1;
      }
      const i = toI32(this.maps.length);
      this.maps.push(new Map<string, i32>());
      this.at(h).set(key, i);
      h = i;
    }
    return h;
  }
}

/**
 * The key lbhSexp gives a node of type `t` with the one child whose inspect
 * is `kid` (none for ""): `(self)` and `(lvar :x)` as RepeatedAttributeDiscount
 * builds them with s(), which lbhSexp keys the receivers it meets by.
 */
const mcxLeafKey = (t: i32, kid: string): string => (kid.length === 0 ? `(${t})` : `(${t} ${kid})`);

/** attribute_call?: `(call _receiver _method)`, a send or csend with no argument. */
const mcxAttributeCall = (src: RbSource, n: i32): boolean => {
  const a = src.a;
  if (!a.isNode(n)) {
    return false;
  }
  const t = a.type(n);
  return (t === NT_SEND || t === NT_CSEND) && a.nKid(n) === 2;
};

/** root_node?: nil, self, lvar, ivar, cvar, gvar or const. */
const mcxAttrRoot = (src: RbSource, n: i32): boolean => {
  if (n === V_NIL) {
    return true;
  }
  if (!src.a.isNode(n)) {
    return false;
  }
  const t = src.a.type(n);
  return t === NT_SELF || t === NT_LVAR || t === NT_IVAR || t === NT_CVAR || t === NT_GVAR || t === NT_CONST;
};

/**
 * find_attributes' path for `n`: the root's key, then each method name out
 * from the root; null when `n` is not a chain of attribute calls on a root
 * (find_attributes yields nil).
 */
const mcxAttrPath = (src: RbSource, n: i32): string[] | null => {
  const a = src.a;
  const names: string[] = [];
  let x = n;
  while (mcxAttributeCall(src, x)) {
    names.push(a.text(a.kid(x, 1)));
    x = a.kid(x, 0);
  }
  if (!mcxAttrRoot(src, x)) {
    return null;
  }
  const out: string[] = [lbhSexp(src, x)];
  for (let i = sub32(toI32(names.length), 1); i >= 0 && i < names.length; i--) {
    out.push(names[i]);
  }
  return out;
};

/** The calculator's state for one method body. */
export class McxAbc {
  asg: i32 = 0;
  br: i32 = 0;
  cond: i32 = 0;
  cs: MtxCsend;
  // RepeatedAttributeDiscount's known attributes (CountRepeatedAttributes
  // false), or null when repeated attributes are counted.
  attrs: McxAttrs | null;

  constructor(discountRepeatedAttributes: boolean) {
    this.cs = new MtxCsend();
    this.attrs = discountRepeatedAttributes ? new McxAttrs() : null;
  }

  /** AbcSizeCalculator#calculate: A² + B² + C² (the cop compares its root, rounded, with Max). */
  run(src: RbSource, body: i32): i32 {
    this.visit(src, body);
    return add32(add32(mul32(this.asg, this.asg), mul32(this.br, this.br)), mul32(this.cond, this.cond));
  }

  /** visit_depth_last: children first. */
  private visit(src: RbSource, n: i32): void {
    for (let i = 0; i < src.a.nKid(n); i++) {
      const k = src.a.kid(n, i);
      if (src.a.isNode(k)) {
        this.visit(src, k);
      }
    }
    this.calc(src, n);
  }

  private calc(src: RbSource, n: i32): void {
    const attrs = this.attrs;
    if (attrs !== null) {
      this.updateRepeatedAttribute(src, attrs, n);
    }
    if (this.assignment(src, n)) {
      this.asg = add32(this.asg, 1);
    }
    const t = src.a.type(n);
    if (t === NT_SEND || t === NT_CSEND || t === NT_YIELD) {
      // evaluate_branch_nodes
      if (attrs !== null && this.discountRepeatedAttribute(src, attrs, n)) {
        return;
      }
      const m = t === NT_YIELD ? "yield" : src.a.text(src.a.kid(n, 1));
      if (m === "==" || m === "===" || m === "!=" || m === "<=" || m === ">=" || m === ">" || m === "<") {
        this.cond = add32(this.cond, 1);
      } else {
        this.br = add32(this.br, 1);
        if (t === NT_CSEND && !this.cs.discount(src, n)) {
          this.cond = add32(this.cond, 1);
        }
      }
    } else if (mtxIterating(src, n) !== 0 && mcxCycloCounted(t)) {
      // evaluate_condition_node (else_branch?: an if with a literal `else`)
      const m = src.a.map(n);
      if (t === NT_IF && src.a.has(m, F_ELSE) && src.src(src.a.fS(m, F_ELSE), src.a.fE(m, F_ELSE)) === "else") {
        this.cond = add32(this.cond, 1);
      }
      this.cond = add32(this.cond, 1);
    }
  }

  /** discount_repeated_attribute?: records the chain, and answers whether all of it was known. */
  private discountRepeatedAttribute(src: RbSource, attrs: McxAttrs, n: i32): boolean {
    // (A node that is no attribute call has no path: a send, csend or yield is no root.)
    const path = mcxAttrPath(src, n);
    if (path === null) {
      return false;
    }
    attrs.find(path, true);
    return !attrs.missed;
  }

  /**
   * update_repeated_attribute: a variable assignment forgets what was known
   * under the variable, a setter or shorthand assignment of `recv.foo`
   * forgets `foo` under `recv`.
   */
  private updateRepeatedAttribute(src: RbSource, attrs: McxAttrs, n: i32): void {
    const a = src.a;
    const t = a.type(n);
    let path: string[] | null = null;
    let method = "";
    let clear = false;
    if (t === NT_LVASGN || t === NT_IVASGN || t === NT_CVASGN || t === NT_GVASGN) {
      // VAR_SETTER_TO_GETTER: (lvasgn :x ...) => [(lvar :x), nil]
      const g = t === NT_LVASGN ? NT_LVAR : t === NT_IVASGN ? NT_IVAR : t === NT_CVASGN ? NT_CVAR : NT_GVAR;
      path = [mcxLeafKey(g, a.inspect(a.kid(n, 0)))];
      clear = true;
    } else if (t === NT_OP_ASGN || t === NT_OR_ASGN || t === NT_AND_ASGN) {
      // node.children.first.children: [receiver, method] of a send, csend or
      // casgn; a variable's [name] has no receiver node, and changes nothing.
      const k = a.kid(n, 0);
      if (!a.isNode(k)) {
        return;
      }
      const kt = a.type(k);
      if (kt !== NT_SEND && kt !== NT_CSEND && kt !== NT_CASGN) {
        return;
      }
      path = mcxAttrPath(src, a.kid(k, 0));
      method = a.text(a.kid(k, 1));
    } else if (mcxDispatch(t) && a.has(a.map(n), F_OPERATOR)) {
      // setter_method?: (send recv :foo= ...) => [recv, :foo]
      if (t !== NT_SEND && t !== NT_CSEND) {
        fault();
        return;
      }
      const m = a.text(a.kid(n, 1));
      if (m.length === 0) {
        fault();
        return;
      }
      path = mcxAttrPath(src, a.kid(n, 0));
      method = m.substring(0, sub32(toI32(m.length), 1));
    }
    if (path === null) {
      return;
    }
    const h = attrs.find(path, false);
    if (h < 0) {
      return;
    }
    if (clear) {
      attrs.at(h).clear();
    } else {
      attrs.at(h).delete(method);
    }
  }

  private assignment(src: RbSource, n: i32): boolean {
    const a = src.a;
    const t = a.type(n);
    if (t === NT_MASGN || t === NT_OP_ASGN || t === NT_OR_ASGN || t === NT_AND_ASGN) {
      // compound_assignment
      const kids: i32[] = [];
      if (t === NT_MASGN) {
        mcxMlhsAssignments(src, a.kid(n, 0), kids);
      } else {
        for (let i = 0; i < a.nKid(n); i++) {
          const k = a.kid(n, i);
          if (a.isNode(k)) {
            kids.push(k);
          }
        }
      }
      for (const k of kids) {
        if (mcxDispatch(a.type(k)) && !a.has(a.map(k), F_OPERATOR)) {
          this.asg = add32(this.asg, 1);
        }
      }
      return false;
    }
    if (t === NT_FOR) {
      return true;
    }
    if (mcxDispatch(t) && a.has(a.map(n), F_OPERATOR)) {
      return true;
    }
    if (t === NT_LVASGN) {
      this.cs.resetOn(src, n);
      return mcxCapturing(src, n);
    }
    if (t === NT_IVASGN || t === NT_CVASGN || t === NT_GVASGN || t === NT_CASGN) {
      return true;
    }
    return mcxArgType(t) && mcxCapturing(src, n);
  }
}
