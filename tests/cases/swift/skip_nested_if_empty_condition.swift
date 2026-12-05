// An empty condition crashes SwiftFormat 0.64.7 (nestedIf).
func f() {
  if a {
    if b, , c {
      g()
    }
  }
}
