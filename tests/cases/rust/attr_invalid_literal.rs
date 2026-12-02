// A literal LitKind::from_token_lit rejects (a bad suffix, an integer past
// u128) makes Attribute::meta None, so the attribute is kept as written.
#![rustc_dummy=5z]
#![rustc_dummy=1u8]

#[rustc_dummy(1,  "a"b)]
#[rustc_dummy(1,  2f32)]
#[rustc_dummy=0x1f32]
#[rustc_dummy=0b1f32]
#[rustc_dummy=340282366920938463463374607431768211456]
#[rustc_dummy=340282366920938463463374607431768211455]
#[rustc_dummy=0xffff_ffff_ffff_ffff_ffff_ffff_ffff_ffff]
#[rustc_dummy=0x1_0000_0000_0000_0000_0000_0000_0000_0000]
#[rustc_dummy=1.5e3f64]
#[rustc_dummy=1.5x]
#[rustc_dummy='a'x]
fn  main( ) { }
