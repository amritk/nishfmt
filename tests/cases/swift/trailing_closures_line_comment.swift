func f() {
    DispatchQueue.main.async( // keeps the call
        execute: { print(1) })
    items.map({ $0 + 1 })
}
