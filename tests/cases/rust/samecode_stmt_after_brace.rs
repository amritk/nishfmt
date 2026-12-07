fn f() {
    { a } ((b));
    unsafe { a } ((b));
    if c { a } else { b } ((b));
    if c { a } else if d { b } ((b));
    match c { _ => {} } ((b));
    loop {} ((b));
    while c {} ((b));
    while let Some(x) = S { a } {} ((b));
    for x in y {} ((b));
    for x in 0.. {} ((b));
    'a: {} ((b));
    'a: loop {} ((b));
    const {} ((b));
    if { c } { a } ((b));
    if match c { _ => true } { a } ((b));
    if c.f(|| {}) { a } ((b));
    fn g() {} ((b));
    impl S<{ N }> {} ((b));
    m! {} ((b));
    match x {
        _ => {} ((b)) => {}
        _ => if c {} else {} ((b)) => {}
        _ => {}
    }
}
