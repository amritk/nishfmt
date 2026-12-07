fun f() {
    foo(); l@{ println() }()
    g()
}

fun g() {
    foo(); @Ann { println() }()
    g()
}

fun h() {
    foo(); l@{ println() }
    g()
}

fun k() {
    foo(); @Ann l@{ println() }
    g()
}
