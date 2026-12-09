// rustfmt 1.11.0 runs a struct pattern field's missing span from its
// attributes to its name, so a comment after the attributes goes between
// them (1.10.0 ran it up to the pattern and wrote `ident:` twice).
fn f() {
    let S { #[a]   /* c */   x: y } = s;
}
