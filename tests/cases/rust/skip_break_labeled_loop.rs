// rustc rejects this; rustfmt fails on it.
fn  main( ) { loop { break 'l: loop { break 'l 42; }; } }
