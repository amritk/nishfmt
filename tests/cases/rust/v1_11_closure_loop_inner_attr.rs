// rustfmt #6209, fixed in 1.11.0: the closure's synthetic block visited the
// loop's inner attribute (1.10.0 then asked for an inverted span, a panic);
// it now takes the body's outer attributes only.
fn  f( ) {
    thread::spawn(|| { while i < n {
        #![allow(x)]
        i += 1;
    }});
}
