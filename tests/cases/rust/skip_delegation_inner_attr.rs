// rustc rejects this, or rustfmt panics on it.
reuse a as b { #![rustc_dummy] self }
fn  main( ) {}
