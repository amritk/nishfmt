// rustc 1.100 parses parenthesized args' first param as a self param too
// (rustc rejects it later, which rustfmt does not see).
fn  f<F: Fn(self)>( ) {}
