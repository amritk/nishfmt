// A rule's body in `( )` or `[ ]` is written in braces, which the code check allows.
macro_rules! double {
    ($x:expr) => (
        $x   *   2
    );
}

macro_rules! zero {
    () => [0];
    ($t:ty) => (<$t>::default())
}

macro_rules! mixed {
    (a) => { 1 };
    (b) => ( 2 );
}
