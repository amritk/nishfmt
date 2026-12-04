// An empty condition crashes SwiftFormat 0.64.7 (repeatedGuard).
func f() {
  guard true, else { return }
  guard true, , else { return }
}
