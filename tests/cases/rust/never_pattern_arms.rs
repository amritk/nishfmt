// parse_arm: an arm with no body after a pattern that could be a never
// pattern, or before `,` or `}`; rewrite_match_arm then fails, and the
// match is kept as written.
fn  a() { match x { ! } }
fn  b() {
    match x {
        Some(!),
        None   =>  {  1  }
    }
    let y =  2;
}
fn  c() { match x { Ok(x) => x, Err(!) } }
fn  d() { match x { a } let z = 1 ; }
fn  e() { match x { (!, x) | (x, !) , _ => 1 } }
fn  f() { match x { m!() } }
fn  g() { match x { ! if c, } }
fn  h(_: impl Iterator<Item = { match 0 { ! } }>) {}
