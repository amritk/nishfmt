// parse_coroutine_kind: `async gen` or `gen` (from edition 2024) after
// `const`; FnSig::to_str writes format_coro there.
#![feature(gen_blocks)]
pub   gen fn a( ) -> i32 { yield 1; }
async   gen fn b( ) {}
impl S { const  gen unsafe fn c( ) {} }
trait T { gen  fn d( ); }
fn  e( ) { gen { yield 1; }; async gen { yield 2; }; }
