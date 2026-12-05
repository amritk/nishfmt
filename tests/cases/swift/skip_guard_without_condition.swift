// A guard with no condition crashes SwiftFormat 0.64.7 (wrapArguments).
func f() {
  guard else { return }
}
