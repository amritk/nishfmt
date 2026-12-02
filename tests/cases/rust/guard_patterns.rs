// parse_pat_allow_top_guard: `pat if cond` inside parentheses, slices,
// tuple structs, struct fields and a `for` head; rustfmt writes the snippet.
fn  f() {
    for  x if x > 0 in 0..3 {}
    let (a if a,  b) = t;
    let [x if x > 1 , ..] = s;
    let S { a: b if b , c } = s;
    let T(a  if a, b) = t;
    match x { Some(y if   y > 0) | None => {} [a if a > /* c */ 0] => {} _ => {} }
    if let (Some(x) if x > 0) = o {}
    let f = |(x if x): bool| x;
}
fn  g(((x if x) | x): bool) {}
