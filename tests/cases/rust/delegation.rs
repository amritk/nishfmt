// rustfmt 1.10.0 leaves fn delegation as written (a TODO in visit_item and
// visit_assoc_item), and fails to format `reuse impl ...;` (no `{` in it),
// which is kept too. `reuse` is a contextual keyword.
#![feature(fn_delegation)]
mod m {
    pub   reuse   to_reuse::foo;
       reuse to_reuse::{foo,   bar as baz,} { self + 1 }
reuse Trait::* {   &self.0 }
    #[attr]
    reuse <F as Trait>::foo as bar;
    reuse <S as Trait>::{a, b} { self.0 }
    reuse <u8>::*;
    reuse S::<(), 1>::f::<'static, ()> as g;
}
impl  S {
    reuse   Trait::foo { self.0 }
        fn  f( ) {}
}
trait  T { reuse   a::b; }
reuse impl   Trait   for S;
reuse unsafe impl<T> Trait<T> for S<T> where T: Copy;
macro_rules! one_line_reuse { ($self:ident) => { reuse impl Trait for S1 { $self.0 } } }
fn  main( ) {
    reuse   foo  as bar;
    reuse impl Trait for S;
    let reuse = 1;
    reuse::f( );
    reuse!(x);
}
