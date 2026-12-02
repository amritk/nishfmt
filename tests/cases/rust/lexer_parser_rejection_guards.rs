// Forms beside the new lexer and parser rejections, which rustc takes.
enum  E { _ = 1, A }
use  foo as _;
extern crate  self as bar;
struct  S<'r#a> { r#fn: u8, x: &'r#a u8, y: &'static u8, z: &'_ u8 }
extern  "C" fn g(x: u8, ...) {}
fn  f( ) {
    let x = 1e5 + 0x1E + 0o17 + 0b1_0 + 1.5e-3 + 2.0f32;
    let c = ('\u{10FFFF}', "\x7f\u{1F600}\
      b", b"\xff", c"\xff", b'\x80', r"\q");
    'a: loop { break 'a; }
    let y = s.0 .1;
    let z = s.self;
    let w = a.use.yield;
}
