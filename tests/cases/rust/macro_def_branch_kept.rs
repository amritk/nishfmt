fn f() {
    foo!(a b c);
    let x  =  bar!(1 2);
}

macro_rules! m {
    [$a:expr] => {   $a   };
    ($b:expr) => {   $b   };
}

macro n {
    [$a:expr] => {   $a   };
    ($b:expr) => {   $b   };
}

macro o {
    {$a:expr} => {   $a   }
}

fn g() {
    macro_rules! p {
        [$a:expr] => {   $a   };
        ($b:expr) => {   $b   };
    }
    let y  =  1;
}
