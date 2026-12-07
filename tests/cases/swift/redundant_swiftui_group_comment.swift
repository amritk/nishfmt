struct MyView: View {
    var body: some View {
        content
    }

    var content: some View {
        Group {
            // The rows.
            Text("foo")
            Text("bar") // last
            /* end */
        }
    }

    var other: some View {
        Group /* g */ {
            Text("baz")
        }
    }
}
