// rustfmt writes a where predicate `'a:` as `'a`, which does not parse;
// nishfmt keeps its `:`, as rustfmt keeps the one of `T:`.
fn f<'a, T>(x: &'a T) where 'a:, T: {}
struct S<'a>(&'a u8) where 'a: ;
impl<'a> S<'a> where 'a: {}
