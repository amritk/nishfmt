// A `(` is a call's where it follows an operand, and a parenthesized
// expression's where an operand starts: rustfmt drops a call's trailing
// comma and the inner parentheses of a parenthesized expression.
async fn calls() {
    let a = f()?(b,);
    let a = x?(b,);
    let a = x.await(b,);
    let a = x.0(b,);
    let a = v[0](b,);
    let a = f::<Vec<u8>>(b,);
    let a = f::<fn() -> u8>(b,);
}

fn groups() {
    let a = x > ((y));
    if x > ((y - 1)) {}
    let a = x >> ((y));
    let a = x < y && z > ((w));
    let a = !((b));
    let a = #[allow(unused)] ((b));
    let a = do yeet ((y));
    let a = ((1.)).f();
    ((|| a..)).f();
}

fn  f() {}
