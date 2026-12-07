fun f() {
        val s = """
            a ${("""
                x
            """)} b
            c
        """.trimIndent()
}
