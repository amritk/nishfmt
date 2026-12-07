// rustfmt drops an unsafe binder whose bound params fail to rewrite; nishfmt
// keeps the type as written.
#![feature(unsafe_binders)]
fn f() {
    let t: unsafe<const N: usize = 111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111>   u8  =  1;
}
fn  g( ) {}
