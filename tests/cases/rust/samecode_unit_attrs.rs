// A `use`, `extern crate` or `mod` item's attributes and visibility, which
// rustfmt normalizes as any other item's.
#[cfg(a,)] extern crate x;
#[cfg(b,)]
extern crate y;

pub(in self) mod a;
pub(in crate) mod b;

pub(in crate) use l::m;
pub (in crate) use x::y;
pub(in super) use l::{m, n};
#[cfg(a,)] use a::b;
#[a(b,)] use c::d;
#[derive(A)] #[derive(B)] use e::f;
#[cfg(all(a, b,))] pub(in crate) use g::{h, i};

fn  f() {}
