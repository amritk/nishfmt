// The code check takes a match arm's leading `|` for no code
// (match_arm_leading_pipes = Never).
fn f(x: E) -> u8 {
    match x { | E::A => 1, #[a] | E::B | E::C => 2 }
}
