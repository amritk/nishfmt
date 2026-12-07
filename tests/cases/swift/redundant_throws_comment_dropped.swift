import Testing

@Test func foo() throws(/* c */ MyError) {
    #expect(1 == 1)
}

@Test func bar() async /* c */ throws {
    #expect(1 == 1)
}

@Test func baz() throws /* c */ {
    #expect(1 == 1)
}

@Test func qux() throws /* c */ (MyError) {
    #expect(1 == 1)
}
