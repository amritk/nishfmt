// rustfmt drops a fn pointer's binder whose bound params fail to rewrite;
// nishfmt keeps the type as written.
type F = for<const N: usize = 111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111> fn( );
fn  g( ) {}
