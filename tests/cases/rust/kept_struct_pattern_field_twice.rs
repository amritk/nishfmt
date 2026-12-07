// rustfmt runs a struct pattern field's missing span up to the pattern, so a
// comment after its attributes writes `ident:` twice; nishfmt writes it once.
fn f() {
    let S { #[a]   /* c */   x: y } = s;
}
