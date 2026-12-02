// Ident's Display drops `r#` from a non-reserved name, so pprust's
// path_to_string reads `rustfmt::skip::r#macros` as `rustfmt::skip::macros`,
// and get_skip_names takes `r#m` as `m`.
#[rustfmt::skip::r#macros(m)]
fn  f() { m!( a ); }
#[rustfmt::r#skip::attributes(n)]
#[n( a )]
fn  g() {}
#[r#rustfmt::skip]
fn  h() { x( a ); }
#[rustfmt::skip::macros(r#k)]
fn  i() { r#k!( a ); k!( b ); }
