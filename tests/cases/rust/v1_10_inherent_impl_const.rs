// rustc 1.99 reads `const`/`unsafe` only before `impl`: `impl const S` is an
// impl of the bare trait object type `const S`, whose rewrite in rustfmt
// drops a comment after `const`; nishfmt keeps it. `const unsafe impl` and
// `const impl !Tr` are trait impls.
impl   const S {}
impl const /* kept */ S {}
impl<T> const S<T> {}
const unsafe   impl Tr for T {}
const impl ! Tr for T {}
default const impl Tr for T {}
