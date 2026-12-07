fun f() {
    var x = 0
    do x++ while (x < 3);
    do  g() while (x < 3);
    do x++
    while (x < 3);
    do while (x < 3);
    do if (x < 3) x++ else g() while (x < 3);
    if (x > 1) {
        g()
    }
    while (c());
    do {
    } while (c())
    while (d());
    println(x)
}
