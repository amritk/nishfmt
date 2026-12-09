// rustfmt 1.11.0 lays a type alias out with its `default` (rewrite_ty), so the
// first line stays within max_width; 1.10.0 added it afterwards, on an impl's
// associated type only.
impl<T> Trait for Wrapper<T> {
    default type Output = SomeLongTypeName<AnotherQuiteLongTypeName, YetAnotherVeryLongTypeName, FinalTypeNameHereXYZabcd>;
}
trait Tr {
    default   type  T = Bar;
    default type U<A>: Clone where A: Copy;
}
default type Free = u8;
extern "C" {
    default type Foreign;
}
