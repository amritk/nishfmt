// The configuration RuboCop inspects one file with, found and resolved as
// `rubocop -a <file>` resolves it: the nearest .rubocop.yml above the file
// (ConfigFinder), its inherit_from files and inherit_mode
// (ConfigLoaderResolver), AllCops/Exclude from the topmost .rubocop.yml
// (add_excludes_from_files), the merge with the default configuration, each
// cop's Enabled (Config#enable_cop?, Registry#enabled_cop_name?, NewCops),
// its Include and Exclude (Base#relevant_file?), AutoCorrect and Safe
// (AutocorrectLogic), and the TargetRubyVersion (TargetRuby).
//
// What nishfmt cannot follow makes `ok` false, with the reason in `why`, and
// the file is left untouched. docs/ruby-config.md lists what is followed,
// what is ignored and what is refused, and why; the cop parameters
// followed at any value are those of rbcFollowedParam and cfg_accept.ts.
// Settings outside the project (~/.rubocop.yml, XDG_CONFIG_HOME,
// RUBOCOP_OPTS, RUBOCOP_TARGET_RUBY_VERSION, a `.rubocop` options file) are
// not read, so a developer's own settings never change what nishfmt writes.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32 } from "../core/arr";
import { rbSplitComma } from "./ast";
import { rbAcceptKind, rbAcceptType } from "./cfg_accept";
import {
  RBC_FNM_DOTMATCH,
  RBC_FNM_EXTGLOB,
  RBC_FNM_PATHNAME,
  rbcAbsolute,
  rbcBasename,
  rbcDirname,
  rbcDiskPath,
  rbcExpand,
  rbcFnmatch,
  rbcFold,
  rbcGlob,
  rbcIsRoot,
  rbcJoin,
  rbcMatchPath,
  rbcOddPath,
  rbcRelative,
  rbcSlashes,
  rbcWindows,
} from "./cfgpath";
import {
  CV_FLOAT,
  CV_INT,
  CV_MAP,
  CV_NIL,
  CV_REGEXP,
  CV_SEQ,
  CV_STR,
  CV_SYM,
  RbCv,
  RbcYamlRead,
  cvArray,
  cvBool,
  cvDelete,
  cvDig,
  cvDup,
  cvEq,
  cvGet,
  cvHasType,
  cvIncludesStr,
  cvIs,
  cvIsStr,
  cvMap,
  cvParseYaml,
  cvSeq,
  cvSet,
  cvStr,
  cvTruthy,
  cvUnion,
} from "./cfgval";
import { RB_DEFAULT_CONFIG, RB_DEFAULT_FACTS, RB_REGISTRY_NAMES } from "./config_table";
import { RB_COP_NAMES } from "./registry";

/**
 * Cops whose enabled state another cop reads (`cop_enabled?`,
 * `for_enabled_cop`, `for_cop(...)['Enabled']`): turning one of them off
 * changes what other cops do, which this port does not follow.
 */
const RBC_ENABLE_READ: string =
  "Layout/ArgumentAlignment,Layout/ArrayAlignment,Layout/BeginEndAlignment,Layout/EmptyLinesAroundBlockBody," +
  "Layout/HashAlignment,Layout/IndentationWidth,Layout/LineLength,Layout/MultilineArrayBraceLayout," +
  "Layout/ParameterAlignment,Layout/SpaceInLambdaLiteral,Layout/SpaceInsideArrayLiteralBrackets," +
  "Layout/SpaceInsideParens,Lint/AssignmentInCondition,Lint/SafeNavigationChain," +
  "Style/FrozenStringLiteralComment,Style/GuardClause,Style/MultilineMemoization,Style/NilComparison," +
  "Style/ParenthesesAroundCondition,Style/SingleLineMethods,Style/SymbolArray," +
  "Style/WordArray";

/**
 * Cops the port does not implement whose enabled state an implemented cop
 * reads: turning one on changes an implemented cop, even on a file it
 * excludes.
 */
const RBC_ENABLE_READ_OTHER: string =
  "Layout/FirstMethodArgumentLineBreak,Layout/RedundantLineBreak,Layout/SingleLineBlockChain," +
  "Lint/HeredocMethodCallPosition,Naming/BlockForwarding,Style/DigChain,Style/EndlessMethod";

/** Cop parameters no cop reads, or that only RuboCop's output reads. */
const RBC_NEUTRAL_KEYS: string =
  "Enabled,Exclude,Include,AutoCorrect,Safe,SafeAutoCorrect,Description,StyleGuide,References,Reference," +
  "VersionAdded,VersionChanged,VersionRemoved,Details,inherit_mode,Severity,StyleGuideBaseURL," +
  "DocumentationBaseURL,DocumentationExtension,SupportedStyles,SupportedStylesAlignWith," +
  "SupportedLastArgumentHashStyles,SupportedStylesForMultiline,SupportedColonStyles," +
  "SupportedHashRocketStyles,SupportedShorthandSyntax,SupportedStylesForEmptyBraces,NewCops";

/** AllCops parameters that do not change what `rubocop -a <file>` writes. */
const RBC_NEUTRAL_ALLCOPS: string =
  "Include,Exclude,RubyInterpreters,DefaultFormatter,DisplayCopNames,DisplayStyleGuide,StyleGuideBaseURL," +
  "DocumentationBaseURL,DocumentationExtension,ExtraDetails,SuggestExtensions,UseCache,CacheRootDirectory," +
  "AllowSymlinksInCacheRootDirectory,MaxFilesInCache,TargetRubyVersion,TargetRailsVersion,NewCops," +
  "DisabledByDefault,EnabledByDefault,inherit_mode,FailLevel,Severity";

/** Whether the comma-separated `list` holds `name`. */
const rbcInList = (list: string, name: string): boolean => `,${list},`.indexOf(`,${name},`) >= 0;

/** One file's configuration, as the team runs it. */
export class RbFileConfig {
  ok: boolean = true;
  why: string = "";
  /** Whether a configuration file was read (else RuboCop's defaults). */
  file: string = "";
  /** The cops that inspect this file. */
  run: Set<string>;
  /** Of those, the cops whose corrections are not applied (AutoCorrect off, or made unsafe). */
  noFix: Set<string>;
  /** Of those, the cops whose Severity is info: their offenses do not fail the run. */
  info: Set<string>;
  /**
   * Of those, each cop's resolved section (Config#for_badge), which the team
   * hands the cop (RbCop.configure); a cop missing here reads its defaults.
   */
  sects: Map<string, RbCv>;
  /** Style/StringLiterals' EnforcedStyle is double_quotes (the cop's own style). */
  slDouble: boolean = false;
  /** Style/StringLiteralsInInterpolation's EnforcedStyle is double_quotes. */
  sliDouble: boolean = false;
  /**
   * StringLiteralsHelp#enforce_double_quotes?, which other cops read: the
   * style of Style/StringLiterals when it is enabled (Config#for_enabled_cop,
   * whatever the file's Include and Exclude), else single quotes.
   */
  dqPreferred: boolean = false;
  /** Every registered cop's state, for directive comments: 0 enabled, 1 disabled, 2 pending and not enabled. */
  state: Map<string, i32>;
  /** The file's absolute path, as RuboCop names it (File.expand_path). */
  abs: string = "";
  /** What the resolution read, for a cop a directive opts in (rbConfigOptIn). */
  env: RbcEnv | null = null;
  rc: RbcResolved | null = null;
  /**
   * Whether run, noFix, info, sects and state are the directory's
   * (RbcPlan.made), shared with the other files of the batch that decided
   * the same: rbConfigOptIn copies info and sects before it adds to them.
   */
  shared: boolean = false;
  constructor() {
    this.run = new Set<string>();
    this.noFix = new Set<string>();
    this.info = new Set<string>();
    this.sects = new Map<string, RbCv>();
    this.state = new Map<string, i32>();
  }

  /** Marks the configuration as one nishfmt cannot follow (the first reason is kept). */
  refuse(why: string): void {
    if (this.ok) {
      this.ok = false;
      this.why = why;
    }
  }

  /** Makes info and sects this file's own, before a directive's cop is added to them. */
  own(): void {
    if (!this.shared) {
      return;
    }
    this.shared = false;
    const info = new Set<string>();
    for (const n of this.info) {
      info.add(n);
    }
    const sects = new Map<string, RbCv>();
    for (const n of this.sects.keys()) {
      const v = this.sects.get(n);
      if (v !== undefined) {
        sects.set(n, v);
      }
    }
    this.info = info;
    this.sects = sects;
  }
}

/** Where the files and settings a resolution reads come from. */
class RbcEnv {
  cwd: string;
  projectRoot: string = ""; // "" when there is no Gemfile above the working directory
  // Where refusals go: the file's configuration, or a configuration of no
  // file while a directory is resolved and planned (rbConfigFor).
  cfg: RbFileConfig;
  depth: i32 = 0;
  // Where each default section starts in RB_DEFAULT_CONFIG, the sections parsed so far, and RB_DEFAULT_FACTS.
  defAt: Map<string, i32>;
  defs: Map<string, RbCv>;
  facts: Map<string, string>;
  constructor(cwd: string, cfg: RbFileConfig) {
    this.cwd = cwd;
    this.cfg = cfg;
    this.defAt = new Map<string, i32>();
    this.defs = new Map<string, RbCv>();
    this.facts = new Map<string, string>();
    const t = RB_DEFAULT_CONFIG;
    const n = toI32(t.length);
    let a = 0;
    while (a >= 0 && a < n) {
      const tab = t.indexOf("\t", a);
      if (tab < 0) {
        break;
      }
      this.defAt.set(t.substring(a, tab), a);
      const nl = t.indexOf("\n", tab);
      if (nl < 0) {
        break;
      }
      a = add32(nl, 1);
    }
    for (const f of rbSplitComma(RB_DEFAULT_FACTS)) {
      const eq = f.indexOf("=");
      if (eq > 0) {
        this.facts.set(f.substring(0, eq), f.substring(add32(eq, 1), toI32(f.length)));
      }
    }
  }
}

/** File.exist?. */
const rbcExists = (path: string): boolean => readFileSync(path).isOk() || isDirectorySync(path);

/** FileFinder's traversal: `name` in `start` and each directory above it, up to `stop` ("" for the root). */
const rbcFindUpwards = (name: string, start: string, stop: string, last: boolean): string => {
  // Pathname#expand_path, which changes an expanded path only on Windows.
  let dir = rbcWindows() ? rbcExpand(start, start) : start;
  let found = "";
  for (let guard = 0; guard < 4096; guard++) {
    const f = rbcJoin(dir, name);
    if (rbcExists(f)) {
      if (!last) {
        return f;
      }
      found = f;
    }
    if (dir === stop || rbcIsRoot(dir)) {
      break;
    }
    dir = rbcDirname(dir);
  }
  return found;
};

/** ConfigFinder.project_root: the directory of the topmost Gemfile (else gems.rb) above the working directory. */
const rbcProjectRoot = (cwd: string): string => {
  let g = rbcFindUpwards("Gemfile", cwd, "", true);
  if (g.length === 0) {
    g = rbcFindUpwards("gems.rb", cwd, "", true);
  }
  return g.length === 0 ? "" : rbcDirname(g);
};

/** Config#base_dir_for_path_parameters for a configuration read from `path` ("" for the defaults). */
const rbcBaseDir = (env: RbcEnv, path: string): string => {
  if (path.length !== 0 && rbcBasename(path).startsWith(".rubocop")) {
    return rbcDirname(path);
  }
  return env.cwd;
};

// ---- The default configuration ------------------------------------------------

/**
 * The default configuration's section `name`, or null. The value is shared
 * between calls: callers copy it (cvDup, rbcMerge) before changing it.
 */
const rbcDefault = (env: RbcEnv, name: string): RbCv | null => {
  const cached = env.defs.get(name);
  if (cached !== undefined) {
    return cached;
  }
  const at = env.defAt.get(name);
  if (at === undefined) {
    return null;
  }
  const t = RB_DEFAULT_CONFIG;
  const tab = t.indexOf("\t", at);
  const nl = t.indexOf("\n", at);
  if (tab < 0 || nl < tab) {
    env.cfg.refuse(`the default configuration of ${name}`);
    return null;
  }
  const rd = new RbcYamlRead();
  const v = cvParseYaml(t.substring(add32(tab, 1), nl), rd);
  if (v === null || v.kind !== CV_MAP) {
    env.cfg.refuse(`the default configuration of ${name}`);
    return null;
  }
  rbcRevive(v);
  // load_file(DEFAULT_FILE) makes its Exclude entries absolute against the working directory.
  rbcExcludesAbsolute(env, v, env.cwd);
  env.defs.set(name, v);
  return v;
};

/** The table's `{"!ruby/regexp": ...}` and `{"!ruby/symbol": ...}` values as Regexp and Symbol values. */
const rbcRevive = (v: RbCv): void => {
  const items = v.items;
  for (let i = 0; i < items.length; i++) {
    const x = items[i];
    if (x.kind === CV_MAP && x.keys.length === 1) {
      const k = x.keys[0];
      const inner = cvGet(x, k);
      if (inner !== null && (k === "!ruby/regexp" || k === "!ruby/symbol" || k === "!ruby/float")) {
        items[i] = new RbCv(k === "!ruby/regexp" ? CV_REGEXP : k === "!ruby/symbol" ? CV_SYM : CV_FLOAT, inner.s);
        continue;
      }
    }
    if (x.kind === CV_MAP || x.kind === CV_SEQ) {
      rbcRevive(x);
    }
  }
};

/** Make Exclude entries of the cop sections of `hash` absolute (Config#make_excludes_absolute). */
const rbcExcludesAbsolute = (env: RbcEnv, sect: RbCv, base: string): void => {
  const ex = cvGet(sect, "Exclude");
  if (ex === null || ex.kind !== CV_SEQ) {
    return;
  }
  const items = ex.items;
  for (let i = 0; i < items.length; i++) {
    const e = items[i];
    if (e.kind === CV_STR && !rbcAbsolute(e.s)) {
      if (e.s.startsWith("~")) {
        env.cfg.refuse(`the Exclude pattern ${e.s}, which names a home directory`);
      }
      const abs = cvStr(rbcExpand(rbcJoin(base, e.s), env.cwd));
      if (i < items.length) {
        items[i] = abs;
      }
    }
  }
};

// ---- Loading and inheritance (ConfigLoader.load_file, ConfigLoaderResolver) ------

/** The absolute path ConfigLoader.load_file names the file it reads by. */
const rbcLoadedPath = (path: string): string => (rbcWindows() ? rbcExpand(path, path) : path);

/** ConfigLoader.load_file: one file with its inherit_from resolved, or null (env.cfg says why). */
const rbcLoadFile = (env: RbcEnv, path0: string): RbCv | null => {
  const path = rbcLoadedPath(path0);
  if (env.depth > 32) {
    env.cfg.refuse("inherit_from nested too deeply");
    return null;
  }
  const read = readFileSync(path);
  if (read.isErr()) {
    env.cfg.refuse(`Configuration file not found: ${path}`);
    return null;
  }
  const text: string = read.value;
  if (text.indexOf("<%") >= 0) {
    env.cfg.refuse(`ERB in ${path}`);
    return null;
  }
  const rd = new RbcYamlRead();
  const v0 = cvParseYaml(text, rd);
  if (v0 === null) {
    env.cfg.refuse(`${rd.why} (${path})`);
    return null;
  }
  const hash = v0.kind === CV_NIL ? cvMap() : v0;
  if (hash.kind !== CV_MAP) {
    env.cfg.refuse(`Malformed configuration in ${path}`);
    return null;
  }
  for (const k of ["plugins", "require", "inherit_gem"]) {
    const x = cvGet(hash, k);
    if (x !== null) {
      const xs = cvArray(x);
      if (xs === null || xs.length !== 0 || x.kind === CV_MAP) {
        env.cfg.refuse(`\`${k}\` in ${path}`);
        return null;
      }
      cvDelete(hash, k);
    }
  }
  env.depth = add32(env.depth, 1);
  rbcResolveInheritance(env, path, hash);
  const depth = env.depth;
  env.depth = depth > 0 ? depth - 1 : 0;
  if (!env.cfg.ok) {
    return null;
  }
  cvDelete(hash, "inherit_from");
  rbcAddMissingNamespaces(hash);
  // Config.create(hash, path, check: true): make_excludes_absolute.
  const base = rbcBaseDir(env, path);
  const items = hash.items;
  for (const sect of items) {
    if (sect.kind === CV_MAP) {
      rbcExcludesAbsolute(env, sect, base);
    }
  }
  rbcValidate(env, hash, path);
  return hash;
};

/** Whether `path` starts with two separators, as `//server/share` does. */
const rbcUnc = (path: string): boolean => rbcSlashes(path).startsWith("//");

/** ConfigLoaderResolver#resolve_inheritance. */
const rbcResolveInheritance = (env: RbcEnv, path: string, hash: RbCv): void => {
  const inh = cvArray(cvGet(hash, "inherit_from"));
  if (inh === null) {
    env.cfg.refuse(`inherit_from in ${path}`);
    return;
  }
  const files: string[] = [];
  const bases: RbCv[] = [];
  for (const f of inh) {
    if (f.kind === CV_NIL) {
      continue;
    }
    if (f.kind !== CV_STR) {
      env.cfg.refuse(`inherit_from in ${path}`);
      return;
    }
    if (rbcGlob(f.s) || f.s.startsWith("http://") || f.s.startsWith("https://") || f.s.startsWith("~")) {
      env.cfg.refuse(`inherit_from ${f.s} in ${path}`);
      return;
    }
    if (rbcOddPath(f.s, path) || (rbcWindows() && rbcSlashes(f.s).startsWith("/") && !rbcUnc(f.s))) {
      env.cfg.refuse(`inherit_from ${f.s} in ${path}, which names no drive`);
      return;
    }
    const file = rbcAbsolute(f.s) ? f.s : rbcExpand(f.s, rbcDirname(path));
    const b = rbcLoadFile(env, file);
    if (b === null) {
      return;
    }
    files.push(file);
    bases.push(b);
  }
  for (let i = bases.length - 1; i >= 0; i--) {
    if (i >= bases.length || i >= files.length) {
      break;
    }
    const base = bases[i];
    const baseFile = files[i];
    rbcOverrideDepartmentSettingForCops(base, hash);
    rbcOverrideEnabledForDisabledDepartments(base, hash);
    const bk = base.keys;
    const bi = base.items;
    for (let j = 0; j < bk.length && j < bi.length; j++) {
      const k = bk[j];
      let v = bi[j];
      if (v.kind !== CV_MAP) {
        continue;
      }
      const onlyBaseHasInclude = cvGet(v, "Include") !== null && !cvTruthy(cvDig(hash, k, "Include"));
      const own = cvGet(hash, k);
      if (own !== null) {
        if (own.kind !== CV_MAP) {
          env.cfg.refuse(`${k} in ${path}`);
          return;
        }
        v = rbcMerge(v, own, rbcInheritMode(hash, k), false);
      }
      cvSet(hash, k, v);
      if (onlyBaseHasInclude) {
        rbcFixIncludePaths(baseFile, hash, path, k, v);
      }
    }
  }
};

/** fix_include_paths: a base's Include entries made relative to the deriving file's directory. */
const rbcFixIncludePaths = (basePath: string, hash: RbCv, path: string, k: string, v: RbCv): void => {
  if (!rbcBasename(basePath).startsWith(".rubocop")) {
    return;
  }
  const baseDir = rbcDirname(basePath);
  const derivedDir = rbcDirname(path);
  const inc = cvGet(v, "Include");
  const xs = cvArray(inc);
  if (xs === null) {
    return;
  }
  const r = cvSeq();
  for (const x of xs) {
    r.items.push(x.kind === CV_STR ? cvStr(rbcRelative(rbcJoin(baseDir, x.s), derivedDir)) : x);
  }
  const sect = cvGet(hash, k);
  if (sect !== null) {
    cvSet(sect, "Include", r);
  }
};

/** determine_inherit_mode: the cop's own inherit_mode, else the file's. */
const rbcInheritMode = (hash: RbCv, k: string): RbCv => {
  const own = cvDig(hash, k, "inherit_mode");
  if (own !== null && cvTruthy(own)) {
    return own;
  }
  const top = cvGet(hash, "inherit_mode");
  return top !== null && cvTruthy(top) ? top : cvMap();
};

const rbcModeHas = (mode: RbCv | null, which: string, key: string): boolean => {
  const xs = cvGet(mode, which);
  return xs !== null && cvIncludesStr(xs, key);
};

/** should_union?. */
const rbcShouldUnion = (derived: RbCv, base: RbCv, root: RbCv, key: string): boolean => {
  const bv = cvGet(base, key);
  const dv = cvGet(derived, key);
  const isArr = (bv !== null && bv.kind === CV_SEQ) || (dv !== null && dv.kind === CV_SEQ);
  if (!isArr) {
    return false;
  }
  const dm = cvGet(derived, "inherit_mode");
  if (rbcModeHas(dm, "override", key)) {
    return false;
  }
  if (rbcModeHas(dm, "merge", key)) {
    return true;
  }
  const bm = cvGet(base, "inherit_mode");
  if (rbcModeHas(bm, "override", key)) {
    return false;
  }
  if (rbcModeHas(bm, "merge", key)) {
    return true;
  }
  return rbcModeHas(root, "merge", key);
};

/** ConfigLoaderResolver#merge. */
const rbcMerge = (base: RbCv, derived: RbCv, mode: RbCv, unsetNil: boolean): RbCv => {
  const result = cvDup(base);
  const dk = derived.keys;
  const di = derived.items;
  for (let j = 0; j < dk.length && j < di.length; j++) {
    cvSet(result, dk[j], di[j]);
  }
  const bk = base.keys;
  const bi = base.items;
  for (let j = 0; j < bk.length && j < bi.length; j++) {
    const key = bk[j];
    const dv = cvGet(derived, key);
    if (dv === null) {
      continue;
    }
    const bv = bi[j];
    if (unsetNil && dv.kind === CV_NIL) {
      cvDelete(result, key);
    } else if (bv.kind === CV_MAP && dv.kind === CV_MAP) {
      cvSet(result, key, rbcMerge(bv, dv, mode, unsetNil));
    } else if (rbcShouldUnion(derived, base, mode, key)) {
      const u = cvUnion(bv, dv);
      if (u !== null) {
        cvSet(result, key, u);
      }
    }
  }
  return result;
};

/** The department of a qualified cop name: everything before its last `/` ("" for none). */
const rbcDepartment = (name: string): string => {
  let i = toI32(name.length) - 1;
  while (i >= 0 && name.charCodeAt(i) !== 47) {
    i--;
  }
  return i <= 0 ? "" : name.substring(0, i);
};

/** `hash[department]` is a hash with Enabled false. */
const rbcDisabled = (hash: RbCv, dept: string): boolean => cvIs(cvDig(hash, dept, "Enabled"), false);

/** override_department_setting_for_cops. */
const rbcOverrideDepartmentSettingForCops = (base: RbCv, derived: RbCv): void => {
  const dk = derived.keys;
  const di = derived.items;
  for (let j = 0; j < dk.length && j < di.length; j++) {
    const dept = rbcDepartment(dk[j]);
    if (dept.length === 0) {
      continue;
    }
    if (!rbcDisabled(derived, dept) && !rbcDisabled(base, dept)) {
      continue;
    }
    const sect = di[j];
    if (sect.kind === CV_MAP && cvTruthy(cvGet(sect, "Enabled"))) {
      cvSet(sect, "Enabled", cvStr("override_department"));
    }
  }
};

/** override_enabled_for_disabled_departments: a cop `base` enables, in a department `derived` disables, is disabled. */
const rbcOverrideEnabledForDisabledDepartments = (base: RbCv, derived: RbCv): void => {
  const toDisable: string[] = [];
  for (const key of derived.keys) {
    if (!rbcDisabled(derived, key)) {
      continue;
    }
    const pre = `${key}/`;
    for (const bk of base.keys) {
      if (bk.startsWith(pre)) {
        toDisable.push(bk);
      }
    }
  }
  for (const cop of toDisable) {
    if (!cvIs(cvDig(base, cop, "Enabled"), true)) {
      continue;
    }
    const one = cvMap();
    const off = cvMap();
    cvSet(off, "Enabled", cvBool(false));
    cvSet(one, cop, off);
    const merged = rbcMerge(one, derived, cvMap(), false);
    derived.keys = merged.keys;
    derived.items = merged.items;
  }
};

/** Registry.qualified_cop_name for a configuration key: the one registered cop of that unqualified name. */
const rbcQualify = (name: string): string => {
  if (name.indexOf("/") >= 0) {
    return name;
  }
  let found = "";
  let count = 0;
  for (const q of rbSplitComma(RB_REGISTRY_NAMES)) {
    if (q.endsWith(`/${name}`) && rbcDepartment(q).indexOf("/") < 0) {
      found = q;
      count = add32(count, 1);
    }
  }
  return count === 1 ? found : name;
};

/** add_missing_namespaces. */
const rbcAddMissingNamespaces = (hash: RbCv): void => {
  const keys: string[] = [];
  for (const k of hash.keys) {
    keys.push(k);
  }
  for (const k of keys) {
    const q = rbcQualify(k);
    if (q === k) {
      continue;
    }
    const v = cvDelete(hash, k);
    if (v !== null) {
      cvSet(hash, q, v);
    }
  }
};

/** The checks of ConfigValidator that end RuboCop's run, as refusals. */
const rbcValidate = (env: RbcEnv, hash: RbCv, path: string): void => {
  const hk = hash.keys;
  const hi = hash.items;
  for (let j = 0; j < hk.length && j < hi.length; j++) {
    const sect = hi[j];
    if (sect.kind !== CV_MAP && sect.kind !== CV_NIL) {
      env.cfg.refuse(`${hk[j]} in ${path}`);
      return;
    }
    if (rbcInList(RB_OBSOLETE_NAMES, hk[j])) {
      env.cfg.refuse(`the obsolete cop name ${hk[j]} in ${path}`);
      return;
    }
  }
};

/** Cop names RuboCop 1.92.3's obsoletion rules refuse or rename (config/obsoletion.yml). */
const RB_OBSOLETE_NAMES: string =
  "Layout/AlignArguments,Layout/AlignArray,Layout/AlignHash,Layout/AlignParameters,Layout/IndentArray," +
  "Layout/IndentAssignment,Layout/IndentFirstArgument,Layout/IndentFirstArrayElement," +
  "Layout/IndentFirstHashElement,Layout/IndentFirstParameter,Layout/IndentHash,Layout/IndentHeredoc," +
  "Layout/LeadingBlankLines,Layout/Tab,Layout/TrailingBlankLines,Lint/BlockAlignment,Lint/DefEndAlignment," +
  "Lint/DuplicatedKey,Lint/EndAlignment,Lint/EvalWithLocation,Lint/HandleExceptions,Lint/MultipleCompare," +
  "Lint/StringConversionInInterpolation,Lint/UnneededCopDisableDirective,Lint/UnneededCopEnableDirective," +
  "Lint/UnneededRequireStatement,Lint/UnneededSplatExpansion,Naming/PredicateName,Naming/UncommunicativeBlockParamName," +
  "Naming/UncommunicativeMethodParamName,Style/AccessorMethodName,Style/AsciiIdentifiers,Style/OpMethod," +
  "Style/PredicateName,Style/SpaceAfterControlKeyword,Style/SpaceBeforeModifierKeyword,Style/TrailingComma," +
  "Style/UnneededCapitalW,Style/UnneededCondition,Style/UnneededInterpolation,Style/UnneededPercentQ," +
  "Style/UnneededSort,Style/MethodMissing,Lint/Eval,Style/DeprecatedHashMethods,Style/IpAddresses";

// ---- The resolved configuration (merge_with_default, Config) ------------------

/** A configuration file's hash and where it was read, resolved against the defaults on demand. */
class RbcResolved {
  user: RbCv; // the project's hash, after inheritance and add_excludes_from_files
  path: string; // "" for the defaults
  baseDir: string;
  disabledByDefault: boolean = false;
  enabledByDefault: boolean = false;
  constructor(user: RbCv, path: string, baseDir: string) {
    this.user = user;
    this.path = path;
    this.baseDir = baseDir;
  }
}

/** The default section `name`, after DisabledByDefault and EnabledByDefault (merge_with_default). */
const rbcDefaultFor = (env: RbcEnv, rc: RbcResolved, name: string): RbCv | null => {
  const d = rbcDefault(env, name);
  if (d !== null && (rc.disabledByDefault || rc.enabledByDefault) && name !== "AllCops") {
    const c = cvDup(d);
    cvSet(c, "Enabled", cvBool(!rc.disabledByDefault));
    return c;
  }
  return d;
};

/** The merged section `name`: merge(default, user) with inherit_mode and unset_nil. */
const rbcSection = (env: RbcEnv, rc: RbcResolved, name: string): RbCv | null => {
  const d = rbcDefaultFor(env, rc, name);
  const u0 = cvGet(rc.user, name);
  const present = cvGet(rc.user, name) !== null;
  if (d === null) {
    return u0 !== null && u0.kind === CV_MAP ? u0 : null;
  }
  if (!present) {
    return d;
  }
  if (u0 === null || u0.kind === CV_NIL) {
    return null;
  }
  if (u0.kind !== CV_MAP) {
    return d;
  }
  const mode = cvGet(rc.user, "inherit_mode");
  return rbcMerge(d, u0, mode !== null && mode.kind === CV_MAP ? mode : cvMap(), true);
};

/** Config#for_cop: the section with Enabled resolved by enable_cop?. */
const rbcForCop = (env: RbcEnv, rc: RbcResolved, name: string): RbCv => {
  const s0 = rbcSection(env, rc, name);
  const opts = s0 === null ? cvMap() : cvDup(s0);
  cvSet(opts, "Enabled", rbcEnableCop(rc, name, opts));
  return opts;
};

/** Config#enable_cop?. */
const rbcEnableCop = (rc: RbcResolved, name: string, opts: RbCv): RbCv => {
  const en = cvGet(opts, "Enabled");
  if (cvIs(en, true) || name === "Lint/Syntax") {
    return cvBool(true);
  }
  const dept = cvGet(rc.user, rbcDepartment(name));
  const copEnabled = en !== null ? en : cvBool(!rc.disabledByDefault);
  if (cvIsStr(copEnabled, "override_department")) {
    return cvBool(true);
  }
  if (dept !== null && cvIs(cvGet(dept, "Enabled"), false)) {
    return cvBool(false);
  }
  return copEnabled;
};

/** Config#for_badge: the department's section under the cop's, their Exclude lists joined. */
const rbcForBadge = (env: RbcEnv, rc: RbcResolved, name: string): RbCv => {
  const cop = rbcForCop(env, rc, name);
  const dept = cvGet(rc.user, rbcDepartment(name));
  if (dept === null || dept.kind !== CV_MAP) {
    return cop;
  }
  const merged = cvDup(dept);
  const ck = cop.keys;
  const ci = cop.items;
  for (let j = 0; j < ck.length && j < ci.length; j++) {
    cvSet(merged, ck[j], ci[j]);
  }
  const de = cvGet(dept, "Exclude");
  const ce = cvGet(cop, "Exclude");
  if (cvTruthy(de) && cvTruthy(ce)) {
    const u = cvUnion(de, ce);
    if (u !== null) {
      cvSet(merged, "Exclude", u);
    }
  }
  return merged;
};

/** Config#enabled_new_cop? for a cop whose Enabled is `pending`. */
const rbcEnabledNewCop = (env: RbcEnv, rc: RbcResolved, name: string): boolean => {
  const dept = cvGet(rc.user, rbcDepartment(name));
  let setting = cvGet(dept, "NewCops");
  if (setting === null || setting.kind === CV_NIL) {
    const all = rbcSection(env, rc, "AllCops");
    setting = cvGet(all, "NewCops");
  }
  if (setting === null || setting.kind === CV_NIL) {
    return false;
  }
  const s = setting.s;
  if (s === "enable") {
    return true;
  }
  if (s === "pending" || s === "disable" || s.length === 0) {
    return false;
  }
  env.cfg.refuse(`NewCops: ${s}`);
  return false;
};

/** file_name_matches_any? for Include (default true) or Exclude (default false). */
const rbcMatchesAny = (env: RbcEnv, rc: RbcResolved, sect: RbCv, param: string, file: string): boolean => {
  const pats = cvGet(sect, param);
  if (pats === null || !cvTruthy(pats)) {
    return param === "Include";
  }
  const xs = cvArray(pats);
  if (xs === null) {
    env.cfg.refuse(`${param} that is no list`);
    return false;
  }
  const rel = rbcRelative(file, rc.baseDir);
  for (const p of xs) {
    if (p.kind === CV_REGEXP) {
      env.cfg.refuse(`the Regexp pattern ${p.s} in ${param}`);
      return false;
    }
    if (p.kind !== CV_STR) {
      continue;
    }
    if (rbcMatchPath(p.s, rel, env.cwd)) {
      return true;
    }
  }
  for (const p of xs) {
    if (p.kind !== CV_STR) {
      continue;
    }
    if (param === "Include" && !rel.startsWith("..")) {
      // matches_absolute_include_pattern?
      if ((rbcAbsolute(p.s) || p.s.startsWith("..")) && rbcMatchPath(p.s, file, env.cwd)) {
        return true;
      }
    } else if (rbcMatchPath(p.s, file, env.cwd)) {
      return true;
    }
  }
  return false;
};

/** Cop::Base#relevant_file?. */
const rbcRelevant = (env: RbcEnv, rc: RbcResolved, sect: RbCv, file: string): boolean => {
  if (!cvTruthy(cvGet(sect, "Include")) && !cvTruthy(cvGet(sect, "Exclude"))) {
    return true;
  }
  return rbcMatchesAny(env, rc, sect, "Include", file) && !rbcMatchesAny(env, rc, sect, "Exclude", file);
};

/** Whether the safe autocorrect of `rubocop -a` corrects with this section (safe_autocorrect?). */
const rbcSafe = (sect: RbCv | null): boolean => {
  const safe = cvGet(sect, "Safe");
  const sac = cvGet(sect, "SafeAutoCorrect");
  return (safe === null || cvTruthy(safe)) && (sac === null || cvTruthy(sac));
};

/** Whether the name of a file ends with `ext`, in any case on Windows. */
const rbcEndsWithName = (name: string, ext: string): boolean => {
  const k = toI32(name.length) - toI32(ext.length);
  return k >= 0 && (rbcWindows() ? rbcFold(name.substring(k, toI32(name.length))) === ext : name.endsWith(ext));
};

/** TargetRuby's version: the first source that names one, as RuboCop orders them. */
const rbcTargetRubyVersion = (env: RbcEnv, rc: RbcResolved): string => {
  const all = rbcSection(env, rc, "AllCops");
  const tv = cvGet(all, "TargetRubyVersion");
  if (tv !== null && tv.kind !== CV_NIL) {
    if (tv.kind === CV_FLOAT || tv.kind === CV_STR || tv.kind === CV_INT) {
      return rbcToF(tv);
    }
    env.cfg.refuse("TargetRubyVersion");
    return "";
  }
  // GemspecFile: the one *.gemspec of the nearest directory with exactly one.
  let dir = rbcLoadedPath(rc.baseDir);
  for (let guard = 0; guard < 4096; guard++) {
    const listed = readdirSync(dir);
    let count = 0;
    let one = "";
    if (listed.isOk()) {
      for (const n of listed.value) {
        // Dir.glob tells no case on Windows.
        if (rbcEndsWithName(n, ".gemspec") && !n.startsWith(".")) {
          count = add32(count, 1);
          one = n;
        }
      }
    }
    if (count === 1) {
      env.cfg.refuse(`a TargetRubyVersion read from ${rbcJoin(dir, one)}`);
      return "";
    }
    if (dir === env.projectRoot || rbcIsRoot(dir)) {
      break;
    }
    dir = rbcDirname(dir);
  }
  const rv = rbcVersionFile(rbcFindUpwards(".ruby-version", rc.baseDir, "", false), 0);
  if (rv.length !== 0) {
    return rv;
  }
  const mise = rbcVersionFile(rbcFindUpwards("mise.toml", rc.baseDir, "", false), 1);
  if (mise.length !== 0) {
    return mise;
  }
  const tool = rbcVersionFile(rbcFindUpwards(".tool-versions", rc.baseDir, "", false), 2);
  if (tool.length !== 0) {
    return tool;
  }
  let lock = rbcFindUpwards("Gemfile.lock", rc.baseDir, "", false);
  if (lock.length === 0) {
    lock = rbcFindUpwards("gems.locked", rc.baseDir, "", false);
  }
  const lv = rbcVersionFile(lock, 3);
  if (lv.length !== 0) {
    return lv;
  }
  return "2.7";
};

/** `#to_f` of a TargetRubyVersion value, as text (`3.3`, `3.0`). */
const rbcToF = (v: RbCv): string => {
  const s = v.s;
  const n = toI32(s.length);
  let i = 0;
  while (i < n && s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57) {
    i++;
  }
  if (i === 0) {
    return "0.0";
  }
  const whole = s.substring(0, i);
  if (i < n && s.charCodeAt(i) === 46) {
    let j = i + 1;
    while (j < n && s.charCodeAt(j) >= 48 && s.charCodeAt(j) <= 57) {
      j++;
    }
    let e = j;
    const lim = add32(i, 2);
    while (e > lim && e > 0 && e <= s.length && s.charCodeAt(e - 1) === 48) {
      e--;
    }
    if (e > i + 1) {
      return `${whole}${s.substring(i, e)}`;
    }
  }
  return `${whole}.0`;
};

/**
 * The `major.minor` a version file names: `.ruby-version` (form 0), mise.toml
 * (1), .tool-versions (2) or a Bundler lock file's RUBY VERSION section (3).
 */
const rbcVersionFile = (path: string, form: i32): string => {
  if (path.length === 0) {
    return "";
  }
  const read = readFileSync(path);
  if (read.isErr()) {
    return "";
  }
  const text: string = read.value;
  // A newline after the last line, so that each line ends in one.
  const t = `${text}\n`;
  let inRuby = false;
  let a = 0;
  for (let i = 0; i < t.length; i++) {
    if (t.charCodeAt(i) !== 10) {
      continue;
    }
    const line = t.substring(a, i);
    const first = a === 0;
    a = i + 1;
    if (form === 0) {
      if (!first) {
        return "";
      }
      return rbcMajorMinor(line.startsWith("ruby-") ? line.substring(5, toI32(line.length)) : line, false);
    }
    if (form === 1 && (line.startsWith('ruby = "') || line.startsWith("ruby = '"))) {
      const v = rbcMajorMinor(line.substring(8, toI32(line.length)), false);
      if (v.length !== 0) {
        return v;
      }
    }
    if (form === 2 && line.startsWith("ruby ")) {
      const v = rbcMajorMinor(line.substring(5, toI32(line.length)), false);
      if (v.length !== 0) {
        return v;
      }
    }
    if (form === 3) {
      const t = rbcTrim(line);
      if (rbcSquash(t) === "RUBYVERSION" && t.startsWith("RUBY") && t.endsWith("VERSION")) {
        inRuby = true;
      }
      if (inRuby && t.startsWith("ruby") && t.length > 4 && rbcSpace(t.charCodeAt(4))) {
        const v = rbcMajorMinor(rbcTrim(t.substring(4, toI32(t.length))), true);
        if (v.length !== 0) {
          return v;
        }
      }
    }
  }
  return "";
};

const rbcSpace = (c: i32): boolean => c === 32 || c === 9 || c === 13 || c === 11 || c === 12;

const rbcTrim = (s: string): string => {
  let a = 0;
  let e = toI32(s.length);
  while (a >= 0 && a < e && a < s.length && rbcSpace(s.charCodeAt(a))) {
    a++;
  }
  while (e > a && e > 0 && e <= s.length && rbcSpace(s.charCodeAt(e - 1))) {
    e--;
  }
  return s.substring(a, e);
};

/** `s` without blanks. */
const rbcSquash = (s: string): string => {
  const parts: string[] = [];
  let a = 0;
  for (let i = 0; i < s.length; i++) {
    if (rbcSpace(s.charCodeAt(i))) {
      parts.push(s.substring(a, i));
      a = i + 1;
    }
  }
  parts.push(s.substring(a, toI32(s.length)));
  return parts.join("");
};

/**
 * `\d+\.\d+` at the start of `s`, as `to_f` reads it; with `lock`, the rest
 * must be `[p.\d]*` (a lock file's `ruby 3.3.6p108`).
 */
const rbcMajorMinor = (s: string, lock: boolean): string => {
  const n = toI32(s.length);
  let i = 0;
  while (i < n && s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57) {
    i++;
  }
  if (i === 0 || i >= n || s.charCodeAt(i) !== 46) {
    return "";
  }
  let j = i + 1;
  while (j < n && s.charCodeAt(j) >= 48 && s.charCodeAt(j) <= 57) {
    j++;
  }
  if (j === i + 1) {
    return "";
  }
  if (lock) {
    for (let k = j; k < n; k++) {
      const c = s.charCodeAt(k);
      if (!(c === 112 || c === 46 || (c >= 48 && c <= 57))) {
        return "";
      }
    }
  }
  return rbcToF(cvStr(s.substring(0, j)));
};

/** Whether section values `a` (the configuration's) and `d` (the default's) differ. */
const rbcDiffers = (a: RbCv | null, d: RbCv | null): boolean => {
  if (a === null) {
    return d !== null;
  }
  if (d === null) {
    return true;
  }
  return !cvEq(a, d);
};

/**
 * The parameters of `name` that the configuration sets to anything but the
 * default, other than those no cop reads and those the cop follows: the
 * first such key, or "".
 */
const rbcChangedParam = (env: RbcEnv, name: string, eff: RbCv): string => {
  const d = rbcDefault(env, name);
  const ek = eff.keys;
  const ei = eff.items;
  for (let j = 0; j < ek.length && j < ei.length; j++) {
    const k = ek[j];
    if (rbcInList(RBC_NEUTRAL_KEYS, k) || rbcFollowedParam(name, k, ei[j])) {
      continue;
    }
    if (rbcDiffers(ei[j], cvGet(d, k)) && !rbcAccepted(name, k, ei[j], eff)) {
      return k;
    }
  }
  if (d !== null) {
    for (const k of d.keys) {
      if (!rbcInList(RBC_NEUTRAL_KEYS, k) && cvGet(eff, k) === null) {
        return k;
      }
    }
  }
  return "";
};

/**
 * Whether the cop of section `sect` follows key `k` at value `v`
 * (cfg_accept.ts): a cop of kind unsafe only while -a leaves it alone, and
 * only at a value of the type the cop reads.
 */
const rbcAccepted = (name: string, k: string, v: RbCv, sect: RbCv): boolean => {
  const kind = rbAcceptKind(name);
  if (kind !== "none" && !(kind === "unsafe" && rbcFixOff(sect))) {
    return false;
  }
  return cvHasType(v, rbAcceptType(name, k));
};

/**
 * A parameter the port follows at any of its values: EnforcedStyle of
 * Style/StringLiterals and Style/StringLiteralsInInterpolation, either of
 * their SupportedStyles (a String, as `style` and enforce_double_quotes?
 * both read it).
 */
const rbcFollowedParam = (name: string, k: string, v: RbCv): boolean =>
  (name === "Style/StringLiterals" || name === "Style/StringLiteralsInInterpolation") &&
  k === "EnforcedStyle" &&
  (cvIsStr(v, "single_quotes") || cvIsStr(v, "double_quotes"));

/**
 * Whether `rubocop -a` leaves the cop of section `sect` uncorrected
 * (AutocorrectLogic#autocorrect_enabled? under safe autocorrection false):
 * AutoCorrect false or disabled, or Safe or SafeAutoCorrect false.
 */
const rbcFixOff = (sect: RbCv): boolean => {
  const ac = cvGet(sect, "AutoCorrect");
  return cvIs(ac, false) || cvIsStr(ac, "disabled") || !rbcSafe(sect);
};

// ---- The decision (rbcPlan, then rbcApply for each file) ----------------------

// What one step of a plan does (RbcStep.kind): the cop runs; it runs when
// the file is relevant to it (Include and Exclude); the file is refused
// when it is relevant to the cop (one nishfmt does not implement); the file
// is refused.
const RBC_ADD: i32 = 0;
const RBC_ADD_RELEVANT: i32 = 1;
const RBC_REFUSE_RELEVANT: i32 = 2;
const RBC_REFUSE: i32 = 3;

/** One cop's part of a plan that the file decides, or the refusal that ends it. */
class RbcStep {
  kind: i32;
  name: string;
  // The cop's section (Config#for_badge), handed to it in RbFileConfig.sects;
  // null for a cop the facts table answers, which reads its defaults.
  sect: RbCv | null;
  info: boolean = false;
  noFix: boolean = false;
  why: string;
  constructor(kind: i32, name: string, sect: RbCv | null, why: string) {
    this.kind = kind;
    this.name = name;
    this.sect = sect;
    this.why = why;
  }
}

/** The cops one plan runs for the files relevant to the same cops. */
class RbcMade {
  run: Set<string>;
  noFix: Set<string>;
  info: Set<string>;
  sects: Map<string, RbCv>;
  constructor() {
    this.run = new Set<string>();
    this.noFix = new Set<string>();
    this.info = new Set<string>();
    this.sects = new Map<string, RbCv>();
  }
}

/**
 * What every file a resolved configuration reads is decided with, cut where
 * the file's path decides: what does not read the path (each cop's section,
 * Enabled, parameters and Safe, the quote styles, the cops' states) is
 * decided once; Base#relevant_file? stays a step that each file answers.
 * The steps, in registry order, end at the first refusal, which is every
 * file's unless a refusal that only its path reaches, in a step before it,
 * comes first.
 */
class RbcPlan {
  rc: RbcResolved;
  steps: RbcStep[];
  slDouble: boolean = false;
  sliDouble: boolean = false;
  dqPreferred: boolean = false;
  state: Map<string, i32>;
  // What the steps make, keyed by the answers of the files' relevance steps
  // (rbcApply): files that answer the same share it.
  made: Map<string, RbcMade>;
  constructor(rc: RbcResolved) {
    this.rc = rc;
    this.steps = [];
    this.state = new Map<string, i32>();
    this.made = new Map<string, RbcMade>();
  }
}

/** Whether Base#relevant_file? answers true whatever the file: the section has no Include and no Exclude. */
const rbcPathFree = (sect: RbCv): boolean => !cvTruthy(cvGet(sect, "Include")) && !cvTruthy(cvGet(sect, "Exclude"));

/** Ends plan `p` with the refusal `cfg` holds. */
const rbcPlanStop = (p: RbcPlan, cfg: RbFileConfig): RbcPlan => {
  p.steps.push(new RbcStep(RBC_REFUSE, "", null, cfg.why));
  return p;
};

/**
 * The plan of the files read with configuration `rc`: refusals go to
 * env.cfg, a configuration of no file, and the first ends the plan.
 */
const rbcPlan = (env: RbcEnv, rc: RbcResolved): RbcPlan => {
  const cfg = env.cfg;
  const p = new RbcPlan(rc);
  const all = rbcSection(env, rc, "AllCops");
  if (all !== null) {
    const ak = all.keys;
    const ai = all.items;
    const dall = rbcDefault(env, "AllCops");
    for (let j = 0; j < ak.length && j < ai.length; j++) {
      const k = ak[j];
      if (rbcInList(RBC_NEUTRAL_ALLCOPS, k)) {
        continue;
      }
      if (rbcDiffers(ai[j], cvGet(dall, k))) {
        cfg.refuse(`AllCops: ${k}`);
        return rbcPlanStop(p, cfg);
      }
    }
  }
  const tv = rbcTargetRubyVersion(env, rc);
  if (!cfg.ok) {
    return rbcPlanStop(p, cfg);
  }
  if (tv !== "3.3") {
    cfg.refuse(`TargetRubyVersion ${tv}`);
    return rbcPlanStop(p, cfg);
  }
  // The quote styles (rbcFollowedParam): each cop's own, and the one
  // StringLiteralsHelp reads for other cops, from for_enabled_cop.
  const sl = rbcForCop(env, rc, "Style/StringLiterals");
  p.slDouble = cvIsStr(cvGet(sl, "EnforcedStyle"), "double_quotes");
  p.dqPreferred = p.slDouble && cvTruthy(cvGet(sl, "Enabled"));
  p.sliDouble = cvIsStr(
    cvGet(rbcForCop(env, rc, "Style/StringLiteralsInInterpolation"), "EnforcedStyle"),
    "double_quotes",
  );
  if (!cfg.ok) {
    return rbcPlanStop(p, cfg);
  }
  // Department-level parameters reach every cop of the department (for_badge).
  const uk = rc.user.keys;
  const ui = rc.user.items;
  for (let j = 0; j < uk.length && j < ui.length; j++) {
    const k = uk[j];
    if (k.indexOf("/") >= 0 || k === "AllCops" || k === "inherit_mode") {
      continue;
    }
    const sect = ui[j];
    if (sect.kind !== CV_MAP) {
      continue;
    }
    for (const q of sect.keys) {
      if (
        q !== "Enabled" &&
        q !== "Exclude" &&
        q !== "Include" &&
        q !== "NewCops" &&
        q !== "inherit_mode" &&
        q !== "Severity" &&
        q !== "AutoCorrect"
      ) {
        cfg.refuse(`the department parameter ${k}: ${q}`);
        return rbcPlanStop(p, cfg);
      }
    }
  }
  // The cops nishfmt implements, as a set: rbcInList over the whole list for
  // each of the registry's names was a sixth of a Ruby file's time.
  const impls = new Set<string>();
  for (const c of rbSplitComma(RB_COP_NAMES)) {
    impls.add(c);
  }
  for (const name of rbSplitComma(RB_REGISTRY_NAMES)) {
    const impl = impls.has(name);
    // A cop the file and its department leave alone, with no Include or
    // Exclude of its own: the facts table answers without the section.
    const fact = env.facts.get(name);
    if (
      fact !== undefined &&
      fact.indexOf("c") < 0 &&
      !rc.enabledByDefault &&
      cvGet(rc.user, name) === null &&
      cvGet(rc.user, rbcDepartment(name)) === null
    ) {
      const fp = fact.startsWith("p");
      const fe = fact.startsWith("e") || (fp && rbcEnabledNewCop(env, rc, name));
      if (!cfg.ok) {
        return rbcPlanStop(p, cfg);
      }
      p.state.set(name, fe ? 0 : fp ? 2 : 1);
      if (!fe) {
        continue;
      }
      if (!impl) {
        cfg.refuse(`${name}, which nishfmt does not implement`);
        return rbcPlanStop(p, cfg);
      }
      const step = new RbcStep(RBC_ADD, name, null, "");
      step.noFix = fact.indexOf("u") >= 0;
      p.steps.push(step);
      continue;
    }
    const sect = rbcForBadge(env, rc, name);
    const en = cvGet(sect, "Enabled");
    const pending = cvIsStr(en, "pending");
    const enabled = cvIs(en, true) || (pending && rbcEnabledNewCop(env, rc, name));
    if (!cfg.ok) {
      return rbcPlanStop(p, cfg);
    }
    if (cvIsStr(en, "preview")) {
      cfg.refuse(`Enabled: preview for ${name}`);
      return rbcPlanStop(p, cfg);
    }
    p.state.set(name, enabled ? 0 : pending ? 2 : 1);
    if (!impl) {
      if (enabled && rbcInList(RBC_ENABLE_READ_OTHER, name)) {
        cfg.refuse(`${name}, which nishfmt does not implement`);
        return rbcPlanStop(p, cfg);
      }
      if (enabled) {
        const why = `${name}, which nishfmt does not implement`;
        if (rbcPathFree(sect)) {
          cfg.refuse(why);
          return rbcPlanStop(p, cfg);
        }
        p.steps.push(new RbcStep(RBC_REFUSE_RELEVANT, name, sect, why));
      }
      continue;
    }
    const changed = rbcChangedParam(env, name, sect);
    if (changed.length !== 0) {
      cfg.refuse(`${name}: ${changed}`);
      return rbcPlanStop(p, cfg);
    }
    if (!enabled) {
      if (rbcInList(RBC_ENABLE_READ, name)) {
        cfg.refuse(`${name} disabled (another cop reads whether it is enabled)`);
        return rbcPlanStop(p, cfg);
      }
      continue;
    }
    // Safe and SafeAutoCorrect: a cop made unsafe stops correcting; one made safe would start.
    const safe = rbcSafe(sect);
    const dsafe = rbcSafe(rbcDefault(env, name));
    if (!cfg.ok) {
      return rbcPlanStop(p, cfg);
    }
    if (safe && !dsafe) {
      cfg.refuse(`${name}: Safe`);
      return rbcPlanStop(p, cfg);
    }
    const step = new RbcStep(rbcPathFree(sect) ? RBC_ADD : RBC_ADD_RELEVANT, name, sect, "");
    // Base#custom_severity: a valid Severity replaces the cop's own; only
    // info is below the default fail level (refactor).
    const sev = cvGet(sect, "Severity");
    step.info = sev !== null && (sev.kind === CV_STR || sev.kind === CV_SYM) && sev.s === "info";
    step.noFix = rbcFixOff(sect);
    p.steps.push(step);
  }
  return cfg.ok ? p : rbcPlanStop(p, cfg);
};

/** What plan `p` makes for the files whose relevance steps answered `key` (one 0 or 1 a step, in order). */
const rbcMadeFor = (p: RbcPlan, key: string): RbcMade => {
  const known = p.made.get(key);
  if (known !== undefined) {
    return known;
  }
  const m = new RbcMade();
  let at = 0;
  for (const s of p.steps) {
    if (s.kind === RBC_ADD_RELEVANT) {
      const bit = at >= 0 && at < key.length ? key.charCodeAt(at) : 48;
      at = add32(at, 1);
      if (bit !== 49) {
        continue;
      }
    } else if (s.kind !== RBC_ADD) {
      continue;
    }
    m.run.add(s.name);
    const sect = s.sect;
    if (sect !== null) {
      m.sects.set(s.name, sect);
    }
    if (s.info) {
      m.info.add(s.name);
    }
    if (s.noFix) {
      m.noFix.add(s.name);
    }
  }
  p.made.set(key, m);
  return m;
};

/**
 * Fills `cfg` (env.cfg) for the file at absolute path `file` from plan `p`:
 * each relevance step answered for the file, in order, and then what the
 * steps make, shared with the files that answered the same.
 */
const rbcApply = (env: RbcEnv, p: RbcPlan, file: string): void => {
  const cfg = env.cfg;
  const rc = p.rc;
  let key = "";
  for (const s of p.steps) {
    if (s.kind === RBC_REFUSE) {
      cfg.refuse(s.why);
      return;
    }
    const sect = s.sect;
    if (s.kind === RBC_ADD || sect === null) {
      continue;
    }
    const relevant = rbcRelevant(env, rc, sect, file);
    if (!cfg.ok) {
      return;
    }
    if (s.kind === RBC_REFUSE_RELEVANT) {
      if (relevant) {
        cfg.refuse(s.why);
        return;
      }
      continue;
    }
    key = `${key}${relevant ? "1" : "0"}`;
  }
  const made = rbcMadeFor(p, key);
  cfg.run = made.run;
  cfg.noFix = made.noFix;
  cfg.info = made.info;
  cfg.sects = made.sects;
  cfg.state = p.state;
  cfg.slDouble = p.slDouble;
  cfg.sliDouble = p.sliDouble;
  cfg.dqPreferred = p.dqPreferred;
  cfg.shared = true;
};

/** ConfigLoader.add_excludes_from_files: AllCops/Exclude of the topmost .rubocop.yml joins this one's. */
const rbcAddExcludesFromFiles = (env: RbcEnv, user: RbCv, configFile: string): void => {
  const top = rbcFindUpwards(".rubocop.yml", configFile, env.projectRoot, true);
  if (top.length === 0 || top === configFile) {
    return;
  }
  const highest = rbcLoadFile(env, top);
  if (highest === null) {
    return;
  }
  const hx = cvDig(highest, "AllCops", "Exclude");
  if (hx === null || !cvTruthy(hx)) {
    return;
  }
  const all = cvGet(user, "AllCops");
  if (all === null || all.kind !== CV_MAP) {
    // for_all_cops is a fresh hash when the file has no AllCops: what is added is lost.
    return;
  }
  const ex0 = cvGet(all, "Exclude");
  let ex = cvSeq();
  if (ex0 !== null && ex0.kind === CV_SEQ) {
    ex = ex0;
  } else {
    cvSet(all, "Exclude", ex);
  }
  const xs = cvArray(hx);
  if (xs === null) {
    return;
  }
  for (const p0 of xs) {
    let p = p0;
    if (p.kind === CV_STR && !rbcAbsolute(p.s)) {
      p = cvStr(rbcJoin(rbcDirname(top), p.s));
    }
    let has = false;
    for (const q of ex.items) {
      if (cvEq(p, q)) {
        has = true;
      }
    }
    if (!has) {
      ex.items.push(p);
    }
  }
};

/** handle_disabled_by_default and override_enabled_for_disabled_departments(default, config). */
const rbcPrepareUser = (env: RbcEnv, rc: RbcResolved): void => {
  const user = rc.user;
  const all = cvGet(user, "AllCops");
  rc.disabledByDefault = cvTruthy(cvGet(all, "DisabledByDefault"));
  rc.enabledByDefault = cvTruthy(cvGet(all, "EnabledByDefault"));
  if (rc.disabledByDefault) {
    // Departments the file enables keep their cops' defaults; every section without Enabled is enabled.
    env.cfg.refuse("AllCops: DisabledByDefault");
    return;
  }
  // A department the file disables turns off each of its cops the defaults enable.
  for (const key of user.keys) {
    if (key.indexOf("/") >= 0 || !rbcDisabled(user, key)) {
      continue;
    }
    for (const name of rbSplitComma(RB_REGISTRY_NAMES)) {
      if (rbcDepartment(name) !== key) {
        continue;
      }
      const d = rbcDefaultFor(env, rc, name);
      if (!cvIs(cvGet(d, "Enabled"), true)) {
        continue;
      }
      const one = cvMap();
      const off = cvMap();
      cvSet(off, "Enabled", cvBool(false));
      cvSet(one, name, off);
      const merged = rbcMerge(one, user, cvMap(), false);
      user.keys = merged.keys;
      user.items = merged.items;
    }
  }
};

/**
 * ConfigStore#for_dir: the configuration RuboCop reads for files in the
 * absolute directory `dir`, or null when nishfmt cannot follow it (the
 * reason in env.cfg).
 */
const rbcResolveFor = (env: RbcEnv, dir: string): RbcResolved | null => {
  const cfg = env.cfg;
  let configFile = rbcFindUpwards(".rubocop.yml", dir, env.projectRoot, false);
  if (configFile.length === 0 && env.projectRoot.length !== 0) {
    const a = rbcJoin(rbcJoin(env.projectRoot, ".config"), ".rubocop.yml");
    const b = rbcJoin(rbcJoin(rbcJoin(env.projectRoot, ".config"), "rubocop"), "config.yml");
    if (rbcExists(a)) {
      configFile = a;
    } else if (rbcExists(b)) {
      configFile = b;
    }
  }
  let user = cvMap();
  if (configFile.length !== 0) {
    const loaded = rbcLoadFile(env, configFile);
    if (loaded === null) {
      return null;
    }
    user = loaded;
    rbcAddExcludesFromFiles(env, user, configFile);
    if (!cfg.ok) {
      return null;
    }
  }
  const loadedPath = configFile.length === 0 ? "" : rbcLoadedPath(configFile);
  const rc = new RbcResolved(user, configFile, rbcBaseDir(env, loadedPath));
  rbcPrepareUser(env, rc);
  return cfg.ok ? rc : null;
};

/**
 * What rbConfigFor keeps between the files of one batch (RubyEngine.cfgs):
 * the working directory and the default tables (RbcEnv), and each
 * directory's resolved configuration and plan. None of it reads a file's
 * own path or text, and nishfmt writes none of the files it reads (a
 * .rubocop.yml, what it inherits, a .ruby-version, the names in a
 * directory), so a file is decided as it would be alone.
 */
export class RbcCache {
  read: boolean = false;
  // The working directory (rbWorkingDir), or "" for one not looked up yet.
  cwd: string = "";
  // null when the working directory cannot be read.
  env: RbcEnv | null = null;
  dirs: Map<string, RbcDir>;
  constructor() {
    this.dirs = new Map<string, RbcDir>();
  }
}

/**
 * Dir.pwd: the absolute path of the working directory, or "" when it cannot
 * be read. On Windows it is the path the process was started in, through
 * whatever links and mapped or substituted drives, which RuboCop looks for
 * configurations along, and which realpath would resolve: the command shell
 * says it, but for a directory it cannot be in (a UNC one).
 */
export const rbWorkingDir = (): string => {
  const real = realpathSync(".");
  if (real.isErr()) {
    return "";
  }
  if (!rbcWindows()) {
    return real.value;
  }
  const root = getenv("SystemRoot");
  if (root === null || root.length === 0) {
    return real.value;
  }
  const none: u8[] = [];
  const said: u8[] = [];
  const errs: u8[] = [];
  // /u: in UTF-16, whatever the console's code page. /d: no AutoRun command.
  if (spawnPiped([`${root}\\System32\\cmd.exe`, "/u", "/d", "/c", "cd"], none, said, errs) !== 0) {
    return real.value;
  }
  const cwd = rbcSlashes(rbcUtf16Line(said));
  const again = realpathSync(cwd.length === 0 ? "." : cwd);
  return cwd.length !== 0 && again.isOk() && again.value === real.value ? cwd : real.value;
};

/** The first line of UTF-16LE text, or "" when it is not one. */
const rbcUtf16Line = (b: u8[]): string => {
  let out = "";
  let high = 0;
  let low = 0;
  for (let i = 0; i < b.length; i++) {
    if ((i & 1) === 0) {
      low = toI32(b[i]);
      continue;
    }
    const u = low | (toI32(b[i]) << 8);
    if (u === 13 || u === 10) {
      break;
    }
    if (u >= 0xd800 && u < 0xdc00) {
      high = u;
      continue;
    }
    if (u >= 0xdc00 && u < 0xe000) {
      if (high === 0) {
        return "";
      }
      const c = add32(0x10000, ((high & 0x3ff) << 10) | (u & 0x3ff));
      out = `${out}${String.fromCharCode(0xf0 | ((c >> 18) & 7))}${String.fromCharCode(0x80 | ((c >> 12) & 0x3f))}`;
      out = `${out}${String.fromCharCode(0x80 | ((c >> 6) & 0x3f))}${String.fromCharCode(0x80 | (c & 0x3f))}`;
      high = 0;
      continue;
    }
    if (high !== 0) {
      return "";
    }
    if (u < 0x80) {
      out = `${out}${String.fromCharCode(u)}`;
    } else if (u < 0x800) {
      out = `${out}${String.fromCharCode(0xc0 | (u >> 6))}${String.fromCharCode(0x80 | (u & 0x3f))}`;
    } else {
      out = `${out}${String.fromCharCode(0xe0 | (u >> 12))}${String.fromCharCode(0x80 | ((u >> 6) & 0x3f))}`;
      out = `${out}${String.fromCharCode(0x80 | (u & 0x3f))}`;
    }
  }
  return high === 0 ? out : "";
};

/** One directory's configuration: the refusal resolving it, or its plan. */
class RbcDir {
  why: string = "";
  plan: RbcPlan | null = null;
}

/**
 * The configuration of the files in absolute directory `dir`, resolved and
 * planned against a configuration of no file, whose first refusal is the
 * directory's, the first time one of the batch's files is there.
 */
const rbcDirFor = (cache: RbcCache, env: RbcEnv, dir: string): RbcDir => {
  const known = cache.dirs.get(dir);
  if (known !== undefined) {
    return known;
  }
  const d = new RbcDir();
  const scratch = new RbFileConfig();
  env.cfg = scratch;
  env.depth = 0;
  const rc = rbcResolveFor(env, dir);
  if (rc === null) {
    d.why = scratch.why;
  } else {
    d.plan = rbcPlan(env, rc);
  }
  cache.dirs.set(dir, d);
  return d;
};

/**
 * The configuration `rubocop -a` reads for the file at `path` (relative to
 * the working directory, or absolute), with what `cache` keeps from the
 * batch's earlier files.
 */
export const rbConfigFor = (path: string, cache: RbcCache): RbFileConfig => {
  const cfg = new RbFileConfig();
  if (!cache.read) {
    cache.read = true;
    const cwd0 = cache.cwd.length !== 0 ? cache.cwd : rbWorkingDir();
    if (cwd0.length !== 0) {
      const env0 = new RbcEnv(cwd0, cfg);
      env0.projectRoot = rbcProjectRoot(cwd0);
      cache.env = env0;
    }
  }
  const env = cache.env;
  if (env === null) {
    cfg.refuse("the working directory cannot be read");
    return cfg;
  }
  if (rbcOddPath(path, env.cwd)) {
    cfg.refuse("a path relative to another drive, or a device path");
    return cfg;
  }
  const file = rbcExpand(path, env.cwd);
  const dir = rbcDirname(file);
  const d = rbcDirFor(cache, env, dir);
  env.cfg = cfg;
  const plan = d.plan;
  if (plan === null) {
    cfg.refuse(d.why);
    return cfg;
  }
  const rc = plan.rc;
  cfg.file = rc.path;
  cfg.abs = file;
  cfg.env = env;
  cfg.rc = rc;
  rbcApply(env, plan, file);
  return cfg;
};

/**
 * How the Team runs a cop that a directive comment opts in and the
 * configuration does not run (Team#roundup_relevant_cops): 0 nishfmt cannot
 * run it as RuboCop would, 1 it runs, 2 it runs with its corrections not
 * applied, 3 it does not run (the file is excluded from it, or no cop has
 * the name).
 */
export const rbConfigOptIn = (cfg: RbFileConfig, name: string): i32 => {
  const env = cfg.env;
  const rc = cfg.rc;
  if (env === null || rc === null || !cfg.ok) {
    return 0;
  }
  // The batch's other files refuse to their own configurations.
  env.cfg = cfg;
  if (!rbcInList(RB_REGISTRY_NAMES, name)) {
    return 3;
  }
  const sect = rbcForBadge(env, rc, name);
  const relevant = rbcRelevant(env, rc, sect, cfg.abs);
  if (!cfg.ok) {
    return 0;
  }
  if (!relevant) {
    return 3;
  }
  if (!rbcInList(RB_COP_NAMES, name) || rbcChangedParam(env, name, sect).length !== 0) {
    return 0;
  }
  const safe = rbcSafe(sect);
  if (safe && !rbcSafe(rbcDefault(env, name))) {
    return 0;
  }
  cfg.own();
  const sev = cvGet(sect, "Severity");
  if (sev !== null && (sev.kind === CV_STR || sev.kind === CV_SYM) && sev.s === "info") {
    cfg.info.add(name);
  }
  cfg.sects.set(name, sect);
  return rbcFixOff(sect) ? 2 : 1;
};

// ---- TargetFinder ---------------------------------------------------------------

/** File.extname: from the basename's last `.`, its leading dots left out. */
const rbcExtname = (path: string): string => {
  const b = rbcBasename(path);
  let i = 0;
  while (i >= 0 && i < b.length && b.charCodeAt(i) === 46) {
    i++;
  }
  let dot = -1;
  for (let j = i; j >= 0 && j < b.length; j++) {
    if (b.charCodeAt(j) === 46) {
      dot = j;
    }
  }
  return dot < 0 ? "" : b.substring(dot, toI32(b.length));
};

/** The String patterns of an AllCops list, or null when one is a Regexp (or the list is not one). */
const rbcStrPatterns = (cfg: RbFileConfig, all: RbCv | null, key: string): string[] | null => {
  const out: string[] = [];
  const v = cvGet(all, key);
  if (v === null || !cvTruthy(v)) {
    return out;
  }
  const xs = cvArray(v);
  if (xs === null) {
    cfg.refuse(`AllCops: ${key} that is no list`);
    return null;
  }
  for (const x of xs) {
    if (x.kind === CV_REGEXP) {
      cfg.refuse(`the Regexp pattern ${x.s} in AllCops: ${key}`);
      return null;
    }
    if (x.kind === CV_STR) {
      out.push(x.s);
    } else if (x.kind === CV_SYM || x.kind === CV_INT) {
      // all_cops_include maps each to_s.
      out.push(x.s);
    }
  }
  return out;
};

/** What TargetFinder reads for one directory it walks. */
class RbcWalk {
  env: RbcEnv;
  base: string;
  // The base as Dir.glob spells it in the paths of its files (rbcDiskPath).
  disk: string;
  // The base directory's configuration: AllCops Exclude (absolute) and
  // Include, and the directory its relative patterns start from.
  exclude: string[];
  include: string[];
  baseDir: string;
  // The working directory's AllCops Include: the names ruby_file? accepts.
  exts: string[];
  names: string[];
  // combined_exclude_glob_patterns.
  prune: string = "";
  // Each directory's RubyInterpreters (Config#for_all_cops of the file's own configuration).
  interp: Map<string, string[]>;
  constructor(env: RbcEnv, base: string) {
    this.env = env;
    this.base = base;
    this.disk = rbcDiskPath(base);
    this.exclude = [];
    this.include = [];
    this.baseDir = base;
    this.exts = [];
    this.names = [];
    this.interp = new Map<string, string[]>();
  }
}

/** Config#file_to_exclude?. */
const rbcWalkExcluded = (w: RbcWalk, file: string): boolean => {
  for (const p of w.exclude) {
    if (rbcMatchPath(p, file, w.env.cwd)) {
      return true;
    }
  }
  return false;
};

/** Config#file_to_include? (possibly_include_hidden? for a hidden top-level name). */
const rbcWalkIncluded = (w: RbcWalk, file: string): boolean => {
  const rel = rbcRelative(file, w.baseDir);
  if (rel.startsWith(".") && !rel.startsWith("..")) {
    let maybe = false;
    for (const p of w.include) {
      if (p.startsWith(".") || p.indexOf("/.") >= 0) {
        maybe = true;
      }
    }
    if (!maybe) {
      return false;
    }
  }
  for (const p of w.include) {
    if (rbcMatchPath(p, rel, w.env.cwd) || rbcMatchPath(p, file, w.env.cwd)) {
      return true;
    }
  }
  return false;
};

/**
 * TargetFinder#ruby_executable?: a file with no extension, not empty, whose
 * first line has `#!` and, after it, one of the RubyInterpreters (the
 * regexp /#!.*(ruby|...)/; a line that is not valid UTF-8 does not match).
 */
const rbcWalkExecutable = (w: RbcWalk, file: string): boolean => {
  if (rbcExtname(file).length !== 0) {
    return false;
  }
  const read = readBytesSync(file);
  if (read.isErr()) {
    return false;
  }
  const bytes: u8[] = read.value;
  if (bytes.length === 0) {
    return false;
  }
  let e = 0;
  while (e >= 0 && e < bytes.length && bytes[e] !== 10) {
    e++;
  }
  // The line as bytes: a UTF-8 sequence holds no ASCII byte, so the
  // regexp's match is a search of the bytes once the line is valid UTF-8.
  if (!rbcValidUtf8(bytes, e)) {
    return false;
  }
  let hash = -1;
  for (let i = 0; i >= 0 && i < e && i < bytes.length; i++) {
    const j = i + 1;
    if (bytes[i] === 35 && j < e && j < bytes.length && bytes[j] === 33) {
      hash = i;
      break;
    }
  }
  if (hash < 0) {
    return false;
  }
  const names = rbcInterpreters(w, rbcDirname(file));
  if (names === null) {
    return false;
  }
  for (const x of names) {
    if (rbcBytesHave(bytes, add32(hash, 2), e, x)) {
      return true;
    }
  }
  return false;
};

/** The RubyInterpreters of the configuration for files in `dir` (cached), or null when it cannot be read. */
const rbcInterpreters = (w: RbcWalk, dir: string): string[] | null => {
  const known = w.interp.get(dir);
  if (known !== undefined) {
    return known;
  }
  const found: string[] = [];
  const rc = rbcResolveFor(w.env, dir);
  if (rc === null) {
    return null;
  }
  const xs = rbcStrPatterns(w.env.cfg, rbcSection(w.env, rc, "AllCops"), "RubyInterpreters");
  if (xs === null) {
    return null;
  }
  for (const x of xs) {
    for (let i = 0; i < x.length; i++) {
      const c = x.charCodeAt(i);
      // A regexp metacharacter would change what the pattern matches.
      if (!((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 45)) {
        w.env.cfg.refuse(`the RubyInterpreters entry ${x}`);
        return null;
      }
    }
    found.push(x);
  }
  w.interp.set(dir, found);
  return found;
};

/** Whether `b[0, e)` is valid UTF-8 (String#valid_encoding?). */
const rbcValidUtf8 = (b: u8[], e: i32): boolean => {
  let i = 0;
  while (i >= 0 && i < e && i < b.length) {
    const c = toI32(b[i]);
    let k = 0;
    if (c < 0x80) {
      k = 0;
    } else if (c >= 0xc2 && c < 0xe0) {
      k = 1;
    } else if (c >= 0xe0 && c < 0xf0) {
      k = 2;
    } else if (c >= 0xf0 && c < 0xf5) {
      k = 3;
    } else {
      return false;
    }
    for (let j = 1; j <= k; j++) {
      const p = add32(i, j);
      if (p < 0 || p >= e || p >= b.length || (toI32(b[p]) & 0xc0) !== 0x80) {
        return false;
      }
    }
    // Overlong and surrogate forms, as Ruby's UTF-8 rejects them.
    const n1 = add32(i, 1);
    const d = k > 0 && n1 >= 0 && n1 < b.length ? toI32(b[n1]) : 0;
    if (k === 2 && ((c === 0xe0 && d < 0xa0) || (c === 0xed && d >= 0xa0))) {
      return false;
    }
    if (k === 3 && ((c === 0xf0 && d < 0x90) || (c === 0xf4 && d >= 0x90))) {
      return false;
    }
    i = add32(i, add32(k, 1));
  }
  return true;
};

/** Whether the ASCII text `x` occurs in `b[from, e)`. */
const rbcBytesHave = (b: u8[], from: i32, e: i32, x: string): boolean => {
  const k = toI32(x.length);
  if (k === 0) {
    return true;
  }
  for (let i = from; i >= 0 && i < e && i < b.length; i++) {
    let j = 0;
    while (j >= 0 && j < k && j < x.length) {
      const p = add32(i, j);
      if (p < 0 || p >= e || p >= b.length || toI32(b[p]) !== x.charCodeAt(j)) {
        break;
      }
      j++;
    }
    if (j === k) {
      return true;
    }
  }
  return false;
};

/** TargetFinder#ruby_file? (no --stdin). */
const rbcWalkRubyFile = (w: RbcWalk, file: string): boolean => {
  const ext = rbcExtname(file);
  for (const x of w.exts) {
    if (x === ext) {
      return true;
    }
  }
  const b = rbcBasename(file);
  for (const x of w.names) {
    if (x === b) {
      return true;
    }
  }
  return rbcWalkExecutable(w, file);
};

/**
 * File.symlink? for the entry `name` that readdir listed in `dir`: a symbolic
 * link resolves anywhere but to the entry itself, so its real path is not
 * `dir`'s real path joined with `name`. (Not lstat's S_IFLNK:
 * lstatOwnerModeSync reaches POSIX modes, which a Windows build refuses.) A
 * path that does not resolve is not taken for a link.
 */
const rbcIsSymlink = (dir: string, name: string): boolean => {
  const realR = realpathSync(rbcJoin(dir, name));
  const realDirR = realpathSync(dir);
  if (realR.isErr() || realDirR.isErr()) {
    return false;
  }
  return realR.value !== rbcJoin(realDirR.value, name);
};

/**
 * File.realpath of a link in the walk, whose realpathSync is `real`: on
 * Windows Ruby resolves links alone, so a path below the base keeps the
 * drive the base was named by, which realpathSync resolves too when it is
 * a mapped or substituted one.
 */
const rbcWalkReal = (w: RbcWalk, real: string): string => {
  if (!rbcWindows()) {
    return real;
  }
  const top = realpathSync(w.disk);
  if (top.isErr() || !real.startsWith(rbcJoin(top.value, ""))) {
    return real;
  }
  return rbcJoin(w.disk, real.substring(toI32(top.value.length), toI32(real.length)));
};

/**
 * TargetFinder#find_files and #wanted_dir_patterns: every regular file under
 * `dir` (dot names too), not entering a directory the combined Exclude glob
 * matches, nor a symbolic link to one or to a directory above the link.
 */
const rbcWalkDir = (w: RbcWalk, dir: string, out: string[], depth: i32): void => {
  if (depth > 256) {
    return;
  }
  const listed = readdirSync(dir);
  if (listed.isErr()) {
    return;
  }
  const names = listed.value;
  const flags = RBC_FNM_DOTMATCH | RBC_FNM_PATHNAME | RBC_FNM_EXTGLOB;
  for (const name of names) {
    const p = rbcJoin(dir, name);
    if (isDirectorySync(p)) {
      if (rbcFnmatch(w.prune, `${p}/`, flags)) {
        continue;
      }
      if (rbcIsSymlink(dir, name)) {
        const realR = realpathSync(p);
        const realDirR = realpathSync(dir);
        if (realR.isErr() || realDirR.isErr()) {
          continue;
        }
        const real = realR.value;
        if (rbcFnmatch(w.prune, `${rbcWalkReal(w, real)}/`, flags) || realDirR.value.startsWith(real)) {
          continue;
        }
      }
      rbcWalkDir(w, p, out, add32(depth, 1));
      continue;
    }
    // FileTest.file?: a regular file, through a symbolic link too.
    const fd = fileOpen(p);
    if (fd.isOk()) {
      fileClose(fd.value).isOk();
      out.push(p);
    }
  }
};

/** The Ruby files TargetFinder finds in a directory, or why nishfmt cannot say which they are. */
export class RbTargets {
  ok: boolean = true;
  why: string = "";
  // The directory's absolute path, which each file's starts with.
  base: string = "";
  files: string[];
  constructor() {
    this.files = [];
  }
}

/**
 * TargetFinder#target_files_in_dir for the directory `dir` (relative to the
 * working directory `cwd`, or absolute): the files `rubocop -a <dir>` inspects,
 * absolute and sorted. Its configuration (the one RuboCop reads for the
 * directory itself) says which: each file its AllCops Exclude leaves, if
 * ruby_file? accepts it outside a hidden directory, or its AllCops Include
 * matches it.
 */
export const rbTargetsInDir = (dir: string, cwd: string): RbTargets => {
  const t = new RbTargets();
  const cfg = new RbFileConfig();
  if (cwd.length === 0) {
    t.ok = false;
    t.why = "the working directory cannot be read";
    return t;
  }
  if (rbcOddPath(dir, cwd)) {
    t.ok = false;
    t.why = "a path relative to another drive, or a device path";
    return t;
  }
  const env = new RbcEnv(cwd, cfg);
  env.projectRoot = rbcProjectRoot(cwd);
  let d = rbcWindows() ? rbcSlashes(dir) : dir;
  while (d.length > 1 && d.endsWith("/") && !rbcIsRoot(d)) {
    d = d.substring(0, toI32(d.length) - 1);
  }
  const base = rbcExpand(d, cwd);
  const w = new RbcWalk(env, base);
  const rc = rbcResolveFor(env, base);
  const rcp = base === cwd ? rc : rbcResolveFor(env, cwd);
  if (rc === null || rcp === null) {
    t.ok = false;
    t.why = cfg.why;
    return t;
  }
  w.baseDir = rc.baseDir;
  const all = rbcSection(env, rc, "AllCops");
  const ex = rbcStrPatterns(cfg, all, "Exclude");
  const inc = rbcStrPatterns(cfg, all, "Include");
  const incp = rbcStrPatterns(cfg, rbcSection(env, rcp, "AllCops"), "Include");
  if (ex === null || inc === null || incp === null) {
    t.ok = false;
    t.why = cfg.why;
    return t;
  }
  w.exclude = ex;
  w.include = inc;
  for (const p of incp) {
    if (p.startsWith("**/*.")) {
      w.exts.push(p.substring(4, toI32(p.length)));
    } else {
      // pattern.sub('**/', ''): the first `**/`, wherever it is.
      const k = p.indexOf("**/");
      w.names.push(k < 0 ? p : `${p.substring(0, k)}${p.substring(add32(k, 3), toI32(p.length))}`);
    }
  }
  // combined_exclude_glob_patterns: the Exclude patterns that end in
  // `/**/*`, each with its first `<base>/` taken out.
  const pats: string[] = [];
  const prefix = `${base}/`;
  for (const p of ex) {
    if (!p.endsWith("/**/*")) {
      continue;
    }
    const k = p.indexOf(prefix);
    pats.push(k < 0 ? p : `${p.substring(0, k)}${p.substring(add32(k, toI32(prefix.length)), toI32(p.length))}`);
  }
  w.prune = `${base}/{${pats.join(",")}}`;
  const all0: string[] = [];
  t.base = w.disk;
  rbcWalkDir(w, w.disk, all0, 0);
  const bb = rbcBasename(base);
  const hiddenBase = bb.startsWith(".") && bb !== "." && bb !== "..";
  for (const f of all0) {
    let take = false;
    if (hiddenBase) {
      take = rbcWalkRubyFile(w, f);
    } else if (!rbcWalkExcluded(w, f)) {
      // hidden_file_in_dir?
      const rel = f.startsWith(prefix) ? f.substring(toI32(prefix.length), toI32(f.length)) : f;
      const hidden = rel.startsWith(".") || rel.indexOf("/.") >= 0;
      take = (!hidden && rbcWalkRubyFile(w, f)) || rbcWalkIncluded(w, f);
    }
    if (!cfg.ok) {
      t.ok = false;
      t.why = cfg.why;
      return t;
    }
    if (take) {
      t.files.push(f);
    }
  }
  return t;
};
