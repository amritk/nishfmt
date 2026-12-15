// AllowedMethods and AllowedPattern, the mixins through which cops read their
// AllowedMethods, IgnoredMethods, ExcludedMethods, AllowedPatterns and
// IgnoredPatterns parameters, over the parameters' values as plain lists: no
// cop configuration is read here, so a cop builds these once from the
// values it was configured with.
//
// The lists hold strings: a Regexp value in IgnoredMethods or ExcludedMethods
// (which moves every deprecated value from the method names to the patterns)
// is not represented, and a caller refuses it.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { fault } from "../../core/fault";
import { RbxRegexp, rbxCompile, rbxMatch } from "../cfgregexp";

/**
 * AllowedMethods#allowed_methods: AllowedMethods, then the deprecated
 * IgnoredMethods and ExcludedMethods.
 */
export const rbAllowedMethodNames = (allowed: string[], ignored: string[], excluded: string[]): string[] => {
  const out: string[] = [];
  for (const s of allowed) {
    out.push(s);
  }
  for (const s of ignored) {
    out.push(s);
  }
  for (const s of excluded) {
    out.push(s);
  }
  return out;
};

/** AllowedMethods#allowed_method?: whether `name` is one of `names`. */
export const rbIsAllowedMethod = (names: string[], name: string): boolean => {
  for (const s of names) {
    if (s === name) {
      return true;
    }
  }
  return false;
};

/**
 * AllowedPattern#allowed_pattern_regexps: AllowedPatterns, then the
 * deprecated IgnoredPatterns, each through Regexp.new; null when one is
 * outside the subset cfgregexp.ts matches.
 */
export const rbAllowedPatternRegexps = (allowed: string[], ignored: string[]): RbxRegexp[] | null => {
  const out: RbxRegexp[] = [];
  for (const s of allowed) {
    const re = rbxCompile(s);
    if (re === null) {
      return null;
    }
    out.push(re);
  }
  for (const s of ignored) {
    const re = rbxCompile(s);
    if (re === null) {
      return null;
    }
    out.push(re);
  }
  return out;
};

/**
 * AllowedPattern#matches_allowed_pattern?: whether any of `patterns` matches
 * `s`. A subject that is not valid UTF-8, where Ruby raises, never comes from
 * a source nishfmt parsed (encoding.ts), so meeting one faults the file.
 */
export const rbMatchesAllowedPattern = (patterns: RbxRegexp[], s: string): boolean => {
  let unknown = false;
  for (const re of patterns) {
    const m = rbxMatch(re, s);
    if (m === 1) {
      return true;
    }
    if (m < 0) {
      unknown = true;
    }
  }
  if (unknown) {
    fault();
  }
  return false;
};
