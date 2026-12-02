// parse_pin_and_mut: `pin` before `mut` or `const` in a reference type, a
// borrow, a `&` pattern, a self param and a `ref` binding; `mut ref`
// bindings (parse_pat_ident_mut, parse_byref) with the comments between.
#![feature(pin_ergonomics, mut_ref)]
fn  f(x: &pin  const i32, y: &'a pin mut T) {}
impl S { fn  g(&pin  mut self) {} fn h(&'a pin const self) {} }
fn  k( ) {
    let r = &pin  mut  x;
    let s = &pin const x;
    let &pin const S { a } = &pin const S { a: 1 };
    let (ref pin  mut a, ref pin const b, mut ref c, mut ref mut d) = t;
    let S { ref pin mut e, mut ref f } = s;
    if let Some(mut /*a*/ ref /*b*/ mut /*c*/ g) = h {}
    let pin = 1; let q = &pin;
}
