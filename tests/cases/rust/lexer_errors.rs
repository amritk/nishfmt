// Literal and lexer errors that rustc reports and goes on from, with the
// token as it is: rustfmt rejects the file, and nishfmt formats it as rustfmt
// formats the file with each token replaced by a valid one of the same width.
#[a="\q"]
fn  main( ) {
    let a :&str='ab';
    let b=c"a\0";
    let  c = "\x80" ;
    let d = ( "\u{lol}" , '\u{FFFFFF}' );
    let e=b"a\u{202B}";
    let f = "a \ b";
    let g = [0b10.0f32,0x567.89 , 3.14E,1e];
    let h = (0x, 0o18);
    println!( "{}{}" , "\q" , 0o9 );
    m!(#"hello"#);
    n!(f"x");
}
fn  g( ) -> &'static str { return"y"; }
struct  S<'1> { s: &'1 usize }
macro_rules! m {
    () => { let  x = '\u{FFFFFF}'; };
}
