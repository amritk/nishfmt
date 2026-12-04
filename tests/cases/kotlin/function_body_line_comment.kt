fun f(a: Int): Boolean = // note
a > 1

class C {
    override operator fun equals(other: Any?): Boolean = // comment
    super.equals(other) //

    fun atLeast(major: Int, minor: Int, patch: Int): Boolean = // this.version >= versionOf(major, minor, patch)
    this.major > major || (this.major == major && (this.minor > minor || this.minor == minor && this.patch >= patch))

    fun g(a: Int) = /* block */
        a > 1
    fun h(a: Int) =
        // own line
        a > 1
    val p: Int = // note
    3
}
