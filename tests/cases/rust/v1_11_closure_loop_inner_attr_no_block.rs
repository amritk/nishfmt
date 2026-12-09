// rustfmt #6209, fixed in 1.11.0: a loop's inner attribute in a closure.
fn  f( ) {
    g(|| for i in x {
        #![a]
    });
}
