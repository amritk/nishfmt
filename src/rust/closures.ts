// Formatting closures.
//
// Ported from rustfmt 1.10.0 (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): closures.rs.

import {
  AT_INNER,
  BLK_UNSAFE,
  CL_ASYNC,
  CL_GEN,
  CL_CONST,
  CL_MOVE,
  CL_STATIC,
  CL_USE,
  N_BLOCK,
  N_EX_ADDR_OF,
  N_EX_ASSIGN,
  N_EX_ASSIGN_OP,
  N_EX_ASYNC,
  N_EX_BINARY,
  N_EX_BLOCK,
  N_EX_CALL,
  N_EX_CAST,
  N_EX_CLOSURE,
  N_EX_FIELD,
  N_EX_FOR,
  N_EX_IF,
  N_EX_INDEX,
  N_EX_LOOP,
  N_EX_MATCH,
  N_EX_RANGE,
  N_EX_STRUCT,
  N_EX_TRY,
  N_EX_TRY_BLOCK,
  N_EX_UNARY,
  N_EX_WHILE,
  N_STMT_EXPR,
  N_TY_INFER,
  RsAst,
  rsAstPut,
} from "./ast";
import { rsLastLineWidth } from "./comment";
import { RsCtx } from "./context";
import {
  rsBlockContainsComment,
  rsIsSimpleBlock,
  rsRewriteBlockWithVisitor,
  rsRewriteCond,
  rsRewriteExpr,
} from "./expr";
import { rsParamSpanLo, rsRewriteFnRetTy, rsRewriteParam } from "./items";
import {
  DLT_HORIZONTAL,
  LT_HORIZONTAL_VERTICAL,
  RsListFormatting,
  SEP_COMMA,
  rsDefinitiveTactic,
  rsItemizeList,
  rsWriteList,
} from "./lists";
import { RsShape, rsIndentStr } from "./shape";
import { rsHasByte, rsLines } from "./str";
import { rsRewriteBoundParams } from "./types";
import { rsExprHasAttrs, rsExprInnerBlock, rsLeftMostSubExpr } from "./utils";
import { add32, atI32, sub32 } from "../core/arr";

/** rewrite_closure for closure expr `e`. */
export const rsRewriteClosure = (ctx: RsCtx, e: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  const body = atI32(ast.a, e);
  const decl = atI32(ast.b, e);
  const fd = rewriteClosureFnDecl(ctx, e, body, shape);
  if (fd === null) {
    return null;
  }
  const prefix = fd.prefix;
  const bodyShape = shape.offsetLeft(fd.extraOffset);
  if (bodyShape === null) {
    return null;
  }
  if (atI32(ast.kind, body) === N_EX_BLOCK) {
    const block = atI32(ast.a, body);
    if (atI32(ast.ln, block) === 0 && !rsBlockContainsComment(ctx, block)) {
      const s = rsRewriteExpr(ctx, body, shape);
      return s === null ? null : prefix + " " + s;
    }
    let result: string | null = null;
    if (atI32(ast.a, decl) < 0 && !ctx.insideMacro) {
      result = tryRewriteWithoutBlock(ctx, body, prefix, shape, bodyShape);
    }
    if (result !== null) {
      return result;
    }
    const s = rsRewriteExpr(ctx, body, bodyShape);
    return s === null ? null : prefix + " " + s;
  }
  const r = rewriteClosureExpr(ctx, body, prefix, bodyShape);
  if (r !== null) {
    return r;
  }
  return rewriteClosureWithBlock(ctx, body, prefix, bodyShape);
};

const tryRewriteWithoutBlock = (
  ctx: RsCtx,
  expr0: i32,
  prefix: string,
  shape: RsShape,
  bodyShape: RsShape,
): string | null => {
  const expr = getInnerExpr(ctx, expr0, prefix);
  if (isBlockClosureForced(ctx, expr)) {
    return rewriteClosureWithBlock(ctx, expr, prefix, shape);
  }
  return rewriteClosureExpr(ctx, expr, prefix, bodyShape);
};

const getInnerExpr = (ctx: RsCtx, expr: i32, prefix: string): i32 => {
  const ast = ctx.ast;
  if (atI32(ast.kind, expr) === N_EX_BLOCK) {
    const block = atI32(ast.a, expr);
    if (!needsBlock(ctx, block, atI32(ast.d, expr), prefix)) {
      if (atI32(ast.ln, block) > 0) {
        const s = ast.kid(block, 0);
        if (atI32(ast.kind, s) === N_STMT_EXPR) {
          return getInnerExpr(ctx, atI32(ast.a, s), prefix);
        }
      }
    }
  }
  return expr;
};

const needsBlock = (ctx: RsCtx, block: i32, label: i32, prefix: string): boolean => {
  const ast = ctx.ast;
  let hasAttributes = false;
  if (atI32(ast.ln, block) > 0) {
    const s = ast.kid(block, 0);
    const k = atI32(ast.kind, s);
    const holder = k === N_STMT_EXPR || k === 154 ? atI32(ast.a, s) : k === 152 ? atI32(ast.a, s) : s;
    // get_attrs_from_stmt: an expression's attributes include its block's inner ones.
    hasAttributes = k === N_STMT_EXPR || k === 154 ? rsExprHasAttrs(ast, holder) : atI32(ast.atn, holder) > 0;
  }
  return (
    (atI32(ast.fl, block) & BLK_UNSAFE) !== 0 ||
    atI32(ast.ln, block) > 1 ||
    hasAttributes ||
    rsBlockContainsComment(ctx, block) ||
    rsHasByte(prefix, 10) ||
    label >= 0
  );
};

const vetoBlock = (ast: RsAst, e: i32): boolean => {
  const k = atI32(ast.kind, e);
  return (
    k === N_EX_CALL ||
    k === N_EX_BINARY ||
    k === N_EX_CAST ||
    k === N_EX_ASSIGN ||
    k === N_EX_ASSIGN_OP ||
    k === N_EX_FIELD ||
    k === N_EX_INDEX ||
    k === N_EX_RANGE ||
    k === N_EX_TRY
  );
};

const exprRequiresSemiToBeStmt = (ast: RsAst, e: i32): boolean => {
  const k = atI32(ast.kind, e);
  return !(
    k === N_EX_IF ||
    k === N_EX_MATCH ||
    k === N_EX_BLOCK ||
    k === N_EX_WHILE ||
    k === N_EX_LOOP ||
    k === N_EX_FOR ||
    k === N_EX_TRY_BLOCK
  );
};

/** A block `{ body }` made at rewrite time, as rustfmt does. */
const syntheticBlock = (ast: RsAst, body: i32, lo: i32, hi: i32): i32 => {
  const s = ast.add(N_STMT_EXPR, atI32(ast.lo, body));
  rsAstPut(ast.hi, s, atI32(ast.hi, body));
  rsAstPut(ast.a, s, body);
  const b = ast.add(N_BLOCK, lo);
  rsAstPut(ast.hi, b, hi);
  const kids: i32[] = [s];
  rsAstPut(ast.ls, b, ast.addKids(kids, 0, 1));
  rsAstPut(ast.ln, b, 1);
  return b;
};

/** Whether rustc's `attrs` of expression `e` hold an inner attribute: its block's, or its own (a match's). */
const hasInnerAttr = (ast: RsAst, e: i32): boolean => {
  const blk = rsExprInnerBlock(ast, e);
  const owners = blk >= 0 ? [e, blk] : [e];
  for (const n of owners) {
    for (let i = 0; i < atI32(ast.atn, n); i++) {
      if ((atI32(ast.fl, ast.attr(n, i)) & AT_INNER) !== 0) {
        return true;
      }
    }
  }
  return false;
};

const rewriteClosureWithBlock = (ctx: RsCtx, body: i32, prefix: string, shape: RsShape): string | null => {
  const ast = ctx.ast;
  const leftMost = rsLeftMostSubExpr(ast, body);
  if (vetoBlock(ast, body) && !exprRequiresSemiToBeStmt(ast, leftMost)) {
    return null;
  }
  // The synthetic block is visited with `body.attrs` as its inner
  // attributes, and in rustc a block-like expression's attrs hold its
  // block's inner ones (`while c { #![a] }`): visit_attrs pushes those, which
  // lie inside the body, and the body's statement then asks for an inverted
  // missed span, a panic (rustfmt #6209).
  if (hasInnerAttr(ast, body)) {
    ctx.f.broken = true;
    ctx.f.why = "a closure body with inner attributes";
    return null;
  }
  let lo = atI32(ast.lo, body);
  for (let i = 0; i < atI32(ast.atn, body); i++) {
    const a = ast.attr(body, i);
    if ((atI32(ast.fl, a) & AT_INNER) === 0) {
      lo = atI32(ast.lo, a);
      break;
    }
  }
  const block = syntheticBlock(ast, body, lo, atI32(ast.hi, body));
  const s = rsRewriteBlockWithVisitor(ctx, "", block, false, -1, shape, false);
  if (s === null) {
    return null;
  }
  return prefix + " " + s;
};

const allowMultiLine = (ast: RsAst, e: i32): boolean => {
  const k = atI32(ast.kind, e);
  if (
    k === N_EX_MATCH ||
    k === N_EX_ASYNC ||
    k === N_EX_BLOCK ||
    k === N_EX_TRY_BLOCK ||
    k === N_EX_LOOP ||
    k === N_EX_STRUCT
  ) {
    return true;
  }
  if (k === N_EX_ADDR_OF || k === N_EX_TRY || k === N_EX_UNARY || k === N_EX_CAST) {
    return allowMultiLine(ast, atI32(ast.a, e));
  }
  return false;
};

const rewriteClosureExpr = (ctx: RsCtx, expr: i32, prefix: string, shape: RsShape): string | null => {
  const veto = !allowMultiLine(ctx.ast, expr) && !ctx.insideMacro;
  const rw = rsRewriteExpr(ctx, expr, shape);
  if (rw === null) {
    return null;
  }
  if (veto && rsHasByte(rw, 10)) {
    return null;
  }
  return prefix + " " + rw;
};

class FnDecl {
  prefix: string;
  extraOffset: i32;
  constructor(prefix: string, extraOffset: i32) {
    this.prefix = prefix;
    this.extraOffset = extraOffset;
  }
}

const paramSpanHi = (ctx: RsCtx, p: i32): i32 => {
  const ast = ctx.ast;
  const ty = atI32(ast.b, p);
  if (atI32(ast.kind, ty) === N_TY_INFER) {
    if (ctx.snippet(atI32(ast.lo, ty), atI32(ast.hi, ty)) === "_") {
      return atI32(ast.hi, ty);
    }
    if (atI32(ast.a, p) >= 0) {
      return atI32(ast.hi, atI32(ast.a, p));
    }
  }
  return atI32(ast.hi, ty);
};

const rewriteClosureFnDecl = (ctx: RsCtx, e: i32, body: i32, shape: RsShape): FnDecl | null => {
  const ast = ctx.ast;
  const cfg = ctx.cfg;
  const decl = atI32(ast.b, e);
  let binder = "";
  const bp = atI32(ast.c, e);
  if (bp >= 0) {
    if (atI32(ast.ln, bp) === 0) {
      binder = "for<> ";
    } else {
      const ls = rsRewriteBoundParams(ctx, shape, bp);
      if (ls === null) {
        return null;
      }
      binder = `for<${ls}> `;
    }
  }
  const f = atI32(ast.fl, e);
  const const_ = (f & CL_CONST) !== 0 ? "const " : "";
  const immovable = (f & CL_STATIC) !== 0 ? "static " : "";
  const coro =
    (f & CL_GEN) === 0 ? ((f & CL_ASYNC) !== 0 ? "async " : "") : (f & CL_ASYNC) !== 0 ? "async gen " : "gen ";
  // CaptureBy: `move `, `use ` (ergonomic clones), or none.
  const capture = (f & CL_MOVE) !== 0 ? "move " : (f & CL_USE) !== 0 ? "use " : "";
  const offset = add32(
    add32(add32(add32(toI32(binder.length), toI32(const_.length)), toI32(immovable.length)), toI32(coro.length)),
    toI32(capture.length),
  );
  const ns0 = shape.shrinkLeft(offset);
  if (ns0 === null) {
    return null;
  }
  const nestedShape = ns0.subWidth(4);
  if (nestedShape === null) {
    return null;
  }
  const pbi = nestedShape.bi;
  const pal = add32(nestedShape.al, 1);
  const ps0 = nestedShape.offsetLeft(1);
  if (ps0 === null) {
    return null;
  }
  let paramShape = ps0.visualIndent(0);
  let retStr = "";
  if (atI32(ast.a, decl) >= 0) {
    const r = rsRewriteFnRetTy(ctx, decl, paramShape);
    if (r === null) {
      return null;
    }
    retStr = r;
  }
  const lo = atI32(ast.lo, e);
  const hi = atI32(ast.hi, e);
  const n = atI32(ast.ln, decl);
  const ps = paramShape;
  const items = rsItemizeList(
    ctx,
    n,
    "|",
    ",",
    (i: i32): i32 => rsParamSpanLo(ast, ast.kid(decl, i)),
    (i: i32): i32 => paramSpanHi(ctx, ast.kid(decl, i)),
    (i: i32): string | null => rsRewriteParam(ctx, ast.kid(decl, i), ps),
    ctx.spanAfter(lo, hi, "|"),
    atI32(ast.lo, body),
    false,
  );
  let hb = sub32(nestedShape.width, add32(toI32(retStr.length), 1));
  if (hb < 0) {
    hb = 0;
  }
  const tactic = rsDefinitiveTactic(items, LT_HORIZONTAL_VERTICAL, SEP_COMMA, hb);
  if (tactic === DLT_HORIZONTAL) {
    const s = paramShape.subWidth(add32(toI32(retStr.length), 1));
    if (s === null) {
      return null;
    }
    paramShape = s;
  }
  const fmt = new RsListFormatting(paramShape, cfg);
  fmt.tactic = tactic;
  fmt.preserveNewline = true;
  const listStr = rsWriteList(items, fmt);
  if (listStr === null) {
    return null;
  }
  let prefix = `${binder}${const_}${immovable}${coro}${capture}|${listStr}|`;
  if (retStr.length !== 0) {
    if (rsHasByte(prefix, 10)) {
      prefix = prefix + "\n" + rsIndentStr(cfg, pbi, pal);
    } else {
      prefix = prefix + " ";
    }
    prefix = prefix + retStr;
  }
  return new FnDecl(prefix, add32(rsLastLineWidth(prefix, cfg.tabSpaces), 1));
};

/** rewrite_last_closure. */
export const rsRewriteLastClosure = (ctx: RsCtx, e: i32, shape: RsShape): string | null => {
  const ast = ctx.ast;
  if (atI32(ast.kind, e) !== N_EX_CLOSURE) {
    return null;
  }
  let body = atI32(ast.a, e);
  if (atI32(ast.kind, body) === N_EX_BLOCK) {
    const block = atI32(ast.a, body);
    if (
      (atI32(ast.fl, block) & BLK_UNSAFE) === 0 &&
      !ctx.insideMacro &&
      rsIsSimpleBlock(ctx, block, true) &&
      atI32(ast.atn, body) === 0 &&
      atI32(ast.d, body) < 0
    ) {
      const s = ast.kid(block, 0);
      if (atI32(ast.kind, s) === N_STMT_EXPR) {
        body = atI32(ast.a, s);
      }
    }
  }
  const fd = rewriteClosureFnDecl(ctx, e, body, shape);
  if (fd === null) {
    return null;
  }
  const prefix = fd.prefix;
  if (rsHasByte(prefix, 10)) {
    return null;
  }
  const bodyShape = shape.offsetLeft(fd.extraOffset);
  if (bodyShape === null) {
    return null;
  }
  if (isBlockClosureForced(ctx, body)) {
    const bs = rewriteClosureWithBlock(ctx, body, prefix, bodyShape);
    if (bs === null) {
      return null;
    }
    if (atI32(ast.a, atI32(ast.b, e)) < 0 && rsLines(bs).length <= 7) {
      const sl = rewriteClosureExpr(ctx, body, prefix, shape);
      if (sl !== null && !rsHasByte(sl, 10)) {
        return sl;
      }
    }
    return bs;
  }
  const cond = rsRewriteCond(ctx, body, bodyShape);
  const multi = cond !== null && (rsHasByte(cond, 10) || toI32(cond.length) > bodyShape.width);
  if (multi) {
    return rewriteClosureWithBlock(ctx, body, prefix, bodyShape);
  }
  return rsRewriteExpr(ctx, e, shape);
};

/** args_have_many_closure. */
export const rsArgsHaveManyClosure = (ctx: RsCtx, oc: i32, items: i32[]): boolean => {
  const ast = ctx.ast;
  let n = 0;
  for (const it of items) {
    // Two settle the answer.
    if (atI32(ast.kind, it) === N_EX_CLOSURE && n < 2) {
      n++;
    }
  }
  return oc >= 0 && n > 1;
};

const isBlockClosureForced = (ctx: RsCtx, e: i32): boolean => {
  if (ctx.insideMacro) {
    return false;
  }
  return forcedInner(ctx.ast, e, ctx.cfg.styleEdition);
};

const forcedInner = (ast: RsAst, e: i32, styleEdition: i32): boolean => {
  const k = atI32(ast.kind, e);
  if (k === N_EX_IF || k === N_EX_WHILE || k === N_EX_FOR) {
    return true;
  }
  if (k === N_EX_LOOP && styleEdition >= 2024) {
    return true;
  }
  if (k === N_EX_ADDR_OF || k === N_EX_TRY || k === N_EX_UNARY || k === N_EX_CAST) {
    return forcedInner(ast, atI32(ast.a, e), styleEdition);
  }
  return false;
};
