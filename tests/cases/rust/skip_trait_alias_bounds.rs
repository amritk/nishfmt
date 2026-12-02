// rustc rejects this, or rustfmt panics on it.
trait C: Ord = Eq;
fn  main( ) {}
