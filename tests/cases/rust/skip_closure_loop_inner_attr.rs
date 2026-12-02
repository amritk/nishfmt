// rustc rejects this, or rustfmt panics on it.
// rustfmt #6209: the closure's synthetic block visits the loop's inner
// attribute, then the loop asks for an inverted span.
fn  f( ) {
    thread::spawn(|| { while i < n {
        #![allow(x)]
        i += 1;
    }});
}
