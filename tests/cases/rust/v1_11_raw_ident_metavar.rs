// rustfmt 1.11.0 (CharClasses): `r#` opens a raw string only when its `#`s end
// in a `"`, so a raw identifier is code, and a macro body's `$r#fn` is one
// metavariable.
macro_rules! m {
    ($r#fn:expr,  $b:ident)  =>  {  let x = $r#fn  +  $b;  };
}
fn raw_ident_next_to_a_raw_string() {
    let r#match = r#"still a raw string"#;
    let r#fn = r##"hashes too"##;
    let _ = (r#match,   r#fn);
    let x = r#type /* "c */ + 1;
}
