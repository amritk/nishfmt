import q.r.name
import q.r.Name

class A<name, out Name>(name:  Int) {
    constructor(name:  String, b: Int) : this(1)
}

class B<in name>

fun <name> f(name:  Int) {}

inline fun <A, reified name : Any> g() {}

fun h(k: (name: Int) -> Unit) {
    val (name, b) =  p
    val r = { name: Int  -> 1 }
    val s = { name  -> 1 }
    val t = { a, name  -> 1 }
    val u = { (a, name)  -> 1 }
    val v = { a: Map<A, B>, name  -> 1 }
    for (name in  xs) {}
    for ((a, name) in  xs) {}
    try {} catch (name:  Exception) {}
    xs.forEach name@{ return@name }
    name@ for (x in xs) { break@name }
}

typealias T<name> =  List<Int>
