// `do yeet` (is_do_yeet, parse_expr_opt) and `try bikeshed Ty {..}`
// (TryBlock(block, Some(ty)): the type shaped after the keyword).
#![feature(yeet_expr, try_blocks_heterogeneous)]
fn  f( ) -> Option<i32> {
    if x { do   yeet }
    do yeet  ( );
    let a = try   bikeshed Option<_>   { 4 };
    let b = try bikeshed Result<u32, std::array::TryFromSliceError> {
        let x = 1;   x
    };
    None
}
