// The code check takes a closure body's blocks around one expression for
// that expression.
fn f() {
    let g = || { { x( ) } };
}
