// rustfmt 1.11.0 formats a const item's generics (rewrite_static); one with a
// where clause stays as written.
#![feature(generic_const_items)]
const A<T>:usize = 1;
pub const   B<'a, T: Copy + 'a, const N: usize>: [T; N] = [x; N];
const C<T>: u32 = 3 where T: Copy;
const D<T:Clone,U>:Option<T>=None;
trait Tr {
    const X<T>:  u32;
    const Y<T: Copy>: u32 = 4;
}
impl Tr for S {
    const X<T>: u32 = 1;
    default  const Y<T>: u32 = 2;
}
