// What every cop shares (RuboCop::Cop::Base): its name, the corrector its
// corrections collect in, and add_offense's rules — one offense per range,
// none on lines a rubocop:disable directive covers.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { CV_NO_I32, CV_SEQ, RbCv, cvGet, cvHasType, cvI32, cvIs } from "./cfgval";
import { RbRewriter } from "./rewriter";
import { RbSource } from "./source";

export class RbCop {
  name: string;
  rw: RbRewriter;
  seen: Set<i64>;
  // Offense ranges in the order they were added (for cops that read them back).
  offS: i32[];
  offE: i32[];
  src: RbSource | null = null;
  // The comments (indices into src.commS) of the code that the corrections
  // merged so far remove by design (commitDropping), for samecomments.ts.
  drop: i32[];
  // The cop's resolved section for the file (Config#for_badge), or null for
  // the defaults: what the readers below answer from (configure).
  sect: RbCv | null = null;
  // The first parameter a reader found with a type it does not read, or "".
  bad: string = "";

  constructor(name: string) {
    this.name = name;
    this.rw = new RbRewriter(0);
    this.seen = new Set<i64>();
    this.offS = [];
    this.offE = [];
    this.drop = [];
  }

  /** begin_investigation. */
  begin(src: RbSource): void {
    this.src = src;
    this.rw = new RbRewriter(src.n);
    this.seen = new Set<i64>();
    this.offS = [];
    this.offE = [];
    this.drop = [];
  }

  /**
   * add_offense: a fresh corrector for this offense's correction, or null
   * when the range already has an offense or the cop is disabled there.
   * The cop fills the corrector and hands it to `commit`.
   */
  offense(s: i32, e: i32): RbRewriter | null {
    const key = (toI64(s) << 32) | toI64(e);
    if (this.seen.has(key)) {
      return null;
    }
    this.seen.add(key);
    this.offS.push(s);
    this.offE.push(e);
    const src = this.src;
    if (src === null) {
      return null;
    }
    if (!src.copEnabledAt(this.name, src.line(s), src.line(e))) {
      return null;
    }
    return new RbRewriter(src.n);
  }

  /** Whether add_offense would record an offense at [s, e) (no correction asked). */
  note(s: i32, e: i32): boolean {
    const key = (toI64(s) << 32) | toI64(e);
    if (this.seen.has(key)) {
      return false;
    }
    this.seen.add(key);
    this.offS.push(s);
    this.offE.push(e);
    return true;
  }

  /** apply_correction: the offense's corrector merged into the cop's (all or nothing). */
  commit(c: RbRewriter): void {
    this.rw.merge(c);
  }

  /**
   * commit, for a correction that removes the code in [s, e) by design, with
   * its comments, but the ranges of `keeps` (pairs of offsets): the comments
   * that start there, once the correction merges, go to `drop`.
   */
  commitDropping(c: RbRewriter, s: i32, e: i32, keeps: i32[]): void {
    if (!this.rw.merge(c)) {
      return;
    }
    const src = this.src;
    if (src === null) {
      return;
    }
    const commS = src.commS;
    for (let i = 0; i < commS.length; i++) {
      const cs = commS[i];
      if (cs < s || cs >= e) {
        continue;
      }
      let kept = false;
      for (let j = 1; j < keeps.length && j < 2147483640; j += 2) {
        if (cs >= keeps[j - 1] && cs < keeps[j]) {
          kept = true;
        }
      }
      if (!kept) {
        this.drop.push(i);
      }
    }
  }

  /**
   * The team's configure step, once per file: the file's section for this
   * cop (null: the defaults). A cop that reads parameters does so with the
   * readers below in its own `configure()`, which the team calls next, so
   * that a value a reader cannot take (`bad`) skips the file before any cop
   * runs.
   */
  configure(sect: RbCv | null): void {
    this.sect = sect;
    this.bad = "";
  }

  /** The parameter `key` when it has type `type`, null when unset; a value of another type is noted in `bad`. */
  private param(key: string, type: string): RbCv | null {
    const v = cvGet(this.sect, key);
    if (v === null) {
      return null;
    }
    if (!cvHasType(v, type)) {
      if (this.bad.length === 0) {
        this.bad = key;
      }
      return null;
    }
    return v;
  }

  /** cop_config[key] as an Integer, or `def`. */
  int(key: string, def: i32): i32 {
    const r = cvI32(this.param(key, "int"));
    return r === CV_NO_I32 ? def : toI32(r);
  }

  /** cop_config[key] as true or false, or `def`. */
  bool(key: string, def: boolean): boolean {
    const v = this.param(key, "bool");
    return v === null ? def : cvIs(v, true);
  }

  /** cop_config[key] as a String, or `def`. */
  str(key: string, def: string): string {
    const v = this.param(key, "str");
    return v === null ? def : v.s;
  }

  /** cop_config[key] as a list of Strings, or `def`. */
  strs(key: string, def: string[]): string[] {
    return this.list(key, "strs", def);
  }

  /** cop_config[key] as a list of pattern sources (Strings), or `def`. */
  pats(key: string, def: string[]): string[] {
    return this.list(key, "pats", def);
  }

  private list(key: string, type: string, def: string[]): string[] {
    const v = this.param(key, type);
    if (v === null || v.kind !== CV_SEQ) {
      return def;
    }
    const out: string[] = [];
    for (const x of v.items) {
      out.push(x.s);
    }
    return out;
  }
}
