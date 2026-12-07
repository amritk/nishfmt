// MatchKind::Postfix: rewrite_match writes `cond.match`, except with no arms,
// where it writes the prefix `match cond {}`; nishfmt keeps `cond.match {}`.
#![feature(postfix_match)]
fn  f( ) {
    let x = y.match { Some(z) => z, None => 0 };
    let w = a.b( ).match {};
    a.match {
        _ => {}
    }
    let v = a.b( ).c.match { #![a] _ => 1 }.d( );
}
