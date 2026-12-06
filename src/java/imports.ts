// google-java-format's import fixes, run on the text before formatting:
// ImportOrderer (static imports first, then the rest, each sorted, one blank
// line between the two groups) and RemoveUnusedImports (an import whose
// simple name is never an identifier in the code or a javadoc reference
// goes, as do java.lang and same-package imports). 2.0.0's module imports
// (`import module m;`, a third group) are left out: javac 21, which the
// reference runs on, rejects them, and so does the parser.
//
// Ported from google-java-format 2.0.0 (Apache License 2.0, Copyright 2015 Google Inc.).

import { atI32, atU8, newBools, sub32 } from "../core/arr";
import { fault, faulted } from "../core/fault";
import { Out } from "../core/out";
import { GInput, TF_BLOCK_COMMENT, TF_LINE_COMMENT, TF_NEWLINE, TF_SPACES, TF_TOKEN } from "../gdoc/input";
import {
  FL_IMPLICIT,
  FL_STATIC,
  JTree,
  N_CLASS,
  N_IDENTIFIER,
  N_IMPORT,
  N_MEMBER_SELECT,
  N_METHOD,
  N_NEW_CLASS,
  N_VARIABLE,
} from "./ast";
import { JdDocRefs, jdCommentText } from "./docrefs";
import { JK_IDENT } from "./lexer";

class Imp {
  name: string = "";
  isStatic: boolean = false;
  trailing: string = "";
}

/** Java's String.compareTo for ASCII-ish text: byte order, then length. */
export const strCompare = (a: string, b: string): i32 => {
  for (let i = 0; i < a.length && i < b.length; i++) {
    const d = a.charCodeAt(i) - b.charCodeAt(i);
    if (d !== 0) {
      return d;
    }
  }
  return toI32(a.length) - toI32(b.length);
};

const impBefore = (a: Imp, b: Imp): i32 => {
  if (a.isStatic !== b.isStatic) {
    return a.isStatic ? -1 : 1;
  }
  return strCompare(a.name, b.name);
};

/** The line separator gjf guesses: the first line break's. */
export const guessSeparator = (src: u8[], n: i32): string => {
  for (let i = 0; i < n; i++) {
    if (i >= src.length) {
      fault();
      return "\n";
    }
    const c = toI32(src[i]);
    if (c === 13) {
      return i + 1 < n && atU8(src, i + 1) === 10 ? "\r\n" : "\r";
    }
    if (c === 10) {
      return "\n";
    }
  }
  return "\n";
};

const isJavaWs = (c: i32): boolean => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11;

/**
 * ImportOrderer.reorderImports over lexed toks. `reorder` writes the new text
 * to `out` and answers true, or answers false: with `failure` set when gjf
 * would refuse the file, with it empty when the text stays as it is.
 */
export class ImportFixer {
  // Why reorder gave up on the file ("" when it did not): ImportOrderer's
  // FormatterException, which fails the whole file.
  failure: string = "";

  /** The text with its imports reordered, or null to keep it. `inp` holds the lexed text. */
  reorder(inp: GInput, out: Out): boolean {
    this.failure = "";
    const src = inp.src;
    const n = inp.n;
    // The scans below stop at the EOF tok (empty text, flags TF_TOKEN), which
    // matches none of their tests, so `i` stays below `nToks` and each `i++`
    // after a test that held fits.
    const nToks = inp.nToks;
    if (nToks <= 0) {
      // No toks, so no `import` either.
      return false;
    }
    // The toks before the first class, interface or enum keyword.
    let stop = nToks - 1; // EOF
    for (let t = 0; t < nToks; t++) {
      if (
        (atI32(inp.tFlags, t) & TF_TOKEN) !== 0 &&
        atI32(inp.tKind, t) === JK_IDENT &&
        (inp.is(t, "class") || inp.is(t, "interface") || inp.is(t, "enum"))
      ) {
        stop = t;
        break;
      }
    }
    // The first identifier token that is `import`.
    let first = -1;
    for (let t = 0; t < stop; t++) {
      if (this.isIdentTok(inp, t) && inp.is(t, "import")) {
        first = t;
        break;
      }
    }
    if (first < 0) {
      return false;
    }
    const sep = guessSeparator(src, n);
    let unindented = first;
    if (first > 0 && (atI32(inp.tFlags, first - 1) & TF_SPACES) !== 0 && this.isSpaceTok(inp, first - 1)) {
      unindented = first - 1;
    }
    const imps: Imp[] = [];
    let i = first;
    let afterLast = i;
    while (i < stop && inp.is(i, "import")) {
      i++;
      if (i < nToks && this.isSpaceTok(inp, i)) {
        i++;
      }
      const isStatic = inp.is(i, "static");
      // ImportType.MODULE: the word after `import`, so `import module.Foo;`
      // then has no identifier ("Unexpected token after import: .").
      const isModule = !isStatic && inp.is(i, "module");
      if (isStatic || isModule) {
        if (i >= nToks) {
          fault();
          return false;
        }
        i++;
        if (i < nToks && this.isSpaceTok(inp, i)) {
          i++;
        }
      }
      if (!this.isIdentTok(inp, i)) {
        this.failure = isModule
          ? "a module import (ImportType.MODULE): unexpected token after import"
          : "unexpected token after import";
        return false;
      }
      // The imported name.
      let name = "";
      while (true) {
        if (i >= nToks || !this.isIdentTok(inp, i)) {
          this.failure = "unexpected token in an imported name";
          return false;
        }
        name = name + inp.text(i);
        i++;
        if (i >= nToks || !inp.is(i, ".")) {
          break;
        }
        name = `${name}.`;
        i++;
        if (i < nToks && inp.is(i, "*")) {
          name = `${name}*`;
          i++;
          break;
        }
      }
      if (i < nToks && this.isSpaceTok(inp, i)) {
        i++;
      }
      if (!inp.is(i, ";")) {
        this.failure = "no ; after an import";
        return false;
      }
      while (i < nToks && inp.is(i, ";")) {
        i++;
      }
      let trailing = "";
      if (i < nToks && this.isSpaceTok(inp, i)) {
        trailing = trailing + inp.text(i);
        i++;
      }
      if ((atI32(inp.tFlags, i) & TF_NEWLINE) !== 0) {
        if (i >= nToks) {
          fault();
          return false;
        }
        trailing = trailing + inp.text(i);
        i++;
      }
      while ((atI32(inp.tFlags, i) & TF_LINE_COMMENT) !== 0) {
        if (i >= nToks) {
          fault();
          return false;
        }
        trailing = trailing + inp.text(i);
        i++;
        if ((atI32(inp.tFlags, i) & TF_NEWLINE) !== 0) {
          if (i >= nToks) {
            fault();
            return false;
          }
          trailing = trailing + inp.text(i);
          i++;
        }
      }
      while (i < nToks && inp.is(i, ";")) {
        i++;
      }
      const imp = new Imp();
      imp.name = name;
      imp.isStatic = isStatic;
      imp.trailing = trailing;
      // An ImmutableSortedSet: insert in order, the first of equals wins.
      let pos = toI32(imps.length);
      let dup = false;
      for (let q = 0; q < toI32(imps.length); q++) {
        const c = impBefore(imp, imps[q]);
        if (c === 0) {
          dup = true;
          // The set keeps the first, and with it only the first's trailing
          // comment: gjf drops this one's. nishfmt keeps it, after the
          // first's, as the trailing comment lines gjf moves with an import.
          if (!isBlankString(imp.trailing)) {
            const kept = imps[q];
            kept.trailing = impJoinTrailing(kept.trailing, imp.trailing, sep);
          }
          break;
        }
        if (c < 0) {
          pos = q;
          break;
        }
      }
      if (!dup) {
        imps.push(imp);
        // `pos` is at most the old length, so every index below is in `imps`.
        for (let q = toI32(imps.length) - 1; q > pos && q > 0 && q < imps.length; q--) {
          imps[q] = imps[q - 1];
        }
        if (pos < 0 || pos >= imps.length) {
          fault();
          return false;
        }
        imps[pos] = imp;
      }
      afterLast = i;
      while (i < stop && ((atI32(inp.tFlags, i) & TF_NEWLINE) !== 0 || this.isSpaceTok(inp, i))) {
        i++;
      }
    }
    // A later import before the class means they are not contiguous.
    for (let t = afterLast; t < stop; t++) {
      if (this.isIdentTok(inp, t) && inp.is(t, "import")) {
        this.failure = "imports not contiguous";
        return false;
      }
    }
    out.n = 0;
    const prefixEnd = atI32(inp.tPos, unindented);
    out.range(src, 0, prefixEnd);
    if (prefixEnd > 0) {
      const c = atU8(src, prefixEnd - 1);
      if (c !== 10 && c !== 13) {
        out.str(sep);
        out.str(sep);
      }
    }
    if (imps.length === 0) {
      fault();
      return false;
    }
    // Whether the import before was static (the first has none before it).
    let prevStatic = false;
    for (const imp of imps) {
      if (prevStatic && !imp.isStatic) {
        out.str(sep);
      }
      out.str("import ");
      if (imp.isStatic) {
        out.str("static ");
      }
      out.str(imp.name);
      out.str(";");
      if (isBlankString(imp.trailing)) {
        out.str(sep);
      } else {
        out.str(imp.trailing);
      }
      prevStatic = imp.isStatic;
    }
    // The tail: the rest of the text with its leading whitespace trimmed.
    let ts = afterLast < nToks ? atI32(inp.tPos, afterLast) : n;
    while (ts < n) {
      if (ts < 0 || ts >= src.length) {
        fault();
        return false;
      }
      if (!isJavaWs(toI32(src[ts]))) {
        break;
      }
      ts++;
    }
    if (ts < n) {
      out.str(sep);
      out.range(src, ts, n);
    }
    return true;
  }

  private isIdentTok(inp: GInput, t: i32): boolean {
    if (t >= inp.nToks) {
      return false;
    }
    const tFlags = inp.tFlags;
    const tPos = inp.tPos;
    const tEnd = inp.tEnd;
    if (t < 0 || t >= tFlags.length || t >= tPos.length || t >= tEnd.length) {
      fault();
      return false;
    }
    if ((tFlags[t] & TF_TOKEN) === 0 || tEnd[t] === tPos[t]) {
      return false;
    }
    const c = atU8(inp.src, tPos[t]);
    return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || c >= 128;
  }

  private isSpaceTok(inp: GInput, t: i32): boolean {
    if (t >= inp.nToks) {
      return false;
    }
    const tPos = inp.tPos;
    const tEnd = inp.tEnd;
    if (t < 0 || t >= tPos.length || t >= tEnd.length) {
      fault();
      return false;
    }
    if (tEnd[t] === tPos[t]) {
      return false;
    }
    const c = atU8(inp.src, tPos[t]);
    return c === 32 || c === 9 || c === 12;
  }

  /**
   * RemoveUnusedImports over a parsed tree; writes the text without the
   * unused imports into `out`. Answers 1 when any went, 0 when none did,
   * and -1 when it cannot tell what javac's doc comment trees hold.
   */
  removeUnused(inp: GInput, t: JTree, root: i32, out: Out): i32 {
    const used = new NameSet();
    // UnusedImportScanner.visitIdentifier: identifiers everywhere but in imports.
    const kind = t.kind;
    for (let x = 0; x < t.n; x++) {
      if (x >= kind.length) {
        fault();
        return -1;
      }
      if (kind[x] === N_IDENTIFIER) {
        const name = atI32(t.name, x);
        if (name >= 0) {
          used.add(inp, name);
        }
      }
    }
    // Identifiers in imports do not count: undo them.
    const imports = atI32(t.c, root);
    for (let i = 0; i < t.len(imports); i++) {
      this.unmark(inp, t, atI32(t.a, t.at(imports, i)), used);
    }
    const pkgNode = atI32(t.b, root);
    const pkg = pkgNode >= 0 ? qualifiedName(inp, t, pkgNode) : "";
    // isUnused: 1 unused, 0 used, 2 unused unless a doc comment uses it.
    const fate: i32[] = [];
    let open = false;
    for (let i = 0; i < t.len(imports); i++) {
      const imp = t.at(imports, i);
      const q = atI32(t.a, imp);
      let f = 0;
      if (atI32(t.kind, q) === N_MEMBER_SELECT) {
        const qualifier = qualifiedName(inp, t, atI32(t.a, q));
        const simple = inp.text(atI32(t.name, q));
        if (qualifier === "java.lang") {
          f = 1;
        } else if (pkgNode >= 0 && pkg === qualifier) {
          f = 1;
        } else if (simple === "*" || used.has(simple)) {
          f = 0;
        } else {
          f = 2;
          open = true;
        }
      }
      fate.push(f);
    }
    if (open) {
      // usedInJavadoc: the references in the doc comments javac attaches to
      // the trees the scanner visits.
      const docs = new JdDocRefs();
      const docNames = new NameSet();
      const comments = this.docComments(inp, t, root);
      for (let i = 0; i < toI32(comments.length); i++) {
        const c = comments[i];
        const text = jdCommentText(inp.src, atI32(inp.tPos, c), atI32(inp.tEnd, c));
        if (text === null) {
          return -1;
        }
        docs.run(text);
        if (docs.undecidable) {
          return -1;
        }
        for (let j = 0; j < docs.nNames && j < docs.names.length; j++) {
          docNames.addStr(docs.names[j]);
        }
      }
      for (let i = 0; i < t.len(imports) && i < fate.length; i++) {
        if (fate[i] === 2) {
          const q = atI32(t.a, t.at(imports, i));
          const v = docNames.has(inp.text(atI32(t.name, q))) ? 0 : 1;
          if (i < fate.length) {
            fate[i] = v;
          }
        }
      }
    }
    const src = inp.src;
    const n = inp.n;
    const sep = guessSeparator(src, n);
    out.n = 0;
    // gjf deletes an unused import's text, and a comment inside it with it.
    // nishfmt keeps each such comment, on a line of its own before the first
    // import: a comment between imports would end them (ImportOrderer's
    // "Imports not contiguous"), and one before them is the prefix it keeps.
    const firstStart = t.len(imports) > 0 ? atI32(t.start, t.at(imports, 0)) : 0;
    out.range(src, 0, firstStart);
    let at = firstStart;
    for (let i = 0; i < t.len(imports) && i < fate.length; i++) {
      if (fate[i] === 1) {
        const imp = t.at(imports, i);
        this.keepComments(inp, atI32(t.start, imp), atI32(t.end, imp), sep, out);
      }
    }
    let any = false;
    for (let i = 0; i < t.len(imports) && i < fate.length; i++) {
      if (fate[i] !== 1) {
        continue;
      }
      const imp = t.at(imports, i);
      let end = atI32(t.end, imp);
      let e = end;
      while (e < n) {
        if (e < 0 || e >= src.length) {
          fault();
          return -1;
        }
        if (toI32(src[e]) !== 32) {
          break;
        }
        e++;
      }
      if (e < n) {
        end = e;
      }
      const sl = toI32(sep.length);
      const sepEnd = toI64(end) + toI64(sl);
      if (sepEnd < toI64(n) && matchesAt(src, end, sep)) {
        // Below `n`, so the conversion is exact.
        end = toI32(sepEnd);
      }
      out.range(src, at, atI32(t.start, imp));
      at = end;
      any = true;
    }
    if (!any) {
      return 0;
    }
    out.range(src, at, n);
    return 1;
  }

  /** Writes each comment among bytes [a, e) of `inp`, then `sep`, to `out`. */
  private keepComments(inp: GInput, a: i32, e: i32, sep: string, out: Out): void {
    const tPos = inp.tPos;
    const tEnd = inp.tEnd;
    const tFlags = inp.tFlags;
    for (let k = 0; k < inp.nToks && k < tPos.length && k < tEnd.length && k < tFlags.length; k++) {
      const p = tPos[k];
      if (p >= e) {
        return;
      }
      if (p >= a && (tFlags[k] & (TF_LINE_COMMENT | TF_BLOCK_COMMENT)) !== 0) {
        out.range(inp.src, p, tEnd[k]);
        out.str(sep);
      }
    }
  }

  private unmark(inp: GInput, t: JTree, q: i32, used: NameSet): void {
    // Identifiers inside an import were added by the scan above; the import's
    // first identifier is the only IDENTIFIER node in it. Removing it is only
    // right when no other use exists, so count instead of set.
    const kind = t.kind;
    const ta = t.a;
    let x = q;
    while (true) {
      if (x < 0 || x >= kind.length) {
        fault();
        return;
      }
      if (kind[x] !== N_MEMBER_SELECT) {
        break;
      }
      if (x >= ta.length) {
        fault();
        return;
      }
      x = ta[x];
    }
    if (atI32(kind, x) === N_IDENTIFIER) {
      used.remove(inp, atI32(t.name, x));
    }
  }

  /**
   * The toks of the doc comments javac's parser attaches to the trees the
   * scanner visits (each scanned with its tree's first child): the package
   * declaration's and the module's, the compilation unit's (no package, an
   * import first), and each class's, method's, field's and enum constant's.
   * Locals, parameters, record components and initializers get none. A
   * tree's doc comment is the last comment that starts with `/**` among
   * those between the token before the tree and its first token, which for
   * the first type declaration (no package, no import) is the file's first
   * token, and for a field or method of an implicitly declared class the
   * token after its modifiers.
   */
  private docComments(inp: GInput, t: JTree, root: i32): i32[] {
    const docs: i32[] = [];
    const pkgNode = atI32(t.b, root);
    const module = atI32(t.e, root);
    const imports = atI32(t.c, root);
    const decls = atI32(t.d, root);
    const noImports = t.len(imports) === 0;
    if (pkgNode >= 0 || (module < 0 && !noImports)) {
      pushDoc(docs, docBeforeToken(inp, 0));
    }
    if (module >= 0) {
      pushDoc(docs, docBefore(inp, atI32(t.start, module)));
    }
    // Classes that are not declared by name: anonymous bodies.
    const n = t.n;
    const anon = newBools(n);
    const kind = t.kind;
    for (let x = 0; x < n && x < kind.length; x++) {
      if (kind[x] === N_NEW_CLASS) {
        const body = atI32(t.e, x);
        if (body >= 0 && body < anon.length) {
          anon[body] = true;
        }
      }
    }
    for (let i = 0; i < t.len(decls); i++) {
      const d = t.at(decls, i);
      if (d >= 0 && d < anon.length) {
        // Handled here, so not again below.
        anon[d] = true;
      }
      if (atI32(t.kind, d) !== N_CLASS || (atI32(t.flags, d) & FL_IMPLICIT) !== 0) {
        continue;
      }
      pushDoc(docs, i === 0 && pkgNode < 0 && noImports ? docBeforeToken(inp, 0) : docBefore(inp, atI32(t.start, d)));
    }
    for (let x = 0; x < n && x < kind.length; x++) {
      if (kind[x] !== N_CLASS) {
        continue;
      }
      const implicit = (atI32(t.flags, x) & FL_IMPLICIT) !== 0;
      if (!implicit && !(x < anon.length && anon[x])) {
        pushDoc(docs, docBefore(inp, atI32(t.start, x)));
      }
      const members = atI32(t.f, x);
      for (let i = 0; i < t.len(members); i++) {
        const m = t.at(members, i);
        const k = atI32(t.kind, m);
        if (k !== N_METHOD && k !== N_VARIABLE) {
          continue;
        }
        if (!implicit) {
          pushDoc(docs, docBefore(inp, atI32(t.start, m)));
          continue;
        }
        // topLevelMethodOrFieldDeclaration takes the comment after the modifiers.
        const mods = atI32(t.a, m);
        const modsEnd = mods >= 0 && atI32(t.start, mods) >= 0 ? atI32(t.end, mods) : -1;
        if (modsEnd < 0) {
          pushDoc(docs, docBefore(inp, atI32(t.start, m)));
        } else {
          const last = inp.tokenAt(modsEnd - 1);
          if (last >= 0 && last < 2147483647) {
            pushDoc(docs, docBeforeToken(inp, last + 1));
          }
        }
      }
    }
    return docs;
  }
}

const pushDoc = (docs: i32[], doc: i32): void => {
  if (doc >= 0) {
    docs.push(doc);
  }
};

/** The doc comment before the token that starts at byte `pos`, or -1. */
const docBefore = (inp: GInput, pos: i32): i32 => {
  const k = inp.tokenAt(pos);
  if (k < 0 || atI32(inp.tPos, atI32(inp.kTok, k)) !== pos) {
    return -1;
  }
  return docBeforeToken(inp, k);
};

/**
 * The tok of the last comment starting with `/**` between token `k` and the
 * token before it (javac's Token.comment(JAVADOC)), or -1.
 */
const docBeforeToken = (inp: GInput, k: i32): i32 => {
  if (k < 0 || k >= inp.nTokens) {
    return -1;
  }
  const tFlags = inp.tFlags;
  const tPos = inp.tPos;
  const src = inp.src;
  let x = sub32(atI32(inp.kTok, k), 1);
  while (x >= 0 && x < tFlags.length && x < tPos.length) {
    const f = tFlags[x];
    if ((f & TF_TOKEN) !== 0) {
      return -1;
    }
    if ((f & TF_BLOCK_COMMENT) !== 0) {
      const p = tPos[x];
      if (p >= 0 && p < 2147483645 && p + 2 < src.length && toI32(src[p + 2]) === 42) {
        return x;
      }
    }
    x--;
  }
  return -1;
};

const matchesAt = (src: u8[], at: i32, s: string): boolean => {
  let p = at;
  for (let i = 0; i < toI32(s.length); i++) {
    if (p < 0 || p >= src.length) {
      fault();
      return false;
    }
    if (toI32(src[p]) !== s.charCodeAt(i)) {
      return false;
    }
    p = p + 1;
  }
  return true;
};

/**
 * The trailing text of an import that keeps `more`, a repeated import's, as
 * well: `more` from its first comment on, on the line after `kept`'s
 * comments, or `more` itself when `kept` has none.
 */
const impJoinTrailing = (kept: string, more: string, sep: string): string => {
  if (isBlankString(kept)) {
    return more;
  }
  let a = 0;
  const m = toI32(more.length);
  while (a < m && isJavaWs(more.charCodeAt(a))) {
    a++;
  }
  const k = toI32(kept.length);
  const last = k > 0 ? kept.charCodeAt(k - 1) : 0;
  const head = last === 10 || last === 13 ? kept : kept + sep;
  return head + more.substring(a, m);
};

const isBlankString = (s: string): boolean => {
  for (let i = 0; i < toI32(s.length); i++) {
    if (!isJavaWs(s.charCodeAt(i))) {
      return false;
    }
  }
  return true;
};

export const qualifiedName = (inp: GInput, t: JTree, x: i32): string => {
  const k = atI32(t.kind, x);
  if (faulted()) {
    return "";
  }
  if (k === N_MEMBER_SELECT) {
    return `${qualifiedName(inp, t, atI32(t.a, x))}.${inp.text(atI32(t.name, x))}`;
  }
  const name = atI32(t.name, x);
  return name >= 0 ? inp.text(name) : "";
};

/** A multiset of names. */
class NameSet {
  names: string[];
  counts: i32[];
  constructor() {
    this.names = [];
    this.counts = [];
  }
  addStr(s: string): void {
    const names = this.names;
    const counts = this.counts;
    for (let i = 0; i < toI32(names.length); i++) {
      if (names[i] === s) {
        // A count is at most the number of identifiers in the file.
        if (i >= counts.length) {
          fault();
          return;
        }
        const c = counts[i];
        if (c >= 2147483647) {
          fault();
          return;
        }
        counts[i] = c + 1;
        return;
      }
    }
    names.push(s);
    counts.push(1);
  }
  add(inp: GInput, tok: i32): void {
    this.addStr(inp.text(tok));
  }
  remove(inp: GInput, tok: i32): void {
    const s = inp.text(tok);
    const names = this.names;
    const counts = this.counts;
    for (let i = 0; i < toI32(names.length); i++) {
      if (names[i] === s) {
        if (i >= counts.length) {
          fault();
          return;
        }
        const c = counts[i];
        const r = toI64(c) - toI64(1);
        if (r < toI64(-2147483648)) {
          fault();
          return;
        }
        counts[i] = toI32(r);
        return;
      }
    }
  }
  has(s: string): boolean {
    const names = this.names;
    const counts = this.counts;
    for (let i = 0; i < toI32(names.length); i++) {
      if (names[i] === s) {
        if (i >= counts.length) {
          fault();
          return false;
        }
        return counts[i] > 0;
      }
    }
    return false;
  }
}

export const isStaticImport = (t: JTree, imp: i32): boolean =>
  atI32(t.kind, imp) === N_IMPORT && (atI32(t.flags, imp) & FL_STATIC) !== 0;
