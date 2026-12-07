// SwiftFormat's SwiftUI rules: redundantEmptyView.
//
// Ported from SwiftFormat 0.64.7 (MIT License, Copyright (c) 2016 Nick
// Lockwood).

import {
  swDeclKeywordIndex,
  swParseConformances,
  swParseDeclarations,
  swReleaseDecls,
  swStringExcludingLinebreaksAndComments,
} from "./decl";
import { swIsInsideProtocol, swParseExpressionEnd, swParsePropertyDeclaration } from "./expr";
import { SwDecl, SwFormatter } from "./formatter";
import { swParseFunctionDeclaration } from "./funcdecl";
import { swStartOfModifiers } from "./modifiers";
import { swEndOfScope } from "./parsing";
import { swCollectRecursive, swParentType } from "./rules_acl";
import { swIsSingleExpression, swStartOfBody } from "./rules_return";
import { swIsInResultBuilder } from "./rules_simple";
import {
  SW_DELIM,
  SW_END,
  SW_IDENT,
  SW_KEYWORD,
  SW_LINEBREAK,
  SW_OP_INFIX,
  SW_SPACE,
  SW_START,
  SW_T_NON_SPACE,
  SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK,
  SwTok,
} from "./token";

// Token indices, token counts and line numbers stay below the token count, far from the
// i32 limits, so a sum or difference of them the prover cannot bound is written
// `toI32(toU32(a) + b)`: wrapping u32 arithmetic, exact for such values.

export const swAllSpaceOrLinebreak = (f: SwFormatter, lo: i32, hi: i32): boolean => {
  for (let j = lo; j < hi; j++) {
    if (f.k(j) !== SW_SPACE && f.k(j) !== SW_LINEBREAK) {
      return false;
    }
  }
  return true;
};

/** expressionIsEmptyView(in:). */
const swExpressionIsEmptyView = (f: SwFormatter, lo: i32, hi: i32): boolean => {
  let ev = lo;
  if (f.tok(ev, SW_IDENT, "SwiftUI")) {
    const d = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, ev);
    if (d < 0 || !f.op(d, ".", SW_OP_INFIX)) {
      return false;
    }
    const n = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, d);
    if (n < 0 || !f.tok(n, SW_IDENT, "EmptyView")) {
      return false;
    }
    ev = n;
  }
  if (!f.tok(ev, SW_IDENT, "EmptyView")) {
    return false;
  }
  const sa = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, ev);
  if (sa < 0 || !f.tok(sa, SW_START, "(")) {
    return false;
  }
  const ea = swEndOfScope(f, sa);
  return (
    ea === hi &&
    swAllSpaceOrLinebreak(f, toI32(toU32(ev) + 1), sa) &&
    swAllSpaceOrLinebreak(f, toI32(toU32(sa) + 1), ea)
  );
};

/** redundantEmptyViewElseRange(at:) as its upper bound (the range starts after the previous `}`), or -1. */
const swRedundantEmptyViewElseEnd = (f: SwFormatter, elseIndex: i32): i32 => {
  if (
    !swIsInResultBuilder(f, elseIndex) ||
    f.nextIs(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, elseIndex, SW_KEYWORD, "if")
  ) {
    return -1;
  }
  const p = f.indexBefore(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, elseIndex);
  if (p < 0 || !f.tok(p, SW_END, "}") || !swAllSpaceOrLinebreak(f, toI32(toU32(p) + 1), elseIndex)) {
    return -1;
  }
  const sb = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, elseIndex);
  if (sb < 0 || !f.tok(sb, SW_START, "{") || !swAllSpaceOrLinebreak(f, toI32(toU32(elseIndex) + 1), sb)) {
    return -1;
  }
  const eb = swEndOfScope(f, sb);
  const first = eb >= 0 ? f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, sb) : -1;
  const ee = first >= 0 ? swParseExpressionEnd(f, first) : -1;
  if (ee < 0 || f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, ee) !== eb) {
    return -1;
  }
  if (
    !swAllSpaceOrLinebreak(f, toI32(toU32(sb) + 1), first) ||
    !swAllSpaceOrLinebreak(f, toI32(toU32(ee) + 1), eb) ||
    !swExpressionIsEmptyView(f, first, ee)
  ) {
    return -1;
  }
  return eb;
};

/** redundantEmptyView. */
export const swRuleRedundantEmptyView = (f: SwFormatter): void => {
  for (let i = f.enumStart(); i >= 0; i = f.enumNext()) {
    if (!f.kw(i, "else")) {
      continue;
    }
    const e = swRedundantEmptyViewElseEnd(f, i);
    if (e >= 0) {
      const p = f.indexBefore(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, i);
      // `else { EmptyView() }` goes on purpose with the comments in it, which can only be in
      // the expression (swRedundantEmptyViewElseEnd); those between the `if` body's `}` and
      // `else` are not provably its own and stay.
      f.dropTokens(i, toI32(toU32(e) + 1));
      f.removeCode(toI32(toU32(p) + 1), i);
    }
  }
};

/** Whether the type conforms to `name` (isViewType / isViewModifierType). */
const swTypeConformsTo = (f: SwFormatter, t: SwDecl | null, name: string): boolean => {
  if (t === null) {
    return false;
  }
  const c = swParseConformances(f, swDeclKeywordIndex(f, t));
  const starts = c.starts;
  const ends = c.ends;
  for (let q = 0; q < starts.length && q < ends.length; q++) {
    // A token index: the u32 sum is exact.
    if (swStringExcludingLinebreaksAndComments(f, starts[q], toI32(toU32(ends[q]) + 1)) === name) {
      return true;
    }
  }
  return false;
};

/** scopeBodyIsSingleExpression(at:) with nothing else allowed. */
const swScopeBodyIsPlainExpression = (f: SwFormatter, sos: i32): boolean => {
  const e = swEndOfScope(f, sos);
  return e >= 0 && swIsSingleExpression(f, toI32(toU32(swStartOfBody(f, sos)) + 1), e, false);
};

/** parseGroupCall(startingAt:) as [groupEnd, closureStart], or []. */
const swParseGroupCall = (f: SwFormatter, groupIndex: i32): i32[] => {
  const n = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, groupIndex);
  if (n < 0) {
    return [];
  }
  if (f.tok(n, SW_START, "{")) {
    const e = swEndOfScope(f, n);
    return e >= 0 ? [e, n] : [];
  }
  if (f.tok(n, SW_START, "(")) {
    const ep = swEndOfScope(f, n);
    if (ep < 0) {
      return [];
    }
    const ap = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, ep);
    if (ap >= 0 && f.tok(ap, SW_START, "{")) {
      const ec = swEndOfScope(f, ap);
      if (ec >= 0 && f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, n) === ep) {
        return [ec, ap];
      }
    }
    const cl = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, n);
    if (cl >= 0 && f.tok(cl, SW_IDENT, "content")) {
      const colon = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, cl);
      if (colon >= 0 && f.tok(colon, SW_DELIM, ":")) {
        const cs = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, colon);
        if (cs >= 0 && f.tok(cs, SW_START, "{")) {
          return [ep, cs];
        }
      }
    }
  }
  return [];
};

/** redundantSwiftUIGroup. */
export const swRuleRedundantSwiftUIGroup = (f: SwFormatter): void => {
  const decls = swParseDeclarations(f);
  const all: SwDecl[] = [];
  swCollectRecursive(decls, all);
  for (const d of all) {
    const kw = swDeclKeywordIndex(f, d);
    let bodyLo = -1;
    let bodyHi = -1;
    let isBodyMember = false;
    const pt = swParentType(d);
    const isView = swTypeConformsTo(f, pt, "View");
    const isViewModifier = swTypeConformsTo(f, pt, "ViewModifier");
    if (d.keyword === "var" || d.keyword === "let") {
      const p = swParsePropertyDeclaration(f, kw);
      if (p === null) {
        continue;
      }
      bodyLo = p.bodyStart;
      bodyHi = p.bodyEnd;
      isBodyMember = p.identifier === "body" && isView;
    } else if (d.keyword === "func") {
      const fd = swParseFunctionDeclaration(f, kw);
      if (fd === null) {
        continue;
      }
      bodyLo = fd.bodyStart;
      bodyHi = fd.bodyEnd;
      isBodyMember = fd.hasName && fd.name === "body" && isViewModifier;
    } else {
      continue;
    }
    if (bodyLo < 0 || !(isView || isViewModifier)) {
      continue;
    }
    // topLevelRedundantGroup(in:)
    const first = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, bodyLo);
    if (first < 0 || first >= bodyHi || !f.tok(first, SW_IDENT, "Group")) {
      continue;
    }
    // gc is [] or [group end, closure start].
    const gc = swParseGroupCall(f, first);
    if (gc.length < 2) {
      continue;
    }
    const groupEnd = gc[0];
    const closureStart = gc[1];
    const ce = swEndOfScope(f, closureStart);
    if (ce < 0 || toI32(toU32(closureStart) + 1) >= ce) {
      continue;
    }
    const ft = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, closureStart);
    const lt = f.indexBefore(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, ce);
    if (ft < 0 || lt < 0 || ft > lt) {
      continue;
    }
    if (f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, groupEnd) !== bodyHi) {
      if (!swScopeBodyIsPlainExpression(f, bodyLo) || !swScopeBodyIsPlainExpression(f, closureStart)) {
        continue;
      }
    }
    let hasViewBuilder = false;
    const som = swStartOfModifiers(f, kw, true);
    for (let j = som; j < kw; j++) {
      if (f.s(j) === "@ViewBuilder" || f.s(j) === "@ContentBuilder") {
        hasViewBuilder = true;
      }
    }
    const needsViewBuilder = !isBodyMember && !swScopeBodyIsPlainExpression(f, closureStart);
    const addAt = needsViewBuilder && !hasViewBuilder ? som : -1;
    // SwiftFormat writes the closure's body from its first token to its last and drops the
    // comments around them, before the body's first token and after its last, and in the
    // `Group` call before its `{`. The Group goes; nishfmt keeps those comments (removeCode's
    // layout), which may as well be the body's as the Group's.
    const afterLast = toI32(toU32(lt) + 1);
    const afterGroup = toI32(toU32(groupEnd) + 1);
    const bodyTokens: SwTok[] = f.hasCommentIn(first, ft) ? f.codeKeep(first, ft) : [];
    for (const t of f.slice(ft, afterLast)) {
      bodyTokens.push(t);
    }
    if (f.hasCommentIn(afterLast, afterGroup)) {
      for (const t of f.codeKeep(afterLast, afterGroup)) {
        bodyTokens.push(t);
      }
    }
    f.removeTokens(first, afterGroup);
    f.insertToks(bodyTokens, first);
    if (addAt >= 0) {
      const indent = f.currentIndentForLine(addAt);
      const toks: SwTok[] = [
        new SwTok(SW_KEYWORD, "@ViewBuilder", 0),
        new SwTok(SW_LINEBREAK, "\n", f.linebreakLine(addAt)),
      ];
      if (indent.length !== 0) {
        toks.push(new SwTok(SW_SPACE, indent, 0));
      }
      f.insertToks(toks, addAt);
    }
  }
  swReleaseDecls(f, decls);
};

/** removeViewBuilderAttribute(at:). */
const swRemoveViewBuilderAttribute = (f: SwFormatter, a: i32): void => {
  let startIndex = a;
  let endIndex = a;
  const hasLeadingSpace = a > 0 && f.k(a - 1) === SW_SPACE;
  const leadingSpaceIsAfterAttribute = hasLeadingSpace && a > 1 && f.k(a - 2) !== SW_LINEBREAK;
  const nn = f.indexAfter(SW_T_NON_SPACE, a);
  const hasTrailingLinebreak = nn >= 0 && f.k(nn) === SW_LINEBREAK;
  const hasTrailingSpace = toI32(toU32(a) + 1) < f.count() && f.k(toI32(toU32(a) + 1)) === SW_SPACE;
  if (leadingSpaceIsAfterAttribute) {
    startIndex = toI32(toU32(a) - 1);
  } else if (hasTrailingLinebreak) {
    endIndex = nn;
    if (hasLeadingSpace && a > 1 && f.k(a - 2) === SW_LINEBREAK) {
      startIndex = a - 1;
    }
  } else if (hasTrailingSpace) {
    endIndex = toI32(toU32(a) + 1);
  }
  f.removeTokens(startIndex, toI32(toU32(endIndex) + 1));
};

/** contentBuilder (contentBuilder implicit, preferContentBuilder off). */
export const swRuleContentBuilder = (f: SwFormatter): void => {
  const decls = swParseDeclarations(f);
  const all: SwDecl[] = [];
  swCollectRecursive(decls, all);
  const toRemove: i32[] = [];
  for (const d of all) {
    const kw = swDeclKeywordIndex(f, d);
    let vb = -1;
    for (let j = swStartOfModifiers(f, kw, true); j < kw; j++) {
      if (f.s(j) === "@ViewBuilder" || f.s(j) === "@ContentBuilder") {
        vb = j;
        break;
      }
    }
    if (vb < 0 || swIsInsideProtocol(f, kw)) {
      continue;
    }
    let bodyLo = -1;
    let isBodyMember = false;
    if (d.keyword === "var" || d.keyword === "let") {
      const p = swParsePropertyDeclaration(f, kw);
      if (p === null) {
        continue;
      }
      bodyLo = p.bodyStart;
      isBodyMember = p.identifier === "body" && swTypeConformsTo(f, swParentType(d), "View");
    } else if (d.keyword === "func") {
      const fd = swParseFunctionDeclaration(f, kw);
      if (fd === null) {
        continue;
      }
      bodyLo = fd.bodyStart;
      isBodyMember = fd.hasName && fd.name === "body" && swTypeConformsTo(f, swParentType(d), "ViewModifier");
    } else {
      continue;
    }
    if (bodyLo < 0) {
      continue;
    }
    let redundant = isBodyMember;
    if (!redundant) {
      const e = swEndOfScope(f, bodyLo);
      redundant = e >= 0 && swIsSingleExpression(f, toI32(toU32(swStartOfBody(f, bodyLo)) + 1), e, true);
    }
    if (redundant) {
      toRemove.push(vb);
    }
  }
  swReleaseDecls(f, decls);
  for (let q = toI32(toRemove.length) - 1; q >= 0 && q < toRemove.length; q--) {
    swRemoveViewBuilderAttribute(f, toRemove[q]);
  }
};
