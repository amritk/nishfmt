// rustfmt drops the inner attributes of an impl, trait, extern block or match
// with nothing else in it; nishfmt writes them as it does with items.
impl S { #![allow(a)]  #![allow(b)] }
impl<T> A for S<T> where T: B { #![allow(a)] }
trait T { #![allow(a)] }
trait U: T where Self: B { #![allow(a)] }
unsafe extern "C" { #![allow(a)] }
mod m {
    extern "C" { #![allow(a)]  #![allow(b)] }
    trait V { #![allow(a)] }
    impl V for S { #![allow(a)] }
}
fn f(x: N) {
    match x { #![allow(a)] }
    x.match { #![allow(a)] }
}
