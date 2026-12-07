func f(_ x: Any) -> Int {
    switch x {
    case let Foo.bar(_, _): return 1
    case var Outer.Foo.baz(_): return 2
    case let /* c */ Box<Int>.some(_, _): return 3
    case let .qux(_, _): return 4
    default: return 0
    }
}

if case let Foo.bar(_, _) = x {}
