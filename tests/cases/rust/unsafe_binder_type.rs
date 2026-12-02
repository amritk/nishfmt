// TyKind::UnsafeBinder: `unsafe<params> inner`, `unsafe<>` when empty.
#![feature(unsafe_binders)]
fn  f( ) {
    let t: unsafe<'a>   &'a ( ) = todo!( );
    let u: unsafe<> i32 = 1;
    let w: Vec<unsafe<'a, 'b>  &'a &'b str> = vec![];
}
