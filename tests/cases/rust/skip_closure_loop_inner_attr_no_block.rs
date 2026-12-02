// rustc rejects this, or rustfmt panics on it.
fn  f( ) {
    g(|| for i in x {
        #![a]
    });
}
