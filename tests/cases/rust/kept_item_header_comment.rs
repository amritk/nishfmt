// rustfmt writes these headers from the AST and drops a comment after the
// visibility; nishfmt keeps a header that would lose a comment as written,
// and formats the rest.
pub /* c */ fn f(a: u8,
   b: u8) -> u8 { a  +  b }
pub /* c */ mod m { fn  g( ) {} }
mod /* c */ n;
pub /* c */ use a;
pub /* c */ type X = u8;
pub /* c */ trait T = A;
impl S { pub /* c */ fn f() { x( ) } }
