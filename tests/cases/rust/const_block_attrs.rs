// The ConstBlock arm gives rewrite_block the expression's attributes, so an
// outer attribute keeps the block multi-line, as for async and try blocks.
fn main() {
    let x = #[allow(unused)] const { 5 };
    let y = const {   5 };
    asm!(
        "",
        #[cfg(false)]
        const { 5 },
        "",
    );
}
