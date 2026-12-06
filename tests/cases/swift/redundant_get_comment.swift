struct S {
  var a: Int {
    // Kept read only for now.
    get {
      1
    }
  }

  var b: Int { // b's note
    get {
      2
    }
    // after the getter
  }

  var d: Int {
    // d's getter
    get /* g */ {
      4
    } // end of get
  }
}
