func f() -> /* c */ Void {}
func g() -> // c
    () {}
let h = { () -> /* c */ Void in }
protocol P {
    func p() -> /* c */ Void
}
func k() /* before */ -> Void /* after */ {}
