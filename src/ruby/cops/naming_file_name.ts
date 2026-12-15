// Naming/FileName (detection only; ExpectMatchingDefinition, Regex,
// AllowedAcronyms, CheckDefinitionPathHierarchy,
// CheckDefinitionPathHierarchyRoots and IgnoreExecutableScripts from the
// configuration). Its offense is a global one (line 1, column 0, empty).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { add32, sub32 } from "../../core/arr";
import { fault } from "../../core/fault";
import {
  NT_BLOCK,
  NT_CASGN,
  NT_CBASE,
  NT_CLASS,
  NT_CONST,
  NT_MODULE,
  NT_SCLASS,
  NT_SELF,
  NT_SEND,
  V_NIL,
} from "../ast";
import { rbcExpand } from "../cfgpath";
import { RbxRegexp, rbxCompile, rbxMatch } from "../cfgregexp";
import { CV_BOOL, CV_NIL, cvGet, cvIs } from "../cfgval";
import { RbCop } from "../cop";
import { RbSource } from "../source";
import { nmhAsciiDigit, nmhCps, nmhLower } from "./naming_help";
import { ssxGlobalConst, ssxInList, ssxIs, ssxMeth } from "./style_syntax_help";

// The AllCops Include basenames with a capital letter (Config#allowed_camel_case_file?).
const NFN_CAMEL: string =
  " Appraisals Berksfile Brewfile Buildfile Capfile Dangerfile Deliverfile Fastfile Gemfile Guardfile Jarfile Mavenfile Podfile Puppetfile Rakefile Schemafile Snapfile Steepfile Thorfile Vagrantfile ";

/** The part of a path after its last `/`, and the index where it starts. */
const nfnBaseStart = (path: string): i32 => {
  let i = toI32(path.length) - 1;
  while (i >= 0 && path.charCodeAt(i) !== 47) {
    i--;
  }
  return i + 1;
};

/** Whether a directory of the path starts with `.` (`**` does not enter it); `.` and `..` excepted. */
const nfnHiddenDir = (path: string, baseStart: i32): boolean => {
  let a = 0;
  for (let i = 0; i < baseStart && i < path.length; i++) {
    if (path.charCodeAt(i) !== 47) {
      continue;
    }
    const part = path.substring(a, i);
    if (part.length > 0 && part !== "." && part !== ".." && part.charCodeAt(0) === 46) {
      return true;
    }
    a = i + 1;
  }
  return false;
};

/** filename_good?: the basename without a leading dot and its extension, matching Regex (null: SNAKE_CASE). */
const nfnGood = (basename: string, regex: RbxRegexp | null): boolean => {
  let b = basename;
  if (b.startsWith(".")) {
    b = b.substring(1, toI32(b.length));
  }
  // sub(/\.[^.]+$/, '')
  let k = toI32(b.length) - 1;
  while (k >= 0 && b.charCodeAt(k) !== 46) {
    k--;
  }
  if (k >= 0 && k < toI32(b.length) - 1) {
    b = b.substring(0, k);
  }
  // sub('+', '_')
  const plus = b.indexOf("+");
  if (plus >= 0) {
    b = `${b.substring(0, plus)}_${b.substring(add32(plus, 1), toI32(b.length))}`;
  }
  if (regex !== null) {
    const m = rbxMatch(regex, b);
    if (m < 0) {
      // Not UTF-8, where Ruby raises: never a path nishfmt formats.
      fault();
    }
    return m === 1;
  }
  // /^[\d[[:lower:]]_.?!]+$/
  const cs = nmhCps(b);
  if (cs.length === 0) {
    return false;
  }
  for (const c of cs) {
    if (!(nmhAsciiDigit(c) || nmhLower(c) || c === 95 || c === 46 || c === 63 || c === 33)) {
      return false;
    }
  }
  return true;
};

const nfnRoots = (): string[] => ["lib", "spec", "test", "src"];

const nfnAcronyms = (): string[] => [
  "CLI",
  "DSL",
  "ACL",
  "API",
  "ASCII",
  "CPU",
  "CSS",
  "DNS",
  "EOF",
  "GUID",
  "HTML",
  "HTTP",
  "HTTPS",
  "ID",
  "IP",
  "JSON",
  "LHS",
  "QPS",
  "RAM",
  "RHS",
  "RPC",
  "SLA",
  "SMTP",
  "SQL",
  "SSH",
  "TCP",
  "TLS",
  "TTL",
  "UDP",
  "UI",
  "UID",
  "UUID",
  "URI",
  "URL",
  "UTF8",
  "VM",
  "XML",
  "XMPP",
  "XSRF",
  "XSS",
];

/** Whether `s` is ASCII, where String#capitalize is ASCII case mapping. */
const nfnAscii = (s: string): boolean => {
  for (let i = 0; i < toI32(s.length); i++) {
    if (s.charCodeAt(i) >= 128) {
      return false;
    }
  }
  return true;
};

/** String#capitalize of an ASCII string. */
const nfnCapitalize = (s: string): string => {
  const out: string[] = [];
  for (let i = 0; i < toI32(s.length); i++) {
    const c = s.charCodeAt(i);
    if (i === 0 && c >= 97 && c <= 122) {
      out.push(String.fromCharCode(sub32(c, 32)));
    } else if (i > 0 && c >= 65 && c <= 90) {
      out.push(String.fromCharCode(add32(c, 32)));
    } else {
      out.push(s.substring(i, add32(i, 1)));
    }
  }
  return out.join("");
};

/** `s.gsub(pat, rep)` for a String `pat` that is not empty. */
const nfnGsub = (s: string, pat: string, rep: string): string => {
  const out: string[] = [];
  const n = toI32(s.length);
  const pl = toI32(pat.length);
  let i = 0;
  while (i < n) {
    const j = s.indexOf(pat, i);
    if (j < 0) {
      out.push(s.substring(i, n));
      break;
    }
    out.push(s.substring(i, j));
    out.push(rep);
    i = add32(j, pl);
  }
  return out.join("");
};

/**
 * to_module_name: the component up to its first `.`, split at `_`, each
 * word capitalized; null for one that is not ASCII, whose capitalize is
 * Unicode's.
 */
const nfnModuleName = (c: string): string | null => {
  const dot = c.indexOf(".");
  const b = dot < 0 ? c : c.substring(0, dot);
  if (!nfnAscii(b)) {
    return null;
  }
  const out: string[] = [];
  let i = 0;
  const n = toI32(b.length);
  while (i <= n) {
    const j = b.indexOf("_", i);
    const e = j < 0 ? n : j;
    out.push(nfnCapitalize(b.substring(i, e)));
    i = add32(e, 1);
  }
  return out.join("");
};

/**
 * find_class_or_module with its namespace_matches? and partial_matcher!: the
 * expected namespace `exp`, of which the first `top` names remain (the
 * matchers pop it, and what one definition pops stays popped for the next).
 */
class NfnFind {
  src: RbSource;
  acronyms: string[];
  exp: string[];
  top: i32;

  constructor(src: RbSource, acronyms: string[], exp: string[]) {
    this.src = src;
    this.acronyms = acronyms;
    this.exp = exp;
    this.top = toI32(exp.length);
  }

  /** match_acronym?: `name` with each acronym capitalized, equal to `expected`. */
  private acronym(expected: string, name: string): boolean {
    let r = name;
    for (const a of this.acronyms) {
      if (a.length > 0) {
        r = nfnGsub(r, a, nfnCapitalize(a));
      }
    }
    return expected === r;
  }

  /** `expected.pop if name == expected.last || match_acronym?(expected.last, name)`. */
  private consider(name: string): void {
    const t = this.top;
    if (t <= 0 || t > this.exp.length) {
      // An empty list's last is nil, which no constant's name equals.
      return;
    }
    const last = this.exp[t - 1];
    if (name === last || this.acronym(last, name)) {
      this.top = t - 1;
    }
  }

  /** partial_matcher!'s lambda on a constant's namespace `n` (nil, cbase or const), after `first`'s name when there is one. */
  private partial(first: string | null, n0: i32): void {
    if (first !== null) {
      this.consider(first);
    }
    const a = this.src.a;
    let n = n0;
    while (n !== V_NIL && a.isNode(n)) {
      const t = a.type(n);
      if (t === NT_CBASE) {
        return;
      }
      if (t === NT_SELF) {
        // `*self_node` has no children: a nil name, then nil.
        this.consider("");
        return;
      }
      if (t !== NT_CONST) {
        // A namespace that is an expression: RuboCop reads its children as a constant's.
        fault();
        return;
      }
      this.consider(a.text(a.kid(n, 1)));
      n = a.kid(n, 0);
    }
  }

  /** match?: nothing left, or only Object. */
  private matched(): boolean {
    const t = this.top;
    return t === 0 || (t === 1 && this.exp.length > 0 && this.exp[0] === "Object");
  }

  /** namespace_matches? for definition `node`, whose constant's namespace is `ns`. */
  private namespaceMatches(node: i32, ns: i32): boolean {
    const src = this.src;
    this.partial(null, ns);
    let p = src.parent(node);
    while (p !== V_NIL) {
      const t = src.a.type(p);
      if (t === NT_SCLASS) {
        return false;
      }
      if (t === NT_CLASS || t === NT_MODULE || t === NT_CASGN) {
        const d = nfnDefinedModule(src, p, false);
        if (d !== V_NIL) {
          const c = d === p ? src.a.kid(p, 0) : V_NIL;
          if (c === V_NIL) {
            // casgn: its scope and name.
            this.partial(src.a.text(src.a.kid(p, 1)), src.a.kid(p, 0));
          } else {
            this.partial(src.a.text(src.a.kid(c, 1)), src.a.kid(c, 0));
          }
        }
      }
      p = src.parent(p);
    }
    return this.matched();
  }

  /** find_class_or_module: whether a definition in the file matches the expected namespace. */
  find(): boolean {
    const src = this.src;
    const a = src.a;
    if (src.root === V_NIL) {
      return false;
    }
    // name = namespace.pop (nil when empty, which no constant's name matches).
    const t0 = this.top;
    if (t0 <= 0 || t0 > this.exp.length) {
      return false;
    }
    const name = this.exp[t0 - 1];
    this.top = t0 - 1;
    for (const n of src.pre) {
      const t = a.type(n);
      if (t !== NT_CLASS && t !== NT_MODULE && t !== NT_CASGN) {
        continue;
      }
      const d = nfnDefinedModule(src, n, true);
      if (d === V_NIL) {
        continue;
      }
      // The constant's scope and name: the class or module name's, or the casgn's own.
      const c = t === NT_CASGN ? n : a.kid(n, 0);
      const constName = a.text(a.kid(c, 1));
      if (name !== constName && !this.acronym(name, constName)) {
        continue;
      }
      if (this.top === 0 || this.namespaceMatches(n, a.kid(c, 0))) {
        return true;
      }
    }
    return false;
  }
}

/** `(send #global_const?(...) :new ...)`, of Class or Module, or Struct when `struct`. */
const nfnConstructor = (src: RbSource, n: i32, struct: boolean): boolean => {
  if (!ssxIs(src, n, NT_SEND) || ssxMeth(src, n) !== "new") {
    return false;
  }
  const r = src.a.kid(n, 0);
  return (
    ssxGlobalConst(src, r, "Class") || ssxGlobalConst(src, r, "Module") || (struct && ssxGlobalConst(src, r, "Struct"))
  );
};

/**
 * Node#defined_module (with `struct`, FileName#find_definition, which adds
 * defined_struct): `n` when it defines a module, else V_NIL. A class or
 * module whose name is a constant; a casgn of `Class.new` or `Module.new`
 * (or `Struct.new`), called or with a block.
 */
const nfnDefinedModule = (src: RbSource, n: i32, struct: boolean): i32 => {
  const a = src.a;
  const t = a.type(n);
  if (t === NT_CLASS || t === NT_MODULE) {
    return ssxIs(src, a.kid(n, 0), NT_CONST) ? n : V_NIL;
  }
  if (t !== NT_CASGN || a.nKid(n) < 3) {
    return V_NIL;
  }
  const v = a.kid(n, 2);
  if (nfnConstructor(src, v, struct)) {
    return n;
  }
  return ssxIs(src, v, NT_BLOCK) && nfnConstructor(src, a.kid(v, 0), struct) ? n : V_NIL;
};

/**
 * to_namespace: the module names of the path's components after the last
 * one that is a root, or of its last component alone when none is; null when
 * one is not ASCII.
 */
const nfnToNamespace = (path: string, roots: string[]): string[] | null => {
  // Pathname#each_filename.
  const comps: string[] = [];
  let i = 0;
  const n = toI32(path.length);
  while (i < n) {
    const j = path.indexOf("/", i);
    const e = j < 0 ? n : j;
    if (e > i) {
      comps.push(path.substring(i, e));
    }
    i = add32(e, 1);
  }
  let start = -1;
  for (let k = toI32(comps.length) - 1; k >= 0 && k < comps.length; k--) {
    let root = false;
    for (const r of roots) {
      if (r === comps[k]) {
        root = true;
      }
    }
    if (root) {
      start = add32(k, 1);
      break;
    }
  }
  const out: string[] = [];
  if (start < 0) {
    const last = toI32(comps.length) - 1;
    if (last < 0 || last >= comps.length) {
      fault();
      return null;
    }
    const m = nfnModuleName(comps[last]);
    if (m === null) {
      return null;
    }
    out.push(m);
    return out;
  }
  for (let k = start; k >= 0 && k < comps.length; k++) {
    const m = nfnModuleName(comps[k]);
    if (m === null) {
      return null;
    }
    out.push(m);
  }
  return out;
};

export class CopNamingFileName {
  c: RbCop;
  expectMatching: boolean = false;
  checkHierarchy: boolean = true;
  roots: string[];
  regex: RbxRegexp | null = null;
  ignoreExecutable: boolean = true;
  acronyms: string[];

  constructor() {
    this.c = new RbCop("Naming/FileName");
    this.roots = nfnRoots();
    this.acronyms = nfnAcronyms();
  }
  // nishfmt: detect-only

  /** Whether the cop's `key` is nil or false (or unset), which RuboCop reads as its `|| default`. */
  private falsy(key: string): boolean {
    const v = cvGet(this.c.sect, key);
    return v === null || v.kind === CV_NIL || (v.kind === CV_BOOL && cvIs(v, false));
  }

  private refuse(key: string): void {
    if (this.c.bad.length === 0) {
      this.c.bad = key;
    }
  }

  configure(): void {
    this.expectMatching = this.c.bool("ExpectMatchingDefinition", false);
    this.checkHierarchy = this.c.bool("CheckDefinitionPathHierarchy", true);
    this.ignoreExecutable = this.c.bool("IgnoreExecutableScripts", true);
    // `cop_config['CheckDefinitionPathHierarchyRoots'] || []`, and the same for AllowedAcronyms.
    this.roots = this.falsy("CheckDefinitionPathHierarchyRoots")
      ? []
      : this.c.strs("CheckDefinitionPathHierarchyRoots", nfnRoots());
    this.acronyms = this.falsy("AllowedAcronyms") ? [] : this.c.strs("AllowedAcronyms", nfnAcronyms());
    if (this.expectMatching) {
      for (const a of this.acronyms) {
        if (!nfnAscii(a)) {
          // String#capitalize past ASCII is Unicode's case mapping.
          this.refuse("AllowedAcronyms");
        }
      }
    }
    // `basename.match?(regex || SNAKE_CASE)`: a String is a Regexp's source.
    this.regex = null;
    if (!this.falsy("Regex")) {
      const re = rbxCompile(this.c.str("Regex", ""));
      if (re === null) {
        this.refuse("Regex");
      } else {
        this.regex = re;
      }
    }
  }

  /** perform_class_and_module_naming_checks: whether the file lacks the definition its path names. */
  private noDefinition(src: RbSource, path: string, base: string): boolean {
    if (this.checkHierarchy) {
      // processed_source.file_path is absolute (File.expand_path).
      const cwd = realpathSync(".");
      if (cwd === null) {
        fault();
        return false;
      }
      const ns = nfnToNamespace(rbcExpand(path, cwd), this.roots);
      if (ns === null) {
        fault();
        return false;
      }
      if (!new NfnFind(src, this.acronyms, ns).find()) {
        return true;
      }
    }
    const ns = nfnToNamespace(base, this.roots);
    if (ns === null) {
      fault();
      return false;
    }
    return !new NfnFind(src, this.acronyms, ns).find();
  }

  run(src: RbSource): void {
    this.c.begin(src);
    const path = src.p.st.path;
    const bs = nfnBaseStart(path);
    const base = path.substring(bs, toI32(path.length));
    // allowed_camel_case_file?
    if (base.endsWith(".gemspec") && base !== ".gemspec") {
      return;
    }
    if (
      !nfnHiddenDir(path, bs) &&
      (ssxInList(NFN_CAMEL, base) || (base.endsWith("Fastfile") && !base.startsWith(".")))
    ) {
      return;
    }
    if (nfnGood(base, this.regex)) {
      if (this.expectMatching && this.noDefinition(src, path, base)) {
        this.c.offense(0, 0);
      }
      return;
    }
    // bad_filename_allowed?: an executable script.
    if (this.ignoreExecutable && src.at(0) === 35 && src.at(1) === 33) {
      return;
    }
    this.c.offense(0, 0);
  }
}
