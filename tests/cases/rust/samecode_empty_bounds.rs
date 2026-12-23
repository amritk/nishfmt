// The `+` after the last bound and the `:` of no bounds are dropped, but a where predicate's `:`.
struct A<'a:, 'b: 'a +, T:, U: Clone + ,>(&'a T, &'b U);
struct B<T: = u8, U: Clone + = u8>(T, U);
enum C<T:> {}
trait D: {}
trait E<T:>: Clone + {}
trait F: Clone + where Self: {
    type X: ;
    type Y: Clone + ;
}
impl<T: Clone + > A<T> {}
type G = dyn Clone + ;
fn f<T:>(x: Box<dyn Fn(T) -> u8 + >, y: &(dyn Clone + 'static + ), z: impl Clone + ) -> impl Clone + where T: Clone + , {}
fn g(x: for<'a:> fn(&'a u8)) where T:, for<'a:> T: H<'a> + {}

fn operators() {
    let s = S { a: b + { c }, d: e };
    a += 1;
}

macro_rules! m {
    ($t:ident) => { trait $t: {} impl<T:> $t for T {} };
}
