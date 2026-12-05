// rustc's lexer rejects the escape, and parse_abi then drops the ABI string:
// rustfmt would write no ABI, so no file with this token formats the same way.
extern  "C\q" fn f( ) {}
