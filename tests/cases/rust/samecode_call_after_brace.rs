fn f() {
    let _ = { g }(b,);
    let _ = unsafe { g }(b,);
    let _ = if c { g } else { h }(b,);
    let _ = match c { _ => g }(b,);
    let _ = loop { break g }(b,);
    let _ = || {}(b,);
    x = { g }(b,);
    h({ g }(b,));
    S {}(b,);
    async {}(b,);
    move || {}(b,);
    match x {
        _ => m! {}(b,),
        _ => S {}(b,),
    }
}

const X: () = { g }(b,);
