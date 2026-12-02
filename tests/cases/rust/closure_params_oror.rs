// parse_fn_block_decl: the params stop before `|` or `||`, and expect_or
// takes the first `|` of a `||`.
fn  main() {
    let f = |_||x, y| x+y;
    let g = |a: i32||| a;
    let h = |a,||b| a;
    let i = move |x||| x;
    let j = |x| |y| x+y;
    let k = |/* c */ a ||b| a;
}
