package a

import b.Used
import b.Unused
import b.Foo
import b.bar
import b.baz
import b.Entry
import b.Gone as G
import a.Local
import b.Typed

class Foo
fun bar() = Used()
val <T> List<T>.baz: Typed get() = Typed()
enum class E { Entry, Other }
fun g() = Local()
