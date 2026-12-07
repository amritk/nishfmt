package a

import b.Foo
import b.Bar

fun f(xs: List<Int>) {
    for (x in xs);
    println(1)
    for (x in xs) /* c */;
    println(2)
    while (true);
    println(3)
}
