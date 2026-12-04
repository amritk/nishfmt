func f($: Int) {}
func g(x $: Int) {}
func h() {
  func $($: Int) {}
  $($: 24)
}
func k($ _: Int) {}
struct S {
  var x: Int
  init(x $: Int) {
    self.x = 1
  }
}
