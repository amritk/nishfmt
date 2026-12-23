// The `|` a pattern may start with is dropped, and a closure's is not.
fn tuple_and_slice() {
    let (| a | a, | b) = (1, 2);
    let (| (| c), d,) = (1, 2);
    let [| e, ..] = [1];
    let S(| f) = x;
    let R { a: | 1 | 2, b: | (g,) } = x;
}

fn params((| a, b): (u8, u8)) {
    let g = |(| a, b): (u8, u8), c| a;
    h.map(|(| x, y)| x).map(|| 1).map(|z| w(|v| v));
}

fn control() {
    for | a in x {}
    for (| a, b) in x {}
    if let | A | B = x {}
    while let S(| A) = x {}
    match x {
        S(| a) => f(|x| y),
        | (| b, c) if d(|x| y) => 2,
        T { a: | 1 | 2 } => {}
        [| e] => a::<B, C>(|x| y),
    }
}

fn in_macro() {
    let y = matches!(x, S(| A));
}
