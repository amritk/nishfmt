class Foo private () : Bar

class Baz<T> private (x: T)

class Ann

@Ann(
    val x: Int = 42
)
