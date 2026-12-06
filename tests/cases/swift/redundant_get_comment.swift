struct S {
  var a: Int {
    // Kept read only for now.
    get {
      1
    }
  }

  var b: Int {
    get /* getter */ {
      2
    } // end of get
  }
}
