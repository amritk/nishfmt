// Lint/ScriptPermission (detection only: its correction is a chmod, which
// changes no source text): a file that starts with `#!` but that its user
// cannot execute. The offense is the shebang comment. formatRuby decides the
// chmod (RubyEngine.chmod) and the caller makes it; the passes after it take
// the file as executable (RbSource.assumeExecutable).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov).

import { atI32 } from "../../core/arr";
import { RbCop } from "../cop";
import { RbSource } from "../source";

export class CopLintScriptPermission {
  c: RbCop;

  constructor() {
    this.c = new RbCop("Lint/ScriptPermission");
  }

  // nishfmt: detect-only

  run(src: RbSource): void {
    this.c.begin(src);
    // Platform.windows?, which has no mode bits to set.
    if (process.platform === "win32") {
      return;
    }
    if (src.at(0) !== 35 || src.at(1) !== 33 || src.commS.length === 0) {
      return;
    }
    // executable?: File.stat(path).executable? (as root: any execute bit). A
    // path that is not there (stdin) counts as executable.
    const path = src.p.st.path;
    if (src.assumeExecutable || path.length === 0 || realpathSync(path).isErr() || isExecutableSync(path)) {
      return;
    }
    this.c.offense(atI32(src.commS, 0), atI32(src.commE, 0));
  }
}
