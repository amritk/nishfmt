fun f(x: Int) {
    val s =
            """
                a

                b
            """.trimIndent()
    val t =
            """
              |a
                |b
            """.trimMargin()
    val u =
            """
                q ${'"'}
            """.trimIndent()
    println(s + t + u + x)
}
