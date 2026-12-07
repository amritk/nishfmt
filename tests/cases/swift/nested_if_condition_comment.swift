func f() {
    if a {
        // note
        if /* before */ b {
            print(c)
        }
    }
    if a {
        // note
        if b // after
        {
            print(c)
        }
    }
    if a {
        // note
        if // own line
            b /* trailing */ {
            print(c)
        }
    }
}
