fun text(size: Int) =
        """
        |a
        |${(1..size).joinToString("\n") {
            """
            |b
            """.trimMargin()
        }}
        """.trimMargin()
