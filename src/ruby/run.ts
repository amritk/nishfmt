// `rubocop -a` on one file: inspect, correct and inspect again until no cop
// corrects anything (Runner#do_inspection_loop). A file that does not parse,
// or uses what this port does not handle, is left as it is.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32 } from "../core/arr";
import { fault } from "../core/fault";
import { toCRLF } from "../core/files";
import { Out } from "../core/out";
import { rbSplitComma } from "./ast";
import { rbcFold, rbcSlashes, rbcWindows } from "./cfgpath";
import { RbFileConfig, RbcCache, rbConfigFor, rbConfigOptIn } from "./config";
import { ldhOptedInNames } from "./cops/lint_detect_help";
import { LdhRegistry } from "./cops/lint_directive_help";
import { rbEncodingHandled } from "./encoding";
import { RbEol, rbReadEol, rbWrittenEol } from "./eol";
import { RbCommentPrint, rbCommentPrint, rbCommentPrintAdd, rbSameCommentsWith } from "./samecomments";
import { RbSource } from "./source";
import { RbTeam } from "./team";

const RB_MAX_ITERATIONS: i32 = 200;

// The code points all passes over one file may inspect together, both
// inspection loops counted. Each pass holds its source, tokens, AST and
// rewrites until the file is done, so memory grows with this sum: a file
// whose corrections keep growing it (deeply nested blocks re-indented and
// split pass after pass, as in ruby/ruby's benchmark/app_lc_fizzbuzz.rb,
// where RuboCop itself ends in an infinite loop) would exhaust memory long
// before RuboCop's loop check stops it. Past the budget the file is left as
// it is. No corpus file comes near it (tools/ruby/NOTES.md).
const RB_MAX_WORK: i32 = 8000000;

// RuboCop's AllCops Include patterns (config/default.yml).
const RB_EXTENSIONS: string =
  ".rb,.arb,.axlsx,.builder,.gemfile,.gemspec,.jb,.jbuilder,.mspec,.opal,.pluginspec,.podspec,.rabl,.rake,.rbw,.ru,.ruby,.schema,.spec,.thor";
const RB_BASENAMES: string =
  ".irbrc,.pryrc,.simplecov,buildfile,Appraisals,Berksfile,Brewfile,Buildfile,Capfile,Dangerfile,Deliverfile,Fastfile,Gemfile,Guardfile,Jarfile,Mavenfile,Podfile,Puppetfile,Rakefile,rakefile,Schemafile,Snapfile,Steepfile,Thorfile,Vagrantfile";

/** Whether RuboCop inspects a file of this name by default. */
export const isRubyName = (path: string): boolean => rbNameIs(rbcWindows() ? rbcSlashes(path) : path, false);

/**
 * Whether a file named on the command line has a Ruby name: on Windows, whose
 * file names tell no case, in any case. (RuboCop inspects any file named so;
 * its walk's patterns tell case there too.)
 */
export const isRubyNamed = (path: string): boolean =>
  isRubyName(path) || (rbcWindows() && rbNameIs(rbcFold(rbcSlashes(path)), true));

/** isRubyName for a name parted by `/`; with `fold`, one in lower case, against the names in lower case. */
const rbNameIs = (name: string, fold: boolean): boolean => {
  if (fold && name.endsWith(".rbi")) {
    return true;
  }
  for (const ext of rbSplitComma(RB_EXTENSIONS)) {
    if (name.endsWith(ext)) {
      return true;
    }
  }
  let base = name;
  let i = name.indexOf("/");
  while (i >= 0 && i < name.length) {
    base = name.substring(i + 1, toI32(name.length));
    i = name.indexOf("/", i + 1);
  }
  if (base.endsWith(fold ? "fastfile" : "Fastfile")) {
    return true;
  }
  for (const b of rbSplitComma(RB_BASENAMES)) {
    if (base === (fold ? rbcFold(b) : b)) {
      return true;
    }
  }
  return false;
};

/** UTF-8 bytes to code points; null for invalid UTF-8. */
const rbDecode = (src: u8[], n: i32): i32[] | null => {
  const pts: i32[] = [];
  let i = 0;
  while (i >= 0 && i < n && i < src.length) {
    const c = toI32(src[i]);
    if (c < 0x80) {
      pts.push(c);
      i++;
      continue;
    }
    let k = 0;
    let v = 0;
    if (c >= 0xc2 && c < 0xe0) {
      k = 1;
      v = c & 0x1f;
    } else if (c >= 0xe0 && c < 0xf0) {
      k = 2;
      v = c & 0x0f;
    } else if (c >= 0xf0 && c < 0xf5) {
      k = 3;
      v = c & 0x07;
    } else {
      return null;
    }
    let p = i + 1;
    for (let j = 1; j <= k; j++) {
      if (p < 0 || p >= n || p >= src.length) {
        return null;
      }
      const d = toI32(src[p]);
      if ((d & 0xc0) !== 0x80) {
        return null;
      }
      v = (v << 6) | (d & 0x3f);
      p++;
    }
    pts.push(v);
    i = p;
  }
  return pts;
};

/** A string's code points (the corrected sources are valid UTF-8). */
const rbEncode = (s: string): i32[] => {
  const n = toI32(s.length);
  const b: u8[] = [];
  for (let i = 0; i < n; i++) {
    b.push(toU8(s.charCodeAt(i)));
  }
  const r = rbDecode(b, n);
  return r === null ? [] : r;
};

/**
 * One batch's Ruby formatter, shared by its files as Java's and Kotlin's
 * are. What a file leaves in it is what a pass leaves for the next, which
 * the cops already start over from (RbCop.begin, and each cop's run and
 * configure), and what formatRuby starts each file afresh below; what it
 * keeps from file to file holds no file's text, path or configuration:
 * the cops' tables, the registries' names (each LdhRegistry state read
 * follows useState of the file's RbFileConfig.state, which names every
 * cop), and the directories' configurations (`cfgs`, RbcCache).
 */
export class RubyEngine {
  team: RbTeam;
  // The registry's names and departments, for the directives that opt a cop in.
  reg: LdhRegistry;
  // What formatRuby found, for the caller to report: the configuration it
  // read (null before), why it left the file alone ("" for a file that does
  // not parse, or one it does not handle), the errors RuboCop prints for it,
  // and whether `rubocop -a` would fail on the file (an offense left, an
  // error, or a file nishfmt left alone).
  cfg: RbFileConfig | null = null;
  why: string = "";
  errors: string[];
  debug: boolean = false;
  // FFRBOFFENSES: print the final pass's offenses (to check cops against RuboCop's).
  dumpOffenses: boolean = false;
  failed: boolean = false;
  // Whether `rubocop -a` runs chmod +x on the file: Lint/ScriptPermission's
  // correction in the first pass, which the caller makes when it writes.
  chmod: boolean = false;
  // Whether the first pass ran that correction (rbScriptOffense).
  scriptFix: boolean = false;
  // The passes run so far over the file, for the ones after the chmod.
  passes: i32 = 0;
  // The code points those passes inspected (RB_MAX_WORK).
  work: i32 = 0;
  // The comments of the file and of its output (samecomments.ts).
  keepIn: RbCommentPrint = new RbCommentPrint();
  keepOut: RbCommentPrint = new RbCommentPrint();
  // The comments the corrections removed by design, with their code.
  keepDrop: RbCommentPrint = new RbCommentPrint();
  // What rbConfigFor keeps between the batch's files.
  cfgs: RbcCache;

  constructor() {
    this.cfgs = new RbcCache();
    this.team = new RbTeam();
    this.reg = new LdhRegistry();
    this.errors = [];
    this.dumpOffenses = getenv("FFRBOFFENSES") !== null;
    const only = getenv("FFRBONLY");
    if (only !== null) {
      this.team.only = only;
    }
  }
}

/** One line per offense: `path:line:col:last_line:last_col Cop` (1-based lines, 0-based columns). */
const rbDumpOffenses = (e: RubyEngine, path: string, src: RbSource): void => {
  const out: string[] = [];
  for (const c of e.team.cops) {
    const offS = c.offS;
    const offE = c.offE;
    for (let i = 0; i < offS.length && i < offE.length; i++) {
      const s = offS[i];
      const t = offE[i];
      out.push(`${path}:${src.line(s)}:${src.column(s)}:${src.line(t)}:${src.column(t)} ${c.name}`);
    }
  }
  if (out.length > 0) {
    console.error(out.join("\n"));
  }
};

/** The outcome of one inspection loop. */
class RbLoopResult {
  text: string = "";
  pts: i32[];
  last: RbSource | null = null; // the source of the pass that corrected nothing
  ok: boolean = true; // false: a source does not parse, or is read in an encoding this port does not match
  changed: boolean = false;
  looped: boolean = false; // stopped by the infinite-loop check
  syntax: boolean = false; // a source did not parse (Lint/Syntax)

  constructor(pts: i32[]) {
    this.pts = pts;
  }
}

/** Whether the line [s, e) of `pts` contains the ASCII text `lit`. */
const rbLineHas = (pts: i32[], s: i32, e: i32, lit: string): boolean => {
  const k = toI32(lit.length);
  for (let i = s; i >= 0 && i < e && i < pts.length; i++) {
    let j = 0;
    let p = i;
    while (j < k && p < e && p < pts.length && pts[p] === lit.charCodeAt(j)) {
      j++;
      p++;
    }
    if (j === k) {
      return true;
    }
  }
  return false;
};

/**
 * Whether Ruby still finds a script in a corrected source. A first line
 * `#!` naming no `ruby` makes Ruby read the file as `-x` would
 * (load_file_internal in ruby.c): the script starts after the first later
 * `#!` line that names `ruby`. RuboCop corrects the whole file, which may
 * comment that line out or leave a script that no longer parses on its own.
 */
const rbScriptParses = (pts: i32[], path: string): boolean => {
  let e = 0;
  while (e < pts.length && pts[e] !== 10) {
    e++;
  }
  if (rbAtPt(pts, 0) !== 35 || rbAtPt(pts, 1) !== 33 || rbLineHas(pts, 0, e, "ruby")) {
    return true;
  }
  // `nl` is the newline before each line.
  let nl = e;
  while (nl < pts.length) {
    const s = nl + 1;
    let le = s;
    while (le >= 0 && le < pts.length && pts[le] !== 10) {
      le++;
    }
    // Ruby's test is `len > 2` on the line with its newline.
    const long = le < pts.length ? le >= add32(s, 2) : le >= add32(s, 3);
    if (long && rbAtPt(pts, s) === 35 && rbAtPt(pts, add32(s, 1)) === 33 && rbLineHas(pts, s, le, "ruby")) {
      const rest: i32[] = [];
      for (let i = le; i >= 0 && i < pts.length; i++) {
        if (i > le) {
          rest.push(pts[i]);
        }
      }
      const rs = new RbSource(rest, path);
      return rs.valid;
    }
    nl = le;
  }
  return false;
};

/** The code point at `i`, or -1. */
const rbAtPt = (pts: i32[], i: i32): i32 => (i >= 0 && i < pts.length ? pts[i] : -1);

/** Whether `a` and `b` hold the same code points. */
const rbSamePts = (a: i32[], b: i32[]): boolean => {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length && i < b.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
};

/**
 * Sets the team's cops for one pass over `rs` (Team#roundup_relevant_cops):
 * the configuration's, and any its directive comments opt in, which run
 * whatever the configuration enables unless the file is excluded from them.
 * Answers false when an opted-in cop is one nishfmt cannot run as RuboCop
 * would, with the reason in `e.why`.
 */
const rbPassCops = (e: RubyEngine, rs: RbSource): boolean => {
  if (!rbPassCopSet(e, rs)) {
    return false;
  }
  // The configure step: each cop reads its parameters from the file's
  // configuration (RbFileConfig.sects, with the opted-in cops' sections).
  const cfg = e.cfg;
  const bad = e.team.configure(cfg === null ? null : cfg.sects);
  if (bad.length !== 0) {
    e.why = `unsupported configuration: ${bad}`;
    return false;
  }
  return true;
};

/** rbPassCops' cops: the configuration's, and those its directives opt in. */
const rbPassCopSet = (e: RubyEngine, rs: RbSource): boolean => {
  const cfg = e.cfg;
  // The quote styles the cops follow (RbFileConfig.slDouble and the rest).
  const team = e.team;
  team.styleStringLiterals.double = cfg !== null && cfg.slDouble;
  team.styleStringLiteralsInInterpolation.double = cfg !== null && cfg.sliDouble;
  team.styleEmptyLiteral.double = cfg !== null && cfg.dqPreferred;
  if (cfg === null) {
    return true;
  }
  rs.useConfigState(cfg.state);
  e.team.cfgRun = cfg.run;
  e.team.cfgNoFix = cfg.noFix;
  if (!rs.hasDirectiveText || rs.commS.length === 0) {
    return true;
  }
  const extra: string[] = [];
  const extraNoFix: string[] = [];
  for (const name of ldhOptedInNames(rs, e.reg)) {
    if (cfg.run.has(name)) {
      continue;
    }
    const how = rbConfigOptIn(cfg, name);
    if (how === 0) {
      e.why = `unsupported configuration: ${name}, which a directive opts in`;
      return false;
    }
    if (how === 1) {
      extra.push(name);
    } else if (how === 2) {
      extraNoFix.push(name);
    }
  }
  if (extra.length > 0 || extraNoFix.length > 0) {
    const run = new Set<string>();
    const noFix = new Set<string>();
    for (const n of cfg.run) {
      run.add(n);
    }
    for (const n of cfg.noFix) {
      noFix.add(n);
    }
    for (const n of extra) {
      run.add(n);
    }
    for (const n of extraNoFix) {
      run.add(n);
      noFix.add(n);
    }
    e.team.cfgRun = run;
    e.team.cfgNoFix = noFix;
  }
  return true;
};

/**
 * The cops the last pass names in InfiniteCorrectionLoop's message, in
 * registry order, each once: the cops with an offense in it (the earlier
 * passes' offenses are narrowed to the corrected ones, team.corrected).
 * Team#investigate runs only the cops that may correct (Base#autocorrect?)
 * while one corrects, so the cops that never correct under `-a`, and those
 * whose AutoCorrect is off, are not named. Lint/ScriptPermission corrects (a
 * chmod) but is detection-only here: `script` says whether it had an offense
 * in this pass.
 */
const rbPassCauses = (e: RubyEngine, script: boolean): string[] => {
  const out: string[] = [];
  const noFix = e.team.cfgNoFix;
  for (const c of e.team.cops) {
    if (c.name === "Lint/ScriptPermission" ? script : c.offS.length > 0 && (noFix === null || !noFix.has(c.name))) {
      out.push(c.name);
    }
  }
  return out;
};

/**
 * Whether Lint/ScriptPermission has an offense in the first pass over `rs`,
 * when it runs; `e.scriptFix` says whether that pass runs its correction,
 * FileUtils.chmod('+x'): the cop may correct and the offense is on a line it
 * is not disabled on. Base#add_offense runs the correction at once, and the
 * offense, which corrected no text, stays only while no later pass narrows
 * the offenses to the corrected ones.
 */
const rbScriptOffense = (e: RubyEngine, rs: RbSource): boolean => {
  const name = "Lint/ScriptPermission";
  const run = e.team.cfgRun;
  const noFix = e.team.cfgNoFix;
  e.scriptFix = false;
  if ((run !== null && !run.has(name)) || (noFix !== null && noFix.has(name))) {
    return false;
  }
  const c = e.team.lintScriptPermission;
  c.run(rs);
  const offS = c.c.offS;
  const offE = c.c.offE;
  for (let i = 0; i < offS.length && i < offE.length; i++) {
    if (rs.copEnabledAt(name, rs.line(offS[i]), rs.line(offE[i]))) {
      e.scriptFix = true;
    }
  }
  const any = offS.length > 0;
  c.c.begin(rs);
  return any;
};

/**
 * Runner#do_inspection_loop from `pts0`, whose raw line endings are `eol0`;
 * `first`: the file as read, whose comments go to `e.keepIn`.
 */
const rbInspectionLoop = (e: RubyEngine, path: string, pts0: i32[], eol0: RbEol, first: boolean): RbLoopResult => {
  const res = new RbLoopResult(pts0);
  let pts = pts0;
  // Runner#iterate_until_no_changes: every source the loop has inspected,
  // the first included, and the cops each pass names (rbPassCauses), for
  // the error an infinite loop raises.
  const seen: string[] = [];
  const causes: string[] = [];
  let lastCauses = "";
  for (let it = 0; it < RB_MAX_ITERATIONS; it++) {
    const len = pts.length;
    const done = e.work;
    if (done < 0 || done > RB_MAX_WORK || len > RB_MAX_WORK - done) {
      e.why = "its corrections outgrow the work bound";
      res.ok = false;
      return res;
    }
    e.work = add32(done, len);
    const rs = new RbSource(pts, path);
    rs.eol = it === 0 ? eol0 : rbWrittenEol(pts);
    // A source that does not parse ends RuboCop's loop: the first one is
    // left as it is, and a corrected one is what RuboCop writes, broken.
    // Either way the file is left as it is.
    if (!rs.valid || !rbEncodingHandled(rs)) {
      res.ok = false;
      res.syntax = !rs.valid;
      return res;
    }
    if (!rbPassCops(e, rs)) {
      res.ok = false;
      return res;
    }
    if (first && it === 0) {
      rbCommentPrint(rs, e.keepIn);
    }
    let script = false;
    if (e.passes === 0) {
      script = rbScriptOffense(e, rs);
      e.chmod = script && e.scriptFix;
    } else {
      rs.assumeExecutable = e.chmod;
    }
    e.passes = add32(e.passes, 1);
    const rw = e.team.run(rs);
    if (rw === null) {
      res.last = rs;
      return res;
    }
    rbCommentPrintAdd(rs, e.team.drop, e.keepDrop);
    causes.push(e.team.corrected.join(", "));
    lastCauses = rbPassCauses(e, script).join(", ");
    res.text = rw.process(pts);
    res.changed = true;
    const next = rbEncode(res.text);
    // Runner#check_for_infinite_loop: a source seen before ends the loop.
    let start = -1;
    // (By its raw source: every later one has all its lines end alike.)
    if (eol0.bare < 0 && rbSamePts(next, pts0)) {
      start = 0;
    }
    for (let j = 0; j < seen.length && start < 0; j++) {
      if (seen[j] === res.text) {
        start = j + 1;
      }
    }
    if (start >= 0) {
      res.looped = true;
      rbLoopError(e, path, causes, start, lastCauses);
      return res;
    }
    seen.push(res.text);
    pts = next;
    res.pts = pts;
  }
  // Past MAX_ITERATIONS RuboCop names the last pass alone.
  res.looped = true;
  rbLoopError(e, path, causes, causes.length, lastCauses);
  return res;
};

/**
 * InfiniteCorrectionLoop's message, from pass `start` on: each pass's cops
 * joined with `, `, the passes with ` -> `; the last pass names `last`.
 */
const rbLoopError = (e: RubyEngine, path: string, causes: string[], start: i32, last: string): void => {
  const parts: string[] = [];
  for (let i = 0; i < causes.length; i++) {
    if (i >= start && i + 1 < causes.length) {
      parts.push(causes[i]);
    }
  }
  parts.push(last);
  const cfg = e.cfg;
  const abs = cfg !== null && cfg.abs.length > 0 ? cfg.abs : path;
  e.errors.push(`Infinite loop detected in ${abs} and caused by ${parts.join(" -> ")}`);
};

/**
 * Whether an offense of the last pass over `rs` fails `rubocop -a`: one on
 * a line its cop is not disabled on, from a cop whose Severity is above
 * info (Runner#considered_failure? at the default fail level). The pass ran
 * with the detection-only cops (team.detect).
 */
const rbOffenseFails = (e: RubyEngine, rs: RbSource): boolean => {
  const cfg = e.cfg;
  const run = e.team.cfgRun;
  for (const c of e.team.cops) {
    if (run !== null && !run.has(c.name)) {
      continue;
    }
    if (cfg !== null && cfg.info.has(c.name)) {
      continue;
    }
    const offS = c.offS;
    const offE = c.offE;
    for (let i = 0; i < offS.length && i < offE.length; i++) {
      if (rs.copEnabledAt(c.name, rs.line(offS[i]), rs.line(offE[i]))) {
        return true;
      }
    }
  }
  return false;
};

/**
 * Formats one Ruby file into `out` as `rubocop -a` would, with the
 * configuration RuboCop reads for it; false leaves it alone (it does not
 * parse, or nishfmt does not handle it or its configuration). Either way
 * `e.failed` says whether `rubocop -a` would exit non-zero for it, and
 * `e.errors` holds the errors RuboCop prints.
 */
export const formatRuby = (e: RubyEngine, path: string, src: u8[], n: i32, out: Out): boolean => {
  e.cfg = null;
  e.why = "";
  e.failed = true;
  e.errors = [];
  e.chmod = false;
  e.scriptFix = false;
  e.passes = 0;
  e.work = 0;
  e.keepIn = new RbCommentPrint();
  e.keepOut = new RbCommentPrint();
  e.keepDrop = new RbCommentPrint();
  // As a new team has them: the passes set them again.
  e.team.detect = false;
  e.team.cfgRun = null;
  e.team.cfgNoFix = null;
  if (n < 0 || n > src.length) {
    fault();
    return false;
  }
  const cfg = rbConfigFor(path, e.cfgs);
  if (!cfg.ok) {
    e.why = `unsupported configuration: ${cfg.why}`;
    return false;
  }
  e.cfg = cfg;
  const raw = rbDecode(src, n);
  if (raw === null) {
    return false;
  }
  const eol = new RbEol();
  const pts0 = rbReadEol(raw, eol);
  if (pts0 === null) {
    return false;
  }
  // processed_source.file_path is absolute. The cops read only the names in
  // it, which `/` parts from each other on Windows only once it is expanded.
  const name = rbcWindows() ? cfg.abs : path;
  let r = rbInspectionLoop(e, name, pts0, eol, true);
  if (!r.ok) {
    if (r.syntax) {
      e.errors.push(`${path}: F: Lint/Syntax: the source does not parse`);
    }
    return false;
  }
  let fails = r.looped;
  // Runner#add_redundant_disables: one pass of Lint/RedundantCopDisableDirective
  // over the settled source, reading the last pass's offenses; when it
  // corrects, the inspection loop runs again on the result. The
  // detection-only cops run once on the settled source: their offenses
  // decide the exit status, and RedundantCopDisableDirective reads them.
  const last = r.last;
  if (last !== null) {
    e.team.detect = true;
    e.team.run(last);
    e.team.detect = false;
    if (e.dumpOffenses) {
      rbDumpOffenses(e, path, last);
    }
    fails = fails || rbOffenseFails(e, last);
  }
  // (disabled_line_ranges is never empty: config-disabled cops count, so any
  // file with a directive comment is checked.)
  const rcddName = "Lint/RedundantCopDisableDirective";
  const run = e.team.cfgRun;
  const noFix = e.team.cfgNoFix;
  if (last !== null && e.team.only.length === 0 && last.hasDirectiveText && (run === null || run.has(rcddName))) {
    const rcdd = e.team.lintRedundantCopDisableDirective;
    rcdd.runWith(last, e.team.cops, true);
    if (noFix !== null && noFix.has(rcddName)) {
      // Its offenses stay, uncorrected.
      fails = fails || rcdd.c.offS.length > 0;
    } else if (!rcdd.c.rw.empty()) {
      const text = rcdd.c.rw.process(last.pts);
      const pts2 = rbEncode(text);
      const r2 = rbInspectionLoop(e, name, pts2, rbWrittenEol(pts2), false);
      if (!r2.ok) {
        if (r2.syntax) {
          e.errors.push(`${path}: F: Lint/Syntax: the source does not parse`);
        }
        return false;
      }
      // (Only the corrected offenses are kept from before; the ones left are
      // found again in what the directives' removal made.)
      fails = r2.looped;
      const last2 = r2.last;
      if (last2 !== null) {
        e.team.detect = true;
        e.team.run(last2);
        e.team.detect = false;
        fails = fails || rbOffenseFails(e, last2);
      }
      if (!r2.changed) {
        r2.text = text;
        r2.changed = true;
      }
      r = r2;
    }
  }
  if (!r.changed) {
    e.failed = fails;
    out.range(src, 0, n);
    return true;
  }
  if (!rbScriptParses(rbEncode(r.text), name)) {
    return false;
  }
  // The output must parse and keep every comment but those of the code the
  // corrections removed by design (e.keepDrop). (A loop that stopped on a
  // source it had seen, or at the last iteration, has not parsed it.)
  const done = r.last;
  const outSrc = done !== null ? done : new RbSource(rbEncode(r.text), name);
  if (!outSrc.valid) {
    e.why = "a correction would not parse";
    return false;
  }
  rbCommentPrint(outSrc, e.keepOut);
  if (!rbSameCommentsWith(e.keepIn, e.keepOut, e.keepDrop)) {
    // A correction lost a comment's words: a nishfmt bug (where RuboCop's
    // own correction drops them, its port keeps them).
    fault();
    return false;
  }
  e.failed = fails;
  out.str(r.text);
  if (rbcWindows()) {
    // File.write in text mode.
    toCRLF(out);
  }
  return true;
};
