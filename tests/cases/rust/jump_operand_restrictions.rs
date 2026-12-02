// return, break, yield and become parse their operand with parse_expr, which
// clears the statement restriction: `return { a }()` returns a call, so a
// comment inside it stays inside the formatted expression.
fn main() {
    return
        { a }// c
    ();
}

fn f() {
    loop {
        break
            { a }// c
        ();
    }
    let g = || {
        yield
            { a }// c
        ();
    };
    become
        { a }// c
    ();
}
