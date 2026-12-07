typealias Dependencies
    = FooProviding
    & BarProviding
    // A repeat.
    & FooProviding // again
    & BaazProviding

typealias Other = Foo & /* c */ Bar & Foo
