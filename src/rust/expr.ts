// Formatting expressions, blocks, control flow, assignments and statements.
//
// Ported from rustfmt 1.11.0 (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): expr.rs, stmt.rs, range.rs.

import { rsRewriteTraitAliasBounds } from "./items";
import { rsRewriteBounds } from "./types";
import {
  ADDR_PIN,
  ADDR_RAW,
  AT_INNER,
  BLK_UNSAFE,
  CL_ASYNC,
  CL_GEN,
  CL_MOVE,
  CL_USE,
  FOR_AWAIT,
  MATCH_POSTFIX,
  MUT,
  N_ATTR,
  N_BLOCK,
  N_CONSTRAINT,
  N_EXFIELD,
  N_EX_ADDR_OF,
  N_EX_ARRAY,
  N_EX_ASSIGN,
  N_EX_ASSIGN_OP,
  N_EX_ASYNC,
  N_EX_AWAIT,
  N_EX_BECOME,
  N_EX_BINARY,
  N_EX_BLOCK,
  N_EX_BREAK,
  N_EX_CALL,
  N_EX_CAST,
  N_EX_CLOSURE,
  N_EX_CONST_BLOCK,
  N_EX_CONTINUE,
  N_EX_FIELD,
  N_EX_FOR,
  N_EX_IF,
  N_EX_INDEX,
  N_EX_LET,
  N_EX_LIT,
  N_EX_LOOP,
  N_EX_MAC,
  N_EX_MATCH,
  N_EX_METHOD,
  N_EX_MOVE,
  N_EX_PAREN,
  N_EX_PATH,
  N_EX_RANGE,
  N_EX_REPEAT,
  N_EX_RET,
  N_EX_STRUCT,
  N_EX_TRY,
  N_EX_TRY_BLOCK,
  N_EX_TUP,
  N_EX_UNARY,
  N_EX_UNDERSCORE,
  N_EX_WHILE,
  N_EX_YEET,
  N_EX_YIELD,
  N_FIELD,
  N_GPARAM,
  N_LIFETIME,
  N_LOCAL,
  N_META,
  N_META_LIT,
  N_STMT_EMPTY,
  N_STMT_EXPR,
  N_STMT_SEMI,
  N_USE_BOUND,
  RANGE_CLOSED,
  RsAst,
  SHORTHAND,
  ST_BASE,
  ST_REST,
  UN_DEREF,
  UN_NEG,
  UN_NOT,
  rsIsExprKind,
  rsIsPatKind,
  rsIsTyKind,
} from "./ast";
import {
  rsAttrsContainSkip,
  rsExprAttrsContainSkip,
  rsRewriteAttrs,
  rsRewriteMetaItem,
  rsRewriteNodeAttrs,
} from "./attr";
import { rsRewriteChain } from "./chains";
import { rsRewriteClosure } from "./closures";
import {
  RsCharScan,
  rsCharClasses,
  rsCombineStrsWithMissingComments,
  rsContainsComment,
  rsFilteredStrFits,
  rsFindLastUncommented,
  rsFindUncommented,
  rsKindIsComment,
  rsLastLineWidth,
  rsRecoverCommentRemoved,
  rsRewriteComment,
  rsRewriteMissingComment,
  rsWrapStr,
} from "./comment";
import { RsCtx, rsPrevMacText } from "./context";
import { rsRewriteStructField, rsRewriteLocal } from "./items";
import { T_STR } from "./lexer";
import {
  RsListItem,
  ST_ALWAYS,
  ST_NEVER,
  rsItemizeList,
  rsShapeForTactic,
  rsStructLitFormatting,
  rsStructLitShape,
  rsStructLitTactic,
  rsWriteList,
} from "./lists";
import { rsMacroPosExpr, rsRewriteMacro } from "./macros";
import { rsRewriteMatch } from "./matches";
import { OC_EXPR, OC_TY, OC_PAT, rsRewriteWithParens, rsRewriteWithSquareBrackets } from "./overflow";
import { RsPairParts, SPB_BACK, SPB_FRONT, rsRewriteAllPairs, rsRewritePair } from "./pairs";
import { rsRewritePat } from "./patterns";
import { RsShape, rsIndentStr, rsIndentStrNl, rsShapeIndented, rsShapeLegacy } from "./shape";
import {
  rsCountNewlines,
  rsCut,
  rsHasByte,
  rsLines,
  rsTrim,
  rsTrimEnd,
  rsTrimStart,
  rsWidth,
  rsWsLenAt,
  rsWsLenAtBytes,
} from "./str";
import {
  PC_EXPR,
  rsRewriteGenericParam,
  rsRewritePath,
  rsRewritePreciseArg,
  rsRewriteSegmentParam,
  rsRewriteTy,
} from "./types";
import { rsExprHasAttrs, rsExprInnerBlock, rsFirstLineEndsWith, rsLastLineExtendable, rsLoWithAttrs } from "./utils";
import { RsVisitor } from "./visitor";
import {
  rsNA,
  rsNAtn,
  rsNB,
  rsNC,
  rsND,
  rsNE,
  rsNFl,
  rsNHi,
  rsNKind,
  rsNLastI32,
  rsNLn,
  rsNLo,
  rsNX,
  rsTokAt,
} from "./nodes";
import { add32, sub32 } from "../core/arr";
import { fault } from "../core/fault";

export const EXPR_STMT: i32 = 0;
export const EXPR_SUB: i32 = 1;

// RhsAssignKind (what is rewritten on the right-hand side).
export const RHS_EXPR: i32 = 0;
export const RHS_BOUNDS: i32 = 1;
export const RHS_TY: i32 = 2;
export const RHS_TRAIT_ALIAS: i32 = 3;
export const RHS_OPAQUE: i32 = 4;

// RhsTactics.
export const RT_DEFAULT: i32 = 0;
export const RT_FORCE_NEXT_LINE_WITHOUT_INDENT: i32 = 1;
export const RT_ALLOW_OVERFLOW: i32 = 2;

/** The Rewrite trait over any node: dispatches by kind. */
export const rsRewriteNode = (ctx: RsCtx, n: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  const k = rsNKind(ast, n);
  if (rsIsExprKind(k)) {
    return rsFormatExpr(ctx, n, EXPR_SUB, shape);
  }
  if (rsIsTyKind(k)) {
    return rsRewriteTy(ctx, n, shape);
  }
  if (rsIsPatKind(k)) {
    return rsRewritePat(ctx, n, shape);
  }
  if (k === N_LIFETIME) {
    return ctx.tokStr(rsND(ast, n));
  }
  if (k === N_GPARAM) {
    return rsRewriteGenericParam(ctx, n, shape);
  }
  if (k === N_FIELD) {
    return rsRewriteStructField(ctx, n, shape, 0);
  }
  if (k === N_META || k === N_META_LIT) {
    return rsRewriteMetaItem(ctx, n, shape);
  }
  if (k === N_CONSTRAINT) {
    return rsRewriteSegmentParam(ctx, n, shape);
  }
  if (k === N_USE_BOUND) {
    return rsRewritePreciseArg(ctx, n, shape);
  }
  ctx.unsupported("rewrite of node kind");
  return null;
};

/** The Spanned lo of any node (with outer attributes for exprs, params and fields). */
export const rsSpanLo = (ast: RsAst, n: i32): i32 => rsLoWithAttrs(ast, n);
export const rsSpanHi = (ast: RsAst, n: i32): i32 =>
  rsNKind(ast, n) === N_FIELD ? rsNHi(ast, rsNA(ast, n)) : rsNHi(ast, n);

/** Rewrite for ast::Expr. */
export const rsRewriteExpr = (ctx: RsCtx, e: i32, shape: RsShape): string | null =>
  rsFormatExpr(ctx, e, EXPR_SUB, shape);

const unaryOpStr = (op: i32): string => (op === UN_DEREF ? "*" : op === UN_NOT ? "!" : "-");

/** format_expr. */
export const rsFormatExpr = (ctx: RsCtx, e: i32, exprType: i32, shape0: RsShape): string | null => {
  const ast = ctx.ast;
  if (rsExprAttrsContainSkip(ctx, e)) {
    return ctx.snippet(rsLoWithAttrs(ast, e), rsNHi(ast, e));
  }
  const k = rsNKind(ast, e);
  let sh = shape0;
  if (exprType === EXPR_STMT && rsSemicolonForExpr(ctx, e)) {
    const s1 = shape0.subWidth(1);
    if (s1 === null) {
      return null;
    }
    sh = s1;
  }
  let rw: string | null = null;
  if (k === N_EX_ARRAY) {
    const items = listOf(ast, e);
    rw = rsRewriteArray(
      ctx,
      "",
      items,
      OC_EXPR,
      rsNLo(ast, e),
      rsNHi(ast, e),
      sh,
      chooseSeparatorTactic(ctx, rsNLo(ast, e), rsNHi(ast, e)),
      -1,
    );
  } else if (k === N_EX_LIT) {
    rw = rsRewriteLiteral(ctx, rsND(ast, e), sh);
  } else if (k === N_EX_CALL) {
    const callee = rsNA(ast, e);
    const cs = rsRewriteExpr(ctx, callee, sh);
    if (cs === null) {
      return null;
    }
    rw = rsRewriteCall(ctx, cs, listOf(ast, e), rsNHi(ast, callee), rsNHi(ast, e), sh);
  } else if (k === N_EX_PAREN) {
    rw = rsRewriteParen(ctx, rsNA(ast, e), sh, rsNLo(ast, e), rsNHi(ast, e));
  } else if (k === N_EX_BINARY) {
    rw = rsRewriteAllPairs(ctx, e, sh);
    if (rw === null) {
      const op = ctx.tokStr(rsNC(ast, e));
      rw = rsRewritePair(ctx, rsNA(ast, e), rsNB(ast, e), new RsPairParts("", ` ${op} `, ""), sh, SPB_FRONT);
    }
  } else if (k === N_EX_UNARY) {
    rw = rsRewriteUnaryPrefix(ctx, unaryOpStr(rsNX(ast, e)), rsNA(ast, e), sh);
  } else if (k === N_EX_STRUCT) {
    rw = rewriteStructLit(ctx, e, sh);
  } else if (k === N_EX_TUP) {
    const items = listOf(ast, e);
    rw = rsRewriteTuple(ctx, items, OC_EXPR, rsNLo(ast, e), rsNHi(ast, e), sh, items.length === 1);
  } else if (k === N_EX_LET) {
    rw = rewriteLet(ctx, sh, rsNA(ast, e), rsNB(ast, e));
  } else if (k === N_EX_IF || k === N_EX_FOR || k === N_EX_LOOP || k === N_EX_WHILE) {
    const cf = toControlFlow(ctx, e, exprType);
    rw = cf === null ? null : cf.rewrite(ctx, sh);
  } else if (k === N_EX_CONST_BLOCK) {
    // rewrite_block(block, Some(&expr.attrs)): is_simple_block also needs the
    // expression's outer attributes empty.
    const r = rewriteBlockInner(ctx, rsNA(ast, e), true, -1, rsNAtn(ast, e) === 0, sh);
    rw = r === null ? null : "const " + r;
  } else if (k === N_EX_BLOCK) {
    const block = rsNA(ast, e);
    const label = rsND(ast, e);
    if (exprType === EXPR_STMT) {
      if ((rsNFl(ast, block) & BLK_UNSAFE) !== 0) {
        rw = rewriteBlockInner(ctx, block, true, label, rsNAtn(ast, e) === 0, sh);
      } else {
        const eb = rewriteEmptyBlock(ctx, block, true, label, "", sh);
        if (eb !== null) {
          rw = eb;
        } else {
          const prefix = blockPrefix(ctx, block, sh);
          rw = prefix === null ? null : rsRewriteBlockWithVisitor(ctx, prefix, block, true, label, sh, true);
        }
      }
    } else {
      // is_simple_block also needs the expression's outer attributes empty.
      rw = rewriteBlockInner(ctx, block, true, label, rsNAtn(ast, e) === 0, sh);
    }
  } else if (k === N_EX_MATCH) {
    rw = rsRewriteMatch(ctx, e, sh);
  } else if (k === N_EX_PATH) {
    rw = rsRewritePath(ctx, PC_EXPR, rsNA(ast, e), rsNB(ast, e), sh);
  } else if (k === N_EX_ASSIGN) {
    rw = rewriteAssignment(ctx, rsNA(ast, e), rsNB(ast, e), "=", sh);
  } else if (k === N_EX_ASSIGN_OP) {
    rw = rewriteAssignment(ctx, rsNA(ast, e), rsNB(ast, e), assignOpStr(rsNX(ast, e)), sh);
  } else if (k === N_EX_CONTINUE) {
    rw = "continue" + (rsND(ast, e) >= 0 ? " " + ctx.tokStr(rsND(ast, e)) : "");
  } else if (k === N_EX_BREAK) {
    const id = rsND(ast, e) >= 0 ? " " + ctx.tokStr(rsND(ast, e)) : "";
    if (rsNA(ast, e) >= 0) {
      rw = rsRewriteUnaryPrefix(ctx, `break${id} `, rsNA(ast, e), sh);
    } else {
      rw = "break" + id;
    }
  } else if (k === N_EX_YIELD) {
    rw = rsNA(ast, e) >= 0 ? rsRewriteUnaryPrefix(ctx, "yield ", rsNA(ast, e), sh) : "yield";
  } else if (k === N_EX_CLOSURE) {
    rw = rsRewriteClosure(ctx, e, sh);
  } else if (k === N_EX_TRY || k === N_EX_FIELD || k === N_EX_METHOD || k === N_EX_AWAIT) {
    rw = rsRewriteChain(ctx, e, sh);
  } else if (k === N_EX_MAC) {
    rw = rsRewriteMacro(ctx, rsNA(ast, e), sh, rsMacroPosExpr());
    const f = ctx.f;
    if (rw === null && !f.unsupported) {
      // The call as written. When rustfmt's next run is followed
      // (format.ts), that is its text in this run's output.
      const lo = rsNLo(ast, e);
      const asWritten = ctx.snippet(lo, rsNHi(ast, e));
      const prev: string | null = f.hasPrev ? rsPrevMacText(f, e, asWritten, lo) : null;
      const read = prev !== null ? prev : asWritten;
      f.useNodes.push(e);
      f.useTexts.push(read);
      f.useWritten.push(asWritten);
      f.useLo.push(lo);
      rw = rsWrapStr(read, ctx.cfg, sh);
    }
    if (rw !== null) {
      f.macNodes.push(e);
      f.macTexts.push(rw);
    }
  } else if (k === N_EX_RET) {
    rw = rsNA(ast, e) >= 0 ? rsRewriteUnaryPrefix(ctx, "return ", rsNA(ast, e), sh) : "return";
  } else if (k === N_EX_BECOME) {
    rw = rsRewriteUnaryPrefix(ctx, "become ", rsNA(ast, e), sh);
  } else if (k === N_EX_YEET) {
    rw = rsNA(ast, e) >= 0 ? rsRewriteUnaryPrefix(ctx, "do yeet ", rsNA(ast, e), sh) : "do yeet";
  } else if (k === N_EX_ADDR_OF) {
    const f = rsNFl(ast, e);
    let op = "&";
    if ((f & ADDR_RAW) !== 0) {
      op = (f & MUT) !== 0 ? "&raw mut " : "&raw const ";
    } else if ((f & ADDR_PIN) !== 0) {
      op = (f & MUT) !== 0 ? "&pin mut " : "&pin const ";
    } else if ((f & MUT) !== 0) {
      op = "&mut ";
    }
    rw = rsRewriteUnaryPrefix(ctx, op, rsNA(ast, e), sh);
  } else if (k === N_EX_CAST) {
    rw = rsRewritePair(ctx, rsNA(ast, e), rsNB(ast, e), new RsPairParts("", " as ", ""), sh, SPB_FRONT);
  } else if (k === N_EX_INDEX) {
    rw = rewriteIndex(ctx, rsNA(ast, e), rsNB(ast, e), sh);
  } else if (k === N_EX_REPEAT) {
    rw = rsRewritePair(ctx, rsNA(ast, e), rsNB(ast, e), new RsPairParts("[", "; ", "]"), sh, SPB_BACK);
  } else if (k === N_EX_RANGE) {
    rw = rsRewriteRange(ctx, sh, rsNA(ast, e), rsNB(ast, e), (rsNFl(ast, e) & RANGE_CLOSED) !== 0 ? "..=" : "..");
  } else if (k === N_EX_TRY_BLOCK && rsNB(ast, e) >= 0) {
    // TryBlock(block, Some(ty)): `try bikeshed {ty} `, the type shaped after
    // the keyword and before ` {`.
    const keyword = "try bikeshed ";
    const ts0 = sh.shrinkLeft(toI32(keyword.length));
    let ts: RsShape | null = null;
    if (ts0 !== null) {
      ts = ts0.subWidth(2);
    }
    let tyStr: string | null = null;
    if (ts !== null) {
      tyStr = rsRewriteTy(ctx, rsNB(ast, e), ts);
    }
    if (tyStr !== null) {
      const prefix = keyword + tyStr + " ";
      rw = rewritePrefixedBlockExpr(ctx, e, prefix, toI32(prefix.length), sh);
    }
  } else if (k === N_EX_TRY_BLOCK) {
    rw = rewritePrefixedBlockExpr(ctx, e, "try ", 9, sh);
  } else if (k === N_EX_MOVE) {
    // ExprKind::Move: rewrite_call("move", [expr]) over the span after `move`.
    rw = rsRewriteCall(ctx, "move", [rsNA(ast, e)], add32(rsNLo(ast, e), 4), rsNHi(ast, e), sh);
  } else if (k === N_EX_ASYNC) {
    // `{kind} {mover}`. rustfmt writes no `use` capture clause, which
    // drops it; nishfmt writes it where `move` would go.
    const f = rsNFl(ast, e);
    const kind = (f & CL_GEN) === 0 ? "async" : (f & CL_ASYNC) !== 0 ? "async gen" : "gen";
    const mover = (f & CL_MOVE) !== 0 ? "move " : (f & CL_USE) !== 0 ? "use " : "";
    rw = rewritePrefixedBlockExpr(ctx, e, kind + " " + mover, 6, sh);
  } else if (k === N_EX_UNDERSCORE) {
    rw = "_";
  } else {
    ctx.unsupported("expr kind");
    return null;
  }
  if (rw === null) {
    return null;
  }
  const exprStr = rsRecoverCommentRemoved(ctx, rw, rsNLo(ast, e), rsNHi(ast, e));
  // The outer attributes.
  const attrs: i32[] = [];
  for (let i = 0; i < rsNAtn(ast, e); i++) {
    const a = ast.attr(e, i);
    if ((rsNFl(ast, a) & AT_INNER) === 0) {
      attrs.push(a);
    }
  }
  if (attrs.length === 0) {
    return exprStr;
  }
  const attrsStr = rsRewriteAttrs(ctx, attrs, sh);
  if (attrsStr === null) {
    return null;
  }
  const lastAttr = rsNLastI32(attrs);
  return rsCombineStrsWithMissingComments(ctx, attrsStr, exprStr, rsNHi(ast, lastAttr), rsNLo(ast, e), sh, false);
};

const assignOpStr = (k: i32): string => {
  // The operator token kinds, by text.
  if (k === 62) return "+=";
  if (k === 52) return "-=";
  if (k === 64) return "*=";
  if (k === 66) return "/=";
  if (k === 70) return "%=";
  if (k === 68) return "^=";
  if (k === 57) return "&=";
  if (k === 60) return "|=";
  if (k === 46) return "<<=";
  if (k === 50) return ">>=";
  return "=";
};

export const listOf = (ast: RsAst, n: i32): i32[] => {
  const out: i32[] = [];
  for (let i = 0; i < rsNLn(ast, n); i++) {
    out.push(ast.kid(n, i));
  }
  return out;
};

/** semicolon_for_expr: trailing_semicolon is on. */
export const rsSemicolonForExpr = (ctx: RsCtx, e: i32): boolean => {
  if (ctx.isMacroDef) {
    return false;
  }
  const k = rsNKind(ctx.ast, e);
  return k === N_EX_RET || k === N_EX_CONTINUE || k === N_EX_BREAK;
};

/** rewrite_array. */
export const rsRewriteArray = (
  ctx: RsCtx,
  name: string,
  items: i32[],
  oc: i32,
  lo: i32,
  hi: i32,
  shape: RsShape,
  forceSep: i32,
  delim: i32,
): string | null => rsRewriteWithSquareBrackets(ctx, name, items, oc, shape, lo, hi, forceSep, delim);

// ---------------------------------------------------------------- blocks

const blockHasStatements = (ast: RsAst, b: i32): boolean => {
  for (let i = 0; i < rsNLn(ast, b); i++) {
    if (rsNKind(ast, ast.kid(b, i)) !== N_STMT_EMPTY) {
      return true;
    }
  }
  return false;
};

const blockHasInnerAttrs = (ast: RsAst, b: i32): boolean => {
  for (let i = 0; i < rsNAtn(ast, b); i++) {
    if ((rsNFl(ast, ast.attr(b, i)) & AT_INNER) !== 0) {
      return true;
    }
  }
  return false;
};

export const rsBlockContainsComment = (ctx: RsCtx, b: i32): boolean =>
  rsContainsComment(ctx.snippet(rsNLo(ctx.ast, b), rsNHi(ctx.ast, b)));

/** is_simple_block (attrs: None, or the block's inner attributes when `withAttrs`). */
export const rsIsSimpleBlock = (ctx: RsCtx, b: i32, withAttrs: boolean): boolean => {
  const ast = ctx.ast;
  return (
    rsNLn(ast, b) === 1 &&
    rsNKind(ast, ast.kid(b, 0)) === N_STMT_EXPR &&
    !rsBlockContainsComment(ctx, b) &&
    (!withAttrs || rsNAtn(ast, b) === 0)
  );
};

export const rsIsSimpleBlockStmt = (ctx: RsCtx, b: i32): boolean =>
  rsNLn(ctx.ast, b) <= 1 && !rsBlockContainsComment(ctx, b);

/** is_empty_block with attrs None. */
export const rsIsEmptyBlock = (ctx: RsCtx, b: i32): boolean =>
  !blockHasStatements(ctx.ast, b) && !rsBlockContainsComment(ctx, b);

const rewriteLabel = (ctx: RsCtx, label: i32): string => (label >= 0 ? ctx.tokStr(label) + ": " : "");

const rewriteEmptyBlock = (
  ctx: RsCtx,
  b: i32,
  withAttrs: boolean,
  label: i32,
  prefix: string,
  shape: RsShape,
): string | null => {
  const ast = ctx.ast;
  if (blockHasStatements(ast, b)) {
    return null;
  }
  const labelStr = rewriteLabel(ctx, label);
  if (withAttrs && blockHasInnerAttrs(ast, b)) {
    return null;
  }
  if (!rsBlockContainsComment(ctx, b) && shape.width >= 2) {
    return `${prefix}${labelStr}{}`;
  }
  const user = rsTrim(ctx.snippet(rsNLo(ast, b), rsNHi(ast, b)));
  if (user.startsWith("{") && user.endsWith("}")) {
    const cs = rsTrim(user.substring(1, toI32(user.length) - 1));
    if (
      rsNLn(ast, b) === 0 &&
      !rsHasByte(cs, 10) &&
      !cs.startsWith("//") &&
      add32(toI32(cs.length), 4) <= shape.width
    ) {
      return `${prefix}${labelStr}{ ${cs} }`;
    }
  }
  return null;
};

const blockPrefix = (ctx: RsCtx, b: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  if ((rsNFl(ast, b) & BLK_UNSAFE) === 0) {
    return "";
  }
  const snippet = ctx.snippet(rsNLo(ast, b), rsNHi(ast, b));
  const op = rsFindUncommented(snippet, "{");
  if (op < 0) {
    return null;
  }
  const trimmed = rsTrim(rsCut(snippet, 6, op));
  if (trimmed.length !== 0) {
    if (shape.width < 9) {
      return null;
    }
    const c = rsRewriteComment(trimmed, rsShapeLegacy(sub32(shape.width, 9), shape.bi, add32(shape.al, 7)), ctx.cfg);
    if (c === null) {
      return null;
    }
    return `unsafe ${c} `;
  }
  return "unsafe ";
};

/**
 * The ExprKind::TryBlock and ExprKind::Gen arms: `prefix` and block `a` of `e`, on one line
 * if it fits, else with the block shaped `reserve` narrower. Both get `Some(&expr.attrs)`,
 * so is_simple_block also needs the expression's outer attributes empty.
 */
const rewritePrefixedBlockExpr = (ctx: RsCtx, e: i32, prefix: string, reserve: i32, sh: RsShape): string | null => {
  const ast = ctx.ast;
  const block = rsNA(ast, e);
  const simple = rsNAtn(ast, e) === 0;
  if (simple) {
    const sl = rewriteSingleLineBlock(ctx, prefix, block, true, -1, sh);
    if (sl !== null) {
      return sl;
    }
  }
  let budget = sub32(sh.width, reserve);
  if (budget < 0) {
    budget = 0;
  }
  const r = rewriteBlockInner(ctx, block, true, -1, simple, rsShapeLegacy(budget, sh.bi, sh.al));
  return r === null ? null : prefix + r;
};

const rewriteSingleLineBlock = (
  ctx: RsCtx,
  prefix: string,
  b: i32,
  withAttrs: boolean,
  label: i32,
  shape: RsShape,
): string | null => {
  const ast = ctx.ast;
  if (!rsIsSimpleBlock(ctx, b, withAttrs)) {
    return null;
  }
  const s = ast.kid(b, 0);
  const es = shape.offsetLeft(rsLastLineWidth(prefix, ctx.cfg.tabSpaces));
  if (es === null) {
    return null;
  }
  const exprStr = rsFormatStmt(ctx, es, s, true);
  if (exprStr === null) {
    return null;
  }
  const result = `${prefix}${rewriteLabel(ctx, label)}{ ${exprStr} }`;
  if (toI32(result.length) <= shape.width && !rsHasByte(result, 10)) {
    return result;
  }
  return null;
};

/** rewrite_block_with_visitor. */
export const rsRewriteBlockWithVisitor = (
  ctx: RsCtx,
  prefix: string,
  b: i32,
  withAttrs: boolean,
  label: i32,
  shape: RsShape,
  hasBraces: boolean,
): string | null => {
  const ast = ctx.ast;
  const eb = rewriteEmptyBlock(ctx, b, withAttrs, label, prefix, shape);
  if (eb !== null) {
    return eb;
  }
  const v = new RsVisitor(ctx.f);
  v.bi = shape.bi;
  v.al = shape.al;
  v.isIfElseBlock = ctx.isIfElseBlock;
  v.isLoopBlock = ctx.isLoopBlock;
  if ((rsNFl(ast, b) & BLK_UNSAFE) !== 0 || label >= 0) {
    const snippet = ctx.snippet(rsNLo(ast, b), rsNHi(ast, b));
    const op = rsFindUncommented(snippet, "{");
    if (op < 0) {
      return null;
    }
    v.lastPos = add32(rsNLo(ast, b), op);
  } else {
    v.lastPos = rsNLo(ast, b);
  }
  const labelStr = rewriteLabel(ctx, label);
  v.visitBlockWith(b, withAttrs, hasBraces);
  ctx.skipped.append(v.skipped);
  v.giveTo(ctx);
  return prefix + labelStr + v.text();
};

/** Rewrite for ast::Block (attrs None). */
export const rsRewriteBlockNode = (ctx: RsCtx, b: i32, shape: RsShape): string | null =>
  rsRewriteBlock(ctx, b, false, -1, shape);

/** rewrite_block. */
export const rsRewriteBlock = (ctx: RsCtx, b: i32, withAttrs: boolean, label: i32, shape: RsShape): string | null =>
  rewriteBlockInner(ctx, b, withAttrs, label, true, shape);

const rewriteBlockInner = (
  ctx: RsCtx,
  b: i32,
  withAttrs: boolean,
  label: i32,
  allowSingleLine: boolean,
  shape: RsShape,
): string | null => {
  const prefix = blockPrefix(ctx, b, shape);
  if (prefix === null) {
    return null;
  }
  const eb = rewriteEmptyBlock(ctx, b, withAttrs, label, prefix, shape);
  if (eb !== null) {
    return eb;
  }
  const result = rsRewriteBlockWithVisitor(ctx, prefix, b, withAttrs, label, shape, true);
  if (result === null) {
    return null;
  }
  if (allowSingleLine && rsLines(result).length <= 3) {
    const sl = rewriteSingleLineBlock(ctx, prefix, b, withAttrs, label, shape);
    if (sl !== null) {
      return sl;
    }
  }
  return result;
};

/** rewrite_let_else_block. */
export const rsRewriteLetElseBlock = (ctx: RsCtx, b: i32, allowSingleLine: boolean, shape: RsShape): string | null =>
  rewriteBlockInner(ctx, b, false, -1, allowSingleLine, shape);

// ---------------------------------------------------------------- control flow

class ControlFlow {
  cond: i32 = -1; // the condition expr (the scrutinee of a `let`)
  block: i32 = -1;
  elseBlock: i32 = -1;
  label: i32 = -1;
  pat: i32 = -1;
  keyword: string = "";
  matcher: string = "";
  connector: string = "";
  allowSingleLine: boolean = false;
  nestedIf: boolean = false;
  isLoop: boolean = false;
  withInner: boolean = false;
  lo: i32 = 0;
  hi: i32 = 0;
  constructor() {}

  rewriteSingleLine(ctx: RsCtx, patExprStr: string, width: i32): string | null {
    const ast = ctx.ast;
    const eb = this.elseBlock;
    if (eb < 0) {
      return null;
    }
    const fixed = add32(toI32(this.keyword.length), 16);
    if (rsNKind(ast, eb) !== N_EX_BLOCK) {
      return null;
    }
    const elseNode = rsNA(ast, eb);
    if (
      !rsIsSimpleBlock(ctx, this.block, false) ||
      !rsIsSimpleBlock(ctx, elseNode, false) ||
      rsHasByte(patExprStr, 10)
    ) {
      return null;
    }
    let nw = sub32(width, add32(toI32(patExprStr.length), fixed));
    if (nw < 0) {
      return null;
    }
    const ifStr = rsFormatStmt(ctx, rsShapeLegacy(nw, 0, 0), ast.kid(this.block, 0), true);
    if (ifStr === null) {
      return null;
    }
    nw = sub32(nw, toI32(ifStr.length));
    if (nw < 0) {
      return null;
    }
    const elseStr = rsFormatStmt(ctx, rsShapeLegacy(nw, 0, 0), ast.kid(elseNode, 0), true);
    if (elseStr === null) {
      return null;
    }
    if (rsHasByte(ifStr, 10) || rsHasByte(elseStr, 10)) {
      return null;
    }
    const result = `${this.keyword} ${patExprStr} { ${ifStr} } else { ${elseStr} }`;
    if (toI32(result.length) <= width) {
      return result;
    }
    return null;
  }

  rewritePatExpr(ctx: RsCtx, expr: i32, shape: RsShape, offset: i32): string | null {
    const ast = ctx.ast;
    const condShape = shape.offsetLeft(offset);
    if (condShape === null) {
      return null;
    }
    if (this.pat >= 0) {
      const matcher = this.matcher.length === 0 ? "" : this.matcher + " ";
      const p0 = condShape.offsetLeft(toI32(matcher.length));
      if (p0 === null) {
        return null;
      }
      const patShape = p0.subWidth(toI32(this.connector.length));
      if (patShape === null) {
        return null;
      }
      const patStr = rsRewritePat(ctx, this.pat, patShape);
      if (patStr === null) {
        return null;
      }
      const commentsLo = ctx.spanAfter(rsNHi(ast, this.pat), this.hi, rsTrim(this.connector));
      return rsRewriteAssignRhsWithComments(
        ctx,
        matcher + patStr + this.connector,
        expr,
        condShape,
        RHS_EXPR,
        RT_DEFAULT,
        commentsLo,
        rsLoWithAttrs(ast, expr),
        true,
      );
    }
    const r = rsRewriteExpr(ctx, expr, condShape);
    if (this.keyword === "if" || r !== null) {
      return r;
    }
    const ns = shape.blockIndent(ctx.cfg.tabSpaces).withMaxWidth(ctx.cfg);
    const r2 = rsRewriteExpr(ctx, expr, ns);
    return r2 === null ? null : rsIndentStrNl(ctx.cfg, ns.bi, ns.al) + r2;
  }

  /** rewrite_cond: [string, used_width] as the string and `this.usedWidth`. */
  usedWidth: i32 = 0;

  rewriteCond(ctx: RsCtx, shape: RsShape, altBlockSep: string): string | null {
    const ast = ctx.ast;
    const cfg = ctx.cfg;
    const fresh = shape.withWidth(ctx.budget(shape.usedWidth()));
    let cs = fresh;
    if (this.nestedIf) {
      const c7 = fresh.offsetLeft(7);
      if (c7 === null) {
        return null;
      }
      cs = c7;
    }
    const labelString = rewriteLabel(ctx, this.label);
    const lo = this.label >= 0 ? rsTokAt(ctx.f.t.hi, this.label) : this.lo;
    let keyword = this.keyword;
    let afterKwd = 0;
    if (keyword === "for await") {
      // `for await` is two tokens: each is found in turn, and whatever lies
      // between them is kept.
      const afterFor = ctx.spanAfter(lo, this.hi, "for");
      const beforeAwait = ctx.optSpanBefore(afterFor, this.hi, "await");
      const afterAwait = ctx.optSpanAfter(afterFor, this.hi, "await");
      if (beforeAwait < 0 || afterAwait < 0) {
        return null;
      }
      const kwd = rsCombineStrsWithMissingComments(ctx, "for", "await", afterFor, beforeAwait, shape, true);
      if (kwd === null) {
        return null;
      }
      keyword = kwd;
      afterKwd = afterAwait;
    } else {
      afterKwd = ctx.spanAfter(lo, this.hi, rsTrim(keyword));
    }
    const offset = add32(add32(rsLastLineWidth(keyword, cfg.tabSpaces), toI32(labelString.length)), 1);
    let patExprString = "";
    if (this.cond >= 0) {
      const r = this.rewritePatExpr(ctx, this.cond, cs, offset);
      if (r === null) {
        return null;
      }
      patExprString = r;
    }
    let olb = sub32(cfg.maxWidth, add32(add32(cs.usedWidth(), offset), 2));
    if (olb < 0) {
      olb = 0;
    }
    const firstLineIndent = shape.usedWidth();
    const forceNewlineBrace =
      (rsHasByte(patExprString, 10) || toI32(patExprString.length) > olb) &&
      (!rsLastLineExtendable(patExprString) || lastLineOffsetted(firstLineIndent, patExprString));
    if (this.allowSingleLine && cfg.singleLineIfElseMaxWidth > 0) {
      const trial = this.rewriteSingleLine(ctx, patExprString, shape.width);
      if (trial !== null && toI32(trial.length) <= cfg.singleLineIfElseMaxWidth) {
        this.usedWidth = 0;
        return trial;
      }
    }
    let condLo = 0;
    let condHi = 0;
    if (this.cond >= 0) {
      condLo = rsNLo(ast, this.cond);
      condHi = rsNHi(ast, this.cond);
    } else {
      condLo = rsNLo(ast, this.block);
      condHi = rsNLo(ast, this.block);
    }
    let bkcHi = 0;
    if (this.pat < 0) {
      bkcHi = condLo;
    } else if (this.matcher.length === 0) {
      bkcHi = rsNLo(ast, this.pat);
    } else {
      bkcHi = ctx.spanBefore(this.lo, this.hi, rsTrim(this.matcher));
    }
    const betweenKwdCond = extractComment(ctx, afterKwd, bkcHi, shape);
    const afterCond = extractComment(ctx, condHi, rsNLo(ast, this.block), shape);
    let blockSep = " ";
    if (this.cond < 0 && betweenKwdCond !== null) {
      blockSep = "";
    } else if (forceNewlineBrace) {
      blockSep = altBlockSep;
    }
    let used = 0;
    if (rsHasByte(patExprString, 10)) {
      used = rsLastLineWidth(patExprString, cfg.tabSpaces);
    } else {
      used = add32(
        add32(add32(toI32(labelString.length), rsLastLineWidth(keyword, cfg.tabSpaces)), toI32(patExprString.length)),
        2,
      );
    }
    this.usedWidth = used;
    let mid = "";
    if (betweenKwdCond !== null) {
      mid = betweenKwdCond;
    } else {
      mid = patExprString.length === 0 || patExprString.startsWith("\n") ? "" : " ";
    }
    return labelString + keyword + mid + patExprString + (afterCond !== null ? afterCond : blockSep);
  }

  rewrite(ctx: RsCtx, shape: RsShape): string | null {
    const out: string[] = [];
    return this.rewriteInto(ctx, shape, out) ? out.join("") : null;
  }

  /** rewrite, appended to `out` by an `else if` chain's every link, so that no link copies the rest. */
  private rewriteInto(ctx: RsCtx, shape: RsShape, out: string[]): boolean {
    const ast = ctx.ast;
    const altBlockSep = rsIndentStrNl(ctx.cfg, shape.bi, shape.al);
    const condStr = this.rewriteCond(ctx, shape, altBlockSep);
    if (condStr === null) {
      return false;
    }
    const used = this.usedWidth;
    out.push(condStr);
    if (used === 0) {
      return true;
    }
    let bw = sub32(shape.width, used);
    if (bw < 0) {
      bw = 0;
    }
    if (this.elseBlock >= 0 || this.nestedIf) {
      bw = bw < 1 ? bw : 1;
    }
    const blockShape = shape.withWidth(bw);
    const oldIfElse = ctx.isIfElseBlock;
    const oldLoop = ctx.isLoopBlock;
    ctx.isIfElseBlock = this.elseBlock >= 0;
    ctx.isLoopBlock = this.isLoop;
    const blockStr = rsRewriteBlockWithVisitor(ctx, "", this.block, this.withInner, -1, blockShape, true);
    ctx.isLoopBlock = oldLoop;
    ctx.isIfElseBlock = oldIfElse;
    if (blockStr === null) {
      return false;
    }
    out.push(blockStr);
    const eb = this.elseBlock;
    if (eb >= 0) {
      const sh2 = rsShapeIndented(shape.bi, shape.al, ctx.cfg);
      let lastInChain = false;
      // The `else` goes here, once what follows it is known to format.
      const at = toI32(out.length);
      out.push("");
      let done = false;
      if (rsNKind(ast, eb) === N_EX_IF) {
        const cf = newIf(ast, eb, false, true);
        cf.lo = rsNLo(ast, eb);
        cf.hi = this.hi;
        done = cf.rewriteInto(ctx, sh2, out);
      } else {
        lastInChain = true;
        const es = sh2.withWidth(sh2.width < 1 ? sh2.width : 1);
        const rw = rsFormatExpr(ctx, eb, EXPR_STMT, es);
        if (rw !== null) {
          out.push(rw);
          done = true;
        }
      }
      const elseKw = rsRewriteElseKwWithComments(false, lastInChain, ctx, rsNHi(ast, this.block), rsNLo(ast, eb), sh2);
      if (!done) {
        return false;
      }
      if (at >= out.length) {
        fault();
        return false;
      }
      out[at] = elseKw;
    }
    return true;
  }
}

const newIf = (ast: RsAst, e: i32, allowSingleLine: boolean, nestedIf: boolean): ControlFlow => {
  const cf = new ControlFlow();
  const cond = rsNA(ast, e);
  if (rsNKind(ast, cond) === N_EX_LET) {
    cf.pat = rsNA(ast, cond);
    cf.cond = rsNB(ast, cond);
    cf.matcher = "let";
  } else {
    cf.cond = cond;
  }
  cf.block = rsNB(ast, e);
  cf.elseBlock = rsNC(ast, e);
  cf.keyword = "if";
  cf.connector = " =";
  cf.allowSingleLine = allowSingleLine;
  cf.nestedIf = nestedIf;
  cf.lo = rsNLo(ast, e);
  cf.hi = rsNHi(ast, e);
  return cf;
};

/** Whether loop expression `e` or its block has inner attributes. */
const rsExprBlockHasInnerAttr = (ast: RsAst, e: i32): boolean => {
  const blk = rsExprInnerBlock(ast, e);
  const owners = blk >= 0 ? [e, blk] : [e];
  for (const n of owners) {
    for (let i = 0; i < rsNAtn(ast, n); i++) {
      if ((rsNFl(ast, ast.attr(n, i)) & AT_INNER) !== 0) {
        return true;
      }
    }
  }
  return false;
};

const toControlFlow = (ctx: RsCtx, e: i32, exprType: i32): ControlFlow | null => {
  const ast = ctx.ast;
  const k = rsNKind(ast, e);
  if (k === N_EX_IF) {
    return newIf(ast, e, exprType === EXPR_SUB, false);
  }
  const cf = new ControlFlow();
  cf.lo = rsNLo(ast, e);
  cf.hi = rsNHi(ast, e);
  // A loop body is rewritten with its inner attributes (to_control_flow).
  cf.withInner = rsExprBlockHasInnerAttr(ast, e);
  cf.isLoop = true;
  if (k === N_EX_FOR) {
    cf.cond = rsNB(ast, e);
    cf.block = rsNC(ast, e);
    cf.label = rsND(ast, e);
    cf.pat = rsNA(ast, e);
    cf.keyword = (rsNFl(ast, e) & FOR_AWAIT) !== 0 ? "for await" : "for";
    cf.connector = " in";
    return cf;
  }
  if (k === N_EX_LOOP) {
    cf.block = rsNB(ast, e);
    cf.label = rsND(ast, e);
    cf.keyword = "loop";
    return cf;
  }
  if (k === N_EX_WHILE) {
    const cond = rsNA(ast, e);
    if (rsNKind(ast, cond) === N_EX_LET) {
      cf.pat = rsNA(ast, cond);
      cf.cond = rsNB(ast, cond);
      cf.matcher = "let";
    } else {
      cf.cond = cond;
    }
    cf.block = rsNB(ast, e);
    cf.label = rsND(ast, e);
    cf.keyword = "while";
    cf.connector = " =";
    return cf;
  }
  return null;
};

/** rewrite_cond: the condition part of a control flow (or a match's scrutinee). */
export const rsRewriteCond = (ctx: RsCtx, e: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  // ExprKind::Match(.., MatchKind::Prefix) only: a postfix match goes to
  // to_control_flow, which takes no match.
  if (rsNKind(ast, e) === N_EX_MATCH && (rsNFl(ast, e) & MATCH_POSTFIX) === 0) {
    const cs = shape.offsetLeft(8);
    if (cs === null) {
      return null;
    }
    return rsRewriteExpr(ctx, rsNA(ast, e), cs);
  }
  const cf = toControlFlow(ctx, e, EXPR_SUB);
  if (cf === null) {
    return null;
  }
  const alt = "\n" + rsIndentStr(ctx.cfg, shape.bi, 0);
  return cf.rewriteCond(ctx, shape, alt);
};

const lastLineOffsetted = (startColumn: i32, s: string): boolean => {
  let lead = 0;
  for (let i = toI32(s.length) - 1; i >= 0; i--) {
    const c = s.charCodeAt(i);
    if (c === 10) {
      break;
    }
    if (c === 32 || c === 9 || c === 13) {
      // lead counts characters of `s`.
      if (lead >= s.length) {
        fault();
        return false;
      }
      lead++;
    } else {
      lead = 0;
    }
  }
  return lead > startColumn;
};

const extractComment = (ctx: RsCtx, lo: i32, hi: i32, shape: RsShape): string | null => {
  const c = rsRewriteMissingComment(ctx.snippet(lo, hi), shape, ctx.cfg);
  if (c === null || c.length === 0) {
    return null;
  }
  const ind = rsIndentStrNl(ctx.cfg, shape.bi, shape.al);
  return ind + c + ind;
};

/** rewrite_else_kw_with_comments over the span [lo, hi) that holds `else`. */
export const rsRewriteElseKwWithComments = (
  forceNewlineElse: boolean,
  isLast: boolean,
  ctx: RsCtx,
  lo: i32,
  hi: i32,
  shape: RsShape,
): string => {
  const elseLo = ctx.spanBefore(lo, hi, "else");
  const before = extractComment(ctx, lo, elseLo, shape);
  const elseHi = ctx.spanAfter(lo, hi, "else");
  const after = extractComment(ctx, elseHi, hi, shape);
  const nl = rsIndentStrNl(ctx.cfg, shape.bi, shape.al);
  const beforeSep = forceNewlineElse ? nl : " ";
  if (isLast) {
    // (control_brace_style is AlwaysSameLine)
  }
  return (before !== null ? before : beforeSep) + "else" + (after !== null ? after : " ");
};

// ---------------------------------------------------------------- literals, calls, parens, index

/** Whether every line of `s` but the last ends with `\\`. */
const continuedLines = (s: string): boolean => {
  const n = toI32(s.length);
  for (let i = 0; i < n; i++) {
    if (s.charCodeAt(i) === 10 && (i === 0 || s.charCodeAt(i - 1) !== 92)) {
      return false;
    }
  }
  return true;
};

/**
 * rewrite_literal for token `tok` (format_strings is off): at style edition
 * 2024 a string whose lines are all continued with `\\` (a one-line string
 * among them) is kept as written, whatever its width.
 */
export const rsRewriteLiteralTok = (ctx: RsCtx, tok: i32, shape: RsShape): string | null => {
  const s = ctx.tokStr(tok);
  if (rsTokAt(ctx.f.t.kind, tok) === T_STR && ctx.cfg.styleEdition >= 2024 && continuedLines(s)) {
    return s;
  }
  return rsWrapStr(s, ctx.cfg, shape);
};

/** A literal expression: rewrite_literal, or a raw string kept as written. */
export const rsRewriteLiteral = (ctx: RsCtx, tok: i32, shape: RsShape): string | null => {
  const s = ctx.tokStr(tok);
  const r = rsRewriteLiteralTok(ctx, tok, shape);
  if (r !== null) {
    return r;
  }
  // A raw string that does not fit is kept as written.
  const k = rsTokAt(ctx.f.t.kind, tok);
  if (k === 10) {
    return rsTrim(s);
  }
  return null;
};

/** choose_separator_tactic: -1 for None. */
const chooseSeparatorTactic = (ctx: RsCtx, lo: i32, hi: i32): i32 => {
  if (ctx.insideMacro) {
    return rsSpanEndsWithComma(ctx, lo, hi) ? ST_ALWAYS : ST_NEVER;
  }
  return -1;
};

/** rewrite_call: args are expr nodes, [lo, hi) the span after the callee. */
export const rsRewriteCall = (
  ctx: RsCtx,
  callee: string,
  args: i32[],
  lo: i32,
  hi: i32,
  shape: RsShape,
): string | null =>
  rsRewriteWithParens(
    ctx,
    callee,
    args,
    OC_EXPR,
    shape,
    lo,
    hi,
    ctx.cfg.fnCallWidth,
    chooseSeparatorTactic(ctx, lo, hi),
  );

/** is_simple_expr. */
export const rsIsSimpleExpr = (ast: RsAst, e: i32): boolean => {
  const k = rsNKind(ast, e);
  if (k === N_EX_LIT) {
    return true;
  }
  if (k === N_EX_PATH) {
    return rsNA(ast, e) < 0 && rsNLn(ast, rsNB(ast, e)) <= 1;
  }
  if (k === N_EX_ADDR_OF || k === N_EX_CAST || k === N_EX_FIELD || k === N_EX_TRY || k === N_EX_UNARY) {
    return rsIsSimpleExpr(ast, rsNA(ast, e));
  }
  if (k === N_EX_INDEX || k === N_EX_REPEAT) {
    return rsIsSimpleExpr(ast, rsNA(ast, e)) && rsIsSimpleExpr(ast, rsNB(ast, e));
  }
  return false;
};

/** can_be_overflowed_expr. */
export const rsCanBeOverflowedExpr = (ctx: RsCtx, e: i32, len: i32): boolean => {
  const ast = ctx.ast;
  if (rsExprHasAttrs(ast, e)) {
    return false;
  }
  const k = rsNKind(ast, e);
  if (k === N_EX_MATCH) {
    return len === 1;
  }
  if (k === N_EX_IF || k === N_EX_FOR || k === N_EX_LOOP || k === N_EX_WHILE) {
    return len === 1; // combine_control_expr
  }
  if (k === N_EX_ASYNC || k === N_EX_BLOCK || k === N_EX_CLOSURE || k === N_EX_TRY_BLOCK) {
    return true;
  }
  if (k === N_EX_ARRAY || k === N_EX_STRUCT) {
    return len === 1;
  }
  if (k === N_EX_MAC || k === N_EX_CALL || k === N_EX_METHOD || k === N_EX_TUP) {
    return len === 1;
  }
  if (k === N_EX_ADDR_OF || k === N_EX_TRY || k === N_EX_UNARY || k === N_EX_CAST) {
    return rsCanBeOverflowedExpr(ctx, rsNA(ast, e), len);
  }
  return false;
};

/** is_nested_call. */
export const rsIsNestedCall = (ast: RsAst, e: i32): boolean => {
  const k = rsNKind(ast, e);
  if (k === N_EX_CALL || k === N_EX_MAC) {
    return true;
  }
  if (k === N_EX_ADDR_OF || k === N_EX_TRY || k === N_EX_UNARY || k === N_EX_CAST) {
    return rsIsNestedCall(ast, rsNA(ast, e));
  }
  return false;
};

/** is_method_call. */
export const rsIsMethodCall = (ast: RsAst, e: i32): boolean => {
  const k = rsNKind(ast, e);
  if (k === N_EX_METHOD) {
    return true;
  }
  if (k === N_EX_ADDR_OF || k === N_EX_CAST || k === N_EX_TRY || k === N_EX_UNARY) {
    return rsIsMethodCall(ast, rsNA(ast, e));
  }
  return false;
};

/** span_ends_with_comma. */
export const rsSpanEndsWithComma = (ctx: RsCtx, lo: i32, hi: i32): boolean => {
  const src = ctx.f.src;
  const sc = new RsCharScan(src, lo, hi);
  let result = false;
  let prev = 0;
  for (;;) {
    const k = sc.next();
    if (k < 0) {
      break;
    }
    const i = sc.cs;
    if (i < 0 || i >= src.length) {
      fault();
      return false;
    }
    const c = toI32(src[i]);
    if (rsKindIsComment(k) || rsWsLenAtBytes(src, i, hi) > 0) {
      continue;
    }
    if (c === 41 || c === 125 || c === 93) {
      result = result && !(prev === 41 || prev === 125 || prev === 93);
    } else if (c === 44) {
      result = true;
    } else {
      result = false;
    }
    prev = c;
  }
  return result;
};

export const rsRewriteParen = (ctx: RsCtx, sub0: i32, shape: RsShape, lo0: i32, hi0: i32): string | null => {
  const ast = ctx.ast;
  let sub = sub0;
  let lo = lo0;
  let hi = hi0;
  let preLo = 0;
  let preHi = 0;
  let postLo = 0;
  let postHi = 0;
  let pre: string | null = "";
  let post: string | null = "";
  for (;;) {
    const postHi64 = toI64(hi) - toI64(1);
    if (lo < 2147483647 && postHi64 >= toI64(-2147483648)) {
      preLo = lo + 1;
      postHi = toI32(postHi64);
    } else {
      fault();
      return null;
    }

    preHi = rsLoWithAttrs(ast, sub);
    postLo = rsNHi(ast, sub);

    pre = rsRewriteMissingComment(ctx.snippet(preLo, preHi), shape, ctx.cfg);
    post = rsRewriteMissingComment(ctx.snippet(postLo, postHi), shape, ctx.cfg);
    if (pre === null || post === null) {
      return null;
    }
    // rustfmt removes the nested parentheses even when they carry
    // attributes, dropping those; nishfmt keeps such parentheses.
    if (rsNKind(ast, sub) === N_EX_PAREN && pre.length === 0 && post.length === 0 && rsNAtn(ast, sub) === 0) {
      lo = rsNLo(ast, sub);
      hi = rsNHi(ast, sub);
      sub = rsNA(ast, sub);
      continue;
    }
    break;
  }
  const s0 = shape.offsetLeft(1);
  if (s0 === null) {
    return null;
  }
  const subShape = s0.subWidth(1);
  if (subShape === null) {
    return null;
  }
  const subStr = rsRewriteExpr(ctx, sub, subShape);
  if (subStr === null) {
    return null;
  }
  const preS = pre ?? "";
  const postS = post ?? "";
  if (preS.indexOf("//") < 0 && postS.indexOf("//") < 0) {
    return `(${preS}${subStr}${postS})`;
  }
  // rewrite_paren_in_multi_line.
  const cfg = ctx.cfg;
  const nbi = add32(shape.bi, cfg.tabSpaces);
  const ns = rsShapeIndented(nbi, shape.al, cfg);
  const pc = rsRewriteMissingComment(ctx.snippet(preLo, preHi), ns, cfg);
  const pc2 = rsRewriteMissingComment(ctx.snippet(postLo, postHi), ns, cfg);
  const ss = rsRewriteExpr(ctx, sub, ns);
  if (pc === null || pc2 === null || ss === null) {
    return null;
  }
  const ind = rsIndentStrNl(cfg, nbi, shape.al);
  let result = "(";
  if (pc.length !== 0) {
    result = result + ind + pc;
  }
  result = result + ind + ss;
  if (pc2.length !== 0) {
    result = result + ind + pc2;
  }
  return result + rsIndentStrNl(cfg, shape.bi, shape.al) + ")";
};

const rewriteIndex = (ctx: RsCtx, expr: i32, index: i32, shape: RsShape): string | null => {
  const cfg = ctx.cfg;
  const exprStr = rsRewriteExpr(ctx, expr, shape);
  if (exprStr === null) {
    return null;
  }
  const offset = add32(rsLastLineWidth(exprStr, cfg.tabSpaces), 1);
  const rhsOverhead = shape.rhsOverhead(cfg);
  let is: RsShape | null = null;
  if (rsHasByte(exprStr, 10)) {
    const s1 = rsShapeLegacy(cfg.maxWidth, shape.bi, shape.al).offsetLeft(offset);
    is = s1 === null ? null : s1.subWidth(add32(1, rhsOverhead));
  } else {
    const s1 = shape.offsetLeft(offset);
    is = s1 === null ? null : s1.subWidth(1);
  }
  const orig: string | null = is === null ? null : rsRewriteExpr(ctx, index, is);
  if (orig !== null && !rsHasByte(orig, 10)) {
    return `${exprStr}[${orig}]`;
  }
  const nbi = add32(shape.bi, cfg.tabSpaces);
  const s2 = rsShapeIndented(nbi, shape.al, cfg).offsetLeft(1);
  if (s2 === null) {
    return null;
  }
  const is2 = s2.subWidth(add32(1, rhsOverhead));
  if (is2 === null) {
    return null;
  }
  const nw = rsRewriteExpr(ctx, index, is2);
  const ind = rsIndentStrNl(cfg, nbi, shape.al);
  if (nw !== null && !rsHasByte(nw, 10)) {
    return `${exprStr}${ind}[${nw}]`;
  }
  if (orig === null && nw !== null) {
    return `${exprStr}${ind}[${nw}]`;
  }
  if (orig !== null) {
    return `${exprStr}[${orig}]`;
  }
  return null;
};

// ---------------------------------------------------------------- struct literals

/** The Spanned span of an ExprField: [attrs lo, hi). */
const exFieldLo = (ast: RsAst, f: i32): i32 => rsLoWithAttrs(ast, f);

const rewriteStructLit = (ctx: RsCtx, e: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  const lo = rsNLo(ast, e);
  const hi = rsNHi(ast, e);
  const ps = shape.subWidth(2);
  if (ps === null) {
    return null;
  }
  const pathStr = rsRewritePath(ctx, PC_EXPR, rsNA(ast, e), rsNB(ast, e), ps);
  if (pathStr === null) {
    return null;
  }
  const nf = rsNLn(ast, e);
  const f = rsNFl(ast, e);
  const hasRest = (f & ST_REST) !== 0;
  const hasBase = (f & ST_BASE) !== 0;
  if (!hasRest && !hasBase && nf === 0) {
    return `${pathStr} {}`;
  }
  if (hasRest && nf === 0) {
    return `${pathStr} { .. }`;
  }
  const hasBaseOrRest = hasRest || hasBase;
  const pair = rsStructLitShape(shape, ctx, add32(toI32(pathStr.length), 3), 2);
  const hShape = pair.h;
  const vShape = pair.v;
  const oneLineWidth = hShape === null ? 0 : hShape.width;
  const bodyLo = ctx.spanAfter(lo, hi, "{");
  const n = hasBaseOrRest ? add32(nf, 1) : nf;
  const lastFieldHi = nf > 0 ? rsNHi(ast, ast.kid(e, nf - 1)) : lo;
  const base = rsNC(ast, e);
  const items = rsItemizeList(
    ctx,
    n,
    "}",
    ",",
    (i: i32): i32 => {
      if (i < nf) {
        return exFieldLo(ast, ast.kid(e, i));
      }
      if (hasBase) {
        const sn = ctx.snippet(lastFieldHi, rsNLo(ast, base));
        return add32(lastFieldHi, rsFindUncommented(sn, ".."));
      }
      return rsNE(ast, e);
    },
    (i: i32): i32 => {
      if (i < nf) {
        return rsNHi(ast, ast.kid(e, i));
      }
      if (hasBase) {
        return rsNHi(ast, base);
      }
      return add32(rsNE(ast, e), 2);
    },
    (i: i32): string | null => {
      if (i < nf) {
        const s = vShape.subWidth(1);
        if (s === null) {
          return null;
        }
        return rsRewriteField(ctx, ast.kid(e, i), s, 0);
      }
      if (hasBase) {
        const s = vShape.offsetLeft(2);
        if (s === null) {
          return null;
        }
        const r = rsRewriteExpr(ctx, base, s);
        return r === null ? null : ".." + r;
      }
      return "..";
    },
    bodyLo,
    hi,
    false,
  );
  const tactic = rsStructLitTactic(hShape, ctx, items);
  const nested = rsShapeForTactic(tactic, hShape, vShape);
  // span_ends_with_comma only matters inside a macro.
  const forceNoTrailing = ctx.insideMacro && !rsSpanEndsWithComma(ctx, lo, hi);
  const fmt = rsStructLitFormatting(nested, tactic, ctx, forceNoTrailing || hasBaseOrRest);
  const fieldsStr = rsWriteList(items, fmt);
  if (fieldsStr === null) {
    return null;
  }
  const wrapped = wrapStructField(ctx, fieldsStr, shape, vShape, oneLineWidth);
  return `${pathStr} {${wrapped}}`;
};

const wrapStructField = (ctx: RsCtx, fieldsStr: string, shape: RsShape, nested: RsShape, oneLineWidth: i32): string => {
  const cfg = ctx.cfg;
  const shouldVertical = rsHasByte(fieldsStr, 10) || toI32(fieldsStr.length) > oneLineWidth;
  if (shouldVertical) {
    return rsIndentStrNl(cfg, nested.bi, nested.al) + fieldsStr + rsIndentStrNl(cfg, shape.bi, shape.al);
  }
  return ` ${fieldsStr} `;
};

/** rewrite_field for an ExprField. */
export const rsRewriteField = (ctx: RsCtx, f: i32, shape: RsShape, prefixMaxWidth: i32): string | null => {
  const ast = ctx.ast;
  if (rsAttrsContainSkip(ctx, f)) {
    return ctx.snippet(exFieldLo(ast, f), rsNHi(ast, f));
  }
  const attrs0 = rsRewriteNodeAttrs(ctx, f, shape);
  if (attrs0 === null) {
    return null;
  }
  const attrsStr = attrs0.length !== 0 ? attrs0 + rsIndentStrNl(ctx.cfg, shape.bi, shape.al) : attrs0;
  const name = ctx.tokStr(rsND(ast, f));
  if ((rsNFl(ast, f) & SHORTHAND) !== 0) {
    return attrsStr + name;
  }
  let sep = ": ";
  const pad = sub32(prefixMaxWidth, toI32(name.length));
  for (let i = 0; i < pad; i++) {
    sep = sep + " ";
  }
  const overhead = add32(toI32(name.length), toI32(sep.length));
  const es = shape.offsetLeft(overhead);
  const ex: string | null = es === null ? null : rsRewriteExpr(ctx, rsNA(ast, f), es);
  if (ex !== null) {
    return attrsStr + name + sep + ex;
  }
  const ebi = add32(shape.bi, ctx.cfg.tabSpaces);
  const e2 = rsRewriteExpr(ctx, rsNA(ast, f), rsShapeIndented(ebi, shape.al, ctx.cfg));
  if (e2 === null) {
    return null;
  }
  return `${attrsStr}${name}:\n${rsIndentStr(ctx.cfg, ebi, shape.al)}${e2}`;
};

// ---------------------------------------------------------------- let, tuples, unary, assignment

const rewriteLet = (ctx: RsCtx, shape: RsShape, pat: i32, expr: i32): string | null => {
  const ast = ctx.ast;
  const ps = shape.offsetLeft(4);
  if (ps === null) {
    return null;
  }
  const patStr = rsRewritePat(ctx, pat, ps);
  if (patStr === null) {
    return null;
  }
  const result = "let " + patStr + " =";
  const commentsLo = ctx.spanAfter(rsNHi(ast, pat), rsNHi(ast, expr), "=");
  return rsRewriteAssignRhsWithComments(
    ctx,
    result,
    expr,
    shape,
    RHS_EXPR,
    RT_DEFAULT,
    commentsLo,
    rsLoWithAttrs(ast, expr),
    true,
  );
};

/** rewrite_tuple over item nodes of category `oc`, span [lo, hi). */
export const rsRewriteTuple = (
  ctx: RsCtx,
  items: i32[],
  oc: i32,
  lo: i32,
  hi: i32,
  shape: RsShape,
  isSingleton: boolean,
): string | null => {
  let force = -1;
  if (ctx.insideMacro) {
    force = rsSpanEndsWithComma(ctx, lo, hi) ? ST_ALWAYS : ST_NEVER;
  } else if (isSingleton) {
    force = ST_ALWAYS;
  }
  return rsRewriteWithParens(ctx, "", items, oc, shape, lo, hi, ctx.cfg.fnCallWidth, force);
};

/** rewrite_unary_prefix over any node. */
export const rsRewriteUnaryPrefix = (ctx: RsCtx, prefix: string, n: i32, shape: RsShape): string | null => {
  const s = shape.offsetLeft(toI32(prefix.length));
  if (s === null) {
    return null;
  }
  const r = rsRewriteNode(ctx, n, s);
  return r === null ? null : prefix + r;
};

const rsRewriteUnarySuffix = (ctx: RsCtx, suffix: string, n: i32, shape: RsShape): string | null => {
  const s = shape.subWidth(toI32(suffix.length));
  if (s === null) {
    return null;
  }
  const r = rsRewriteNode(ctx, n, s);
  return r === null ? null : r + suffix;
};

const rewriteAssignment = (ctx: RsCtx, lhs: i32, rhs: i32, op: string, shape: RsShape): string | null => {
  const ls = shape.subWidth(add32(toI32(op.length), 1));
  if (ls === null) {
    return null;
  }
  const l = rsRewriteExpr(ctx, lhs, ls);
  if (l === null) {
    return null;
  }
  return rsRewriteAssignRhs(ctx, `${l} ${op}`, rhs, RHS_EXPR, shape);
};

/** The rewrite of a right-hand side node of kind `kind`. */
const rewriteRhsNode = (ctx: RsCtx, n: i32, kind: i32, shape: RsShape): string | null => {
  if (kind === RHS_BOUNDS) {
    return rsRewriteBounds(ctx, n, shape);
  }
  if (kind === RHS_TRAIT_ALIAS) {
    return rsRewriteTraitAliasBounds(ctx, n, shape);
  }
  if (kind === RHS_OPAQUE) {
    const s = shape.offsetLeft(5);
    if (s === null) {
      return null;
    }
    const b = rsRewriteBounds(ctx, n, s);
    return b === null ? null : "impl " + b;
  }
  return rsRewriteNode(ctx, n, shape);
};

/** rewrite_assign_rhs. */
export const rsRewriteAssignRhs = (ctx: RsCtx, lhs: string, n: i32, kind: i32, shape: RsShape): string | null =>
  rsRewriteAssignRhsWith(ctx, lhs, n, kind, shape, RT_DEFAULT);

/** rewrite_assign_rhs_with. */
export const rsRewriteAssignRhsWith = (
  ctx: RsCtx,
  lhs: string,
  n: i32,
  kind: i32,
  shape: RsShape,
  tactics: i32,
): string | null => {
  const rhs = rewriteAssignRhsExpr(ctx, lhs, n, kind, shape, tactics);
  return rhs === null ? null : lhs + rhs;
};

/** rewrite_assign_rhs_expr. */
const rewriteAssignRhsExpr = (
  ctx: RsCtx,
  lhs: string,
  n: i32,
  kind: i32,
  shape: RsShape,
  tactics: i32,
): string | null => {
  const cfg = ctx.cfg;
  let llw = sub32(rsLastLineWidth(lhs, cfg.tabSpaces), rsHasByte(lhs, 10) ? shape.iw() : 0);
  if (llw < 0) {
    llw = 0;
  }
  const orig0 = shape.offsetLeft(add32(llw, 1));
  const orig = orig0 !== null ? orig0 : new RsShape(0, shape.bi, shape.al, add32(add32(shape.off, llw), 1));
  const k = rsFindLastUncommented(lhs, "=");
  const hasRhsComment = k >= 0 ? toI32(rsTrimEnd(lhs).length) > add32(k, 1) : false;
  const origRhs = rewriteRhsNode(ctx, n, kind, orig);
  return chooseRhs(ctx, n, kind, orig, origRhs, tactics, hasRhsComment);
};

/** rewrite_assign_rhs_with_comments; [lo, hi) is the span between lhs and rhs. */
export const rsRewriteAssignRhsWithComments = (
  ctx: RsCtx,
  lhs: string,
  n: i32,
  shape0: RsShape,
  kind: i32,
  tactics: i32,
  lo: i32,
  hi: i32,
  allowExtend: boolean,
): string | null => {
  const hasComment = rsContainsComment(ctx.snippet(lo, hi));
  let shape = shape0;
  if (hasComment) {
    const s1 = shape0.blockLeft(ctx.cfg.tabSpaces);
    if (s1 === null) {
      return null;
    }
    shape = s1;
  }
  const rhs = rewriteAssignRhsExpr(ctx, lhs, n, kind, shape, tactics);
  if (rhs === null) {
    return null;
  }
  if (hasComment) {
    return rsCombineStrsWithMissingComments(ctx, lhs, rsTrimStart(rhs), lo, hi, shape, allowExtend);
  }
  return lhs + rhs;
};

const chooseRhs = (
  ctx: RsCtx,
  n: i32,
  kind: i32,
  shape: RsShape,
  origRhs: string | null,
  tactics: i32,
  hasRhsComment: boolean,
): string | null => {
  const cfg = ctx.cfg;
  if (origRhs !== null && origRhs.length === 0) {
    return "";
  }
  if (origRhs !== null && !rsHasByte(origRhs, 10) && rsWidth(origRhs) <= shape.width) {
    return " " + origRhs;
  }
  let ns: RsShape | null = null;
  if (tactics === RT_FORCE_NEXT_LINE_WITHOUT_INDENT) {
    ns = shape.withMaxWidth(cfg).subWidth(shape.iw());
  } else {
    ns = rsShapeIndented(add32(shape.bi, cfg.tabSpaces), shape.al, cfg).subWidth(shape.rhsOverhead(cfg));
  }
  if (ns === null) {
    return null;
  }
  const newRhs = rewriteRhsNode(ctx, n, kind, ns);
  const newIndent = rsIndentStrNl(cfg, add32(shape.bi, cfg.tabSpaces), shape.al);
  const beforeSpace = hasRhsComment ? "" : " ";
  if (origRhs !== null && newRhs !== null) {
    if (!rsFilteredStrFits(newRhs, cfg.maxWidth, cfg.tabSpaces, ns)) {
      return beforeSpace + origRhs;
    }
    if (preferNextLine(origRhs, newRhs, tactics)) {
      return newIndent + newRhs;
    }
    return beforeSpace + origRhs;
  }
  if (origRhs === null && newRhs !== null) {
    return newIndent + newRhs;
  }
  if (origRhs === null && newRhs === null) {
    if (tactics === RT_ALLOW_OVERFLOW) {
      const r = rewriteRhsNode(ctx, n, kind, shape.infiniteWidth());
      return r === null ? null : beforeSpace + r;
    }
    return null;
  }
  if (origRhs !== null) {
    return beforeSpace + origRhs;
  }
  return null;
};

/** prefer_next_line. */
export const rsPreferNextLine = (orig: string, next: string, tactics: i32): boolean =>
  preferNextLine(orig, next, tactics);

const preferNextLine = (orig: string, next: string, tactics: i32): boolean =>
  tactics === RT_FORCE_NEXT_LINE_WITHOUT_INDENT ||
  !rsHasByte(next, 10) ||
  rsCountNewlines(orig) > add32(rsCountNewlines(next), 1) ||
  (rsFirstLineEndsWith(orig, 40) && !rsFirstLineEndsWith(next, 40)) ||
  (rsFirstLineEndsWith(orig, 123) && !rsFirstLineEndsWith(next, 123)) ||
  (rsFirstLineEndsWith(orig, 91) && !rsFirstLineEndsWith(next, 91));

// ---------------------------------------------------------------- ranges

/** lit_ends_in_dot (float_literal_trailing_zero is Preserve). */
export const rsLitEndsInDot = (ctx: RsCtx, e: i32): boolean => {
  const ast = ctx.ast;
  if (rsNKind(ast, e) !== N_EX_LIT) {
    return false;
  }
  const tok = rsND(ast, e);
  if (rsTokAt(ctx.f.t.kind, tok) !== 4) {
    return false;
  }
  const s = ctx.tokStr(tok);
  // No suffix: the symbol is the whole token.
  return rsTokAt(ctx.f.t.suf, tok) === rsTokAt(ctx.f.t.hi, tok) && s.endsWith(".");
};

const needsSpaceBeforeRange = (ctx: RsCtx, lhs: i32): boolean => {
  const ast = ctx.ast;
  const k = rsNKind(ast, lhs);
  if (k === N_EX_LIT) {
    return rsLitEndsInDot(ctx, lhs);
  }
  if (k === N_EX_UNARY) {
    return needsSpaceBeforeRange(ctx, rsNA(ast, lhs));
  }
  if (k === N_EX_BINARY) {
    return needsSpaceBeforeRange(ctx, rsNB(ast, lhs));
  }
  return false;
};

const needsSpaceAfterRange = (ast: RsAst, rhs: i32): boolean => rsNKind(ast, rhs) === N_EX_RANGE && rsNA(ast, rhs) < 0;

/** range.rs rewrite_range, for range expressions and (since rustfmt 1.10.0) range patterns. */
export const rsRewriteRange = (ctx: RsCtx, shape: RsShape, lhs: i32, rhs: i32, delim: string): string | null => {
  const ast = ctx.ast;
  const before = lhs >= 0 && needsSpaceBeforeRange(ctx, lhs) ? " " : "";
  const after = rhs >= 0 && needsSpaceAfterRange(ast, rhs) ? " " : "";
  const sp = before + delim + after;
  if (lhs >= 0 && rhs >= 0) {
    return rsRewritePair(ctx, lhs, rhs, new RsPairParts("", sp, ""), shape, SPB_FRONT);
  }
  if (rhs >= 0) {
    return rsRewriteUnaryPrefix(ctx, sp, rhs, shape);
  }
  if (lhs >= 0) {
    return rsRewriteUnarySuffix(ctx, sp, lhs, shape);
  }
  return delim;
};

// ---------------------------------------------------------------- statements

/** Stmt::rewrite / format_stmt for statement `s` (`isLast`: the last of its block). */
export const rsFormatStmt = (ctx: RsCtx, shape: RsShape, s: i32, isLast: boolean): string | null => {
  const ast = ctx.ast;
  const k = rsNKind(ast, s);
  let result: string | null = null;
  if (k === N_LOCAL) {
    result = rsRewriteLocal(ctx, s, shape);
  } else if (k === N_STMT_EXPR || k === N_STMT_SEMI) {
    const ex = rsNA(ast, s);
    const ek = rsNKind(ast, ex);
    let isLastExpr = false;
    if (isLast && k === N_STMT_EXPR) {
      isLastExpr = !(ek === N_EX_RET || ek === N_EX_CONTINUE || ek === N_EX_BREAK);
    }
    let suffix = "";
    if (k === N_STMT_SEMI) {
      if (ek === N_EX_WHILE || ek === N_EX_LOOP || ek === N_EX_FOR) {
        suffix = "";
      } else {
        suffix = ";";
      }
    }
    const exprType = ctx.cfg.styleEdition >= 2024 && isLastExpr ? EXPR_SUB : EXPR_STMT;
    const sh = shape.subWidth(toI32(suffix.length));
    if (sh === null) {
      return null;
    }
    const r = rsFormatExpr(ctx, ex, exprType, sh);
    result = r === null ? null : r + suffix;
  } else {
    return null;
  }
  if (result === null) {
    return null;
  }
  return rsRecoverCommentRemoved(ctx, result, stmtSpannedLo(ast, s), rsNHi(ast, s));
};

/** The Spanned lo of a statement. */
export const stmtSpannedLo = (ast: RsAst, s: i32): i32 => {
  const k = rsNKind(ast, s);
  if (k === N_STMT_EXPR || k === N_STMT_SEMI) {
    return rsLoWithAttrs(ast, rsNA(ast, s));
  }
  return rsLoWithAttrs(ast, s);
};

export const rsFormatStmtOfBlock = (ctx: RsCtx, b: i32, shape: RsShape): string | null =>
  rsFormatStmt(ctx, shape, ctx.ast.kid(b, 0), true);

export const rsIsBlockKind = (ast: RsAst, n: i32): boolean => rsNKind(ast, n) === N_BLOCK;
export const rsIsExFieldKind = (ast: RsAst, n: i32): boolean => rsNKind(ast, n) === N_EXFIELD;
export const rsIsAttrKind = (ast: RsAst, n: i32): boolean => rsNKind(ast, n) === N_ATTR;
export const rsExprListItemType = (it: RsListItem): string => it.inner();
