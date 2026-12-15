// The cop parameters nishfmt follows at any value of the type it reads: the
// keys of cops whose correction `rubocop -a` never applies, which change
// only what the cop reports, and so only which rubocop:disable directives
// Lint/RedundantCopDisableDirective removes. Each cop reads them through
// RbCop's readers (cop.ts). docs/ruby-config.md says why each is here, and
// scripts/check-ruby-config-doc.mjs keeps its tables equal to this one.
//
// One line per cop: `<cop> <kind> <key>:<type>[,<key>:<type>...]`.
// - kind `none`: the cop has no corrector, so its keys are accepted always.
// - kind `unsafe`: its correction is unsafe, so its keys are accepted only
//   while the cop's own section leaves -a off (AutocorrectLogic: AutoCorrect
//   false or disabled, or Safe or SafeAutoCorrect false).
// - type: `int` (an Integer that fits i32), `bool`, `str` (a String),
//   `strs` (a list of Strings), `pats` (a list of pattern Strings). A value
//   of any other type is refused as an unsupported parameter.

import { add32 } from "../core/arr";

// (It starts with a newline, so that each line is found as "\n<cop> ".)
// biome-ignore format: one line per cop, so that each stage appends its own
const RB_CFG_ACCEPT: string =
  "\n" +
  "Metrics/MethodLength none Max:int,CountComments:bool,CountAsOne:strs,AllowedMethods:strs,AllowedPatterns:pats\n" +
  "Metrics/BlockLength none CountComments:bool,Max:int,CountAsOne:strs,AllowedMethods:strs,AllowedPatterns:pats\n" +
  "Metrics/ClassLength none CountComments:bool,Max:int,CountAsOne:strs\n" +
  "Metrics/ModuleLength none CountComments:bool,Max:int,CountAsOne:strs\n" +
  "Style/Documentation none AllowedConstants:strs\n" +
  "Style/AccessModifierDeclarations unsafe EnforcedStyle:str,AllowModifiersOnSymbols:bool,AllowModifiersOnAttrs:bool,AllowModifiersOnAliasMethod:bool\n" +
  "Style/HashEachMethods unsafe AllowedReceivers:strs\n" +
  "Style/RaiseArgs unsafe EnforcedStyle:str,AllowedCompactTypes:strs\n" +
  "Style/AndOr unsafe EnforcedStyle:str\n" +
  "Metrics/AbcSize none Max:int,CountRepeatedAttributes:bool,AllowedMethods:strs,AllowedPatterns:pats\n" +
  "Metrics/CyclomaticComplexity none Max:int,AllowedMethods:strs,AllowedPatterns:pats\n" +
  "Metrics/PerceivedComplexity none Max:int,AllowedMethods:strs,AllowedPatterns:pats\n" +
  "Metrics/ParameterLists none Max:int,CountKeywordArgs:bool,MaxOptionalParameters:int\n" +
  "Naming/VariableNumber none EnforcedStyle:str,CheckMethodNames:bool,CheckSymbols:bool,AllowedIdentifiers:strs,AllowedPatterns:pats\n" +
  "Naming/MethodParameterName none MinNameLength:int,AllowNamesEndingInNumbers:bool,AllowedNames:strs,ForbiddenNames:strs\n" +
  "Naming/ClassAndModuleCamelCase none AllowedNames:pats\n" +
  "Naming/FileName none ExpectMatchingDefinition:bool,Regex:str,AllowedAcronyms:strs,CheckDefinitionPathHierarchy:bool,CheckDefinitionPathHierarchyRoots:strs,IgnoreExecutableScripts:bool\n" +
  "";

/** The line of `cop` after its name, or "" when none of its keys are accepted. */
const rbAcceptLine = (cop: string): string => {
  const t = RB_CFG_ACCEPT;
  const head = `\n${cop} `;
  const at = t.indexOf(head);
  if (at < 0) {
    return "";
  }
  const from = add32(at, toI32(head.length));
  const nl = t.indexOf("\n", from);
  return nl < 0 ? "" : t.substring(from, nl);
};

/** The kind of `cop` (`none` or `unsafe`), or "" when none of its keys are accepted. */
export const rbAcceptKind = (cop: string): string => {
  const l = rbAcceptLine(cop);
  const sp = l.indexOf(" ");
  return sp < 0 ? "" : l.substring(0, sp);
};

/** The type `cop` reads `key` as, or "" when the key is not accepted. */
export const rbAcceptType = (cop: string, key: string): string => {
  const l = rbAcceptLine(cop);
  const sp = l.indexOf(" ");
  if (sp < 0) {
    return "";
  }
  const keys = `,${l.substring(add32(sp, 1), toI32(l.length))},`;
  const at = keys.indexOf(`,${key}:`);
  if (at < 0) {
    return "";
  }
  const from = add32(at, add32(toI32(key.length), 2));
  const end = keys.indexOf(",", from);
  return end < 0 ? "" : keys.substring(from, end);
};
