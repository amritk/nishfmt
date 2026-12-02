// rustc rejects this.
fn  f() { match x { Foo { x: 2 }, Foo { x: 3 } => (), _ => () } }
