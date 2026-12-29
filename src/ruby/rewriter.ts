// Parser::Source::TreeRewriter with the policy RuboCop's Corrector sets:
// different replacements, swallowed insertions and crossing insertions are
// clobbering; crossing deletions are accepted. Ranges are code point offsets.
// A clobbering change leaves the rewriter as it was and returns false (the
// Ruby raises Parser::ClobberingError).
//
// Ported from the parser gem 3.3.13.0 (MIT License, Copyright (c) 2013-2024
// parser contributors).

import { add32, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { rbText } from "./lexer";

/** One node of the action tree; never changed once made. */
export class RbAction {
  s: i32;
  e: i32;
  before: string;
  hasRepl: boolean;
  repl: string;
  after: string;
  children: RbAction[];

  constructor(s: i32, e: i32, before: string, hasRepl: boolean, repl: string, after: string, children: RbAction[]) {
    this.s = s;
    this.e = e;
    this.before = before;
    this.hasRepl = hasRepl;
    this.repl = repl;
    this.after = after;
    this.children = children;
  }

  empty(): boolean {
    return (
      this.before.length === 0 &&
      this.after.length === 0 &&
      this.children.length === 0 &&
      (!this.hasRepl || (this.repl.length === 0 && this.s === this.e))
    );
  }

  insertion(): boolean {
    return this.before.length > 0 || this.after.length > 0 || (this.hasRepl && this.repl.length > 0);
  }
}

/** The outcome of an action-tree operation: the new action, or clobbering. */
class RbCombined {
  ok: boolean;
  action: RbAction;

  constructor(ok: boolean, action: RbAction) {
    this.ok = ok;
    this.action = action;
  }
}

const rbFail = (): RbCombined => new RbCombined(false, new RbAction(0, 0, "", false, "", "", []));
const rbOk = (a: RbAction): RbCombined => new RbCombined(true, a);

/** A copy of `a` with other fields (Action#with); clobbers when a replacement swallows an insertion. */
const rbWith = (
  a: RbAction,
  s: i32,
  e: i32,
  children: RbAction[],
  before: string,
  hasRepl: boolean,
  repl: string,
  after: string,
): RbCombined => {
  let kids = children;
  if (hasRepl) {
    for (const c of children) {
      if (c.insertion()) {
        return rbFail();
      }
    }
    const none: RbAction[] = [];
    kids = none;
  }
  return rbOk(new RbAction(s, e, before, hasRepl, repl, after, kids));
};

const rbWithChildren = (a: RbAction, children: RbAction[]): RbCombined =>
  rbWith(a, a.s, a.e, children, a.before, a.hasRepl, a.repl, a.after);

const rbCombine = (self: RbAction, action: RbAction): RbCombined => {
  if (action.empty()) {
    return rbOk(self);
  }
  return rbDoCombine(self, action);
};

const rbDoCombine = (self: RbAction, action: RbAction): RbCombined => {
  if (action.s === self.s && action.e === self.e) {
    return rbMerge(self, action);
  }
  return rbPlace(self, action);
};

const rbMerge = (self: RbAction, action: RbAction): RbCombined => {
  if (self.hasRepl && action.hasRepl && self.repl !== action.repl) {
    return rbFail();
  }
  const hasRepl = action.hasRepl || self.hasRepl;
  const repl = action.hasRepl ? action.repl : self.repl;
  const r = rbWith(
    self,
    self.s,
    self.e,
    self.children,
    action.before + self.before,
    hasRepl,
    repl,
    self.after + action.after,
  );
  if (!r.ok) {
    return r;
  }
  return rbCombineChildren(r.action, action.children);
};

const rbCombineChildren = (self: RbAction, more: RbAction[]): RbCombined => {
  let parent = self;
  for (const c of more) {
    const r = rbPlace(parent, c);
    if (!r.ok) {
      return r;
    }
    parent = r.action;
  }
  return rbOk(parent);
};

/** (from...size).bsearch: the first index whose child satisfies the test, or size. */
const rbFirstEndAfter = (kids: RbAction[], from: i32, pos: i32): i32 => {
  let lo = from;
  let hi = toI32(kids.length);
  // `from` is an index of `kids`, so `0 <= lo <= hi <= kids.length` throughout.
  while (lo >= 0 && hi >= 0 && lo < hi) {
    // Both are non-negative, so the u32 sum is the true one.
    const mid = toI32((toU32(lo) + toU32(hi)) >> 1);
    if (mid < 0 || mid >= kids.length) {
      fault();
      return lo;
    }
    if (kids[mid].e > pos) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return lo;
};

const rbFirstStartFrom = (kids: RbAction[], from: i32, pos: i32): i32 => {
  let lo = from;
  let hi = toI32(kids.length);
  // As in rbFirstEndAfter.
  while (lo >= 0 && hi >= 0 && lo < hi) {
    const mid = toI32((toU32(lo) + toU32(hi)) >> 1);
    if (mid < 0 || mid >= kids.length) {
      fault();
      return lo;
    }
    if (kids[mid].s >= pos) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return lo;
};

const rbCmp = (a: i32, b: i32): i32 => (a < b ? -1 : a > b ? 1 : 0);

const rbSlice = (kids: RbAction[], a: i32, b: i32): RbAction[] => {
  const out: RbAction[] = [];
  if (a < b && (a < 0 || b > kids.length)) {
    fault();
    return out;
  }
  for (let i = a; i >= 0 && i < b && i < kids.length; i++) {
    out.push(kids[i]);
  }
  return out;
};

const rbPlace = (self: RbAction, action: RbAction): RbCombined => {
  const kids = self.children;
  const n = toI32(kids.length);
  let left = rbFirstEndAfter(kids, 0, action.s);
  // Both searches answer an index in [their start, n].
  if (left < 0 || left > n) {
    fault();
    return rbFail();
  }
  const start = left === 0 ? 0 : left - 1;
  let right = rbFirstStartFrom(kids, start, action.e);
  if (right < 0 || right > n) {
    fault();
    return rbFail();
  }
  const center = right - left;
  let parent: RbAction | null = null;
  let hasChild = false;
  let contained: RbAction[] = [];
  const fusible: RbAction[] = [];
  if (center === 0) {
    // neither parent nor children
  } else if (center === -1) {
    // `right` is `left - 1`: the two swap past each other.
    right = left;
    left -= 1;
    if (left < 0 || left >= kids.length) {
      fault();
      return rbFail();
    }
    parent = kids[left];
  } else {
    // Here `left < right`: `right` is at least `left - 1`, and center is neither 0 nor -1.
    if (left < 0 || left >= kids.length || right < 1 || right > kids.length) {
      fault();
      return rbFail();
    }
    const kl = kids[left];
    const kr = kids[right - 1];
    const ol = rbCmp(kl.s, action.s);
    const or = rbCmp(kr.e, action.e);
    if (center === 1 && ol <= 0 && or >= 0) {
      parent = kl;
    } else {
      hasChild = true;
      let a = left;
      let b = right;
      if (ol < 0) {
        fusible.push(kl);
        a++;
      }
      if (or > 0) {
        fusible.push(kr);
        b--;
      }
      contained = rbSlice(kids, a, b);
      for (const c of fusible) {
        if (action.insertion() || c.insertion()) {
          // crossing_insertions
          return rbFail();
        }
      }
    }
  }
  const sibL = rbSlice(kids, 0, left);
  const sibR = rbSlice(kids, right, n);
  if (fusible.length > 0) {
    // fuse_deletions
    const others: RbAction[] = [];
    for (const c of sibL) {
      others.push(c);
    }
    for (const c of contained) {
      others.push(c);
    }
    for (const c of sibR) {
      others.push(c);
    }
    const without = rbWithChildren(self, others);
    if (!without.ok) {
      return without;
    }
    let fs = action.s;
    let fe = action.e;
    for (const c of fusible) {
      fs = c.s < fs ? c.s : fs;
      fe = c.e > fe ? c.e : fe;
    }
    const fused = rbWith(action, fs, fe, action.children, action.before, action.hasRepl, action.repl, action.after);
    if (!fused.ok) {
      return fused;
    }
    return rbDoCombine(without.action, fused.action);
  }
  let extra: RbAction = action;
  if (parent !== null) {
    const r = rbDoCombine(parent, action);
    if (!r.ok) {
      return r;
    }
    extra = r.action;
  } else if (hasChild) {
    const r = rbWithChildren(action, contained);
    if (!r.ok) {
      return r;
    }
    const r2 = rbCombineChildren(r.action, action.children);
    if (!r2.ok) {
      return r2;
    }
    extra = r2.action;
  }
  const all: RbAction[] = [];
  for (const c of sibL) {
    all.push(c);
  }
  all.push(extra);
  for (const c of sibR) {
    all.push(c);
  }
  return rbWithChildren(self, all);
};

/** ordered_replacements, appended to the three lists. */
const rbOrdered = (a: RbAction, rs: i32[], re: i32[], rt: string[]): void => {
  if (a.before.length > 0) {
    rs.push(a.s);
    re.push(a.s);
    rt.push(a.before);
  }
  if (a.hasRepl) {
    rs.push(a.s);
    re.push(a.e);
    rt.push(a.repl);
  }
  for (const c of a.children) {
    rbOrdered(c, rs, re, rt);
  }
  if (a.after.length > 0) {
    rs.push(a.e);
    re.push(a.e);
    rt.push(a.after);
  }
};

/**
 * Whether placing `a` among the sorted `kids` of an action appends it:
 * rbPlace's left and right searches both answer kids.length, so `a` has no
 * parent or child there and nothing fuses (the last child ends at or before
 * a.s and starts before a.e).
 */
const rbAppends = (kids: RbAction[], a: RbAction): boolean => {
  const k = toI32(kids.length) - 1;
  if (k < 0) {
    return true;
  }
  if (k >= kids.length) {
    return false;
  }
  const last = kids[k];
  return last.e <= a.s && last.s < a.e;
};

/** Whether each of `more` (sorted siblings) appends after the one before it, the first after `kids`. */
const rbAllAppend = (kids: RbAction[], more: RbAction[]): boolean => {
  let prev: RbAction | null = null;
  for (const c of more) {
    if (prev === null) {
      if (!rbAppends(kids, c)) {
        return false;
      }
    } else if (!(prev.e <= c.s && prev.s < c.e)) {
      return false;
    }
    prev = c;
  }
  return prev !== null;
};

/**
 * What `kids`, children of the root `self`, become when each of `more`
 * (sorted siblings) is placed among them in turn, as rbCombineChildren does;
 * null when one clobbers. `self` spans more than any action and carries no
 * text, as a root does, so placing an action reads only the siblings it
 * touches and the one before them: rbPlace is handed those alone. Handed the
 * whole list, it copied it per action, which with no GC is memory quadratic
 * in the corrections.
 */
const rbWeave = (self: RbAction, kids: RbAction[], more: RbAction[]): RbAction[] | null => {
  const out: RbAction[] = [];
  // The siblings placed so far are `out`, then `prev`, then `near`; `kids`
  // from `i` on come after them.
  let prev: RbAction | null = null;
  let near: RbAction[] = [];
  let i = 0;
  for (const c of more) {
    // What ends at or before c.s is done with, but for the last of it.
    const touched: RbAction[] = [];
    for (const k of near) {
      if (touched.length === 0 && k.e <= c.s) {
        if (prev !== null) {
          out.push(prev);
        }
        prev = k;
      } else {
        touched.push(k);
      }
    }
    while (i >= 0 && i < kids.length) {
      const k = kids[i];
      if (touched.length === 0 && k.e <= c.s) {
        if (prev !== null) {
          out.push(prev);
        }
        prev = k;
      } else if (k.s < c.e) {
        touched.push(k);
      } else {
        break;
      }
      i++;
    }
    if (touched.length === 0 && (prev === null || prev.s < c.e)) {
      // A plain insertion (rbPlace's center 0): no parent, no child, nothing fused.
      if (prev !== null) {
        out.push(prev);
      }
      prev = c;
      near = touched;
      continue;
    }
    let around = touched;
    if (prev !== null) {
      around = [prev];
      for (const k of touched) {
        around.push(k);
      }
      prev = null;
    }
    const r = rbPlace(new RbAction(self.s, self.e, "", false, "", "", around), c);
    if (!r.ok) {
      return null;
    }
    near = r.action.children;
  }
  if (prev !== null) {
    out.push(prev);
  }
  for (const k of near) {
    out.push(k);
  }
  while (i >= 0 && i < kids.length) {
    out.push(kids[i]);
    i++;
  }
  return out;
};

/** Replaces kids[lo, hi) by `by`, in place: only what `by` has over them is allocated. */
const rbSplice = (kids: RbAction[], lo: i32, hi: i32, by: RbAction[]): void => {
  const n = toI32(kids.length);
  const w = toI32(by.length);
  if (lo < 0 || hi < lo || hi > n) {
    fault();
    return;
  }
  // Where what follows `hi` goes.
  const to = add32(lo, w);
  if (to > hi) {
    // The list grows at its end, by as many actions as `by` is longer; what they are is
    // overwritten below.
    for (let k = sub32(hi, lo); k >= 0 && k < by.length; k++) {
      kids.push(by[k]);
    }
    let s = n;
    for (let d = toI32(kids.length) - 1; s > hi && d >= 0; d--) {
      s = sub32(s, 1);
      if (s < 0 || s >= kids.length || d >= kids.length) {
        fault();
        return;
      }
      kids[d] = kids[s];
    }
  } else if (to < hi) {
    let d = to;
    for (let s = hi; s < kids.length; s++) {
      if (s < 0 || d < 0 || d >= kids.length) {
        fault();
        return;
      }
      kids[d] = kids[s];
      d++;
    }
    for (let k = to; k < hi && kids.length > 0; k++) {
      kids.pop();
    }
  }
  let d = lo;
  for (let k = 0; k < by.length; k++) {
    if (d >= kids.length) {
      fault();
      return;
    }
    kids[d] = by[k];
    d++;
  }
};

/**
 * Places each of `more` (sorted siblings, at least one) among the children of
 * the rewriter's root, in place; false, with nothing changed, when one
 * clobbers. Only the children from the one before the first of `more` to the
 * last that starts before the end of `more` are read and written, so a cop that
 * corrects a file from its end to its start copies no list.
 */
const rbPlaceAll = (root: RbAction, more: RbAction[]): boolean => {
  const kids = root.children;
  if (rbAllAppend(kids, more)) {
    for (const c of more) {
      kids.push(c);
    }
    return true;
  }
  if (more.length < 1) {
    return true;
  }
  const first = more[0];
  const last = more[more.length - 1];
  const after = rbFirstEndAfter(kids, 0, first.s);
  const lo = after > 0 ? after - 1 : 0;
  // Where `last` is empty, a child that starts there too may end before it:
  // rbPlace takes that one for its parent, so it is in the range as well.
  const upTo = rbFirstStartFrom(kids, lo, last.e);
  const past = rbFirstEndAfter(kids, lo, last.s);
  const hi = upTo < past ? past : upTo;
  const woven = rbWeave(root, rbSlice(kids, lo, hi), more);
  if (woven === null) {
    return false;
  }
  rbSplice(kids, lo, hi, woven);
  return true;
};

export class RbRewriter {
  root: RbAction;
  n: i32;

  constructor(n: i32) {
    this.n = n;
    const none: RbAction[] = [];
    let end = n;
    // `n` is a source length, below the i32 maximum.
    if (n < 2147483647) {
      end = n + 1;
    } else {
      fault();
    }
    this.root = new RbAction(-1, end, "", false, "", "", none);
  }

  empty(): boolean {
    return this.root.empty();
  }

  private combine(a: RbAction): boolean {
    if (a.s < 0 || a.e > this.n || a.s > a.e) {
      return false;
    }
    // The root spans more than `a`, so rbCombine would place `a` among its
    // children, copying them; the list is this rewriter's own, so it changes
    // in place.
    return a.empty() || rbPlaceAll(this.root, [a]);
  }

  replace(s: i32, e: i32, content: string): boolean {
    const none: RbAction[] = [];
    return this.combine(new RbAction(s, e, "", true, content, "", none));
  }

  wrap(s: i32, e: i32, before: string, after: string): boolean {
    const none: RbAction[] = [];
    return this.combine(new RbAction(s, e, before, false, "", after, none));
  }

  remove(s: i32, e: i32): boolean {
    return this.replace(s, e, "");
  }

  insertBefore(s: i32, e: i32, content: string): boolean {
    return this.wrap(s, e, content, "");
  }

  insertAfter(s: i32, e: i32, content: string): boolean {
    return this.wrap(s, e, "", content);
  }

  /** Corrector#swap. */
  swap(s1: i32, e1: i32, s2: i32, e2: i32, src1: string, src2: string): boolean {
    if (e1 === s2) {
      return this.insertBefore(s1, e1, src2) && this.remove(s2, e2);
    }
    if (e2 === s1) {
      return this.insertBefore(s2, e2, src1) && this.remove(s1, e1);
    }
    return this.replace(s1, e1, src2) && this.replace(s2, e2, src1);
  }

  /** TreeRewriter#merge!: all of `other`'s actions, or none of them on clobbering. */
  merge(other: RbRewriter): boolean {
    // The roots span the same range and carry no text of their own, so
    // merging them places other's children one by one (rbMerge).
    const more = other.root.children;
    if (more.length === 0) {
      return true;
    }
    if (other.root.s === this.root.s && other.root.e === this.root.e) {
      return rbPlaceAll(this.root, more);
    }
    const r = rbCombine(this.root, other.root);
    if (!r.ok) {
      return false;
    }
    this.root = r.action;
    return true;
  }

  /** The rewritten source. */
  process(pts: i32[]): string {
    const rs: i32[] = [];
    const re: i32[] = [];
    const rt: string[] = [];
    rbOrdered(this.root, rs, re, rt);
    const parts: string[] = [];
    let last = 0;
    // The three grow together (rbOrdered).
    for (let i = 0; i < rs.length && i < re.length && i < rt.length; i++) {
      const s = rs[i];
      const t = rt[i];
      const e = re[i];
      if (s > last) {
        parts.push(rbText(pts, last, s));
      }
      parts.push(t);
      last = e;
    }
    parts.push(rbText(pts, last, toI32(pts.length)));
    return parts.join("");
  }
}
